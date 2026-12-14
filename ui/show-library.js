'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const native = window.__TAURI__?.core;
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
  let state = { draft: null, shows: [] };
  let writes = Promise.resolve();
  let ready = false;

  function updateList(selected) {
    shows.replaceChildren(new Option('Select a saved show', ''));
    for (const show of state.shows) shows.add(new Option(show.title, show.id));
    shows.value = selected ?? '';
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
    return { title: name.value.trim() || 'Untitled show', plannedStart: byId('show-start').value, cues: window.timeCubeRundown.read() };
  }

  function checkpoint() {
    return { ...draft(), run: window.timeCubeRundown.checkpoint() };
  }

  function saveDraft() {
    if (!ready) return;
    state.draft = checkpoint();
    persist('Draft autosaved');
  }

  function saveShow(asCopy) {
    if (!ready) return;
    const selected = asCopy ? null : state.shows.find(show => show.id === shows.value);
    const show = { ...draft(), id: selected?.id ?? crypto.randomUUID() };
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
  byId('load-show').addEventListener('click', () => {
    const show = state.shows.find(item => item.id === shows.value);
    if (!ready || !show) return;
    try {
      window.timeCubeRundown.load(show.cues);
      name.value = show.title;
      byId('show-start').value = show.plannedStart || '';
      state.draft = checkpoint();
      persist(`Loaded ${show.title} · Ready`);
    } catch (error) {
      status.textContent = error.message;
    }
  });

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
        });
        state = { draft: data.draft && clean(data.draft), shows: data.shows.map(clean) };
        if (state.draft) {
          window.timeCubeRundown.restore(state.draft.cues, state.draft.run);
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
