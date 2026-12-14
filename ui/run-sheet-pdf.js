'use strict';

(() => {
  const clock = /^([01]?\d|2[0-3]):([0-5]\d)$/;

  function clockMinutes(value) {
    const match = clock.exec(value);
    return match ? Number(match[1]) * 60 + Number(match[2]) : NaN;
  }

  function readTable(items, tolerance = 2.5, previousLayout) {
    const sorted = items.filter(item => item.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const item of sorted) {
      const last = lines.at(-1);
      if (!last || last.y - item.y > tolerance) lines.push({ y: item.y, items: [item] });
      else last.items.push(item);
    }
    for (const line of lines) line.items.sort((a, b) => a.x - b.x);
    const header = lines.findIndex(line =>
      line.items.some(item => /^DESCRIPTION$/i.test(item.text.trim())) &&
      line.items.some(item => /^DUR(?:ATION)?$/i.test(item.text.trim())));
    if (header < 0 && !previousLayout) return { cues: [], conflicts: 0 };
    let columns = previousLayout;
    if (header >= 0) {

    const headings = lines[header].items;
    const heading = pattern => headings.find(item => pattern.test(item.text.trim()));
    const description = heading(/^DESCRIPTION$/i);
    const section = heading(/^SECTION$/i);
    const duration = heading(/^DUR(?:ATION)?$/i);
    const nextColumn = heading(/^(WHO|RESPONSIBLE|AUDIO|VISUAL)$/i);
    const bodyItems = lines.slice(header + 1).flatMap(line => line.items);
    function columnLeft(minimum, headerX) {
      const starts = new Map();
      for (const { x, text } of bodyItems) {
        if (x >= minimum && x <= headerX + 3 && /[A-Za-z]/.test(text)) {
          const rounded = Math.round(x / 2) * 2;
          starts.set(rounded, (starts.get(rounded) ?? 0) + 1);
        }
      }
      const frequent = [...starts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
      return frequent && frequent[1] >= 2 ? frequent[0] : headerX;
    }
    const descriptionStart = section ? columnLeft(section.x + (section.width ?? 0) + 4, description.x) : duration.x + (duration.width ?? 25) + 5;
    const sectionStart = section ? columnLeft(duration.x + (duration.width ?? 10) + 2, section.x) : descriptionStart;
    const durationStart = duration.x;
    const descriptionEnd = nextColumn ? columnLeft(description.x + (description.width ?? 0) + 8, nextColumn.x) : Infinity;
    columns = { descriptionStart, sectionStart, durationStart, descriptionEnd, hasSection: Boolean(section) };
    }
    const { descriptionStart, sectionStart, durationStart, descriptionEnd, hasSection } = columns;
    const rows = lines.slice(header + 1).map(line => {
      const times = line.items.filter(item => item.x < durationStart - 4)
        .flatMap(item => item.text.match(/\b\d{1,2}:\d{2}\b/g) ?? []).map(clockMinutes).filter(Number.isFinite);
      const duration = line.items.filter(item => item.x >= durationStart - 10 && item.x < sectionStart - 3)
        .map(item => item.text.trim()).join(' ').trim();
      const number = /^\d+(?:\.\d+)?$/.test(duration) ? Number(duration) : undefined;
      const units = /^(?:(\d+(?:\.\d+)?)\s*h(?:r|rs|our|ours)?\s*)?(?:(\d+(?:\.\d+)?)\s*m(?:in|ins|inute|inutes)?)?$/i.exec(duration);
      const explicit = number ?? (units && (units[1] || units[2]) ? Number(units[1] ?? 0) * 60 + Number(units[2] ?? 0) : undefined);
      const section = (hasSection ? line.items : []).filter(item => item.x >= sectionStart - 3 && item.x < descriptionStart - 5)
        .map(item => item.text.trim()).join(' ');
      const description = line.items.filter(item => item.x >= descriptionStart - 5 && item.x < descriptionEnd - 6)
        .map(item => item.text.trim()).join(' ');
      return { y: line.y, times, duration: explicit, section, description };
    });
    const anchors = rows.flatMap((row, index) => row.times.length ? [index] : []);
    let conflicts = 0;
    const cues = anchors.map((index, offset) => {
      const row = rows[index];
      const previous = rows[anchors[offset - 1]];
      const next = rows[anchors[offset + 1]];
      const upper = previous ? (previous.y + row.y) / 2 : Infinity;
      const lower = next ? (next.y + row.y) / 2 : -Infinity;
      const isDescription = text => text && !text.startsWith('::') &&
        !/^(?:MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)\s+\d/i.test(text);
      const nearby = rows.filter(item => item.y <= upper && item.y > lower)
        .map(item => item.description).filter(isDescription);
      const prominent = nearby.find(text => /[A-Z]{3}/.test(text) && text === text.toUpperCase());
      const name = (isDescription(row.description) && row.description) || prominent || nearby[0] || row.section || 'Timed cue';
      const [start, finish] = row.times;
      const calculated = Number.isFinite(finish) ? (finish - start + 1440) % 1440 : undefined;
      const explicit = row.duration <= 1440 ? row.duration : undefined;
      if (explicit !== undefined && calculated !== undefined && explicit !== calculated) conflicts++;
      return { name: name.slice(0, 300), minutes: explicit ?? calculated ?? 0 };
    });
    return { cues, conflicts, columns };
  }

  if (typeof module !== 'undefined') module.exports = { readTable };
  if (typeof window === 'undefined') return;

  async function readPdf(data) {
    const assets = new URL('vendor/pdf/', location.href);
    const pdfjs = await import(new URL('pdf.mjs', assets).href);
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', assets).href;
    const task = pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > 50) throw new Error('PDF import supports up to 50 pages');
      let conflicts = 0;
      let columns;
      const cues = [];
      for (let number = 1; number <= pdf.numPages; number++) {
        const page = await pdf.getPage(number);
        const { items } = await page.getTextContent();
        const table = readTable(items.filter(item => 'str' in item).map(item => ({
          text: item.str, x: item.transform[4], y: item.transform[5], width: item.width,
        })), 2.5, columns);
        columns = table.columns ?? columns;
        cues.push(...table.cues);
        conflicts += table.conflicts;
      }
      return { cues, description: conflicts ?
        `PDF run sheet · ${conflicts} duration conflicts · DUR column used` : 'PDF run sheet table' };
    } finally {
      await task.destroy();
    }
  }
  window.timeCubeRunSheet = { readPdf };
})();
