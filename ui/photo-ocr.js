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

  async function readPhoto(file) {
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
      const { data } = await worker.recognize(file);
      const { cues, skipped } = recognizeCueLines(data.text);
      if (!cues.length) throw new Error('No cue lines with a duration in minutes were recognized');
      const confidence = Number.isFinite(data.confidence) ? ` · OCR confidence ${Math.round(data.confidence)}%` : '';
      return {
        cues,
        description: `Photo OCR${confidence} · ${skipped} nonmatching lines skipped`,
      };
    } finally {
      await worker.terminate();
    }
  }
  window.timeCubePhoto = { readPhoto };
})();
