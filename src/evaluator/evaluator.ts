/** AST evaluator with lexical scopes (LET/LAMBDA), lazy IF/IFERROR, and a PSA_* interception hook. */
import { normalizeFunctionName, type CallNode, type Node } from './ast';
import { BUILTINS } from './builtins';
import { compareScalars, lift1, lift2, scalarOf, toBool, toNumber, toText } from './coerce';
import { XlError, isError, isLambda, isMatrix, type LambdaValue, type Matrix, type Scalar, type Scope, type Value } from './types';

export interface EvalContext {
  /** Sheet of the cell being evaluated (default for unqualified refs). */
  sheet: string;
  cellKey: string;
  getCell(sheet: string, row: number, col: number): Scalar;
  /** Called for PSA_* functions; return value replaces the call. */
  psa?(fn: string, args: Value[], node: CallNode): Value;
  /** Called when a name/function cannot be resolved. */
  onUnsupported?(what: string): void;
}

export const LAZY_FUNCTIONS = new Set(['IF', 'IFERROR', 'LET', 'LAMBDA']);
export const SUPPORTED_FUNCTIONS = new Set([...Object.keys(BUILTINS), ...LAZY_FUNCTIONS]);
export const VOLATILE_FUNCTIONS = new Set(['NOW', 'TODAY', 'RAND', 'RANDBETWEEN', 'RANDARRAY', 'OFFSET', 'INDIRECT', 'CELL', 'INFO']);

function lookupScope(scope: Scope | null, name: string): Value | undefined {
  for (let s = scope; s; s = s.parent) if (s.vars.has(name)) return s.vars.get(name);
  return undefined;
}

const arith = (op: string) => (x: Scalar, y: Scalar): Scalar => {
  const a = toNumber(x);
  if (isError(a)) return a;
  const b = toNumber(y);
  if (isError(b)) return b;
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b === 0 ? new XlError('#DIV/0!') : a / b;
    case '^': {
      const r = Math.pow(a, b);
      return Number.isFinite(r) ? r : new XlError(a === 0 ? '#DIV/0!' : '#NUM!');
    }
  }
  return new XlError('#VALUE!');
};

const compare = (op: string) => (x: Scalar, y: Scalar): Scalar => {
  if (isError(x)) return x;
  if (isError(y)) return y;
  const c = compareScalars(x, y);
  switch (op) {
    case '=': return c === 0;
    case '<>': return c !== 0;
    case '<': return c < 0;
    case '>': return c > 0;
    case '<=': return c <= 0;
    default: return c >= 0;
  }
};

function invokeLambda(fn: LambdaValue, args: Value[]): Value {
  if (args.length !== fn.params.length) return new XlError('#VALUE!', `LAMBDA expects ${fn.params.length} argument(s)`);
  const vars = new Map<string, Value>();
  fn.params.forEach((p, i) => vars.set(p, args[i]));
  return evalNode(fn.body, fn.ctx!, { vars, parent: fn.scope });
}

type BoundLambda = LambdaValue & { ctx?: EvalContext };

export function evaluate(node: Node, ctx: EvalContext, scope: Scope | null = null): Value {
  return evalNode(node, ctx, scope);
}

