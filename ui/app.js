'use strict';
const $=id=>document.getElementById(id);
let cues=[], actuals=[], index=0, elapsed=0, started=null, active=false, display=null;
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
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(c.fixedStart) && Number.isFinite(Date.parse(c.fixedStart))))) {
    throw new Error('Invalid rundown');
  }
  return items.map(c => {
    const item = { name: c.name, minutes: c.minutes };
    if (c.fixedStart) item.fixedStart = c.fixedStart;
    return item;
  });
}
function loadCues(items) {
  if (active) throw new Error('Finish the active cue before loading');
  cues = validateCues(items);
  actuals = [];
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
    if (!window.timeCubeRehearsal && active) {
      $('status').textContent = 'Finish the live cue before entering rehearsal.';
      return;
    }
    window.timeCubeRehearsal = !window.timeCubeRehearsal;
    if (window.timeCubeRehearsal) {
      rehearsalBackup = { cues: validateCues(cues), run: window.timeCubeRundown.checkpoint() };
      loadCues(rehearsalBackup.cues);
    } else if (rehearsalBackup) {
      active = false;
      window.timeCubeRundown.restore(rehearsalBackup.cues, rehearsalBackup.run);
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
    actuals: () => actuals.slice(),
    checkpoint: () => ({ index, elapsed: time(), active, actuals: actuals.slice() }),
    restore(items, checkpoint) {
      loadCues(items);
      if (!checkpoint) return;
      const valid = Number.isInteger(checkpoint.index) && checkpoint.index >= 0 &&
        checkpoint.index <= cues.length && Number.isFinite(checkpoint.elapsed) &&
        checkpoint.elapsed >= 0 && typeof checkpoint.active === 'boolean' &&
        (!checkpoint.active || checkpoint.index < cues.length) &&
        Array.isArray(checkpoint.actuals) && checkpoint.actuals.length === checkpoint.index &&
        checkpoint.actuals.every(entry => entry && typeof entry.name === 'string' &&
          Number.isFinite(entry.actual) && entry.actual >= 0 &&
          Number.isFinite(entry.planned) && entry.planned >= 0);
      if (!valid) return;
      index = checkpoint.index;
      actuals = checkpoint.actuals.slice();
      active = checkpoint.active;
      elapsed = active ? checkpoint.elapsed : 0;
      render();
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
 $('current').textContent=c?.name||'No cue selected';$('upnext').textContent=cues[index+1]?.name||'—';
 $('start').disabled=!c||started!==null||(typeof window!=='undefined'&&Boolean(window.timeCubeStandby));$('hold').disabled=started===null;$('next').disabled=!c||!active;
 if(display&&!display.closed){try{display.document.getElementById('clock').textContent=format(remaining);display.document.getElementById('clock').style.color=remaining<0?'#ff7777':'#69d7ef';display.document.getElementById('cue').textContent=c?.name||'Waiting'}catch{display=null}}
}
$('undo-edit').onclick = () => {
  if (active || !editHistory.length) return;
  cues = editHistory.pop();
  render();
  rundownChanged();
};
$('show-start').onchange = () => { forecastSecond = -1; tick(); rundownChanged(); };
$('add').onclick=()=>{if(cues.length===10000)return;rememberEdit();cues.push({name:'New cue',minutes:5});render();rundownChanged()};
$('start').onclick=()=>{if(cues[index]&&started===null&&!(typeof window!=='undefined'&&Boolean(window.timeCubeStandby))){started=performance.now();active=true;editHistory.length=0;render();rundownChanged()}};
$('hold').onclick=()=>{if(started!==null){elapsed=time();started=null;render();rundownChanged()}};
$('next').onclick=()=>{if(cues[index]&&active){const cue=cues[index];actuals.push({name:cue.name,planned:cue.minutes*60000,actual:time()});index++;elapsed=0;started=null;active=false;render();rundownChanged()}};
$('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,cues,plannedStart:$('show-start').value},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='timecube-show.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('open').onchange=async()=>{try{if(active)throw Error('Finish the active cue before loading');const data=JSON.parse(await $('open').files[0].text());if(data.version!==1)throw Error('Invalid rundown');loadCues(data.cues);$('show-start').value=typeof data.plannedStart==='string'?data.plannedStart:'';forecastSecond=-1;tick();rundownChanged();$('status').textContent='Rundown loaded · Ready'}catch(e){$('status').textContent=e.message}finally{$('open').value=''}};
$('display').onclick=()=>{display=window.open('','timecube-confidence','width=800,height=500');if(!display){$('status').textContent='Display popup blocked';return}display.document.open();display.document.write('<!doctype html><title>Confidence display</title><body style="background:#101318;color:#e8edf5;text-align:center;font: bold 6vw system-ui"><div id="clock" style="font-size:20vw"></div><div id="cue"></div></body>');display.document.close();tick()};
setInterval(tick,100);
setInterval(() => { if (started !== null) rundownChanged(); }, 5000);
render();
