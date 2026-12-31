/** CSV building and client-side blob downloads. */
export type CsvCell = number | string | null | undefined;

const fmt = (v: CsvCell): string => {
  if (v === null || v === undefined) return 'NA';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NA';
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

export function toCsv(headers: string[], rows: CsvCell[][]): string {
  return [headers.map(fmt).join(','), ...rows.map((r) => r.map(fmt).join(','))].join('\n') + '\n';
}

/** Unique, R/Excel-safe column names. */
export function safeNames(names: string[], prefix = ''): string[] {
  const used = new Map<string, number>();
  return names.map((n) => {
    let s = `${prefix}${n}`.replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || `${prefix}col`;
    if (/^[0-9]/.test(s)) s = `x${s}`;
    const k = used.get(s) ?? 0;
    used.set(s, k + 1);
    return k ? `${s}_${k + 1}` : s;
  });
}

/** Trigger a browser download of text content (no server round-trip). */
export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
