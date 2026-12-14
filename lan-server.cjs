'use strict';

const { createServer } = require('node:http');
const { randomBytes } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { networkInterfaces } = require('node:os');
const { performance } = require('node:perf_hooks');

const files = new Map([
  ['/', ['index.html', 'text/html', true]],
  ['/show-library.js', ['show-library.js', 'text/javascript', true]],
  ['/rundown-csv.js', ['rundown-csv.js', 'text/javascript', true]],
  ['/import-export.js', ['import-export.js', 'text/javascript', true]],
  ['/osc.js', ['osc.js', 'text/javascript', true]],
  ['/timers.js', ['timers.js', 'text/javascript', true]],
  ['/stage-messages.js', ['stage-messages.js', 'text/javascript', true]],
  ['/photo-ocr.js', ['photo-ocr.js', 'text/javascript', true]],
  ['/run-projection.js', ['run-projection.js', 'text/javascript', true]],
  ['/replication.js', ['replication.js', 'text/javascript', true]],
  ['/hardware-clock.js', ['hardware-clock.js', 'text/javascript', true]],
  ['/appearance.js', ['appearance.js', 'text/javascript', true]],
  ['/run-sheet-pdf.js', ['run-sheet-pdf.js', 'text/javascript', true]],
  ['/app.js', ['app.js', 'text/javascript', true]],
  ['/operator-lan.js', ['operator-lan.js', 'text/javascript', true]],
  ['/style.css', ['style.css', 'text/css']],
  ['/display', ['display.html', 'text/html']],
  ['/display.js', ['display.js', 'text/javascript']],
]);
const staleAfter = 3500;
const clockLimit = 86400000;

const outputLayouts = new Set(['countdown', 'split', 'clock', 'analog', 'split-analog']);
const audiences = new Set(['all', 'presenter', 'green-room', 'stage']);

function validMessages(messages) {
  return messages === undefined || (messages && typeof messages === 'object' && !Array.isArray(messages) &&
    Object.entries(messages).every(([target, message]) =>
      audiences.has(target) && typeof message === 'string' && message.length <= 160));
}

function validOutputs(outputs) {
  if (outputs === undefined) return true;
  if (!outputs || typeof outputs !== 'object' || Array.isArray(outputs)) return false;
  const entries = Object.entries(outputs);
  return entries.length <= 12 && entries.every(([id, profile]) =>
    /^\d{1,5}$/.test(id) && profile && ['presenter', 'green-room', 'stage'].includes(profile.audience) &&
    outputLayouts.has(profile.layout) && Number.isInteger(profile.size) && profile.size >= 60 && profile.size <= 120);
}

function validSnapshot(value) {
  return value && typeof value.current === 'string' && value.current.length <= 300 &&
    typeof value.next === 'string' && value.next.length <= 300 &&
    Number.isFinite(value.remaining) && value.remaining <= clockLimit &&
    typeof value.running === 'boolean' && validMessages(value.messages) && validOutputs(value.outputs);
}

function createTimeCubeServer({ key = randomBytes(32).toString('hex'), now = () => performance.now() } = {}) {
  let snapshot;
  let receivedAt;
  const server = createServer(async (req, res) => {
    const pathname = req.url;
    const isOperator = ['::ffff:127.0.0.1', '127.0.0.1'].includes(req.socket.remoteAddress) &&
      req.headers.host === `127.0.0.1:${server.address().port}`;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");

    function json(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    }

    if (pathname === '/api/state' && req.method === 'GET') {
      if (!snapshot) return json(200, { status: 'waiting' });
      const age = now() - receivedAt;
      const remaining = snapshot.remaining - (snapshot.running ? Math.min(age, staleAfter) : 0);
      return json(200, { ...snapshot, remaining, status: age >= staleAfter ? 'stale' : 'live' });
    }

    if (pathname === '/api/state' && req.method === 'POST') {
      if (!isOperator || req.headers.authorization !== `Bearer ${key}`) {
        return json(403, { error: 'Operator access required' });
      }
      try {
        let size = 0;
        const chunks = [];
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          size += chunk.length;
          if (size > 8192) {
            res.setHeader('Connection', 'close');
            return json(413, { error: 'Snapshot too large' });
          }
          chunks.push(chunk);
        }
        const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!validSnapshot(value)) return json(400, { error: 'Invalid snapshot' });
        const { current, next, remaining, running, messages, outputs } = value;
        snapshot = { current, next, remaining, running, messages, outputs };
        receivedAt = now();
        return json(200, { status: 'accepted' });
      } catch {
        if (!res.destroyed) return json(400, { error: 'Invalid snapshot' });
        return;
      }
    }

    const file = files.get(pathname);
    if (!file || req.method !== 'GET' || (file[2] && !isOperator)) {
      return json(404, { error: 'Not found' });
    }
    try {
      const content = await readFile(join(__dirname, 'ui', file[0]));
      res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8` });
      res.end(content);
    } catch {
      json(500, { error: 'Unable to load page' });
    }
  });
  return { server, key };
}

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  const { server, key } = createTimeCubeServer();
  const lan = args.delete('--lan');
  const portArg = [...args].find(arg => /^--port=\d+$/.test(arg));
  if (portArg) args.delete(portArg);
  const port = portArg ? Number(portArg.split('=')[1]) : 3210;
  if (args.size || port > 65535 || port < 1) {
    console.error('Usage: node lan-server.cjs [--lan] [--port=3210]');
    process.exitCode = 1;
  } else {
    server.on('error', error => {
      console.error(`Time Cube could not start: ${error.message}`);
      process.exitCode = 1;
    });
    server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
      console.log(`Operator: http://127.0.0.1:${port}/#operator=${key}`);
      console.log(`Local display: http://127.0.0.1:${port}/display`);
      if (lan) {
        for (const address of Object.values(networkInterfaces()).flat()) {
          if (address.family === 'IPv4' && !address.internal) {
            console.log(`LAN display: http://${address.address}:${port}/display`);
          }
        }
      }
    });
  }
}

module.exports = { createTimeCubeServer };
