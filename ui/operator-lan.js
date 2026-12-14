'use strict';

const nativeDisplay = window.__TAURI__?.core;
if (nativeDisplay) {
  const settings = document.getElementById('native-display-settings');
  const button = document.getElementById('toggle-display-server');
  const lan = document.getElementById('enable-lan');
  const status = document.getElementById('lan-status');
  settings.hidden = false;
  const monitor = document.getElementById('confidence-monitor');
  document.getElementById('monitor-control').hidden = false;
  async function refreshMonitors() {
    try {
      const names = await nativeDisplay.invoke('list_monitors');
      const previous = monitor.value;
      monitor.replaceChildren(...names.map((name, index) => new Option(name, String(index))));
      if (names[Number(previous)]) monitor.value = previous || '0';
    } catch (error) {
      status.textContent = `Could not list monitors. ${error}`;
    }
  }
  monitor.addEventListener('focus', refreshMonitors);
  window.timeCubeOpenDisplay = async () => {
    try {
      await nativeDisplay.invoke('open_local_confidence', { monitor: Number(monitor.value) || 0 });
    } catch (error) {
      status.textContent = `Could not open the local display. ${error}`;
    }
  };
  refreshMonitors();
  status.textContent = 'Start the display feed to show the countdown in a browser.';
  let active = false;
  let pending = false;
  let lastSent = -Infinity;
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (active) {
        await nativeDisplay.invoke('stop_confidence');
        active = false;
        status.textContent = 'Display feed stopped';
      } else {
        const url = await nativeDisplay.invoke('start_confidence', { lan: lan.checked });
        active = true;
        status.textContent = lan.checked ?
          `Local display ${url} · For another device, replace 127.0.0.1 with this computer’s LAN address.` :
          `Local display ${url}`;
      }
      lan.disabled = active;
      button.textContent = active ? 'Stop display feed' : 'Start display feed';
    } catch (error) {
      status.textContent = `Could not change the display feed. ${error}`;
    } finally {
      button.disabled = false;
    }
  };
  window.publishConfidence = async snapshot => {
    const now = performance.now();
    if (pending || now - lastSent < 250) return;
    lastSent = now;
    pending = true;
    try {
      await nativeDisplay.invoke('publish_confidence', { snapshot });
    } catch (error) {
      status.textContent = `Could not update the display feed. ${error}`;
    } finally {
      pending = false;
    }
  };
} else if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
  const token = new URLSearchParams(location.hash.slice(1)).get('operator');
  const status = document.getElementById('lan-status');
  if (token) {
    sessionStorage.setItem('timecube-operator', token);
    history.replaceState(null, '', location.pathname);
  }
  const key = sessionStorage.getItem('timecube-operator');
  if (key) {
    let lastSent = -Infinity;
    let pending = false;
    window.publishConfidence = async snapshot => {
      const now = performance.now();
      if (pending || now - lastSent < 250) return;
      pending = true;
      lastSent = now;
      try {
        const response = await fetch('/api/state', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(snapshot),
          signal: AbortSignal.timeout(2000),
        });
        status.textContent = response.ok ? 'Display feed connected' :
          'Display feed rejected. Reopen the operator URL printed by Time Cube.';
      } catch {
        status.textContent = 'Display feed disconnected. Retrying…';
      } finally {
        pending = false;
      }
    };
  } else {
    status.textContent = 'Open the operator URL printed by Time Cube to publish this rundown.';
  }
}
