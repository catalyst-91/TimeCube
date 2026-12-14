'use strict';

(() => {
  const native = window.__TAURI__?.core;
  if (!native) return;
  const byId = id => document.getElementById(id);
  const button = byId('toggle-osc');
  const listen = byId('osc-listen');
  const feedback = byId('osc-feedback');
  const status = byId('osc-status');
  const arm = byId('arm-osc-cues');
  let interval;
  let pending = false;

  async function poll() {
    if (pending || !interval || window.timeCubeRehearsal || window.timeCubeStandby) return;
    const connection = interval;
    pending = true;
    try {
      const commands = await native.invoke('poll_osc', window.timeCubeTransport());
      if (connection !== interval || window.timeCubeRehearsal || window.timeCubeStandby) return;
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

  window.timeCubeSendCue = async address => {
    if (!interval || !arm.checked || window.timeCubeRehearsal || window.timeCubeStandby) return;
    try {
      await native.invoke('send_osc_cue', { address });
    } catch (error) {
      byId('status').textContent = `OSC action could not send. ${error}`;
    }
  };
  for (const event of ['timecube:rehearsal-change', 'timecube:standby-change']) {
    window.addEventListener(event, () => {
      if ((window.timeCubeRehearsal || window.timeCubeStandby) && interval && !button.disabled) button.click();
    });
  }
  byId('osc-settings').hidden = false;
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (interval) {
        clearInterval(interval);
        interval = undefined;
        arm.checked = false;
        await native.invoke('stop_osc');
      } else {
        if (window.timeCubeRehearsal || window.timeCubeStandby) throw new Error('OSC is disabled in rehearsal or standby.');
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
