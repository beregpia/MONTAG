// UI state test against mocked DOM and mocked Web MIDI. No browser or MIDI device involved.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { startPassiveMonitor, TARGET_PORT } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-passive-monitor-core.mjs';
const text=readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/midi-passive-monitor-ui.mjs',import.meta.url),'utf8');
const script=text.replace("import { startPassiveMonitor } from './midi-passive-monitor-core.mjs';",''); assert.notEqual(script,text);
const elements=Object.fromEntries(['start','stop','notice','result'].map(id=>[id,{id,disabled:false,textContent:'',handlers:{},addEventListener(event,handler){this.handlers[event]=handler;}}]));
const port={name:TARGET_PORT,type:'input',state:'connected',connection:'closed',opens:0,closes:0,async open(){this.opens++;this.connection='open';},async close(){this.closes++;this.connection='closed';}};
const access={sysexEnabled:true,inputs:new Map([['1',port]])};let requests=0;
const window={handlers:{},addEventListener(event,cb){this.handlers[event]=cb;}};
const sandbox={document:{getElementById:id=>elements[id]},window,AbortController,startPassiveMonitor,navigator:{async requestMIDIAccess(opts){requests++;assert.equal(opts.sysex,true);return access;}}};
vm.runInNewContext(script,sandbox,{timeout:1000});assert.equal(requests,0,'page load must not access MIDI');
await elements.start.handlers.click();assert.equal(requests,1);assert.equal(port.opens,1);assert.equal(elements.start.disabled,true);assert.equal(elements.stop.disabled,false);
port.onmidimessage({data:new Uint8Array([0xf0,0x7d,0x43,0x42,0,0xf7])});await new Promise(resolve=>setTimeout(resolve,150));assert.equal(JSON.parse(elements.result.textContent).counts.candidate_complete_sysex,1);
await elements.start.handlers.click();assert.equal(requests,1,'second click must not reopen');
await elements.stop.handlers.click();assert.equal(port.closes,1);assert.equal(JSON.parse(elements.result.textContent).stop_reason,'user');assert.equal(elements.stop.disabled,true);
window.handlers.pagehide();assert.equal(port.closes,1);
console.log('PASS: mock UI waits for a click, opens only once, shows counters and stops');
