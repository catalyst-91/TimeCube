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

  function durationMinutes(value, unit) {
    if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value) / (unit === 'seconds' ? 60 : 1);
    const explicit = /^(\d+(?:\.\d+)?)\s*(min(?:utes?)?|s(?:ec(?:onds?)?)?)$/i.exec(value);
    if (explicit) return Number(explicit[1]) / (/^s/i.test(explicit[2]) ? 60 : 1);
    const clock = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(value);
    if (!clock) return NaN;
    const [, first, second, third] = clock;
    return third === undefined ? Number(first) + Number(second) / 60 :
      Number(first) * 60 + Number(second) + Number(third) / 60;
  }

  function parseRundown(text) {
    const rows = parseRows(text);
    const normalize = field => field.trim().toLowerCase().replace(/[\W_]+/g, ' ').trim();
    const nameFields = ['cue', 'cue name', 'description', 'item', 'segment', 'activity'];
    const minutesFields = ['duration minutes', 'duration min', 'duration', 'dur', 'minutes'];
    const secondFields = ['duration seconds', 'duration sec', 'seconds'];
    const headerIndex = rows.findIndex(row => {
      const fields = row.map(normalize);
      return fields.some(field => nameFields.includes(field)) &&
        fields.some(field => minutesFields.includes(field) || secondFields.includes(field));
    });
    if (headerIndex < 0) throw new Error('CSV needs a Cue or Description column and a Duration column');
    const fields = rows[headerIndex].map(normalize);
    const name = nameFields.map(field => fields.indexOf(field)).find(index => index >= 0);
    const duration = fields.findIndex(field => minutesFields.includes(field) || secondFields.includes(field));
    const unit = secondFields.includes(fields[duration]) ? 'seconds' : 'minutes';
    const data = rows.slice(headerIndex + 1);
    if (!data.length || data.length > 10000) throw new Error('CSV needs 1 to 10,000 cues');
    return data.map((row, index) => {
      const label = row[name]?.trim();
      const minutes = durationMinutes(row[duration]?.trim() ?? '', unit);
      if (!label || !Number.isFinite(minutes) || minutes > 1440) {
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
