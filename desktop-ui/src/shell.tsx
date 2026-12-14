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

type NativeInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

function nativeInvoke(): NativeInvoke | undefined {
  const desktop = window as Window & { __TAURI__?: { core?: { invoke: NativeInvoke } } };
  return desktop.__TAURI__?.core?.invoke;
}

async function runSmoke(invoke: NativeInvoke) {
  await new Promise<void>((resolve, reject) => {
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (!document.getElementById('show-library')?.hasAttribute('disabled')) {
        window.clearInterval(timer);
        resolve();
      } else if (Date.now() - started > 10000) {
        window.clearInterval(timer);
        reject(new Error('Show library did not initialize'));
      }
    }, 100);
  });
  document.getElementById('add')?.click();
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Cue name"]');
  if (!input || input.value !== 'New cue') throw new Error('The cue editor did not add a cue');
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const workspace = await invoke<string | null>('load_workspace');
    if (workspace && JSON.parse(workspace).draft?.cues?.[0]?.name === 'New cue') {
      const monitors = await invoke<string[]>('list_monitors');
      if (monitors.length) {
        await invoke('open_local_confidence', { output: 1, monitor: 0, fullscreen: false });
        await invoke('open_local_confidence', { output: 2, monitor: 0, fullscreen: false });
        await invoke('close_local_confidence', { output: 1 });
        await invoke('close_local_confidence', { output: 2 });
      }
      return;
    }
    await new Promise(resolve => window.setTimeout(resolve, 100));
  }
  throw new Error('The rundown was not autosaved through native SQLite');
}

async function mountShell() {
  const mount = document.getElementById('desktop-shell');
  if (!mount) throw new Error('Time Cube desktop layout is missing');
  flushSync(() => createRoot(mount).render(<OperatorHeader />));
  const scripts = mount.dataset.operatorScripts?.split(' ').filter(Boolean) ?? [];
  for (const script of scripts) await startScript(script);
}

async function boot() {
  const invoke = nativeInvoke();
  let smoke = false;
  try {
    await mountShell();
    smoke = Boolean(invoke && await invoke<boolean>('smoke_enabled'));
    if (invoke && smoke) {
      await runSmoke(invoke);
      await invoke('finish_smoke', { error: null });
    }
  } catch (error) {
    const status = document.getElementById('status');
    if (status) status.textContent = String(error);
    if (invoke && smoke) await invoke('finish_smoke', { error: String(error) });
  }
}

void boot();
