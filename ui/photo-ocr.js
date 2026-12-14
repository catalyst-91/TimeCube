'use strict';

(() => {
  function recognizeCueLines(text) {
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const cues = [];
    let skipped = 0;
    for (const line of lines) {
      const match = /^(.+?)(?:\s*\|\s*|\s+[–—-]\s+|\s+)(\d+(?:\.\d+)?)\s*(?:min(?:ute)?s?)\.?$/i.exec(line);
      const name = match?.[1]?.trim();
      const minutes = Number(match?.[2]);
      if (!name || name.length > 300 || !Number.isFinite(minutes) || minutes > 1440) {
        skipped++;
      } else {
        cues.push({ name, minutes });
      }
    }
    return { cues, skipped };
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
      for (const file of files) {
        const { data } = await worker.recognize(file);
        const recognized = recognizeCueLines(data.text);
        cues.push(...recognized.cues);
        if (cues.length > 10000) throw new Error('OCR found more than 10,000 cues');
        skipped += recognized.skipped;
        if (Number.isFinite(data.confidence)) confidences.push(data.confidence);
      }
      if (!cues.length) throw new Error('No cue lines with a duration in minutes were recognized');
      const average = confidences.reduce((sum, value) => sum + value, 0) / confidences.length;
      const confidence = Number.isFinite(average) ? ` · Mean OCR confidence ${Math.round(average)}%` : '';
      return { cues, description: `OCR · ${files.length} image(s)${confidence} · ${skipped} nonmatching lines skipped` };
    } finally {
      await worker.terminate();
    }
  }
  window.timeCubePhoto = { readPhoto: file => readPhotos([file]), readPhotos };
})();
