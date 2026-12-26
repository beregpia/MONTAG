// Offline mocked callback tests for a hello-only prototype; no Cubase or MIDI access.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { instrumentHelloOnlyForOfflineTesting } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-handler-instrumentation-offline.mjs';
const source = readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs', import.meta.url), 'utf8');
function portion(begin, end) { const i=source.indexOf(begin), j=source.indexOf(end,i); assert.ok(i>=0&&j>i); return source.slice(i,j); }
const sample=portion('function sendEnvelope(', '\nfunction decodeChunk(')+'\n'+portion('midiInput.mOnSysex = function','\n\npage.mOnActivate = function');
const changed = instrumentHelloOnlyForOfflineTesting(sample);
let request, dispatched=[];
const sandbox={midiInput:{},runtime:{},decodeChunk:()=>({}),acceptChunk:()=>({payload:[]}),utf8Decode:()=>JSON.stringify({operation:request}),dispatch:(_frame,env)=>dispatched.push(env.operation),fail:()=>{throw Error('unexpected');},console:{log:()=>{}}};
vm.runInNewContext(changed,sandbox,{timeout:1000});
for (const name of ['system.hello','status.get','transport.set','command.execute','track.set','mixer.set','plugin.set','direct.set','project.set','SYSTEM.HELLO','']) {
  request=name; sandbox.midiInput.mOnSysex({},[]);
}
assert.deepEqual(dispatched,['system.hello']);
assert.throws(()=>instrumentHelloOnlyForOfflineTesting(changed));
console.log('PASS: hello-only callback dispatch with mocked mutation requests; no live Cubase');
