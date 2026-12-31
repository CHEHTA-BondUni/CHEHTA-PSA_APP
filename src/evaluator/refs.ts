/** A1 reference helpers and canonical cell keys (`Sheet!A1`). */
export interface CellAddress { row: number; col: number } // 1-based

export function colToIndex(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

export function indexToCol(n: number): string {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

const A1_RE = /^\$?([A-Za-z]{1,3})\$?(\d+)$/;
export const MAX_ROW = 1048576;
export const MAX_COL = 16384;

export function parseA1(a1: string): CellAddress {
  const m = A1_RE.exec(a1.trim());
  if (!m) throw new Error(`Invalid cell reference: ${a1}`);
  const col = colToIndex(m[1]), row = Number(m[2]);
  if (col > MAX_COL || row < 1 || row > MAX_ROW) throw new Error(`Cell reference out of range: ${a1}`);
  return { row, col };
}

export const toA1 = (row: number, col: number) => `${indexToCol(col)}${row}`;
export const cellKey = (sheet: string, row: number, col: number) => `${sheet}!${toA1(row, col)}`;

export function splitKey(key: string): { sheet: string; a1: string; row: number; col: number } {
  const i = key.lastIndexOf('!');
  const sheet = key.slice(0, i), a1 = key.slice(i + 1);
  const { row, col } = parseA1(a1);
  return { sheet, a1, row, col };
}

/** Quote a sheet name for formulas when needed. */
export function quoteSheet(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(name) && !A1_RE.test(name) ? name : `'${name.replace(/'/g, "''")}'`;
}

/** Normalise a user-entered reference ("B2", "Sheet1!$B$2", "'My sheet'!B2") to a key; null if invalid. */
export function normalizeRef(ref: string, defaultSheet: string): string | null {
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(ref.trim());
  try {
    if (m) {
      const sheet = (m[1] ?? m[2]).replace(/''/g, "'");
      const { row, col } = parseA1(m[3]);
      return cellKey(sheet, row, col);
    }
    const { row, col } = parseA1(ref);
    return cellKey(defaultSheet, row, col);
  } catch {
    return null;
  }
}

/** Sort comparator for keys: sheet, then row, then column. */
export function compareKeys(a: string, b: string): number {
  const x = splitKey(a), y = splitKey(b);
  return x.sheet.localeCompare(y.sheet) || x.row - y.row || x.col - y.col;
}
