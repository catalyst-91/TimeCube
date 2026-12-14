'use strict';

const byId = id => document.getElementById(id);
const states = {
  live: 'Live',
  stale: 'Operator feed stale · Timer frozen',
  waiting: 'Waiting for the operator',
};
const fullscreen = byId('fullscreen');
const nativeDisplay = window.__TAURI__?.core;
fullscreen.hidden = !nativeDisplay && !document.fullscreenEnabled;
fullscreen.addEventListener('click', async () => {
  try {
    if (nativeDisplay) {
      const fullscreenEnabled = await nativeDisplay.invoke('toggle_confidence_fullscreen');
      fullscreen.textContent = fullscreenEnabled ? 'Exit fullscreen' : 'Fullscreen';
    } else if (document.fullscreenElement) await document.exitFullscreen();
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
const analogClock = byId('analog-clock');
const clockSize = byId('clock-size');
const clockFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium', dateStyle: 'medium' });
const params = new URLSearchParams(location.hash.slice(1));
if (['presenter', 'green-room', 'stage'].includes(params.get('audience'))) audience.value = params.get('audience');
if (['countdown', 'split', 'clock', 'analog', 'split-analog'].includes(params.get('layout'))) layout.value = params.get('layout');

const size = Number(params.get('size'));
if (size >= 60 && size <= 120) clockSize.value = String(size);

function drawAnalog(now) {
  const context = analogClock.getContext('2d');
  if (!context) return;
  const center = analogClock.width / 2;
  context.clearRect(0, 0, analogClock.width, analogClock.height);
  context.save();
  context.translate(center, center);
  function line(ticks, start, end, color, width) {
    const angle = (ticks / 60) * Math.PI * 2 - Math.PI / 2;
    context.strokeStyle = color;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(Math.cos(angle) * start, Math.sin(angle) * start);
    context.lineTo(Math.cos(angle) * end, Math.sin(angle) * end);
    context.stroke();
  }
  for (let tick = 0; tick < 60; tick++) {
    line(tick, tick % 5 === 0 ? 168 : 182, 190, '#aab5c5', tick % 5 === 0 ? 4 : 2);
  }
  context.lineCap = 'round';
  line((now.getHours() % 12) * 5 + now.getMinutes() / 12, 0, 100, '#e8edf5', 11);
  line(now.getMinutes() + now.getSeconds() / 60, 0, 145, '#e8edf5', 7);
  line(now.getSeconds(), 0, 157, '#69d7ef', 3);
  context.restore();
}

function updateLayout() {
  document.body.dataset.layout = layout.value;
  document.body.style.setProperty('--countdown-scale', String(Number(clockSize.value) / 100));
  byId('time-panel').hidden = layout.value === 'countdown';
  wallClock.hidden = layout.value === 'countdown' || layout.value === 'split-analog';
  analogClock.hidden = !['analog', 'split-analog'].includes(layout.value);
  byId('clock').hidden = layout.value === 'clock' || layout.value === 'analog';
  const now = new Date();
  if (!wallClock.hidden) wallClock.textContent = clockFormat.format(now);
  if (!analogClock.hidden) drawAnalog(now);
}
function updateSettings() {
  const selected = new URLSearchParams({ audience: audience.value, layout: layout.value, size: clockSize.value });
  history.replaceState(null, '', '#' + selected);
  updateLayout();
}
audience.onchange = updateSettings;
layout.onchange = updateSettings;
clockSize.oninput = updateSettings;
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
    if (nativeDisplay) {
      render(await nativeDisplay.invoke('read_local_confidence'));
    } else {
      const response = await fetch('/api/state', { signal: AbortSignal.timeout(2000) });
      if (!response.ok) throw new Error('Display feed unavailable');
      render(await response.json());
    }
  } catch {
    byId('connection').textContent = 'Disconnected · Reconnecting…';
  } finally {
    setTimeout(refresh, 250);
  }
}
refresh();
