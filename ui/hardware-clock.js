'use strict';

(() => {
  const native = window.__TAURI__?.core;
  if (!native) return;
  const byId = id => document.getElementById(id);
  const button = byId('toggle-clock');
  const address = byId('clock-address');
  const status = byId('hardware-clock-status');
  let interval;
  let waiting = false;
  byId('clock-output').hidden = false;

  async function update() {
    if (!interval || waiting || window.timeCubeRehearsal || window.timeCubeStandby) return;
    const connection = interval;
    waiting = true;
    try {
      const { remaining, running } = window.timeCubeTransport();
      const clock = await native.invoke('sync_hardware_clock', { remaining, running });
      if (interval === connection) {
        status.textContent = `${clock.name || 'TimeMachines'} · Firmware ${clock.firmware} · ${clock.running ? 'Running' : 'Held'}`;
      }
    } catch (error) {
      if (interval === connection) status.textContent = `Clock not confirmed. ${error}`;
    } finally {
      waiting = false;
    }
  }

  button.onclick = async () => {
    button.disabled = true;
    try {
      if (interval) {
        clearInterval(interval);
        interval = undefined;
        await native.invoke('disconnect_hardware_clock');
        status.textContent = 'Hardware output off';
      } else {
        if (window.timeCubeRehearsal || window.timeCubeStandby) {
          throw new Error('Clock output is disabled in rehearsal or standby');
        }
        await native.invoke('connect_hardware_clock', { address: address.value.trim() });
        interval = setInterval(update, 800);
        await update();
      }
    } catch (error) {
      status.textContent = `Clock output. ${error}`;
    } finally {
      address.disabled = Boolean(interval);
      button.textContent = interval ? 'Stop clock output' : 'Connect and follow cue';
      button.disabled = false;
    }
  };

  for (const mode of ['timecube:rehearsal-change', 'timecube:standby-change']) {
    window.addEventListener(mode, () => {
      if (interval && !button.disabled && (window.timeCubeRehearsal || window.timeCubeStandby)) button.click();
    });
  }
})();
