'use strict';

(() => {
  const TIME_RANGE = '(\\d{1,2}:\\d{2})\\s*[-–—]\\s*(\\d{1,2}:\\d{2})';
  const beginning = new RegExp(`^${TIME_RANGE}\\s+(.+)$`);
  const end = new RegExp(`^(.+?)\\s+${TIME_RANGE}$`);

  function minuteOfDay(value) {
    const [hours, minutes] = value.split(':').map(Number);
    return hours <= 23 && minutes < 60 ? hours * 60 + minutes : NaN;
  }

  function parseRange(line) {
    const first = beginning.exec(line);
    const last = first ? null : end.exec(line);
    if (!first && !last) return null;
    const [, from, to, label] = first || [null, last[2], last[3], last[1]];
    const start = minuteOfDay(from);
    const finish = minuteOfDay(to);
    const minutes = (finish - start + 1440) % 1440;
    return { name: label.trim(), minutes: minutes > 0 && minutes <= 720 ? minutes : NaN };
  }

  function recognizeCueLines(text) {
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const cues = [];
    let skipped = 0;
    let inferred = 0;
    for (const line of lines) {
      const match = /^(.+?)(?:\s*\|\s*|\s+[–—-]\s+|\s+)(\d+(?:\.\d+)?)\s*(?:min(?:ute)?s?)\.?$/i.exec(line);
      const extracted = match ? { name: match[1].trim(), minutes: Number(match[2]) } : parseRange(line);
      if (!extracted?.name || extracted.name.length > 300 ||
          !Number.isFinite(extracted.minutes) || extracted.minutes > 1440) {
        skipped++;
      } else {
        if (!match) inferred++;
        cues.push(extracted);
      }
    }
    return { cues, skipped, inferred };
  }

  if (typeof module !== 'undefined') module.exports = { recognizeCueLines };
  if (typeof window === 'undefined') return;

  let library;
  function loadLibrary() {
    if (!library) {
      library = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'vendor/ocr/tesseract.min.js';
        script.onload = () => {
          if (window.Tesseract) resolve(window.Tesseract);
          else reject(new Error('OCR could not initialize'));
        };
        script.onerror = () => reject(new Error('This build does not include the offline OCR assets'));
        document.head.append(script);
      }).catch(error => {
        library = undefined;
        throw error;
      });
    }
    return library;
  }

  async function readPhotos(files) {
    const tesseract = await loadLibrary();
    const assets = new URL('vendor/ocr/', location.href);
    const worker = await tesseract.createWorker('eng', 1, {
      workerPath: new URL('worker.min.js', assets).href,
      corePath: new URL('core/', assets).href,
      langPath: assets.href,
      workerBlobURL: false,
      cacheMethod: 'none',
    });
    try {
      const cues = [];
      const confidences = [];
      let skipped = 0;
      let inferred = 0;
      for (const file of files) {
        const { data } = await worker.recognize(file);
        const recognized = recognizeCueLines(data.text);
        cues.push(...recognized.cues);
        if (cues.length > 10000) throw new Error('OCR found more than 10,000 cues');
        skipped += recognized.skipped;
        inferred += recognized.inferred;
        if (Number.isFinite(data.confidence)) confidences.push(data.confidence);
      }
      if (!cues.length) throw new Error('No cues with explicit durations or time ranges were recognized');
      const average = confidences.reduce((sum, value) => sum + value, 0) / confidences.length;
      const confidence = Number.isFinite(average) ? ` · Mean OCR confidence ${Math.round(average)}%` : '';
      return { cues, description: `OCR · ${files.length} image(s)${confidence} · ${inferred} durations inferred from time ranges · ${skipped} lines skipped` };
    } finally {
      await worker.terminate();
    }
  }
  window.timeCubePhoto = { readPhoto: file => readPhotos([file]), readPhotos, recognizeCueLines };
})();
