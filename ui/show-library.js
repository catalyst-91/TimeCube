'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const native = window.__TAURI__?.core;
  const item = (title, value) => new Option(title, value);
  const key = 'timecube-workspace-v1';
  const persistence = native ? {
    read: () => native.invoke('load_workspace'),
    write: payload => native.invoke('save_workspace', { payload }),
  } : {
    read: () => localStorage.getItem(key),
    write: payload => localStorage.setItem(key, payload),
  };
  const name = byId('show-name');
  const shows = byId('saved-shows');
  const status = byId('library-status');
  const rundown = window.timeCubeRundown;
  const revisions = byId('show-revision');
  let state = { draft: null, shows: [] };
  let writes = Promise.resolve();
  let ready = false;

  function selectedShow() {
    return state.shows.find(show => show.id === shows.value);
  }
  function updateRevisions() {
    const available = selectedShow()?.revisions || [];
    const label = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' });
    revisions.replaceChildren(...available.map((entry, index) =>
      item(label.format(entry.at), String(index))));
    byId('snapshot-tools').hidden = !available.length;
  }

  function updateList(selected) {
    shows.replaceChildren(new Option('Select a saved show', ''));
    for (const show of state.shows) shows.add(item(show.template ? `${show.title} · Template` : show.title, show.id));
    shows.value = selected ?? '';
    updateRevisions();
  }

  function persist(success) {
    const payload = JSON.stringify(state);
    writes = writes.then(async () => {
      try {
        await persistence.write(payload);
        status.textContent = success;
      } catch (error) {
        status.textContent = `Could not save workspace. ${error}`;
      }
    });
  }

  function draft() {
    return { title: name.value.trim() || 'Untitled show', plannedStart: byId('show-start').value, cues: rundown.read(), stageData: rundown.readStages?.(false) };
  }

  function checkpoint() {
    return { ...draft(), run: rundown.checkpoint(), stageData: rundown.readStages?.(true) };
  }

  function saveDraft() {
    if (!ready || window.timeCubeRehearsal) return;
    state.draft = checkpoint();
    persist('Draft autosaved');
  }

  function saveShow(asCopy, template = false) {
    if (!ready || window.timeCubeRehearsal) return;
    const selected = asCopy ? null : selectedShow();
    const prior = selected && {
      title: selected.title, cues: selected.cues, plannedStart: selected.plannedStart, stageData: selected.stageData, at: Date.now(),
    };
    const show = {
      ...draft(), id: selected?.id ?? crypto.randomUUID(), template: selected?.template ?? template,
      revisions: prior ? [prior, ...(selected.revisions || [])].slice(0, 6) : [],
    };
    state.shows = selected ? state.shows.map(item => item.id === show.id ? show : item) :
      [...state.shows, show];
    state.draft = checkpoint();
    updateList(show.id);
    persist(`Saved ${show.title}`);
  }

  name.addEventListener('change', saveDraft);
  window.addEventListener('timecube:rundown-change', saveDraft);
  byId('save-show').addEventListener('click', () => saveShow(false));
  byId('save-copy').addEventListener('click', () => saveShow(true));
  byId('save-template').addEventListener('click', () => saveShow(true, true));
  shows.addEventListener('change', updateRevisions);

  function openShow(show) {
    if (!ready || !show || window.timeCubeRehearsal) return;
    try {
      if (show.stageData) rundown.loadStages(show.stageData);
      else if (rundown.loadStages) rundown.loadStages({ selected: 'main', stages: [{
        id: 'main', name: 'Main stage', cues: show.cues, plannedStart: show.plannedStart,
      }] });
      else rundown.load(show.cues);
      name.value = show.title;
      byId('show-start').value = show.plannedStart || '';
      state.draft = checkpoint();
      if (show.template) updateList();
      persist(`Loaded ${show.title} · Ready`);
    } catch (error) {
      status.textContent = error.message;
    }
  }
  byId('load-show').addEventListener('click', () => openShow(selectedShow()));
  byId('load-revision').addEventListener('click', () =>
    openShow(selectedShow()?.revisions?.[Number(revisions.value)]));

  async function restore() {
    const panel = byId('show-library');
    panel.disabled = true;
    const table = byId('rows');
    table.inert = true;
    byId('add').disabled = true;
    byId('open').disabled = true;
    byId('start').inert = true;
    byId('show-start').disabled = true;
    try {
      const raw = await persistence.read();
      if (raw) {
        const data = JSON.parse(raw);
        if (!Array.isArray(data.shows)) throw new Error('Invalid show library');
        const clean = show => ({
          ...show,
          title: typeof show.title === 'string' ? show.title : 'Untitled show',
          cues: window.timeCubeRundown.validate(show.cues),
          revisions: Array.isArray(show.revisions) ? show.revisions.filter(entry =>
            Number.isFinite(entry?.at) && Math.abs(entry.at) <= 8640000000000000 &&
            Array.isArray(entry.cues)).slice(0, 6) : [],
        });
        state = { draft: data.draft && clean(data.draft), shows: data.shows.map(clean) };
        if (state.draft) {
          if (state.draft.stageData) rundown.loadStages(state.draft.stageData, true);
          else rundown.restore(state.draft.cues, state.draft.run);
          name.value = state.draft.title;
          byId('show-start').value = state.draft.plannedStart || '';
        }
        updateList();
      }
      ready = true;
      status.textContent = state.draft?.run?.active ?
        'Active cue recovered on hold · Resume when ready' : 'Show library ready';
      panel.disabled = false;
    } catch (error) {
      status.textContent = `Could not restore the show library. ${error}`;
    } finally {
      table.inert = false;
      byId('add').disabled = false;
      byId('open').disabled = false;
      byId('start').inert = false;
      byId('show-start').disabled = false;
    }
  }

  restore();
})();
