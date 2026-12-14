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
 const context=vm.createContext({document,performance:{now:()=>now},setInterval(){},console});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'app.js'),'utf8'),context);
 return {get:id=>document.getElementById(id),advance:ms=>{now+=ms;vm.runInContext('tick()',context)}};
}
test('operator countdown, hold, resume and finish',()=>{
 const a=setup();assert.equal(a.get('start').disabled,true);
 a.get('add').onclick();assert.equal(a.get('clock').textContent,'05:00');
 a.get('start').onclick();a.advance(1000);assert.equal(a.get('clock').textContent,'04:59');
 a.get('hold').onclick();a.advance(10000);assert.equal(a.get('clock').textContent,'04:59');
 a.get('start').onclick();a.advance(300000);assert.equal(a.get('clock').textContent,'−00:01');
 a.get('next').onclick();assert.equal(a.get('current').textContent,'No cue selected');
});
