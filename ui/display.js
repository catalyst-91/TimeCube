'use strict';

const byId = id => document.getElementById(id);
const states = {
  live: 'Live',
  stale: 'Operator feed stale · Timer frozen',
  waiting: 'Waiting for the operator',
};
const nativeDisplay = window.__TAURI__?.core;
const panels = document.querySelector('.confidence-panels');
const wallClock = byId('wall-clock');
const analogClock = byId('analog-clock');
const clockFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium', dateStyle: 'medium' });
const params = new URLSearchParams(location.hash.slice(1));
const outputId = String(window.timeCubeOutputId ?? params.get('output') ?? '');
const audiences = ['presenter', 'green-room', 'stage'];
const layouts = ['countdown', 'split', 'clock', 'analog', 'split-analog'];
const defaults = {
  audience: audiences.includes(params.get('audience')) ? params.get('audience') : 'presenter',
  layout: layouts.includes(params.get('layout')) ? params.get('layout') : 'countdown',
  size: Math.min(120, Math.max(60, Number(params.get('size')) || 100)),
};
let profile = defaults;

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
  document.body.dataset.layout = profile.layout;
  document.body.style.setProperty('--countdown-scale', String(profile.size / 100));
  byId('time-panel').hidden = profile.layout === 'countdown';
  wallClock.hidden = ['countdown', 'split-analog'].includes(profile.layout);
  analogClock.hidden = !['analog', 'split-analog'].includes(profile.layout);
  document.querySelector('.countdown-panel').hidden = ['clock', 'analog'].includes(profile.layout);
}

function updateWallClock() {
  const now = new Date();
  if (!wallClock.hidden) wallClock.textContent = clockFormat.format(now);
  if (!analogClock.hidden) drawAnalog(now);
}

updateLayout();
updateWallClock();
setInterval(updateWallClock, 1000);

function render(state) {
  const managed = /^\d{1,5}$/.test(outputId);
  const available = state.outputs !== undefined && Object.hasOwn(state.outputs, outputId);
  const closed = managed && state.status !== 'waiting' && !available;
  const connection = byId('connection');
  panels.hidden = closed;
  if (closed) {
    connection.hidden = false;
    connection.textContent = 'Output closed';
    byId('messages').hidden = true;
    return;
  }
  const configured = available ? state.outputs[outputId] : defaults;
  const updated = {
    audience: audiences.includes(configured?.audience) ? configured.audience : defaults.audience,
    layout: layouts.includes(configured?.layout) ? configured.layout : defaults.layout,
    size: Math.min(120, Math.max(60, Number(configured?.size) || defaults.size)),
  };
  if (updated.layout !== profile.layout || updated.size !== profile.size) {
    profile = updated;
    updateLayout();
    updateWallClock();
  } else {
    profile = updated;
  }

  connection.hidden = state.status === 'live';
  connection.textContent = states[state.status];
  const messages = [state.messages?.all, state.messages?.[profile.audience]].filter(Boolean).join(' · ');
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
    byId('connection').hidden = false;
    byId('connection').textContent = 'Disconnected · Reconnecting…';
  } finally {
    setTimeout(refresh, 250);
  }
}
refresh();
