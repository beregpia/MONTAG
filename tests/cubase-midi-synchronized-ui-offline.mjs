// Fake DOM, fake MIDI and fake status endpoint only: no browser, real MIDI or Cubase.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {startPassiveMonitor,TARGET_PORT} from '../music-assistant/cubase-complete-adapter/diagnostics/midi-passive-monitor-core.mjs';
import {makeOfflineCoordinator} from '../music-assistant/cubase-complete-adapter/diagnostics/midi-observation-sync-offline.mjs';
const original=readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/midi-synchronized-monitor-ui.mjs',import.meta.url),'utf8');
const script=original.replace("import { startPassiveMonitor } from './midi-passive-monitor-core.mjs';",'').replace("import { makeOfflineCoordinator } from './midi-observation-sync-offline.mjs';",'');assert.notEqual(original,script);
function fixture(){
 const elements=Object.fromEntries(['start','query','stop','notice','result'].map(id=>[id,{disabled:true,textContent:'',handlers:{},addEventListener(e,f){this.handlers[e]=f;}}]));
 const port={name:TARGET_PORT,type:'input',state:'connected',connection:'closed',opens:0,closes:0,async open(){this.opens++;this.connection='open';},async close(){this.closes++;this.connection='closed';}};
 const access={sysexEnabled:true,inputs:new Map([['x',port]])};let accessCalls=0,fetchCalls=0;
 const win={addEventListener(){}};
 const sandbox={document:{getElementById:id=>elements[id],querySelector:()=>({content:'a'.repeat(32)})},window:win,AbortController,setTimeout,clearTimeout,startPassiveMonitor,makeOfflineCoordinator,
  navigator:{async requestMIDIAccess(){accessCalls++;return access;}},fetch:async(url,opts)=>{fetchCalls++;assert.equal(url,'/query');assert.equal(opts.method,'POST');assert.equal(opts.headers['X-Montag-Token'],'a'.repeat(32));port.onmidimessage({data:[0xf0,0x7d,0x43,0x42,1,0xf7]});return {ok:true,async json(){return {status:'observed'};}};}};
 vm.runInNewContext(script,sandbox,{timeout:1000});return {elements,port,accessCalls:()=>accessCalls,fetchCalls:()=>fetchCalls};
}
let f=fixture();assert.equal(f.accessCalls(),0);assert.equal(f.fetchCalls(),0);
await f.elements.query.handlers.click();assert.equal(f.fetchCalls(),0);
await f.elements.start.handlers.click();assert.equal(f.accessCalls(),1);assert.equal(f.elements.query.disabled,false);
await f.elements.query.handlers.click();assert.equal(f.fetchCalls(),1);const report=JSON.parse(f.elements.result.textContent);assert.equal(report.status,'observed');assert.equal(report.observer_ready_at_boundaries,true);assert.equal(report.counter_delta.candidate_complete_sysex,1);assert.equal(f.port.closes,1);
await f.elements.query.handlers.click();await f.elements.start.handlers.click();assert.equal(f.fetchCalls(),1);assert.equal(f.accessCalls(),1);
const actualNow=Date.now;let clock=100000;Date.now=()=>clock;
try { f=fixture();await f.elements.start.handlers.click();clock+=60001;await f.elements.query.handlers.click();assert.equal(f.fetchCalls(),0);assert.equal(JSON.parse(f.elements.result.textContent).status,'not_started');assert.equal(f.port.closes,1); } finally {Date.now=actualNow;}
console.log('PASS: synchronized fake UI requires readiness, sends once and stops on expiry');
