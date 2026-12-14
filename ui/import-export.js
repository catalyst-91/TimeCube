'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const file = byId('import-csv');
  const status = byId('status');
  const importStatus = byId('import-status');
  function reportImport(message) {
    importStatus.hidden = !message;
    importStatus.textContent = message;
  }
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
  let sourceDescription = '';
  let page = 0;
  const pageSize = 20;
  let generation = 0;
  function showPage() {
    const start = page * pageSize;
    const end = Math.min(start + pageSize, candidate.length);
    rows.start = start + 1;
    rows.replaceChildren(...candidate.slice(start, end).map((cue, index) => {
      const li = document.createElement('li');
      const label = document.createElement('input');
      label.value = cue.name;
      label.setAttribute('aria-label', `Imported cue ${start + index + 1}`);
      label.oninput = () => { cue.name = label.value; };
      const minutes = document.createElement('input');
      minutes.type = 'number';
      minutes.min = '0';
      minutes.max = '1440';
      minutes.step = 'any';
      minutes.value = cue.minutes;
      minutes.setAttribute('aria-label', `Duration in minutes for imported cue ${start + index + 1}`);
      minutes.oninput = () => { cue.minutes = minutes.valueAsNumber; };
      li.append(label, minutes);
      return li;
    }));
    byId('import-count').textContent = `Cues ${start + 1}–${end} of ${candidate.length}${sourceDescription ? ` · ${sourceDescription}` : ''}`;
    byId('import-back').disabled = page === 0;
    byId('import-forward').disabled = end >= candidate.length;
  }
  byId('import-back').onclick = () => { page--; showPage(); };
  byId('import-forward').onclick = () => { page++; showPage(); };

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
      reportImport(`Reading ${selected.name}…`);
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
        const data = new Uint8Array(await selected.arrayBuffer());
        let table;
        if (kind === 'pdf') {
          try {
            table = await window.timeCubeRunSheet.readPdf(data.slice());
          } catch (error) {
            console.warn('PDF table extraction unavailable', error);
          }
        }
        if (request !== generation) return;
        const result = table?.cues.length ? table :
          await native.invoke('import_document', { kind, bytes: Array.from(data) });
        parsed = result.cues;
        description = result.description;
        if (result.source_text) {
          const recognized = window.timeCubePhoto.recognizeCueLines(result.source_text);
          if (recognized.cues.length > parsed.length) {
            parsed = recognized.cues;
            description = `PDF text · ${recognized.inferred} durations inferred from time ranges · ${recognized.skipped} lines skipped`;
          }
        }
        if (!parsed.length && result.scans?.length) {
          if (request !== generation) return;
          status.textContent = 'Reading scanned PDF pages offline…';
          const photos = result.scans.map(bytes => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }));
          const extracted = await window.timeCubePhoto.readPhotos(photos);
          parsed = extracted.cues;
          description += ' · ' + extracted.description;
          if (request === generation) status.textContent = 'Review the recognized cues';
        }
      } else {
        if (selected.size > 4 * 1024 * 1024) throw new Error('CSV exceeds the 4 MiB import limit');
        parsed = window.timeCubeCsv.parseRundown(await selected.text());
      }
      if (!parsed.length || parsed.length > 10000) {
        throw new Error('No usable rundown found. Import up to 10,000 cues with durations or time ranges.');
      }
      if (request !== generation) return;
      candidate = parsed;
      sourceDescription = description;
      page = 0;
      showPage();
      reportImport('');
      preview.hidden = false;
      preview.scrollIntoView({ block: 'nearest' });
    } catch (error) {
      if (request === generation) reportImport(error.message ?? String(error));
    }
  });
  byId('apply-import').addEventListener('click', () => {
    if (!candidate) return;
    try {
      if (candidate.some(cue => !cue.name.trim() || !Number.isFinite(cue.minutes) ||
        cue.minutes < 0 || cue.minutes > 1440)) {
        throw new Error('Check each imported cue name and duration before applying.');
      }
      window.timeCubeRundown.load(candidate);
      window.dispatchEvent(new Event('timecube:rundown-change'));
      reportImport(`${candidate.length} cues imported · Ready`);
      candidate = undefined;
      preview.hidden = true;
    } catch (error) {
      reportImport(error.message ?? String(error));
    }
  });
  byId('cancel-import').addEventListener('click', () => {
    candidate = undefined;
    preview.hidden = true;
    reportImport('');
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
