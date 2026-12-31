/** Compile workbook formulas into a dependency DAG with topological order and cycle detection. */
import { FormulaParseError, parseFormula, walk, type CallNode, type Node } from './ast';
import { SUPPORTED_FUNCTIONS, VOLATILE_FUNCTIONS } from './evaluator';
import { cellKey, compareKeys, parseA1 } from './refs';
import type { WorkbookModel } from './model';
import { PSA_FUNCTIONS } from '../functions/registry';

export interface CompiledCell {
  key: string;
  sheet: string;
  row: number;
  col: number;
  formula: string;
  ast?: Node;
  parseError?: string;
  /** Precedent cell keys (formula or constant cells; spill children mapped to anchors). */
  deps: string[];
  functions: Set<string>;
  psaCalls: CallNode[];
  unsupported: string[];
  volatile: string[];
}

export interface CompiledModel {
  model: WorkbookModel;
  /** Case-insensitive sheet lookup. */
  sheetName(name: string): string | undefined;
  cells: Map<string, CompiledCell>;
  /** Formula cells in evaluation order (cells in cycles excluded). */
  order: string[];
  /** Strongly connected components with >1 cell, or self-references. */
  cycles: string[][];
  /** Formula cell → dependent formula cells. */
  dependents: Map<string, Set<string>>;
  spillAnchors: Map<string, string>;
}

const MAX_EXPAND = 50_000;

export function compileModel(model: WorkbookModel, spillAnchors = new Map<string, string>()): CompiledModel {
  const lower = new Map(Object.keys(model.sheets).map((s) => [s.toLowerCase(), s]));
  const sheetName = (n: string) => lower.get(n.toLowerCase());
  const cells = new Map<string, CompiledCell>();

  for (const [sheet, sc] of Object.entries(model.sheets)) {
    for (const [a1, cell] of Object.entries(sc)) {
      if (!cell.formula) continue;
      const { row, col } = parseA1(a1);
      const key = cellKey(sheet, row, col);
      const c: CompiledCell = { key, sheet, row, col, formula: cell.formula, deps: [], functions: new Set(), psaCalls: [], unsupported: [], volatile: [] };
      try {
        c.ast = parseFormula(cell.formula);
      } catch (e) {
        c.parseError = e instanceof FormulaParseError ? e.message : String(e);
      }
      cells.set(key, c);
    }
  }

  const resolve = (k: string) => spillAnchors.get(k) ?? k;
  for (const c of cells.values()) {
    if (!c.ast) continue;
    const deps = new Set<string>();
    const add = (k: string) => { const r = resolve(k); if (r !== c.key || k === c.key) deps.add(r); };
    walk(c.ast, (n) => {
      if (n.type === 'ref' || n.type === 'range') {
        const s = sheetName(n.sheet ?? c.sheet);
        if (!s) { c.unsupported.push(`reference to missing sheet '${n.sheet}'`); return; }
        if (n.type === 'ref') { add(cellKey(s, n.row, n.col)); return; }
        const area = (n.r2 - n.r1 + 1) * (n.c2 - n.c1 + 1);
        if (area <= MAX_EXPAND) {
          for (let r = n.r1; r <= n.r2; r++) for (let col = n.c1; col <= n.c2; col++) {
            const k = cellKey(s, r, col);
            if (cells.has(k) || spillAnchors.has(k)) add(k);
          }
        } else {
          for (const k of [...cells.keys(), ...spillAnchors.keys()]) {
            const i = k.lastIndexOf('!');
            if (k.slice(0, i) !== s) continue;
            const { row, col } = parseA1(k.slice(i + 1));
            if (row >= n.r1 && row <= n.r2 && col >= n.c1 && col <= n.c2) add(k);
          }
        }
      } else if (n.type === 'call') {
        c.functions.add(n.fn);
        if (n.fn.startsWith('PSA_')) {
          if (PSA_FUNCTIONS[n.fn]) c.psaCalls.push(n);
          else c.unsupported.push(`function ${n.fn}`);
        } else if (VOLATILE_FUNCTIONS.has(n.fn)) c.volatile.push(n.fn);
        else if (!SUPPORTED_FUNCTIONS.has(n.fn)) c.unsupported.push(`function ${n.fn}`);
      }
    });
    c.deps = [...deps].filter((d) => cells.has(d));
  }

  // Kahn topological sort over formula cells (stable by sheet/row/col).
  const indeg = new Map<string, number>();
  const dependents = new Map<string, Set<string>>();
  for (const c of cells.values()) {
    indeg.set(c.key, 0);
    dependents.set(c.key, new Set());
  }
  for (const c of cells.values()) for (const d of c.deps) {
    dependents.get(d)!.add(c.key);
    indeg.set(c.key, indeg.get(c.key)! + 1);
  }
  const ready = [...cells.keys()].filter((k) => indeg.get(k) === 0).sort(compareKeys);
  const order: string[] = [];
  while (ready.length) {
    const k = ready.shift()!;
    order.push(k);
    const next: string[] = [];
    for (const d of dependents.get(k)!) {
      const v = indeg.get(d)! - 1;
      indeg.set(d, v);
      if (v === 0) next.push(d);
    }
    if (next.length) { ready.push(...next); ready.sort(compareKeys); }
  }
  const cycles = order.length === cells.size ? [] : findCycles(cells, new Set(order));
  return { model, sheetName, cells, order, cycles, dependents, spillAnchors };
}

/** Tarjan SCC on the unsorted remainder; returns genuine cycles. */
function findCycles(cells: Map<string, CompiledCell>, sorted: Set<string>): string[][] {
  const nodes = [...cells.keys()].filter((k) => !sorted.has(k));
  const idx = new Map<string, number>(), low = new Map<string, number>(), on = new Set<string>();
  const stack: string[] = [], out: string[][] = [];
  let i = 0;
  const strong = (v: string) => {
    idx.set(v, i); low.set(v, i); i++;
    stack.push(v); on.add(v);
    for (const w of cells.get(v)!.deps) {
      if (sorted.has(w)) continue;
      if (!idx.has(w)) { strong(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)); }
      else if (on.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!));
    }
    if (low.get(v) === idx.get(v)) {
      const comp: string[] = [];
      let w: string;
      do { w = stack.pop()!; on.delete(w); comp.push(w); } while (w !== v);
      if (comp.length > 1 || cells.get(v)!.deps.includes(v)) out.push(comp.sort(compareKeys));
    }
  };
  for (const v of nodes) if (!idx.has(v)) strong(v);
  return out;
}

/** All formula cells downstream of `seeds` (inclusive), in evaluation order. */
export function downstream(cm: CompiledModel, seeds: Iterable<string>): string[] {
  const seen = new Set<string>();
  const stack = [...seeds];
  while (stack.length) {
    const k = stack.pop()!;
    if (seen.has(k)) continue;
    seen.add(k);
    for (const d of cm.dependents.get(k) ?? []) stack.push(d);
  }
  return cm.order.filter((k) => seen.has(k));
}
