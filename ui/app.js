'use strict';
const $=id=>document.getElementById(id);
let cues=[], actuals=[], index=0, elapsed=0, started=null, display=null;
const time=()=>elapsed+(started===null?0:performance.now()-started);
const format=ms=>{const n=Math.ceil(Math.abs(ms)/1000);return (ms<0?'−':'')+String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')};
function validateCues(items) {
  if (!Array.isArray(items) || items.length > 10000 || !items.every(c =>
    c && typeof c.name === 'string' && Number.isFinite(c.minutes) &&
    c.minutes >= 0 && c.minutes <= 1440)) {
    throw new Error('Invalid rundown');
  }
  return items.map(c => ({ name: c.name, minutes: c.minutes }));
}
function loadCues(items) {
  if (started !== null || elapsed > 0) throw new Error('Finish the active cue before loading');
  cues = validateCues(items);
  actuals = [];
  index = 0;
  elapsed = 0;
  started = null;
  render();
}
function rundownChanged() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('timecube:rundown-change'));
}
if (typeof window !== 'undefined') {
  window.timeCubeTransport = () => ({
    remaining: cues[index] ? cues[index].minutes * 60000 - time() : 0,
    running: started !== null,
    cue: cues[index]?.name || '',
  });
  window.timeCubeRundown = { read: () => validateCues(cues), validate: validateCues, load: loadCues, actuals: () => actuals.slice() };
}
function render(){
 $('rows').replaceChildren();
 cues.forEach((c,i)=>{
 const tr=document.createElement('tr');if(i===index)tr.className='active';
 const cell=()=>tr.appendChild(document.createElement('td'));
 cell().textContent=i+1;
 const name=document.createElement('input');name.value=c.name;name.setAttribute('aria-label','Cue name');name.disabled=i<index||i===index&&(started!==null||elapsed>0);name.onchange=()=>{c.name=name.value;tick();rundownChanged()};cell().append(name);
 const duration=document.createElement('input');duration.type='number';duration.min='0';duration.max='1440';duration.step='0.1';duration.value=c.minutes;duration.disabled=name.disabled;duration.setAttribute('aria-label','Duration in minutes');duration.onchange=()=>{c.minutes=Math.max(0,Math.min(1440,Number(duration.value)||0));duration.value=c.minutes;tick();rundownChanged()};cell().append(duration);
 cell().textContent=i<index?'Completed':i===index?(started!==null?'Running':elapsed>0?'Held':'Ready'):'Pending';
 const del=document.createElement('button');del.textContent='Remove';del.disabled=name.disabled;del.onclick=()=>{cues.splice(i,1);render();rundownChanged()};cell().append(del);$('rows').append(tr);
 });tick();
}
function tick(){
 const c=cues[index], remaining=c?c.minutes*60000-time():0;
 if (typeof window !== 'undefined' && window.publishConfidence) {
   window.publishConfidence({
     remaining, running: started !== null, messages: window.timeCubeMessages?.(),
     current: (c?.name || '').slice(0, 300),
     next: (cues[index+1]?.name || '').slice(0, 300),
   });
 }
 $('clock').textContent=format(remaining);$('clock').classList.toggle('over',remaining<0);
 $('current').textContent=c?.name||'No cue selected';$('upnext').textContent=cues[index+1]?.name||'—';
 $('start').disabled=!c||started!==null;$('hold').disabled=started===null;$('next').disabled=!c||(started===null&&elapsed===0);
 if(display&&!display.closed){try{display.document.getElementById('clock').textContent=format(remaining);display.document.getElementById('clock').style.color=remaining<0?'#ff7777':'#69d7ef';display.document.getElementById('cue').textContent=c?.name||'Waiting'}catch{display=null}}
}
$('add').onclick=()=>{if(cues.length===10000)return;cues.push({name:'New cue',minutes:5});render();rundownChanged()};
$('start').onclick=()=>{if(cues[index]&&started===null){started=performance.now();render()}};
$('hold').onclick=()=>{if(started!==null){elapsed=time();started=null;render()}};
$('next').onclick=()=>{if(cues[index]&&(started!==null||elapsed>0)){const cue=cues[index];actuals.push({name:cue.name,planned:cue.minutes*60000,actual:time()});index++;elapsed=0;started=null;render()}};
$('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify({version:1,cues},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='timecube-show.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
$('open').onchange=async()=>{try{if(started!==null||elapsed>0)throw Error('Finish the active cue before loading');const data=JSON.parse(await $('open').files[0].text());if(data.version!==1)throw Error('Invalid rundown');loadCues(data.cues);rundownChanged();$('status').textContent='Rundown loaded · Ready'}catch(e){$('status').textContent=e.message}finally{$('open').value=''}};
$('display').onclick=()=>{display=window.open('','timecube-confidence','width=800,height=500');if(!display){$('status').textContent='Display popup blocked';return}display.document.open();display.document.write('<!doctype html><title>Confidence display</title><body style="background:#101318;color:#e8edf5;text-align:center;font: bold 6vw system-ui"><div id="clock" style="font-size:20vw"></div><div id="cue"></div></body>');display.document.close();tick()};
setInterval(tick,100);render();
