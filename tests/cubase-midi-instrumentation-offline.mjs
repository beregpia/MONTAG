// Offline-only prototype tests; mocks do not demonstrate Cubase behavior or MIDI transport.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { instrumentForOfflineTesting } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-handler-instrumentation-offline.mjs';

const source = fs.readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs', import.meta.url), 'utf8');
function portion(begin, end) {
  const start = source.indexOf(begin); const stop = source.indexOf(end, start);
  assert.ok(start >= 0 && stop > start); return source.slice(start, stop);
}
const sample = portion('function sendEnvelope(', '\nfunction decodeChunk(') + '\n' +
  portion('midiInput.mOnSysex = function', '\n\npage.mOnActivate = function');
const instrumented = instrumentForOfflineTesting(sample);
assert.throws(() => instrumentForOfflineTesting(instrumented), /uninstrumented/);
assert.throws(() => instrumentForOfflineTesting(sample.replace('midiInput.mOnSysex', 'other.mOnSysex')), /anchor/);
assert.throws(() => instrumentForOfflineTesting(sample + '\n' + sample), /anchor/);

function simulate(script, mode, rounds = 1) {
  const events = [], logs = [], output = [];
  const sandbox = {
    runtime: { device: null, sessionId: 7 }, midiInput: {},
    midiOutput: { sendMidi(_device, data) { events.push('send'); if (mode === 'send-fails') throw Error('send'); output.push(data); } },
    MAX_LOGICAL_BYTES: 10000, CHUNK_BYTES: 2048,
    utf8Encode: () => [1], encodeChunk: () => ['wire'],
    decodeChunk: () => { events.push('decode'); if (mode === 'bad-frame') throw Error('bad'); return {}; },
    acceptChunk: () => { events.push('reassemble'); return mode === 'partial' ? null : { payload: [] }; },
    utf8Decode: () => mode === 'bad-envelope' ? '{}' : '{"operation":"system.hello"}',
    dispatch: () => { events.push('dispatch'); if (mode === 'dispatch-fails') throw Error('dispatch'); sandbox.sendEnvelope(2, 1, 1, {}); },
    fail: (_frame, code) => { events.push('fail:' + code); if (mode === 'fail-fails') throw Error('fail'); sandbox.sendEnvelope(5, 1, 1, {}); },
    console: { log(message) { if (mode === 'console-fails') throw Error('no console'); logs.push(message); } },
  };
  vm.runInNewContext(script, sandbox, { timeout: 1000 });
  for (let i = 0; i < rounds; i++) sandbox.midiInput.mOnSysex({}, []);
  return { events, logs, output };
}
for (const mode of ['ok', 'partial', 'bad-frame', 'bad-envelope', 'dispatch-fails', 'send-fails', 'console-fails']) {
  const original = simulate(sample, mode), changed = simulate(instrumented, mode);
  assert.deepEqual(changed.events, original.events, mode + ': events changed');
  assert.deepEqual(changed.output, original.output, mode + ': output changed');
}
const ok = simulate(instrumented, 'ok');
assert.deepEqual(ok.logs, ['MONTAG_OFFLINE_PROBE callback', 'MONTAG_OFFLINE_PROBE envelope', 'MONTAG_OFFLINE_PROBE hello', 'MONTAG_OFFLINE_PROBE send-attempt', 'MONTAG_OFFLINE_PROBE send-returned']);
assert.deepEqual(simulate(instrumented, 'partial').logs, ['MONTAG_OFFLINE_PROBE callback']);
assert.deepEqual(simulate(instrumented, 'bad-frame').logs, ['MONTAG_OFFLINE_PROBE callback', 'MONTAG_OFFLINE_PROBE parse-error', 'MONTAG_OFFLINE_PROBE send-attempt', 'MONTAG_OFFLINE_PROBE send-returned']);
assert.ok(simulate(instrumented, 'send-fails').logs.includes('MONTAG_OFFLINE_PROBE dispatch-error'));
assert.ok(!simulate(instrumented, 'send-fails').logs.includes('MONTAG_OFFLINE_PROBE send-returned'));
const repeated = simulate(instrumented, 'ok', 10);
assert.equal(repeated.logs.length, 15, 'each static marker capped at three');
assert.equal(repeated.events.filter(x => x === 'dispatch').length, 10, 'limiting logs must not limit events');
assert.ok(repeated.logs.every(line => /^MONTAG_OFFLINE_PROBE (callback|envelope|hello|send-attempt|send-returned)$/.test(line)));
console.log('PASS: offline instrumentation anchors, behavior, markers, failures, and rate limits');
