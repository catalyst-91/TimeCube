'use strict';
const $=id=>document.getElementById(id);
let cues=[], actuals=[], index=0, elapsed=0, started=null, active=false, display=null;
const otherStages = new Map();
let stageId = 'main';
let stageName = 'Main stage';
let audit = [];
let forecastCells = [];
let forecastSecond = -1;
const editHistory = [];
const localClock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const time=()=>elapsed+(started===null?0:performance.now()-started);
const format=ms=>{const n=Math.ceil(Math.abs(ms)/1000);return (ms<0?'−':'')+String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')};
function validateCues(items) {
  if (!Array.isArray(items) || items.length > 10000 || !items.every(c =>
    c && typeof c.name === 'string' && Number.isFinite(c.minutes) &&
    c.minutes >= 0 && c.minutes <= 1440 &&
    (c.fixedStart === undefined || typeof c.fixedStart === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(c.fixedStart) && Number.isFinite(Date.parse(c.fixedStart))) &&
    (c.oscCue === undefined || typeof c.oscCue === 'string' && /^\/[a-zA-Z0-9_/-]{1,95}$/.test(c.oscCue)) &&
    (c.media === undefined || ['ppt', 'video'].includes(c.media)) &&
    (c.mediaStatus === undefined || ['needed', 'received', 'tested'].includes(c.mediaStatus)) &&
    (c.notes === undefined || typeof c.notes === 'string' && c.notes.length <= 500))) {
    throw new Error('Invalid rundown');
  }
  return items.map(c => {
    const item = { name: c.name, minutes: c.minutes };
    if (c.fixedStart) item.fixedStart = c.fixedStart;
    if (c.oscCue) item.oscCue = c.oscCue;
    if (c.media) item.media = c.media;
    if (c.mediaStatus) item.mediaStatus = c.mediaStatus;
    if (c.notes) item.notes = c.notes;
    return item;
  });
}
function checkpointFor(stage) {
  return {
    index: stage.index,
    elapsed: stage.elapsed + (stage.started === null ? 0 : performance.now() - stage.started),
    active: stage.active,
    actuals: stage.actuals.slice(),
    audit: stage.audit.slice(),
  };
}

function currentStage() {
  return { id: stageId, name: stageName, cues, actuals, audit, index, elapsed, started, active,
    plannedStart: $('show-start').value };
}

function emptyStage(id, name, items = [], plannedStart = '') {
  return { id, name, cues: validateCues(items), plannedStart, index: 0, elapsed: 0,
    started: null, active: false, actuals: [], audit: [] };
}

function anyStageActive() {
  return active || [...otherStages.values()].some(stage => stage.active);
}

function readStages(withCheckpoints) {
  return {
    selected: stageId,
    stages: [currentStage(), ...otherStages.values()].map(stage => ({
      id: stage.id, name: stage.name, cues: validateCues(stage.cues), plannedStart: stage.plannedStart,
      run: withCheckpoints ? checkpointFor(stage) : undefined,
    })),
  };
}

function restoreCheckpoint(stage, checkpoint) {
  if (!checkpoint) return stage;
  const valid = Number.isInteger(checkpoint.index) && checkpoint.index >= 0 &&
    checkpoint.index <= stage.cues.length && Number.isFinite(checkpoint.elapsed) &&
    checkpoint.elapsed >= 0 && typeof checkpoint.active === 'boolean' &&
    (!checkpoint.active || checkpoint.index < stage.cues.length) &&
    Array.isArray(checkpoint.actuals) && checkpoint.actuals.length === checkpoint.index &&
    checkpoint.actuals.every(entry => entry && typeof entry.name === 'string' &&
      Number.isFinite(entry.actual) && entry.actual >= 0 &&
      Number.isFinite(entry.planned) && entry.planned >= 0);
  if (!valid) return stage;
  const savedAudit = Array.isArray(checkpoint.audit) ? checkpoint.audit.filter(entry =>
    entry && typeof entry.event === 'string' && typeof entry.cue === 'string' &&
    Number.isFinite(entry.at) && Math.abs(entry.at) <= 8640000000000000).slice(-2000) : [];
  return { ...stage, index: checkpoint.index, actuals: checkpoint.actuals.slice(), audit: savedAudit,
    active: checkpoint.active, elapsed: checkpoint.active ? checkpoint.elapsed : 0 };
}

function updateStageChoices() {
  const select = $('stage-select');
  select.replaceChildren();
  for (const stage of [currentStage(), ...otherStages.values()]) {
    const option = document.createElement('option');
    option.value = stage.id;
    option.textContent = stage.name;
    select.append(option);
  }
  select.value = stageId;
  $('stage-name').value = stageName;
}

function showStage(stage) {
  ({ id: stageId, name: stageName, cues, actuals, audit, index, elapsed, started, active } = stage);
  $('show-start').value = stage.plannedStart;
  editHistory.length = 0;
  updateStageChoices();
  render();
}

function validateStages(pack, includeRuns) {
  if (!pack || !Array.isArray(pack.stages) || !pack.stages.length || pack.stages.length > 12) {
    throw new Error('Invalid stages');
  }
  const stages = new Map();
  let total = 0;
  for (const data of pack.stages) {
    if (!data || typeof data.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(data.id) ||
        stages.has(data.id) || typeof data.name !== 'string' || !data.name.trim() || data.name.length > 60) {
      throw new Error('Invalid stage definition');
    }
    const stage = emptyStage(data.id, data.name, data.cues, typeof data.plannedStart === 'string' ? data.plannedStart : '');
    total += stage.cues.length;
    if (total > 10000) throw new Error('The show exceeds 10,000 cues');
    stages.set(stage.id, includeRuns ? restoreCheckpoint(stage, data.run) : stage);
  }
  if (!stages.has(pack.selected)) throw new Error('Invalid selected stage');
  return stages;
}

function loadStages(pack, includeRuns = false) {
  if (anyStageActive()) throw new Error('Finish active cues before loading another show');
  const stages = validateStages(pack, includeRuns);
  const selected = stages.get(pack.selected);
  otherStages.clear();
  for (const [id, stage] of stages) if (id !== selected.id) otherStages.set(id, stage);
  showStage(selected);
}
function loadCues(items) {
  if (active) throw new Error('Finish the active cue before loading');
  const replacement = validateCues(items);
  const otherCount = [...otherStages.values()].reduce((total, stage) => total + stage.cues.length, 0);
  if (replacement.length + otherCount > 10000) throw new Error('The show exceeds 10,000 cues');
  cues = replacement;
  actuals = [];
  audit = [];
  editHistory.length = 0;
  index = 0;
  elapsed = 0;
  started = null;
  active = false;
  render();
}
function rundownChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('timecube:rundown-change'));
}
if (typeof window !== 'undefined') {
  let rehearsalBackup;
  $('rehearsal').onclick = () => {
    if (window.timeCubeStandby) {
      $('status').textContent = 'Disconnect from the primary before starting rehearsal.';
      return;
    }
    if (!window.timeCubeRehearsal && anyStageActive()) {
      $('status').textContent = 'Finish the live cue before entering rehearsal.';
      return;
    }
    window.timeCubeRehearsal = !window.timeCubeRehearsal;
    if (window.timeCubeRehearsal) {
      rehearsalBackup = readStages(true);
      loadStages(rehearsalBackup);
    } else if (rehearsalBackup) {
      active = false;
      otherStages.clear();
      loadStages(rehearsalBackup, true);
      rehearsalBackup = undefined;
    }
    for (const id of ['show-library', 'show-start', 'open', 'import-csv', 'message-panel']) {
      $(id).inert = window.timeCubeRehearsal;
    }
    $('rehearsal').textContent = window.timeCubeRehearsal ? 'Exit rehearsal' : 'Enter rehearsal';
    $('status').textContent = window.timeCubeRehearsal ?
      'Rehearsal · Show changes and external output are suspended' : 'Live rundown restored';
    window.dispatchEvent(new Event('timecube:rehearsal-change'));
    render();
  };
  window.timeCubeTransport = () => ({
    remaining: cues[index] ? cues[index].minutes * 60000 - time() : 0,
    running: started !== null,
    cue: cues[index]?.name || '',
  });
  window.timeCubeRundown = {
    read: () => validateCues(cues), validate: validateCues, load: loadCues,
    actuals: () => actuals.slice(), audit: () => audit.slice(),
    checkpoint: () => checkpointFor(currentStage()), anyStageActive, readStages, loadStages,
    restore(items, checkpoint) {
      loadCues(items);
      showStage(restoreCheckpoint(currentStage(), checkpoint));
    },
  };
}
function rememberEdit() {
  if (active) return;
  editHistory.push(validateCues(cues));
  if (editHistory.length > 20) editHistory.shift();
}

