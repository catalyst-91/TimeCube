'use strict';

if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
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
