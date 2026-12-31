/** Tokenizer, recursive-descent parser and printer for Excel formulas. */
import { parseA1, quoteSheet, toA1 } from './refs';
import { ERROR_CODES, XlError, type ErrorCode } from './types';

export type Node =
  | { type: 'num'; value: number }
  | { type: 'str'; value: string }
  | { type: 'bool'; value: boolean }
  | { type: 'err'; value: XlError }
  | { type: 'missing' }
  | { type: 'ref'; sheet?: string; row: number; col: number }
  | { type: 'range'; sheet?: string; r1: number; c1: number; r2: number; c2: number }
  | { type: 'name'; name: string }
  | { type: 'unary'; op: '-' | '+'; arg: Node }
  | { type: 'percent'; arg: Node }
  | { type: 'binary'; op: string; left: Node; right: Node }
  | CallNode
  | { type: 'invoke'; callee: Node; args: Node[] }
  | { type: 'array'; rows: Node[][] };

export interface CallNode {
  type: 'call';
  /** Name as written (e.g. CHEHTA.PSA_NORMAL). */
  name: string;
  /** Normalised upper-case function id without namespace (e.g. PSA_NORMAL). */
  fn: string;
  args: Node[];
  /** Unique id within the formula (stable per parse). */
  id: number;
}

export class FormulaParseError extends Error {
  constructor(message: string, public readonly position: number) {
    super(message);
    this.name = 'FormulaParseError';
  }
}

type Tok =
  | { t: 'num'; v: number; p: number }
  | { t: 'str'; v: string; p: number }
  | { t: 'err'; v: ErrorCode; p: number }
  | { t: 'ref'; sheet?: string; a: string; b?: string; p: number }
  | { t: 'ident'; v: string; p: number }
  | { t: 'op'; v: string; p: number }
  | { t: 'punc'; v: '(' | ')' | ',' | ';' | '{' | '}'; p: number }
  | { t: 'eof'; p: number };

const NAMESPACES = ['_XLFN.', '_XLWS.', '_XLDUDF.', 'CHEHTA.'];
export function normalizeFunctionName(name: string): string {
  let n = name.toUpperCase();
  let changed = true;
  while (changed) {
    changed = false;
    for (const ns of NAMESPACES) if (n.startsWith(ns)) { n = n.slice(ns.length); changed = true; }
  }
  return n;
}

const REF_RE = /^(?:('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?/;
const IDENT_RE = /^[A-Za-z_\\][A-Za-z0-9_.]*/;
const NUM_RE = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch) || ch === '@') { i++; continue; } // '@' implicit intersection treated as no-op
    const rest = src.slice(i);
    if (ch === '"') {
      let j = i + 1, s = '';
      for (;;) {
        if (j >= src.length) throw new FormulaParseError('Unterminated string', i);
        if (src[j] === '"') {
          if (src[j + 1] === '"') { s += '"'; j += 2; continue; }
          break;
        }
        s += src[j++];
      }
      out.push({ t: 'str', v: s, p: i });
      i = j + 1;
      continue;
    }
    if (ch === '#') {
      const code = ERROR_CODES.find((c) => rest.toUpperCase().startsWith(c));
      if (!code) throw new FormulaParseError(`Unknown error literal at ${i}`, i);
      out.push({ t: 'err', v: code, p: i });
      i += code.length;
      continue;
    }
    const num = NUM_RE.exec(rest);
    if (num && !/^[A-Za-z_]/.test(rest.slice(num[0].length))) {
      out.push({ t: 'num', v: Number(num[0]), p: i });
      i += num[0].length;
      continue;
    }
    const ref = REF_RE.exec(rest);
    if (ref && !/^[A-Za-z0-9_.(!]/.test(rest.slice(ref[0].length))) {
      let sheet = ref[1];
      if (sheet?.startsWith("'")) sheet = sheet.slice(1, -1).replace(/''/g, "'");
      out.push({ t: 'ref', sheet, a: ref[2], b: ref[3], p: i });
      i += ref[0].length;
      continue;
    }
    if (ch === "'") throw new FormulaParseError('Unsupported quoted reference (whole rows/columns or 3-D refs)', i);
    const id = IDENT_RE.exec(rest);
    if (id) {
      if (rest[id[0].length] === '!') throw new FormulaParseError(`Unsupported reference form: ${id[0]}!…`, i);
      if (rest[id[0].length] === ':') throw new FormulaParseError('Whole-column/row references are not supported in memory', i);
      out.push({ t: 'ident', v: id[0], p: i });
      i += id[0].length;
      continue;
    }
    const two = rest.slice(0, 2);
    if (two === '<=' || two === '>=' || two === '<>') { out.push({ t: 'op', v: two, p: i }); i += 2; continue; }
    if ('+-*/^&=<>%'.includes(ch)) { out.push({ t: 'op', v: ch, p: i }); i++; continue; }
    if ('(),;{}'.includes(ch)) { out.push({ t: 'punc', v: ch as '(', p: i }); i++; continue; }
    throw new FormulaParseError(`Unexpected character '${ch}'`, i);
  }
  out.push({ t: 'eof', p: src.length });
  return out;
}

