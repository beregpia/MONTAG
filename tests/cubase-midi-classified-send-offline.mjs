// Offline only: verify response logging survives startup event marker exhaustion.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { instrumentHelloOnlyForOfflineTesting, classifySendMarkersForOfflineTesting } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-handler-instrumentation-offline.mjs';
const src=readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs',import.meta.url),'utf8');
function part(a,b){const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i);return src.slice(i,j);}
const source=part('function sendEnvelope(', '\nfunction decodeChunk(')+'\n'+part('midiInput.mOnSysex = function','\n\npage.mOnActivate = function');
const result=classifySendMarkersForOfflineTesting(instrumentHelloOnlyForOfflineTesting(source));
assert.throws(()=>classifySendMarkersForOfflineTesting(result),/Already classified/);
assert.throws(()=>classifySendMarkersForOfflineTesting(source),/anchor/);
const logs=[],sent=[];
const sandbox={midiInput:{},runtime:{device:{}},KIND:{event:3,response:2,nack:5},MAX_LOGICAL_BYTES:1000,CHUNK_BYTES:2048,
 utf8Encode:()=>[1],encodeChunk:(kind)=>[kind],midiOutput:{sendMidi:(_d,msg)=>sent.push(msg)},console:{log:m=>logs.push(m)}};
vm.runInNewContext(result,sandbox,{timeout:1000});
for(let i=0;i<10;i++) sandbox.sendEnvelope(3,0,0,{});
sandbox.sendEnvelope(2,1,1,{}); sandbox.sendEnvelope(5,1,1,{}); sandbox.sendEnvelope(8,1,1,{});
assert.equal(sent.length,13);
assert.equal(logs.filter(x=>x==='MONTAG_OFFLINE_PROBE send-event-attempt').length,3);
for (const kind of ['response','error','other']) for (const stage of ['attempt','returned'])
 assert.ok(logs.includes(`MONTAG_OFFLINE_PROBE send-${kind}-${stage}`));
assert.ok(logs.every(x=>/^MONTAG_OFFLINE_PROBE send-(event|response|error|other)-(attempt|returned)$/.test(x)));
console.log('PASS: classified outbound markers have separate rate limits; mocked sends only');
