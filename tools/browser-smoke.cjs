'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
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
    const viewer = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    operator.on('pageerror', error => errors.push(error.message));
    viewer.on('pageerror', error => errors.push(error.message));
    await Promise.all([
      operator.goto(`${root}/#operator=${key}`),
      viewer.goto(`${root}/display#audience=stage&layout=split`),
    ]);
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
