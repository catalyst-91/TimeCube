'use strict';

const { Readable } = require('node:stream');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTimeCubeServer } = require('../lan-server.cjs');

test('read-only confidence display follows, freezes, and recovers from operator updates', async () => {
  let time = 0;
  const { server, key } = createTimeCubeServer({ now: () => time });
  server.address = () => ({ port: 3210 });
  const handle = server.listeners('request')[0];

  async function request(url, { body, authorization, host = '127.0.0.1:3210', ip = '127.0.0.1' } = {}) {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    Object.assign(req, {
      url,
      method: body === undefined ? 'GET' : 'POST',
      headers: { host, authorization },
      socket: { remoteAddress: ip },
    });
    const response = {
      setHeader() {},
      writeHead(status) { this.status = status; },
      end(data) { this.body = data; },
    };
    await handle(req, response);
    return response;
  }

  const get = async () => JSON.parse((await request('/api/state')).body);
  const post = (body, authorization = `Bearer ${key}`, ip) =>
    request('/api/state', { body, authorization, ip });
  const cue = { current: 'Welcome', next: 'Keynote', remaining: 10000, running: true };
  assert.equal((await request('/display', { ip: '192.168.1.20' })).status, 200);
  assert.equal((await request('/')).status, 200);
  assert.equal((await request('/', { host: 'localhost:3210' })).status, 404);
  assert.deepEqual(await get(), { status: 'waiting' });
  assert.equal((await post(cue, '')).status, 403);
  assert.equal((await post(cue, `Bearer ${key}`, '192.168.1.20')).status, 403);
  assert.equal((await post({ ...cue, remaining: '10' })).status, 400);
  assert.equal((await post(cue)).status, 200);

  time = 1250;
  assert.deepEqual(await get(), { ...cue, remaining: 8750, status: 'live' });
  time = 4500;
  assert.deepEqual(await get(), { ...cue, remaining: 6500, status: 'stale' });
  time = 5500;
  assert.equal((await get()).remaining, 6500);
  const held = { ...cue, remaining: 4500, running: false };
  assert.equal((await post(held)).status, 200);
  time = 6000;
  assert.deepEqual(await get(), { ...held, status: 'live' });
});

test('confidence feed accepts real loopback HTTP requests in CI', { skip: !process.env.CI }, async t => {
  const { once } = require('node:events');
  const { server, key } = createTimeCubeServer();
  server.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const root = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(root + '/display');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Confidence Display/);
  const snapshot = { current: 'Sound check', next: '', remaining: 3000, running: false,
    messages: { stage: 'Stand by' },
    outputs: {
      1: { audience: 'stage', layout: 'split-analog', size: 100 },
      2: { audience: 'presenter', layout: 'clock', size: 75 },
    } };
  const update = await fetch(root + '/api/state', {
    method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(snapshot),
  });
  assert.equal(update.status, 200);
  await update.text();
  const state = await fetch(root + '/api/state');
  assert.deepEqual(await state.json(), { ...snapshot, status: 'live' });
});
