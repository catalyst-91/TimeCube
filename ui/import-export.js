'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const file = byId('import-csv');
  const status = byId('status');
  const preview = byId('import-preview');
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
      if (selected.size > 4 * 1024 * 1024) throw new Error('CSV exceeds the 4 MiB import limit');
      const parsed = window.timeCubeCsv.parseRundown(await selected.text());
      if (request !== generation) return;
      candidate = parsed;
      rows.replaceChildren(...candidate.slice(0, 20).map(cue => {
        const li = document.createElement('li');
        li.textContent = `${cue.name} · ${cue.minutes} min`;
        return li;
      }));
      byId('import-count').textContent = candidate.length > 20 ?
        `Showing 20 of ${candidate.length} cues` : `${candidate.length} cues`;
      preview.hidden = false;
    } catch (error) {
      if (request === generation) status.textContent = error.message;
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
      status.textContent = error.message;
    }
  });
  byId('cancel-import').addEventListener('click', () => {
    candidate = undefined;
    preview.hidden = true;
  });
  byId('actuals-export').addEventListener('click', () => {
    const actuals = window.timeCubeRundown.actuals();
    if (!actuals.length) {
      status.textContent = 'Finish a cue to record actual timing before exporting.';
      return;
    }
    const csv = window.timeCubeCsv.exportActuals(actuals);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'timecube-actuals.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
})();
