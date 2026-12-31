/** Opens the Results Dashboard with the latest run and serves its export requests (task pane or ribbon). */
import { cacheGet, cachePut } from '../engine/sessionCache';
import { exportRawDataToSheet, exportReportToSheet } from '../exports/excelExporter';
import { buildPayload, reportContext, type RunRecord } from '../taskpane/payload';
import { openDashboard, type DashboardPayload, type DashboardRequest } from './dialogBridge';
import { isInExcel } from './host';

let current: RunRecord | null = null;

export async function setCurrentRun(rec: RunRecord): Promise<void> {
  current = rec;
  await cachePut(rec);
}

export async function getCurrentRun(): Promise<RunRecord | null> {
  if (current) return current;
  current = await cacheGet<RunRecord>();
  return current;
}

export async function handleDashboardRequest(req: DashboardRequest): Promise<string> {
  const rec = await getCurrentRun();
  if (!rec) return 'No simulation available; run one from the task pane first.';
  if (!isInExcel()) return 'Export to Sheet requires Excel.';
  if (req.type === 'exportRaw') return `Exported to worksheet ${await exportRawDataToSheet(reportContext(rec, { scenario: req.scenario, wtp: rec.config.wtpThreshold }))}.`;
  if (req.type === 'export') return `Exported to worksheet ${await exportReportToSheet(req.kind, reportContext(rec, req), req.plot)}.`;
  return '';
}

export function openLatestDashboard(view?: string): void {
  if (view) globalThis.localStorage?.setItem('chehta-psa:pendingView', view);
  let payload: DashboardPayload | null = null;
  // Prefetch so the synchronous ready-handler can answer immediately.
  void getCurrentRun().then((rec) => { payload = rec ? buildPayload(rec) : null; });
  openDashboard(
    () => payload ?? (current ? buildPayload(current) : null),
    (req, reply) => { handleDashboardRequest(req).then(reply).catch((e) => reply(`Export failed: ${(e as Error).message}`)); },
  );
}
