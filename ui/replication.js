'use strict';

(() => {
  const native = window.__TAURI__?.core;
  if (!native) return;
  const byId = id => document.getElementById(id);
  const status = byId('replication-status');
  const sharing = byId('enable-primary');
  const stop = byId('stop-primary');
  const connect = byId('connect-standby');
  const disconnect = byId('disconnect-standby');
  const promote = byId('promote-standby');
  const rundown = window.timeCubeRundown;
  let primaryTimer;
  let standbyTimer;
  let replica;
  let transferring = false;
  let checking = false;
  byId('replication').hidden = false;

  function draft() {
    return {
      cues: rundown.read(),
      stageData: rundown.readStages(true),
      run: rundown.checkpoint(),
      title: byId('show-name').value,
      plannedStart: byId('show-start').value,
    };
  }

  function refreshControls() {
    const standby = Boolean(standbyTimer);
    sharing.disabled = Boolean(primaryTimer) || standby;
    stop.disabled = !primaryTimer;
    connect.disabled = standby || Boolean(primaryTimer);
    disconnect.disabled = !standby;
    promote.disabled = !standby || !replica || Date.now() - replica.arrived < 4500;
    if (Boolean(window.timeCubeStandby) !== standby) {
      window.timeCubeStandby = standby;
      window.dispatchEvent(new Event('timecube:standby-change'));
    }
  }

  function disconnectReplica() {
    clearInterval(standbyTimer);
    standbyTimer = undefined;
    replica = undefined;
    refreshControls();
  }

  async function publish() {
    if (transferring || !primaryTimer || window.timeCubeRehearsal) return;
    transferring = true;
    try {
      await native.invoke('publish_checkpoint', { payload: JSON.stringify(draft()) });
    } catch (error) {
      status.textContent = `Could not publish the primary checkpoint. ${error}`;
    } finally {
      transferring = false;
    }
  }

  sharing.onclick = async () => {
    if (window.timeCubeRehearsal) return;
    sharing.disabled = true;
    try {
      const key = await native.invoke('enable_replication');
      byId('standby-key').textContent = key;
      byId('standby-key-wrap').hidden = false;
      primaryTimer = setInterval(publish, 1000);
      status.textContent = 'Sharing live checkpoints on the trusted show network';
      await publish();
    } catch (error) {
      status.textContent = String(error);
    } finally {
      refreshControls();
    }
  };

  stop.onclick = async () => {
    clearInterval(primaryTimer);
    primaryTimer = undefined;
    byId('standby-key').textContent = '';
    byId('standby-key-wrap').hidden = true;
    try {
      await native.invoke('disable_replication');
      status.textContent = 'Primary checkpoint sharing stopped';
    } catch (error) {
      status.textContent = String(error);
    }
    refreshControls();
  };

  async function poll(address, key) {
    if (checking || !standbyTimer) return;
    const session = standbyTimer;
    checking = true;
    try {
      const raw = await native.invoke('pull_checkpoint', { address, key });
      if (session !== standbyTimer) return;
      const data = JSON.parse(raw);
      replica = { ...data, cues: rundown.validate(data.cues), arrived: Date.now() };
      status.textContent = `Standby synced · ${data.title || 'Untitled show'}`;
    } catch (error) {
      if (session !== standbyTimer) return;
      const last = replica ? ` · Last sync ${Math.floor((Date.now() - replica.arrived) / 1000)} s ago` : '';
      status.textContent = `Standby awaiting primary. ${error}${last}`;
    } finally {
      checking = false;
      refreshControls();
    }
  }

  byId('standby-form').onsubmit = event => {
    event.preventDefault();
    if (window.timeCubeRehearsal || rundown.anyStageActive()) {
      status.textContent = 'Finish the local cue before connecting as standby.';
      return;
    }
    const address = byId('primary-address').value.trim();
    const key = byId('primary-key').value.trim();
    byId('primary-key').value = '';
    standbyTimer = setInterval(() => poll(address, key), 1500);
    refreshControls();
    poll(address, key);
  };

  disconnect.onclick = () => {
    disconnectReplica();
    status.textContent = 'Standby disconnected';
  };

  promote.onclick = () => {
    if (!replica) return;
    const recovered = replica;
    try {
      if (recovered.stageData) rundown.loadStages(recovered.stageData, true);
      else rundown.restore(recovered.cues, recovered.run);
      if (typeof recovered.title === 'string') byId('show-name').value = recovered.title;
      if (typeof recovered.plannedStart === 'string') byId('show-start').value = recovered.plannedStart;
      disconnectReplica();
      window.dispatchEvent(new Event('timecube:rundown-change'));
      status.textContent = 'Checkpoint loaded · Confirm the former primary is off before resuming';
    } catch (error) {
      status.textContent = String(error);
    }
  };
})();
