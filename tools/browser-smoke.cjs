'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const { resolve, relative, sep } = require('node:path');
const { chromium } = require('../.build-browser/node_modules/playwright');
const { createTimeCubeServer } = require('../lan-server.cjs');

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
      viewer.goto(`${root}/display#audience=stage&layout=split`),
    ]);
    await operator.locator('#desktop-shell > header').waitFor();
    await operator.getByText('Show library ready').waitFor();
    await operator.getByRole('button', { name: 'Add cue' }).click();
    await operator.getByRole('textbox', { name: 'Cue name' }).fill('Welcome');
    await operator.getByRole('textbox', { name: 'Cue name' }).press('Tab');
    await viewer.getByRole('heading', { name: 'Welcome' }).waitFor();
    await operator.getByRole('combobox', { name: 'Audience' }).selectOption('stage');
    await operator.getByRole('button', { name: 'Stand by' }).click();
    await viewer.getByText('Stand by', { exact: true }).waitFor();
    await viewer.getByRole('combobox', { name: 'Audience' }).selectOption('presenter');
    await viewer.getByText('Stand by', { exact: true }).waitFor({ state: 'hidden' });
    await viewer.getByRole('combobox', { name: 'Layout' }).selectOption('analog');
    await viewer.locator('#analog-clock').waitFor();
    await viewer.setViewportSize({ width: 1280, height: 720 });
    await viewer.getByRole('combobox', { name: 'Layout' }).selectOption('split-analog');
    const countdownPane = await viewer.locator('.countdown-panel').boundingBox();
    const clockPane = await viewer.locator('.time-panel').boundingBox();
    assert.ok(countdownPane && clockPane && Math.abs(countdownPane.width - clockPane.width) <= 1);
    assert.ok(clockPane.x > countdownPane.x);
    assert.ok(await viewer.locator('#clock').isVisible());
    assert.ok(await viewer.locator('#analog-clock').isVisible());
    await viewer.reload();
    assert.equal(await viewer.getByRole('combobox', { name: 'Layout' }).inputValue(), 'split-analog');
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
