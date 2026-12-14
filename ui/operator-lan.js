'use strict';

(() => {
  const native = window.__TAURI__?.core;
  const get = id => document.getElementById(id);
  const list = get('output-list');
  const add = get('add-output');
  const status = get('lan-status');
  const audiences = [['presenter', 'Presenter'], ['green-room', 'Green room'], ['stage', 'Stage']];
  const layouts = [
    ['countdown', 'Countdown'], ['split', 'Countdown and digital clock'], ['clock', 'Digital clock'],
    ['analog', 'Analogue clock'], ['split-analog', '50/50 countdown and analogue clock'],
  ];
  const storageKey = 'timecube-output-profiles';
  const limit = 12;
  const views = new Map();
  const browserWindows = new Map();
  let profiles = [];
  let monitorNames = [];
  let displayBase = !native && location.protocol === 'http:' ? new URL('/display', location.href) : null;
  let nextId = 1;

  function readSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      const seen = new Set();
      if (Array.isArray(saved.profiles)) {
        profiles = saved.profiles.filter(profile => {
          if (!profile || !Number.isInteger(profile.id) || profile.id < 1 || profile.id > 99999 ||
            seen.has(profile.id) || !audiences.some(([value]) => value === profile.audience) ||
            !layouts.some(([value]) => value === profile.layout) ||
            !Number.isInteger(profile.size) || profile.size < 60 || profile.size > 120) return false;
          seen.add(profile.id);
          return true;
        }).slice(0, limit);
      }
      nextId = Math.max(1, ...profiles.map(profile => profile.id + 1),
        Number.isInteger(saved.nextId) && saved.nextId <= 100000 ? saved.nextId : 1);
    } catch {
      // A missing or corrupt preference leaves a fresh output.
    }
  }

  function saveSettings() {
    try { localStorage.setItem(storageKey, JSON.stringify({ profiles, nextId })); }
    catch { status.textContent = 'Output settings are available for this session only.'; }
  }

  function outputUrl(profile) {
    if (!displayBase) return null;
    const url = new URL(displayBase.href);
    url.hash = new URLSearchParams({
      output: String(profile.id), audience: profile.audience, layout: profile.layout, size: String(profile.size),
    }).toString();
    return url.href;
  }

  function updateLinks() {
    for (const profile of profiles) {
      const view = views.get(profile.id);
      const url = outputUrl(profile);
      view.link.hidden = !url;
      if (url) view.link.href = url;
      if (!native) view.open.disabled = !url;
    }
  }

  function makeField(card, name, control) {
    const label = document.createElement('label');
    label.append(name, control);
    card.append(label);
    return control;
  }

  function selectField(card, name, choices, value) {
    const select = makeField(card, name, document.createElement('select'));
    select.replaceChildren(...choices.map(([id, text]) => new Option(text, id)));
    select.value = value;
    return select;
  }

  function commandButton(actions, name, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.addEventListener('click', async () => {
      button.disabled = true;
      try { await handler(); }
      catch (error) { status.textContent = String(error); }
      finally { button.disabled = false; }
    });
    actions.append(button);
    return button;
  }

  function updateMonitorChoices() {
    for (const profile of profiles) {
      const { monitor } = views.get(profile.id);
      if (!monitor) continue;
      monitor.replaceChildren(...monitorNames.map((name, index) => new Option(name, String(index))));
      monitor.value = String(monitorNames[profile.monitor] ? profile.monitor : 0);
    }
  }

  async function refreshMonitors() {
    try {
      monitorNames = await native.invoke('list_monitors');
      updateMonitorChoices();
    } catch (error) {
      status.textContent = `Could not list monitors. ${error}`;
    }
  }

  async function closeOutput(profile) {
    if (native) await native.invoke('close_local_confidence', { output: profile.id });
    else {
      browserWindows.get(profile.id)?.close();
      browserWindows.delete(profile.id);
    }
  }

  function renderProfiles() {
    views.clear();
    list.replaceChildren();
    for (const profile of profiles) {
      const card = document.createElement('fieldset');
      const heading = document.createElement('legend');
      heading.textContent = `Output ${profile.id}`;
      card.append(heading);
      const layout = selectField(card, 'Layout', layouts, profile.layout);
      const audience = selectField(card, 'Audience', audiences, profile.audience);
      const size = makeField(card, 'Countdown size (%)', document.createElement('input'));
      Object.assign(size, { type: 'number', min: '60', max: '120', step: '5', value: String(profile.size) });
      let monitor;
      let fullscreen;
      if (native) {
        monitor = selectField(card, 'Monitor', [], '0');
        fullscreen = makeField(card, 'Fullscreen', document.createElement('input'));
        fullscreen.type = 'checkbox';
        fullscreen.checked = profile.fullscreen !== false;
      }
      const update = () => {
        profile.layout = layout.value;
        profile.audience = audience.value;
        profile.size = Math.max(60, Math.min(120, Math.round(size.valueAsNumber || 100)));
        size.value = String(profile.size);
        if (monitor) profile.monitor = Number(monitor.value) || 0;
        if (fullscreen) profile.fullscreen = fullscreen.checked;
        saveSettings();
        updateLinks();
      };
      for (const control of [layout, audience, size, monitor, fullscreen]) {
        control?.addEventListener('change', update);
      }
      const actions = document.createElement('div');
      actions.className = 'transport timer-actions';
      card.append(actions);
      const open = commandButton(actions, native ? 'Open / apply placement' : 'Open output', async () => {
        update();
        if (native) {
          await native.invoke('open_local_confidence', {
            output: profile.id, monitor: profile.monitor, fullscreen: profile.fullscreen,
          });
        } else {
          const opened = window.open(outputUrl(profile), `timecube-output-${profile.id}`, 'popup,width=1000,height=650');
          if (!opened) throw new Error('The browser blocked the output window.');
          browserWindows.set(profile.id, opened);
          opened.focus();
        }
      });
      commandButton(actions, 'Close window', () => closeOutput(profile));
      commandButton(actions, 'Remove output', async () => {
        await closeOutput(profile);
        profiles = profiles.filter(item => item !== profile);
        saveSettings();
        renderProfiles();
      });
      const link = document.createElement('a');
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Viewer link';
      actions.append(link);
      views.set(profile.id, { link, open, monitor });
      list.append(card);
    }
    add.disabled = profiles.length >= limit || nextId > 99999;
    updateMonitorChoices();
    updateLinks();
  }

  function addProfile() {
    if (profiles.length >= limit || nextId > 99999) return;
    profiles.push({ id: nextId++, layout: 'countdown', audience: 'presenter', size: 100, monitor: 0, fullscreen: true });
    saveSettings();
  }

  readSettings();
  if (!profiles.length) addProfile();
  renderProfiles();
  add.onclick = () => { addProfile(); renderProfiles(); };
  const outputProfiles = () => Object.fromEntries(profiles.map(({ id, audience, layout, size }) =>
    [id, { audience, layout, size }]));

  let pending = false;
  let lastSent = -Infinity;
  function publish(send) {
    window.publishConfidence = async snapshot => {
      const now = performance.now();
      if (pending || now - lastSent < 250) return;
      pending = true;
      lastSent = now;
      try { await send({ ...snapshot, outputs: outputProfiles() }); }
      catch (error) { status.textContent = `Could not update the display feed. ${error}`; }
      finally { pending = false; }
    };
  }

  if (native) {
    const settings = get('native-display-settings');
    const button = get('toggle-display-server');
    const lan = get('enable-lan');
    settings.hidden = false;
    get('confidence-outputs').addEventListener('focusin', event => {
      if (event.target.tagName === 'SELECT' && [...views.values()].some(view => view.monitor === event.target)) {
        refreshMonitors();
      }
    });
    refreshMonitors();
    button.onclick = async () => {
      button.disabled = true;
      try {
        if (displayBase) {
          await native.invoke('stop_confidence');
          displayBase = null;
          status.textContent = 'Display feed stopped';
        } else {
          displayBase = new URL(await native.invoke('start_confidence', { lan: lan.checked }));
          status.textContent = lan.checked ?
            'On another device, replace 127.0.0.1 in the viewer link with this computer’s LAN address.' :
            'Local viewer links are ready.';
        }
        lan.disabled = Boolean(displayBase);
        button.textContent = displayBase ? 'Stop display feed' : 'Start display feed';
        updateLinks();
      } catch (error) {
        status.textContent = `Could not change the display feed. ${error}`;
      } finally {
        button.disabled = false;
      }
    };
    publish(snapshot => native.invoke('publish_confidence', { snapshot }));
  } else if (location.protocol === 'http:' && location.hostname === '127.0.0.1') {
    const token = new URLSearchParams(location.hash.slice(1)).get('operator');
    if (token) {
      sessionStorage.setItem('timecube-operator', token);
      history.replaceState(null, '', location.pathname);
    }
    const key = sessionStorage.getItem('timecube-operator');
    if (key) {
      publish(async snapshot => {
        const response = await fetch('/api/state', {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(snapshot),
          signal: AbortSignal.timeout(2000),
        });
        if (!response.ok) throw new Error('Open the operator URL printed by Time Cube.');
      });
    } else {
      status.textContent = 'Open the operator URL printed by Time Cube to publish this rundown.';
    }
  }
})();
