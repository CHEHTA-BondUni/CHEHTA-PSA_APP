/**
 * Ribbon command handlers, decoupled from manifest format (XML now, unified JSON later).
 * Each command id maps to an action; manifest FunctionName values must match these keys.
 */
import { openDialog } from '../office/host';
import { openLatestDashboard } from '../office/dashboardHost';

export type CommandAction = { kind: 'taskpane'; view: string } | { kind: 'dialog'; view: string; page?: string };

export const COMMANDS: Record<string, CommandAction> = {
  defineDistribution: { kind: 'taskpane', view: 'distribution' },
  defineOutput: { kind: 'taskpane', view: 'output' },
  defineCorrelation: { kind: 'dialog', view: 'correlation', page: 'correlation.html' },
  defineSimtable: { kind: 'taskpane', view: 'simtable' },
  defineScenarios: { kind: 'taskpane', view: 'scenarios' },
  openSettings: { kind: 'taskpane', view: 'settings' },
  runPreflight: { kind: 'taskpane', view: 'preflight' },
  runSimulate: { kind: 'taskpane', view: 'simulate' },
  openResults: { kind: 'dialog', view: 'overview' },
  openCEPlane: { kind: 'dialog', view: 'ceplane' },
  openCEAC: { kind: 'dialog', view: 'ceac' },
  openEVPI: { kind: 'dialog', view: 'evpi' },
  openTornado: { kind: 'dialog', view: 'tornado' },
  exportToSheet: { kind: 'dialog', view: 'export' },
  exportRBundle: { kind: 'dialog', view: 'rvalidation' },
  openBriggs: { kind: 'taskpane', view: 'examples' },
  openAbout: { kind: 'taskpane', view: 'about' },
};

/** Stores the requested view so the task pane / dialog can route on open. */
export const PENDING_VIEW_KEY = 'chehta-psa:pendingView';

export async function runCommand(id: string): Promise<void> {
  const action = COMMANDS[id];
  if (!action) throw new Error(`Unknown command: ${id}`);
  globalThis.localStorage?.setItem(PENDING_VIEW_KEY, action.view);
  if (action.kind === 'dialog') {
    if (action.page) openDialog(action.page);
    else openLatestDashboard(action.view);
    return;
  }
  // Office.addin.showAsTaskpane requires SharedRuntime; feature-detect, else rely on ShowTaskpane actions.
  const addin = (Office as unknown as { addin?: { showAsTaskpane?: () => Promise<void> } }).addin;
  if (addin?.showAsTaskpane && Office.context.requirements.isSetSupported('SharedRuntime', '1.1')) {
    await addin.showAsTaskpane();
  }
}
