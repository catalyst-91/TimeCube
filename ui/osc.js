'use strict';

(() => {
  const native = window.__TAURI__?.core;
  if (!native) return;
  const byId = id => document.getElementById(id);
  const button = byId('toggle-osc');
  const listen = byId('osc-listen');
  const feedback = byId('osc-feedback');
  const status = byId('osc-status');
  let interval;
  let pending = false;

  async function poll() {
    if (pending || !interval) return;
    const connection = interval;
    pending = true;
    try {
      const commands = await native.invoke('poll_osc', window.timeCubeTransport());
      if (connection !== interval) return;
      for (const action of commands) {
        if (['start', 'hold', 'next'].includes(action)) byId(action).click();
      }
      status.textContent = 'OSC active';
    } catch (error) {
      if (connection === interval) status.textContent = `OSC error. ${error}`;
    } finally {
      pending = false;
    }
  }

  byId('osc-settings').hidden = false;
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (interval) {
        clearInterval(interval);
        interval = undefined;
        await native.invoke('stop_osc');
      } else {
        await native.invoke('start_osc', { listen: listen.value.trim(), feedback: feedback.value.trim() });
        interval = setInterval(poll, 100);
      }
      status.textContent = interval ? 'OSC active' : 'OSC stopped';
      button.textContent = interval ? 'Stop OSC' : 'Start OSC';
      listen.disabled = Boolean(interval);
      feedback.disabled = Boolean(interval);
    } catch (error) {
      status.textContent = `OSC could not change state. ${error}`;
    } finally {
      button.disabled = false;
    }
  };
})();
