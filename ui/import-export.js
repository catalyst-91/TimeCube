'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const file = byId('import-csv');
  const status = byId('status');
  const native = window.__TAURI__?.core;
  const preview = byId('import-preview');
  const exportXlsx = byId('export-xlsx');
  if (native) {
    file.accept += ',.xlsx,.pdf,.jpg,.jpeg,.png';
    byId('import-label').textContent = 'Import rundown';
    exportXlsx.hidden = false;
  }
  const rows = byId('import-rows');
  let candidate;
  let generation = 0;
  file.addEventListener('change', async () => {
    const request = ++generation;
    candidate = undefined;
    preview.hidden = true;
    const selected = file.files[0];
    file.value = '';
    if (!selected) return;
    try {
      const kind = selected.name.toLowerCase().split('.').pop();
      let parsed;
      let description = '';
      if (native && ['jpg', 'jpeg', 'png'].includes(kind)) {
        if (selected.size > 8 * 1024 * 1024) throw new Error('Photo exceeds the 8 MiB import limit');
        status.textContent = 'Reading photo offline…';
        const result = await window.timeCubePhoto.readPhoto(selected);
        parsed = result.cues;
        description = result.description;
        if (request === generation) status.textContent = 'Review the recognized cues';
      } else if (native && ['xlsx', 'pdf'].includes(kind)) {
        if (selected.size > 8 * 1024 * 1024) throw new Error('File exceeds the 8 MiB import limit');
        const bytes = Array.from(new Uint8Array(await selected.arrayBuffer()));
        const result = await native.invoke('import_document', { kind, bytes });
        parsed = result.cues;
        description = result.description;
      } else {
        if (selected.size > 4 * 1024 * 1024) throw new Error('CSV exceeds the 4 MiB import limit');
        parsed = window.timeCubeCsv.parseRundown(await selected.text());
      }
      if (request !== generation) return;
      candidate = parsed;
      rows.replaceChildren(...candidate.slice(0, 20).map(cue => {
        const li = document.createElement('li');
        li.textContent = `${cue.name} · ${cue.minutes} min`;
        return li;
      }));
      const count = candidate.length > 20 ? `Showing 20 of ${candidate.length} cues` :
        `${candidate.length} cues`;
      byId('import-count').textContent = description ? `${count} · ${description}` : count;
      preview.hidden = false;
    } catch (error) {
      if (request === generation) status.textContent = error.message ?? String(error);
    }
  });
  byId('apply-import').addEventListener('click', () => {
    if (!candidate) return;
    try {
      window.timeCubeRundown.load(candidate);
      window.dispatchEvent(new Event('timecube:rundown-change'));
      status.textContent = `${candidate.length} cues imported · Ready`;
      candidate = undefined;
      preview.hidden = true;
    } catch (error) {
      status.textContent = error.message ?? String(error);
    }
  });
  byId('cancel-import').addEventListener('click', () => {
    candidate = undefined;
    preview.hidden = true;
  });
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function records() {
    const actuals = window.timeCubeRundown.actuals();
    if (!actuals.length) status.textContent = 'Finish a cue to record actual timing before exporting.';
    return actuals;
  }

  byId('actuals-export').addEventListener('click', () => {
    const actuals = records();
    if (!actuals.length) return;
    const csv = window.timeCubeCsv.exportActuals(actuals);
    download(new Blob([csv], { type: 'text/csv;charset=utf-8' }), 'timecube-actuals.csv');
  });

  byId('export-audit').addEventListener('click', () => {
    const events = window.timeCubeRundown.audit();
    if (!events.length) {
      status.textContent = 'Start a cue before exporting the audit log.';
      return;
    }
    const payload = events.map(entry => ({ ...entry, at: new Date(entry.at).toISOString() }));
    download(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), 'timecube-audit.json');
  });

  byId('print-report').addEventListener('click', () => {
    const actuals = records();
    if (!actuals.length) return;
    const show = byId('show-name').value.trim() || 'Untitled show';
    byId('report-title').textContent = `${show} · Timing report`;
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' }).format(new Date());
    byId('report-summary').textContent = `${date} · ${actuals.length} completed cues`;
    byId('report-rows').replaceChildren(...actuals.map(actual => {
      const row = document.createElement('tr');
      const variance = actual.actual - actual.planned;
      for (const value of [actual.name, actual.planned, actual.actual, variance]) {
        const cell = document.createElement('td');
        cell.textContent = typeof value === 'number' ? `${(value / 1000).toFixed(1)} s` : value;
        row.append(cell);
      }
      if (variance > 0) row.lastElementChild.classList.add('report-overrun');
      return row;
    }));
    window.print();
  });

  exportXlsx.addEventListener('click', async () => {
    const actuals = records();
    if (!actuals.length) return;
    exportXlsx.disabled = true;
    try {
      const bytes = await native.invoke('export_xlsx', { actuals });
      const workbook = new Blob([new Uint8Array(bytes)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      download(workbook, 'timecube-actuals.xlsx');
    } catch (error) {
      status.textContent = `Could not export the workbook. ${error}`;
    } finally {
      exportXlsx.disabled = false;
    }
  });
})();
