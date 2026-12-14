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

const audience = byId('audience');
const layout = byId('layout');
const wallClock = byId('wall-clock');
const clockFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium', dateStyle: 'medium' });
const params = new URLSearchParams(location.hash.slice(1));
if (['presenter', 'green-room', 'stage'].includes(params.get('audience'))) audience.value = params.get('audience');
if (['countdown', 'split', 'clock'].includes(params.get('layout'))) layout.value = params.get('layout');

function updateLayout() {
  document.body.dataset.layout = layout.value;
  wallClock.hidden = layout.value === 'countdown';
  byId('clock').hidden = layout.value === 'clock';
  if (!wallClock.hidden) wallClock.textContent = clockFormat.format(new Date());
}
function updateSettings() {
  const selected = new URLSearchParams({ audience: audience.value, layout: layout.value });
  history.replaceState(null, '', '#' + selected);
  updateLayout();
}
audience.onchange = updateSettings;
layout.onchange = updateSettings;
updateLayout();
setInterval(updateLayout, 1000);

function render(state) {
  byId('connection').textContent = states[state.status];
  const messages = [state.messages?.all, state.messages?.[audience.value]].filter(Boolean).join(' · ');
  const messageElement = byId('messages');
  if (messageElement.textContent !== messages) messageElement.textContent = messages;
  messageElement.hidden = !messages;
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
