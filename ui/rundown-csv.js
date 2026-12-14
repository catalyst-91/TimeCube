'use strict';

(() => {
  function parseRows(text) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    let closed = false;
    const input = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (let index = 0; index < input.length; index++) {
      const value = input[index];
      if (quoted) {
        if (value !== '"') {
          field += value;
        } else if (input[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
          closed = true;
        }
      } else if (value === ',' || value === '\n') {
        row.push(field);
        field = '';
        closed = false;
        if (value === '\n') {
          rows.push(row);
          row = [];
        }
      } else if (closed) {
        throw new Error('Unexpected text after a quoted cell');
      } else if (value === '"') {
        if (field) throw new Error('Unexpected quote in a cell');
        quoted = true;
      } else {
        field += value;
      }
    }
    if (quoted) throw new Error('Unclosed quoted cell');
    row.push(field);
    rows.push(row);
    return rows.filter(cells => cells.some(cell => cell.trim()));
  }

  function parseRundown(text) {
    const [header, ...rows] = parseRows(text);
    const fields = header?.map(label => label.trim().toLowerCase()) ?? [];
    const name = fields.indexOf('cue');
    const duration = fields.indexOf('duration_minutes');
    if (name < 0 || duration < 0) throw new Error('CSV needs cue and duration_minutes columns');
    if (!rows.length || rows.length > 10000) throw new Error('CSV needs 1 to 10,000 cues');
    return rows.map((row, index) => {
      const label = row[name]?.trim();
      const cell = row[duration]?.trim();
      const minutes = Number(cell);
      if (row.length !== fields.length || !label || !cell ||
          !/^\d+(?:\.\d+)?$/.test(cell) || !Number.isFinite(minutes) || minutes > 1440) {
        throw new Error(`Invalid cue or duration in data row ${index + 1}`);
      }
      return { name: label, minutes };
    });
  }

  function exportActuals(actuals) {
    function csvText(text) {
      const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" + text : text;
      return '"' + safe.replaceAll('"', '""') + '"';
    }
    return [
      'cue,planned_seconds,actual_seconds,variance_seconds',
      ...actuals.map(({ name, planned, actual }) =>
        [csvText(name), (planned / 1000).toFixed(3), (actual / 1000).toFixed(3),
          ((actual - planned) / 1000).toFixed(3)].join(',')),
    ].join('\r\n') + '\r\n';
  }

  if (typeof module !== 'undefined') module.exports = { parseRundown, exportActuals };
  if (typeof window !== 'undefined') window.timeCubeCsv = { parseRundown, exportActuals };
})();
