import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

function OperatorHeader() {
  return (
    <header>
      <strong>◈ TIME CUBE</strong>
      <span>Operator workspace</span>
      <button id="save" type="button">Export rundown</button>
      <label className="button">
        Open rundown
        <input id="open" type="file" accept=".json" hidden />
      </label>
      <label className="button">
        <span id="import-label">Import rundown</span>
        <input id="import-csv" type="file" accept=".csv,text/csv" hidden />
      </label>
      <button id="actuals-export" type="button">Export actuals CSV</button>
      <button id="rehearsal" type="button">Enter rehearsal</button>
      <button id="export-audit" type="button">Export audit log</button>
      <button id="print-report" type="button">Print timing report</button>
      <button id="export-xlsx" type="button" hidden>Export actuals XLSX</button>
    </header>
  );
}

function startScript(path: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = path;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Could not load ${path}`));
    document.body.append(script);
  });
}

async function mountShell() {
  const mount = document.getElementById('desktop-shell');
  if (!mount) throw new Error('Time Cube desktop layout is missing');
  flushSync(() => createRoot(mount).render(<OperatorHeader />));
  const scripts = mount.dataset.operatorScripts?.split(' ').filter(Boolean) ?? [];
  for (const script of scripts) await startScript(script);
}

void mountShell().catch(error => {
  const status = document.getElementById('status');
  if (status) status.textContent = String(error);
});
