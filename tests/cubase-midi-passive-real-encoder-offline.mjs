// Compare the passive header classifier to the checked-in driver's JS encoder in an isolated VM.
// This does not test C# broker encoding, Windows MIDI, Cubase, or any live transport.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { hasHelloLikeHeader } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-passive-monitor-core.mjs';
const source=readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs',import.meta.url),'utf8');
const marker='private const string ProtocolRuntimeSource = """\n';
const i=source.indexOf(marker),j=source.indexOf('\n""";',i+marker.length);assert.ok(i>=0&&j>i);
const sandbox={};vm.runInNewContext(source.slice(i+marker.length,j),sandbox,{timeout:1000});
const text=JSON.stringify({operation:'system.hello',arguments:{client_nonce:'0'.repeat(32),min_protocol_version:2,max_protocol_version:2,driver_contract_version:2}});
const payload=Array.from(Buffer.from(text,'utf8'));
const hello=sandbox.encodeChunk(1,19,1,0,1,payload);assert.equal(hello.length,236);assert.equal(hasHelloLikeHeader(hello),true);
assert.equal(hasHelloLikeHeader(sandbox.encodeChunk(1,19,2,0,1,payload)),false);
sandbox.runtime.sessionId=17;assert.equal(hasHelloLikeHeader(sandbox.encodeChunk(1,19,1,0,1,payload)),false);
console.log('PASS: hello-like header agrees with existing mocked JS encoder; no live transport');
