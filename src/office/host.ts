/** Runtime host helpers: keep Office specifics out of UI and business logic. */
export function isInExcel(): boolean {
  return typeof Office !== 'undefined' && !!Office.context?.host && Office.context.host === Office.HostType.Excel;
}

/** Resolve once Office is ready, or immediately when previewed in a plain browser. */
export function officeReady(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof Office === 'undefined' || !Office.onReady) return resolve();
    const timer = setTimeout(resolve, 1500); // standalone browser preview fallback
    Office.onReady(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Highest ExcelApi minor version (1.14–1.21) supported by this host. */
export function detectExcelApiLevel(): number {
  if (!isInExcel()) return 0;
  let level = 0;
  for (let v = 14; v <= 21; v++) {
    if (Office.context.requirements.isSetSupported('ExcelApi', `1.${v}`)) level = v;
  }
  return level;
}

export function openResultsDialog(): void {
  openDialog('results.html');
}

/** Open any add-in page via the Office Dialog API (new tab when previewed in a browser). */
export function openDialog(page: string, size = { height: 85, width: 80 }): void {
  const url = new URL(page, window.location.href).toString();
  if (typeof Office === 'undefined' || !Office.context?.ui) {
    window.open(url, '_blank');
    return;
  }
  Office.context.ui.displayDialogAsync(url, { ...size, displayInIframe: true }, (res) => {
    if (res.status === Office.AsyncResultStatus.Failed) console.warn('Dialog failed:', res.error.message);
  });
}
