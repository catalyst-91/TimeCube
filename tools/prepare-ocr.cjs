'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const target = path.join(root, 'ui', 'vendor', 'ocr');
const modules = path.resolve(process.argv[2] || path.join(root, 'node_modules'));
const entries = [
  ['tesseract.js/dist/tesseract.min.js', 'tesseract.min.js'],
  ['tesseract.js/dist/worker.min.js', 'worker.min.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'eng.traineddata.gz'],
];

for (const file of fs.readdirSync(path.join(modules, 'tesseract.js-core'))) {
  if (/^tesseract-core.*\.wasm(?:\.js)?$/.test(file)) {
    entries.push([`tesseract.js-core/${file}`, `core/${file}`]);
  }
}
if (!entries.some(([, file]) => file === 'core/tesseract-core-lstm.wasm.js')) {
  throw new Error('The Tesseract LSTM browser core is missing');
}

for (const [source, destination] of entries) {
  const data = fs.readFileSync(path.join(modules, source));
  const file = path.join(target, destination);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

for (const [pkg, name] of [
  ['tesseract.js', 'tesseract'],
  ['tesseract.js-core', 'tesseract-core'],
  ['@tesseract.js-data/eng', 'english-data'],
]) {
  const directory = path.join(modules, pkg);
  const license = fs.readdirSync(directory).find(file => /^licen[cs]e(?:\.|$)/i.test(file));
  if (license) fs.copyFileSync(path.join(directory, license), path.join(target, `${name}-LICENSE.txt`));
}

const pdfSource = path.join(modules, 'pdfjs-dist');
const pdfTarget = path.join(root, 'ui', 'vendor', 'pdf');
fs.mkdirSync(pdfTarget, { recursive: true });
for (const file of ['pdf.mjs', 'pdf.worker.mjs']) {
  fs.copyFileSync(path.join(pdfSource, 'legacy', 'build', file), path.join(pdfTarget, file));
}
fs.copyFileSync(path.join(pdfSource, 'LICENSE'), path.join(pdfTarget, 'LICENSE'));