function updateProjection(remaining) {
  if (typeof window === 'undefined' || !window.timeCubeProject) return;
  const now = Date.now();
  const second = Math.floor(now / 1000);
  if (second === forecastSecond) return;
  forecastSecond = second;
  const anchor = Date.parse($('show-start').value);
  const forecast = window.timeCubeProject(cues, index, now, anchor, active, remaining);
  forecastCells.forEach((cell, position) => {
    const cue = forecast[position - index];
    const next = !cue ? '—' : cue.start === null ? 'In progress' :
      `${localClock.format(cue.start)}${cue.lateBy ? ` · +${Math.ceil(cue.lateBy / 60000)} min` : ''}`;
    if (cell.textContent !== next) cell.textContent = next;
    cell.classList.toggle('schedule-conflict', Boolean(cue?.lateBy));
  });
}
function render(){
 $('rows').replaceChildren();
 forecastCells = [];
 forecastSecond = -1;
 cues.forEach((c,i)=>{
 const tr=document.createElement('tr');if(i===index)tr.className='active';
 const cell=()=>tr.appendChild(document.createElement('td'));
 cell().textContent=i+1;
 const name=document.createElement('input');name.value=c.name;name.setAttribute('aria-label','Cue name');name.disabled=i<index||i===index&&active;name.onchange=()=>{rememberEdit();c.name=name.value;tick();rundownChanged()};cell().append(name);
 const duration=document.createElement('input');duration.type='number';duration.min='0';duration.max='1440';duration.step='0.1';duration.value=c.minutes;duration.disabled=name.disabled;duration.setAttribute('aria-label','Duration in minutes');duration.onchange=()=>{rememberEdit();c.minutes=Math.max(0,Math.min(1440,Number(duration.value)||0));duration.value=c.minutes;forecastSecond=-1;tick();rundownChanged()};cell().append(duration);
 const fixed = document.createElement('input');
 fixed.type = 'datetime-local';
 fixed.setAttribute('aria-label', 'Fixed start');
 fixed.value = c.fixedStart || '';
 fixed.disabled = name.disabled;
 fixed.onchange = () => {
   if (fixed.value && !Number.isFinite(Date.parse(fixed.value))) return;
   rememberEdit();
   if (fixed.value) c.fixedStart = fixed.value;
   else delete c.fixedStart;
   forecastSecond = -1;
   tick();
   rundownChanged();
 };
 cell().append(fixed);
 forecastCells.push(cell());
 const detail = document.createElement('details');
 const summary = document.createElement('summary');
 summary.textContent = c.media ? `${c.media === 'ppt' ? 'PPT' : 'Video'} · ${c.mediaStatus || 'needed'}` : 'Cue details';
 detail.append(summary);
 const media = document.createElement('select');
 media.setAttribute('aria-label', 'Media type');
 const mediaStatus = document.createElement('select');
 mediaStatus.setAttribute('aria-label', 'Media status');
 const options = (select, choices, current) => {
   for (const [value, label] of choices) {
     const option = document.createElement('option');
     option.value = value;
     option.textContent = label;
     select.append(option);
   }
   select.value = current;
   select.disabled = name.disabled;
 };
 options(media, [['', 'No media'], ['ppt', 'PowerPoint'], ['video', 'Video']], c.media || '');
 options(mediaStatus, [['needed', 'Needed'], ['received', 'Received'], ['tested', 'Tested']], c.mediaStatus || 'needed');
 mediaStatus.disabled = name.disabled || !c.media;
 const updateMedia = () => {
   rememberEdit();
   if (media.value) {
     c.media = media.value;
     c.mediaStatus = mediaStatus.value;
   } else {
     delete c.media;
     delete c.mediaStatus;
   }
   mediaStatus.disabled = name.disabled || !c.media;
   summary.textContent = c.media ? `${c.media === 'ppt' ? 'PPT' : 'Video'} · ${c.mediaStatus}` : 'Cue details';
   if (summary.dataset) summary.dataset.mediaStatus = c.mediaStatus || '';
   rundownChanged();
 };
 media.onchange = updateMedia;
 mediaStatus.onchange = updateMedia;
 if (summary.dataset) summary.dataset.mediaStatus = c.mediaStatus || '';
 const notes = document.createElement('input');
 notes.setAttribute('aria-label', 'Cue notes');
 notes.placeholder = 'Operator notes';
 notes.maxLength = 500;
 notes.value = c.notes || '';
 notes.disabled = name.disabled;
 notes.onchange = () => { rememberEdit(); c.notes = notes.value; rundownChanged(); };
 const osc = document.createElement('input');
 osc.setAttribute('aria-label', 'OSC cue address');
 osc.placeholder = '/osc/address';
 osc.maxLength = 96;
 osc.value = c.oscCue || '';
 osc.disabled = name.disabled;
 osc.onchange = () => {
   const address = osc.value.trim();
   if (address && !/^\/[a-zA-Z0-9_/-]{1,95}$/.test(address)) {
     osc.value = c.oscCue || '';
     $('status').textContent = 'Enter a valid OSC address starting with /';
     return;
   }
   rememberEdit();
   if (address) c.oscCue = address;
   else delete c.oscCue;
   rundownChanged();
 };
 for (const control of [media, mediaStatus, notes, osc]) detail.append(control);
 cell().append(detail);
 cell().textContent=i<index?'Completed':i===index?(started!==null?'Running':active?'Held':'Ready'):'Pending';
 const del=document.createElement('button');del.textContent='Remove';del.disabled=name.disabled;del.onclick=()=>{rememberEdit();cues.splice(i,1);render();rundownChanged()};cell().append(del);$('rows').append(tr);
 });tick();
}
function tick(){
 const c=cues[index], remaining=c?c.minutes*60000-time():0;
 updateProjection(remaining);
 $('undo-edit').disabled = active || !editHistory.length;
 if (typeof window !== 'undefined' && !window.timeCubeRehearsal && window.publishConfidence) {
   window.publishConfidence({
     remaining, running: started !== null, messages: window.timeCubeMessages?.(),
     current: (c?.name || '').slice(0, 300),
     next: (cues[index+1]?.name || '').slice(0, 300),
   });
 }
 $('clock').textContent=format(remaining);$('clock').classList.toggle('over',remaining<0);
 $('cue-notes').textContent=c?.notes||'';
 $('current').textContent=c?.name||'No cue selected';$('upnext').textContent=cues[index+1]?.name||'—';
 $('start').disabled=!c||started!==null||(typeof window!=='undefined'&&Boolean(window.timeCubeStandby));$('hold').disabled=started===null;$('next').disabled=!c||!active;
 if(display&&!display.closed){try{display.document.getElementById('clock').textContent=format(remaining);display.document.getElementById('clock').style.color=remaining<0?'#ff7777':'#69d7ef';display.document.getElementById('cue').textContent=c?.name||'Waiting'}catch{display=null}}
}
$('stage-select').onchange = () => {
  const selected = otherStages.get($('stage-select').value);
  if (!selected) return;
  otherStages.set(stageId, currentStage());
  otherStages.delete(selected.id);
  showStage(selected);
  rundownChanged();
};
$('stage-name').onchange = () => {
  stageName = $('stage-name').value.trim().slice(0, 60) || stageName;
  updateStageChoices();
  rundownChanged();
};
$('add-stage').onclick = () => {
  if (otherStages.size >= 11) {
    $('status').textContent = 'A show can hold up to 12 stages.';
    return;
  }
  let count = otherStages.size + 2;
  while (otherStages.has(`stage-${count}`) || stageId === `stage-${count}`) count++;
  otherStages.set(stageId, currentStage());
  showStage(emptyStage(`stage-${count}`, `Stage ${count}`));
  rundownChanged();
};
$('undo-edit').onclick = () => {
  if (active || !editHistory.length) return;
  cues = editHistory.pop();
  render();
  rundownChanged();
};
$('show-start').onchange = () => { forecastSecond = -1; tick(); rundownChanged(); };
$('add').onclick=()=>{if(cues.length+[...otherStages.values()].reduce((total,stage)=>total+stage.cues.length,0)>=10000)return;rememberEdit();cues.push({name:'New cue',minutes:5});render();rundownChanged()};
function record(event) {
  audit.push({ event, cue: cues[index]?.name || '', at: Date.now() });
  if (audit.length > 2000) audit.shift();
}

