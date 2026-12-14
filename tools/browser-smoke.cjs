'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { resolve, relative, sep } = require('node:path');
const { chromium } = require('../.build-browser/node_modules/playwright');
const { createTimeCubeServer } = require('../lan-server.cjs');

function sampleRunSheet() {
  const cells = [
    [20, 140, 'Start'], [65, 140, 'End'], [105, 140, 'Duration'], [180, 140, 'Description'],
    [20, 110, '12:00'], [65, 110, '12:05'], [105, 110, '5 mins'], [180, 110, 'Doors open'],
  ];
  const stream = cells.map(([x, y, text]) => `BT /F1 10 Tf ${x} ${y} Td (${text}) Tj ET`).join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 180] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return [...Buffer.from(pdf)];
}

async function verify() {
  const { server, key } = createTimeCubeServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const root = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
    const operator = await browser.newPage();
    await operator.context().route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== root) return route.abort();
      if (/^\/vendor\/pdf\/pdf(?:\.worker)?\.mjs$/.test(url.pathname)) {
        return route.fulfill({
          path: resolve(__dirname, '../ui', url.pathname.slice(1)), contentType: 'text/javascript',
        });
      }
      if (url.pathname.startsWith('/vendor/ocr/')) {
        const assets = resolve(__dirname, '../ui/vendor/ocr');
        const path = resolve(assets, url.pathname.slice('/vendor/ocr/'.length));
        if (relative(assets, path).split(sep).includes('..')) return route.abort();
        return route.fulfill({
          path,
          contentType: path.endsWith('.wasm') ? 'application/wasm' :
            path.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
          headers: { 'Cache-Control': 'no-store' },
        });
      }
      if (url.pathname === '/desktop-shell.js') {
        return route.fulfill({
          path: resolve(__dirname, '../dist/desktop-shell.js'), contentType: 'text/javascript',
        });
      }
      if (url.pathname === '/') {
        return route.fulfill({
          path: resolve(__dirname, '../dist/index.html'),
          contentType: 'text/html',
          headers: {
            'content-security-policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'",
          },
        });
      }
      return route.continue();
    });
    const viewer = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    operator.on('pageerror', error => errors.push(error.message));
    viewer.on('pageerror', error => errors.push(error.message));
    await Promise.all([
      operator.goto(`${root}/#operator=${key}`),
      viewer.goto(`${root}/display#output=1`),
    ]);
    await operator.locator('#desktop-shell > header').waitFor();
    await operator.getByText('Show library ready').waitFor();
    await operator.getByRole('button', { name: 'Add cue' }).click();
    await operator.getByRole('textbox', { name: 'Cue name' }).fill('Welcome');
    await operator.getByRole('textbox', { name: 'Cue name' }).press('Tab');
    await viewer.getByRole('heading', { name: 'Welcome' }).waitFor();
    const outputOne = operator.getByRole('group', { name: 'Output 1', exact: true });
    await outputOne.getByRole('combobox', { name: 'Audience' }).selectOption('stage');
    await operator.locator('#message-audience').selectOption('stage');
    await operator.getByRole('button', { name: 'Stand by' }).click();
    await viewer.getByText('Stand by', { exact: true }).waitFor();
    await outputOne.getByRole('combobox', { name: 'Audience' }).selectOption('presenter');
    await viewer.getByText('Stand by', { exact: true }).waitFor({ state: 'hidden' });
    await operator.getByRole('button', { name: 'Add output' }).click();
    const outputTwo = operator.getByRole('group', { name: 'Output 2', exact: true });
    await outputTwo.getByRole('combobox', { name: 'Layout' }).selectOption('analog');
    const secondViewer = await browser.newPage();
    await secondViewer.goto((await outputTwo.getByRole('link', { name: 'Viewer link' }).getAttribute('href')));
    await secondViewer.locator('#analog-clock').waitFor();
    await viewer.setViewportSize({ width: 1280, height: 720 });
    await outputOne.getByRole('combobox', { name: 'Layout' }).selectOption('split-analog');
    await viewer.locator('body[data-layout="split-analog"]').waitFor();
    const countdownPane = await viewer.locator('.countdown-panel').boundingBox();
    const clockPane = await viewer.locator('.time-panel').boundingBox();
    assert.ok(countdownPane && clockPane && Math.abs(countdownPane.width - clockPane.width) <= 1);
    assert.ok(clockPane.x > countdownPane.x);
    assert.ok(await viewer.locator('#clock').isVisible());
    assert.ok(await viewer.locator('#analog-clock').isVisible());
    assert.equal(await secondViewer.locator('body').getAttribute('data-layout'), 'analog');
    assert.equal(await viewer.getByRole('button').count(), 0);
    assert.equal(await viewer.getByRole('combobox').count(), 0);
    const longCue = 'Production presentation and stage handover with a deliberately long confidence-display cue';
    await operator.getByRole('textbox', { name: 'Cue name' }).fill(longCue);
    await operator.getByRole('textbox', { name: 'Cue name' }).press('Tab');
    const heading = viewer.getByRole('heading', { name: longCue, exact: true });
    await heading.waitFor();
    const overflow = await heading.evaluate(element => ({
      wrap: getComputedStyle(element).whiteSpace,
      clipped: element.scrollWidth > element.clientWidth,
      overflow: getComputedStyle(element).textOverflow,
    }));
    assert.deepEqual(overflow, { wrap: 'nowrap', clipped: true, overflow: 'ellipsis' });
    await viewer.reload();
    await viewer.locator('body[data-layout="split-analog"]').waitFor();
    await outputTwo.getByRole('button', { name: 'Remove output' }).click();
    await secondViewer.getByText('Output closed', { exact: true }).waitFor();
    assert.equal(await viewer.locator('body').getAttribute('data-layout'), 'split-analog');
    await secondViewer.close();
    await operator.locator('#import-csv').setInputFiles({
      name: 'rundown.csv', mimeType: 'text/csv', buffer: Buffer.from('Description,DUR\nWelcome,3:00'),
    });
    await operator.getByRole('textbox', { name: 'Imported cue 1' }).waitFor();
    await operator.getByRole('button', { name: 'Replace rundown' }).click();
    await operator.getByText('1 cues imported · Ready').waitFor();
    await operator.getByRole('button', { name: 'Start / Resume' }).click();
    await viewer.waitForFunction(async () => (await (await fetch('/api/state')).json()).running);
    await operator.getByRole('button', { name: 'Hold', exact: true }).click();
    await viewer.waitForFunction(async () => !(await (await fetch('/api/state')).json()).running);
    await operator.getByRole('button', { name: 'Finish cue' }).click();
    await viewer.getByRole('heading', { name: 'No cue selected' }).waitFor();
    const downloadEvent = operator.waitForEvent('download');
    await operator.getByRole('button', { name: 'Export actuals CSV' }).click();
    const download = await downloadEvent;
    assert.equal(download.suggestedFilename(), 'timecube-actuals.csv');
    const recognized = await operator.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1000;
      canvas.height = 170;
      const context = canvas.getContext('2d');
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = 'black';
      context.font = '64px sans-serif';
      context.fillText('STAGE BRIEFING 5 MIN', 30, 105);
      const image = await new Promise(resolve => canvas.toBlob(resolve));
      return window.timeCubePhoto.readPhoto(image);
    });
    assert.equal(recognized.cues[0].name.toUpperCase(), 'STAGE BRIEFING');
    assert.equal(recognized.cues[0].minutes, 5);
    const importedPdf = await operator.evaluate(bytes =>
      window.timeCubeRunSheet.readPdf(new Uint8Array(bytes)), sampleRunSheet());
    assert.deepEqual(importedPdf.cues, [{ name: 'Doors open', minutes: 5 }]);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.close();
  }
}

verify().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
