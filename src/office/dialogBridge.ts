/**
 * Task pane ⇄ Results dialog bridge. Raw matrices stay in memory: the task pane streams the
 * serialized results to the dialog in chunks (Office DialogApi 1.2 messageChild), or via
 * window.postMessage when previewing in a browser. The dialog sends export requests back.
 */
import type { SimulationResults } from '../engine/runner';
import type { PlotOptions } from '../theme/plotOptions';
import type { DeterministicTornado, PopulationSpec } from '../heor';
import type { CorrelationSpec } from '../config/psaConfigService';
import type { ReportKind } from '../exports/reportTables';

export interface DashboardSettings {
  wtp: number;
  wtpMin: number;
  wtpMax: number;
  wtpSteps: number;
  currency: string;
  population: PopulationSpec;
  evppiGroups: { name: string; params: number[] }[];
  correlations: CorrelationSpec[];
}

export interface DashboardPayload {
  results: SimulationResults;
  oneWay?: DeterministicTornado;
  settings: DashboardSettings;
  modelName: string;
}

export type DashboardRequest =
  | { type: 'ready' }
  | { type: 'export'; kind: ReportKind; scenario: number; wtp: number; comparator: number; intervention: number; evppiGroups: { name: string; params: number[] }[]; plot?: PlotOptions }
  | { type: 'exportRaw'; scenario: number };

type ChildMessage = { type: 'chunk'; i: number; n: number; data: string } | { type: 'none' } | { type: 'status'; text: string };

const CHUNK = 30000;
const hasOffice = () => typeof Office !== 'undefined' && !!Office.context?.ui;

/** Parent side: open the dashboard and serve `getPayload()` when it reports ready. */
export function openDashboard(getPayload: () => DashboardPayload | null, onRequest: (r: DashboardRequest, reply: (text: string) => void) => void): void {
  const url = new URL('results.html', window.location.href).toString();
  const send = (post: (m: ChildMessage) => void) => {
    const p = getPayload();
    if (!p) { post({ type: 'none' }); return; }
    const json = JSON.stringify(p);
    const n = Math.max(1, Math.ceil(json.length / CHUNK));
    for (let i = 0; i < n; i++) post({ type: 'chunk', i, n, data: json.slice(i * CHUNK, (i + 1) * CHUNK) });
  };
  if (hasOffice() && Office.context.requirements?.isSetSupported?.('DialogApi', '1.2')) {
    Office.context.ui.displayDialogAsync(url, { height: 85, width: 80, displayInIframe: true }, (res) => {
      if (res.status === Office.AsyncResultStatus.Failed) { console.warn(res.error.message); return; }
      const dialog = res.value;
      const post = (m: ChildMessage) => dialog.messageChild(JSON.stringify(m));
      dialog.addEventHandler(Office.EventType.DialogMessageReceived, (arg) => {
        const msg = JSON.parse((arg as { message: string }).message) as DashboardRequest;
        if (msg.type === 'ready') send(post);
        else onRequest(msg, (text) => post({ type: 'status', text }));
      });
    });
    return;
  }
  const win = window.open(url, '_blank');
  if (!win) return;
  const handler = (e: MessageEvent) => {
    if (e.source !== win || typeof e.data !== 'string') return;
    const msg = JSON.parse(e.data) as DashboardRequest;
    const post = (m: ChildMessage) => win.postMessage(JSON.stringify(m), window.location.origin);
    if (msg.type === 'ready') send(post);
    else onRequest(msg, (text) => post({ type: 'status', text }));
  };
  window.addEventListener('message', handler);
}

let statusListener: ((text: string) => void) | null = null;
export const onParentStatus = (fn: (text: string) => void) => { statusListener = fn; };

/** Child side: request the payload; resolves null after timeout or when the parent has none. */
export function requestPayload(timeoutMs = 2500): Promise<DashboardPayload | null> {
  return new Promise((resolve) => {
    const parts: string[] = [];
    let done = false;
    const finish = (p: DashboardPayload | null) => { if (!done) { done = true; resolve(p); } };
    const handle = (raw: string) => {
      const m = JSON.parse(raw) as ChildMessage;
      if (m.type === 'status') { statusListener?.(m.text); return; }
      if (m.type === 'none') { finish(null); return; }
      parts[m.i] = m.data;
      if (parts.filter((x) => x !== undefined).length === m.n) finish(JSON.parse(parts.join('')) as DashboardPayload);
    };
    setTimeout(() => finish(null), timeoutMs);
    if (inOfficeDialog()) {
      Office.context.ui.addHandlerAsync(Office.EventType.DialogParentMessageReceived, (arg) => handle((arg as { message: string }).message));
      Office.context.ui.messageParent(JSON.stringify({ type: 'ready' }));
    } else if (window.opener) {
      window.addEventListener('message', (e) => { if (e.source === window.opener && typeof e.data === 'string') handle(e.data); });
      window.opener.postMessage(JSON.stringify({ type: 'ready' }), window.location.origin);
    } else finish(null);
  });
}

function inOfficeDialog(): boolean {
  try {
    return hasOffice() && typeof Office.context.ui.messageParent === 'function' && Office.context.requirements.isSetSupported('DialogApi', '1.2');
  } catch {
    return false;
  }
}

/** Child → parent request (export etc.). Returns false when no parent can handle it. */
export function sendToParent(req: DashboardRequest): boolean {
  if (inOfficeDialog()) { Office.context.ui.messageParent(JSON.stringify(req)); return true; }
  if (window.opener) { window.opener.postMessage(JSON.stringify(req), window.location.origin); return true; }
  return false;
}

/** Map config EVPPI groups (cell refs) to input column indices. */
export function groupsToParams(results: SimulationResults, groups: { name: string; inputs: string[] }[]): { name: string; params: number[] }[] {
  const norm = (s: string) => s.replace(/\$/g, '').replace(/'/g, '').trim().toLowerCase();
  /** "Sheet!B10" matches every component of that cell; "Sheet!B10[3]" matches component 3 only. */
  const matches = (ref: string, x: SimulationResults['inputs'][number]) => {
    const m = /^(.*)\[(\d+)\]$/.exec(norm(ref));
    if (m) return m[1] === x.cell.toLowerCase() && x.component === Number(m[2]);
    return norm(ref) === x.cell.toLowerCase() || norm(ref) === x.label.toLowerCase();
  };
  return groups
    .map((g) => ({
      name: g.name,
      params: results.inputs.map((x, j) => (g.inputs.some((r) => matches(r, x)) ? j : -1)).filter((j) => j >= 0),
    }))
    .filter((g) => g.params.length);
}