function evalNode(node: Node, ctx: EvalContext, scope: Scope | null): Value {
  switch (node.type) {
    case 'num': return node.value;
    case 'str': return node.value;
    case 'bool': return node.value;
    case 'err': return node.value;
    case 'missing': return null;
    case 'ref': return ctx.getCell(node.sheet ?? ctx.sheet, node.row, node.col);
    case 'range': {
      const sheet = node.sheet ?? ctx.sheet;
      const m: Matrix = [];
      for (let r = node.r1; r <= node.r2; r++) {
        const row: Scalar[] = [];
        for (let c = node.c1; c <= node.c2; c++) row.push(ctx.getCell(sheet, r, c));
        m.push(row);
      }
      return m;
    }
    case 'name': {
      const v = lookupScope(scope, node.name);
      if (v !== undefined) return v;
      ctx.onUnsupported?.(`name ${node.name}`);
      return new XlError('#NAME?', `Unknown name ${node.name}`);
    }
    case 'unary': {
      const v = evalNode(node.arg, ctx, scope);
      return node.op === '-' ? lift1(v, (x) => { const n = toNumber(x); return isError(n) ? n : -n; }) : v;
    }
    case 'percent': return lift1(evalNode(node.arg, ctx, scope), (x) => { const n = toNumber(x); return isError(n) ? n : n / 100; });
    case 'binary': {
      const l = evalNode(node.left, ctx, scope), r = evalNode(node.right, ctx, scope);
      if (node.op === '&') return lift2(l, r, (x, y) => { const a = toText(x); if (isError(a)) return a; const b = toText(y); return isError(b) ? b : a + b; });
      if ('+-*/^'.includes(node.op)) return lift2(l, r, arith(node.op));
      return lift2(l, r, compare(node.op));
    }
    case 'array': return node.rows.map((row) => row.map((n) => scalarOf(evalNode(n, ctx, scope))));
    case 'invoke': {
      const callee = evalNode(node.callee, ctx, scope);
      if (!isLambda(callee)) return new XlError('#VALUE!', 'Only LAMBDA values can be invoked');
      return invokeLambda(callee as BoundLambda, node.args.map((a) => evalNode(a, ctx, scope)));
    }
    case 'call': return evalCall(node, ctx, scope);
  }
}

function evalCall(node: CallNode, ctx: EvalContext, scope: Scope | null): Value {
  const fn = node.fn;
  const scoped = lookupScope(scope, normalizeFunctionName(node.name));
  if (scoped !== undefined) {
    if (!isLambda(scoped)) return new XlError('#VALUE!');
    return invokeLambda(scoped as BoundLambda, node.args.map((a) => evalNode(a, ctx, scope)));
  }
  switch (fn) {
    case 'IF': {
      const c = toBool(evalNode(node.args[0] ?? { type: 'missing' }, ctx, scope));
      if (isError(c)) return c;
      const branch = c ? node.args[1] : node.args[2];
      if (!branch) return c ? true : false;
      return branch.type === 'missing' ? 0 : evalNode(branch, ctx, scope);
    }
    case 'IFERROR': {
      const v = evalNode(node.args[0], ctx, scope);
      const alt = () => evalNode(node.args[1] ?? { type: 'missing' }, ctx, scope);
      if (isMatrix(v)) {
        if (!v.flat().some(isError)) return v;
        const a = scalarOf(alt());
        return v.map((r) => r.map((x) => (isError(x) ? a : x)));
      }
      return isError(v) ? alt() : v;
    }
    case 'LET': {
      if (node.args.length < 3 || node.args.length % 2 === 0) return new XlError('#VALUE!', 'LET needs name/value pairs and a calculation');
      const local: Scope = { vars: new Map(), parent: scope };
      for (let i = 0; i < node.args.length - 1; i += 2) {
        const n = node.args[i];
        if (n.type !== 'name') return new XlError('#VALUE!', 'LET names must be identifiers');
        local.vars.set(n.name, evalNode(node.args[i + 1], ctx, local));
      }
      return evalNode(node.args[node.args.length - 1], ctx, local);
    }
    case 'LAMBDA': {
      const params = node.args.slice(0, -1);
      if (!params.every((p) => p.type === 'name')) return new XlError('#VALUE!', 'LAMBDA parameters must be identifiers');
      const lam: BoundLambda = {
        kind: 'lambda',
        params: params.map((p) => (p as { name: string }).name),
        body: node.args[node.args.length - 1],
        scope,
        ctx,
      };
      return lam;
    }
  }
  const args = node.args.map((a) => evalNode(a, ctx, scope));
  if (fn.startsWith('PSA_') && ctx.psa) return ctx.psa(fn, args, node);
  const impl = BUILTINS[fn];
  if (!impl) {
    ctx.onUnsupported?.(`function ${fn}`);
    return new XlError('#NAME?', `Unsupported function ${fn}`);
  }
  return impl(args);
}

// LambdaValue carries its defining context for invocation.
declare module './types' {
  interface LambdaValue { ctx?: EvalContext }
}