/** Parse a formula (with or without leading '='). */
export function parseFormula(formula: string): Node {
  const src = formula.startsWith('=') ? formula.slice(1) : formula;
  const toks = tokenize(src);
  let pos = 0, nextId = 0;
  const peek = () => toks[pos];
  const isOp = (...ops: string[]) => { const t = peek(); return t.t === 'op' && ops.includes(t.v); };
  const isPunc = (v: string) => { const t = peek(); return t.t === 'punc' && t.v === v; };
  const expectPunc = (v: string) => {
    if (!isPunc(v)) throw new FormulaParseError(`Expected '${v}'`, peek().p);
    pos++;
  };

  const binary = (next: () => Node, ops: string[]) => (): Node => {
    let left = next();
    while (isOp(...ops)) {
      const op = (toks[pos++] as { v: string }).v;
      left = { type: 'binary', op, left, right: next() };
    }
    return left;
  };

  const parseArgs = (): Node[] => {
    expectPunc('(');
    const args: Node[] = [];
    if (isPunc(')')) { pos++; return args; }
    for (;;) {
      if (isPunc(',') || isPunc(')')) args.push({ type: 'missing' });
      else args.push(expr());
      if (isPunc(',')) { pos++; continue; }
      expectPunc(')');
      return args;
    }
  };

  const primary = (): Node => {
    const t = toks[pos++];
    switch (t.t) {
      case 'num': return { type: 'num', value: t.v };
      case 'str': return { type: 'str', value: t.v };
      case 'err': return { type: 'err', value: new XlError(t.v) };
      case 'ref': {
        const a = parseA1(t.a);
        if (!t.b) return { type: 'ref', sheet: t.sheet, row: a.row, col: a.col };
        const b = parseA1(t.b);
        return { type: 'range', sheet: t.sheet, r1: Math.min(a.row, b.row), c1: Math.min(a.col, b.col), r2: Math.max(a.row, b.row), c2: Math.max(a.col, b.col) };
      }
      case 'ident': {
        const up = t.v.toUpperCase();
        if (isPunc('(')) {
          const id = nextId++;
          return { type: 'call', name: t.v, fn: normalizeFunctionName(t.v), args: parseArgs(), id };
        }
        if (up === 'TRUE' || up === 'FALSE') return { type: 'bool', value: up === 'TRUE' };
        return { type: 'name', name: up };
      }
      case 'punc':
        if (t.v === '(') { const e = expr(); expectPunc(')'); return e; }
        if (t.v === '{') {
          const rows: Node[][] = [[]];
          for (;;) {
            rows[rows.length - 1].push(unary());
            if (isPunc(',')) { pos++; continue; }
            if (isPunc(';')) { pos++; rows.push([]); continue; }
            expectPunc('}');
            break;
          }
          if (!rows.every((r) => r.length === rows[0].length)) throw new FormulaParseError('Array constant rows differ in length', t.p);
          return { type: 'array', rows };
        }
        break;
      case 'op':
        break;
    }
    throw new FormulaParseError(`Unexpected token at position ${t.p}`, t.p);
  };

  const postfix = (): Node => {
    let n = primary();
    for (;;) {
      if (isOp('%')) { pos++; n = { type: 'percent', arg: n }; continue; }
      if (isPunc('(')) { n = { type: 'invoke', callee: n, args: parseArgs() }; continue; }
      return n;
    }
  };
  const unary = (): Node => {
    if (isOp('-', '+')) {
      const op = (toks[pos++] as { v: string }).v as '-' | '+';
      return { type: 'unary', op, arg: unary() };
    }
    return postfix();
  };
  const power = binary(unary, ['^']);
  const mult = binary(power, ['*', '/']);
  const add = binary(mult, ['+', '-']);
  const concat = binary(add, ['&']);
  const comparison = binary(concat, ['=', '<>', '<', '>', '<=', '>=']);
  function expr(): Node { return comparison(); }

  const root = expr();
  if (peek().t !== 'eof') throw new FormulaParseError(`Unexpected trailing input at position ${peek().p}`, peek().p);
  return root;
}

/** Visit every node (pre-order). */
export function walk(node: Node, fn: (n: Node) => void): void {
  fn(node);
  switch (node.type) {
    case 'unary': case 'percent': walk(node.arg, fn); break;
    case 'binary': walk(node.left, fn); walk(node.right, fn); break;
    case 'call': node.args.forEach((a) => walk(a, fn)); break;
    case 'invoke': walk(node.callee, fn); node.args.forEach((a) => walk(a, fn)); break;
    case 'array': node.rows.forEach((r) => r.forEach((a) => walk(a, fn))); break;
    default: break;
  }
}

const fmtNum = (v: number) => (Number.isFinite(v) ? String(v) : '#NUM!');

/** Print an AST back to formula text (without '='); `replace` may substitute nodes (e.g. PSA calls → literals). */
export function printFormula(node: Node, replace?: (n: Node) => string | undefined): string {
  const r = replace?.(node);
  if (r !== undefined) return r;
  const p = (n: Node) => printFormula(n, replace);
  const sh = (s?: string) => (s ? `${quoteSheet(s)}!` : '');
  switch (node.type) {
    case 'num': return fmtNum(node.value);
    case 'str': return `"${node.value.replace(/"/g, '""')}"`;
    case 'bool': return node.value ? 'TRUE' : 'FALSE';
    case 'err': return node.value.code;
    case 'missing': return '';
    case 'ref': return `${sh(node.sheet)}${toA1(node.row, node.col)}`;
    case 'range': return `${sh(node.sheet)}${toA1(node.r1, node.c1)}:${toA1(node.r2, node.c2)}`;
    case 'name': return node.name;
    case 'unary': return `${node.op}${p(node.arg)}`;
    case 'percent': return `${p(node.arg)}%`;
    case 'binary': return `(${p(node.left)}${node.op}${p(node.right)})`;
    case 'call': return `${node.name}(${node.args.map(p).join(',')})`;
    case 'invoke': return `${p(node.callee)}(${node.args.map(p).join(',')})`;
    case 'array': return `{${node.rows.map((row) => row.map(p).join(',')).join(';')}}`;
  }
}