$('start').onclick = () => {
  const cue = cues[index];
  if (!cue || started !== null || (typeof window !== 'undefined' && window.timeCubeStandby)) return;
  const firstStart = !active;
  started = performance.now();
  active = true;
  editHistory.length = 0;
  record(firstStart ? 'Start' : 'Resume');
  if (firstStart && cue.oscCue && typeof window !== 'undefined' && !window.timeCubeRehearsal) {
    window.timeCubeSendCue?.(cue.oscCue);
  }
  render();
  rundownChanged();
};
$('hold').onclick = () => {
  if (started === null) return;
  elapsed = time();
  started = null;
  record('Hold');
  render();
  rundownChanged();
};
$('next').onclick = () => {
  if (!cues[index] || !active) return;
  const cue = cues[index];
  record('Finish');
  actuals.push({ name: cue.name, planned: cue.minutes * 60000, actual: time() });
  index++;
  elapsed = 0;
  started = null;
  active = false;
  render();
  rundownChanged();
};
$('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({version:2,stageData:readStages(false)},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='timecube-show.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('open').onchange = async () => {
  try {
    if (anyStageActive()) throw new Error('Finish active cues before opening another show');
    const file = $('open').files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) throw new Error('Show file exceeds 8 MiB');
    const data = JSON.parse(await file.text());
    if (data.version === 2) {
      loadStages(data.stageData);
    } else if (data.version === 1) {
      loadStages({ selected: 'main', stages: [{
        id: 'main', name: 'Main stage', cues: data.cues, plannedStart: data.plannedStart,
      }] });
    } else {
      throw new Error('Invalid rundown');
    }
    rundownChanged();
    $('status').textContent = 'Rundown loaded · Ready';
  } catch (error) {
    $('status').textContent = error.message;
  } finally {
    $('open').value = '';
  }
};
$('display').onclick=()=>{if(window.timeCubeOpenDisplay){window.timeCubeOpenDisplay();return}display=window.open('','timecube-confidence','width=800,height=500');if(!display){$('status').textContent='Display popup blocked';return}display.document.open();display.document.write('<!doctype html><title>Confidence display</title><body style="background:#101318;color:#e8edf5;text-align:center;font: bold 6vw system-ui"><div id="clock" style="font-size:20vw"></div><div id="cue"></div></body>');display.document.close();tick()};
setInterval(tick,100);
setInterval(() => {
  if (started !== null || [...otherStages.values()].some(stage => stage.started !== null)) rundownChanged();
}, 5000);
updateStageChoices();
render();
