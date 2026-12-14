'use strict';

const byId = id => document.getElementById(id);
const states = {
  live: 'Live',
  stale: 'Operator feed stale · Timer frozen',
  waiting: 'Waiting for the operator',
};
const fullscreen = byId('fullscreen');
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    fullscreen.textContent = 'Fullscreen unavailable';
  }
});
document.addEventListener('fullscreenchange', () => {
  fullscreen.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
});

function render(state) {
  byId('connection').textContent = states[state.status];
  if (state.status === 'waiting') {
    byId('clock').textContent = '—';
    byId('clock').classList.remove('over');
    byId('cue').textContent = 'Waiting for the operator';
    byId('next').textContent = '';
    return;
  }
  const seconds = Math.ceil(Math.abs(state.remaining) / 1000);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  const remainder = String(seconds % 60).padStart(2, '0');
  byId('clock').textContent = `${state.remaining < 0 ? '−' : ''}${minutes}:${remainder}`;
  byId('clock').classList.toggle('over', state.remaining < 0);
  byId('cue').textContent = state.current || 'No cue selected';
  byId('next').textContent = state.next ? `Up next · ${state.next}` : '';
}

async function refresh() {
  try {
    const response = await fetch('/api/state', { signal: AbortSignal.timeout(2000) });
    if (!response.ok) throw new Error('Display feed unavailable');
    render(await response.json());
  } catch {
    byId('connection').textContent = 'Disconnected · Reconnecting…';
  } finally {
    setTimeout(refresh, 250);
  }
}
refresh();
