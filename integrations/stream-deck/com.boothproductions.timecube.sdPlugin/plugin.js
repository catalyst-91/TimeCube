'use strict';

const { createSocket } = require('node:dgram');

const hostname = '127.0.0.1';
const oscPort = 9000;
const feedUrl = `http://${hostname}:3210/api/state`;
const actionPrefix = 'com.boothproductions.timecube.';

function message(address) {
  const argument = ',';
  const padded = text => {
    const bytes = Buffer.from(text, 'ascii');
    const packet = Buffer.alloc(Math.ceil((bytes.length + 1) / 4) * 4);
    bytes.copy(packet);
    return packet;
  };
  return Buffer.concat([padded(address), padded(argument)]);
}

function feedbackTitle(action, state) {
  if (!state) return 'Time Cube\nOffline';
  if (state.status !== 'live') return state.status === 'stale' ? 'Time Cube\nStale' : 'Time Cube\nWaiting';
  if (action === actionPrefix + 'finish') return 'Finish\nCue';
  const elapsed = Math.ceil(Math.abs(state.remaining) / 1000);
  const minutes = String(Math.floor(elapsed / 60)).padStart(2, '0');
  const seconds = String(elapsed % 60).padStart(2, '0');
  return `${state.remaining < 0 ? '−' : ''}${minutes}:${seconds}\n${state.current ? (state.running ? 'Hold' : 'Start') : 'Ready'}`;
}

function launch(args) {
  const option = name => {
    const index = args.indexOf(name);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const port = Number(option('-port'));
  const uuid = option('-pluginUUID');
  const registration = option('-registerEvent');
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !uuid || !registration) return;
  const websocket = new WebSocket(`ws://${hostname}:${port}`);
  const osc = createSocket('udp4');
  osc.on('error', error => console.error(error.message));
  const contexts = new Map();
  let state;
  let timer;
  let stopped = false;

  function setTitle(context, entry) {
    const title = feedbackTitle(entry.action, state);
    if (entry.title === title || websocket.readyState !== WebSocket.OPEN) return;
    websocket.send(JSON.stringify({ event: 'setTitle', context, payload: { title, target: 0 } }));
    entry.title = title;
  }

  async function refresh() {
    if (stopped) return;
    if (contexts.size) {
      try {
        const response = await fetch(feedUrl, { signal: AbortSignal.timeout(700) });
        state = response.ok ? await response.json() : undefined;
      } catch {
        state = undefined;
      }
      for (const [context, entry] of contexts) setTitle(context, entry);
    }
    if (!stopped) timer = setTimeout(refresh, 300);
  }

  websocket.addEventListener('open', () => {
    websocket.send(JSON.stringify({ event: registration, uuid }));
    refresh();
  });
  websocket.addEventListener('message', event => {
    let update;
    try { update = JSON.parse(event.data); } catch { return; }
    const { event: type, action, context } = update;
    if (type === 'willAppear' && typeof action === 'string' && action.startsWith(actionPrefix)) {
      const entry = { action };
      contexts.set(context, entry);
      setTitle(context, entry);
    } else if (type === 'willDisappear') {
      contexts.delete(context);
    } else if (type === 'keyUp' && contexts.has(context) && state?.status === 'live' && state.current) {
      const command = action === actionPrefix + 'finish' ? 'finish' : state.running ? 'hold' : 'start';
      osc.send(message('/timecube/' + command), oscPort, hostname);
    }
  });
  function finish() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    osc.close();
  }
  websocket.addEventListener('close', finish);
  websocket.addEventListener('error', finish);
}

if (require.main === module) launch(process.argv.slice(2));
module.exports = { message, feedbackTitle };
