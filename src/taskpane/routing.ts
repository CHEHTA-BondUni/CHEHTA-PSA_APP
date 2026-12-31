/** Map ribbon command views to task pane tabs. */
export type PaneTab = 'settings' | 'inputs' | 'preflight' | 'run' | 'learn';

export const VIEW_TO_TAB: Record<string, PaneTab> = {
  distribution: 'inputs', output: 'inputs', simtable: 'inputs', scenarios: 'inputs', correlation: 'inputs',
  settings: 'settings', preflight: 'preflight', simulate: 'run', examples: 'learn', about: 'learn',
};

export function initialView(search = globalThis.location?.search ?? '', stored = globalThis.localStorage?.getItem('chehta-psa:pendingView')): string {
  return new URLSearchParams(search).get('view') ?? stored ?? 'settings';
}

export const tabForView = (view: string): PaneTab => VIEW_TO_TAB[view] ?? 'settings';
