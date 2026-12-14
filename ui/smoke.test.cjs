const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
function setup(){
 let now=0;
 const nodes=new Map();
 function node(){return {textContent:'',value:'',children:[],classList:{toggle(){}},setAttribute(){},appendChild(x){this.children.push(x);return x},append(x){this.children.push(x)},replaceChildren(){this.children=[]}}}
 const document={getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)},createElement:node};
 const context=vm.createContext({document,window:{dispatchEvent(){}},Event:function(){},performance:{now:()=>now},setInterval(){},console});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'app.js'),'utf8'),context);
 return {window:context.window,rundown:context.window.timeCubeRundown,get:id=>document.getElementById(id),advance:ms=>{now+=ms;vm.runInContext('tick()',context)}};
}
test('operator countdown, hold, resume and finish',()=>{
 const a=setup();assert.equal(a.get('start').disabled,true);
 a.get('add').onclick();assert.equal(a.get('clock').textContent,'05:00');
 a.get('start').onclick();a.advance(1000);assert.equal(a.get('clock').textContent,'04:59');
 a.get('hold').onclick();a.advance(10000);assert.equal(a.get('clock').textContent,'04:59');
 a.get('start').onclick();a.advance(300000);assert.equal(a.get('clock').textContent,'−00:01');
 a.get('next').onclick();assert.equal(a.get('current').textContent,'No cue selected');
});

test('saves a running cue checkpoint and restores on hold without advancing',()=>{
 const a=setup();a.get('add').onclick();a.get('add').onclick();
 a.get('start').onclick();a.advance(1000);a.get('next').onclick();
 a.get('start').onclick();a.advance(2000);
 const b=setup();
 b.rundown.restore(a.rundown.read(), a.rundown.checkpoint());
 assert.equal(b.get('clock').textContent,'04:58');
 assert.equal(b.rundown.actuals()[0].actual,1000);
 b.advance(10000);
 assert.equal(b.get('clock').textContent,'04:58');
 assert.equal(b.get('start').disabled,false);
 assert.equal(b.get('hold').disabled,true);
 b.get('start').onclick();b.advance(1000);
 assert.equal(b.get('clock').textContent,'04:57');
});

test('rehearsal finishes cues in isolation and restores live actuals',()=>{
 const a=setup();a.get('add').onclick();a.get('add').onclick();
 a.get('start').onclick();a.advance(1500);a.get('next').onclick();
 a.get('rehearsal').onclick();
 assert.equal(a.rundown.actuals().length,0);
 a.get('start').onclick();a.advance(2500);
 a.get('rehearsal').onclick();
 assert.equal(a.rundown.checkpoint().index,1);
 assert.equal(a.rundown.actuals()[0].actual,1500);
 assert.equal(a.rundown.checkpoint().active,false);
});
test('stage timers run independently and reopening a staged show holds every active cue',()=>{
 const a=setup();
 a.get('add').onclick();a.get('start').onclick();a.advance(1000);
 a.get('add-stage').onclick();
 a.get('add').onclick();a.get('start').onclick();a.advance(2000);
 assert.equal(a.get('clock').textContent,'04:58');
 a.get('stage-select').value='main';a.get('stage-select').onchange();
 assert.equal(a.get('clock').textContent,'04:57');
 const saved=a.rundown.readStages(true);
 const b=setup();b.rundown.loadStages(saved,true);b.advance(10000);
 assert.equal(b.get('clock').textContent,'04:57');
 b.get('stage-select').value='stage-2';b.get('stage-select').onchange();
 assert.equal(b.get('clock').textContent,'04:58');
});

test('outgoing OSC cue only fires on the first live start',()=>{
 const a=setup();const sent=[];
 a.window.timeCubeSendCue=address=>sent.push(address);
 a.rundown.load([{name:'Go',minutes:2,oscCue:'/lights/go'}]);
 assert.deepEqual(sent,[]);
 a.get('start').onclick();a.advance(1000);
 a.get('hold').onclick();a.get('start').onclick();
 assert.deepEqual(sent,['/lights/go']);
 a.get('next').onclick();
 a.get('rehearsal').onclick();a.get('start').onclick();
 assert.deepEqual(sent,['/lights/go']);
});
