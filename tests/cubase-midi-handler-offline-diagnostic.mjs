// Offline only: exercise the actual generated driver's SysEx callback body with controlled mocks.
// No MIDI, Cubase, broker, network, driver files or project are accessed. A mock is not a Cubase test.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const generator = readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs', import.meta.url), 'utf8');
const startMarker = 'midiInput.mOnSysex = function (activeDevice, message) {';
const endMarker = '\n\npage.mOnActivate = function';
assert.equal(generator.split(startMarker).length, 2, 'expected exactly one callback');
const start = generator.indexOf(startMarker);
const end = generator.indexOf(endMarker, start);
assert.ok(end > start, 'expected callback terminator');
const callback = generator.slice(start, end);

function run(options = {}) {
  const trace = [];
  const emitted = [];
  const complete = { payload: [42] };
  const sandbox = {
    midiInput: {}, runtime: {},
    decodeChunk(message) { trace.push('decode'); if (options.decodeError) throw new Error('bad frame'); return { payload: message }; },
    acceptChunk() { trace.push('reassemble'); return options.partial ? null : complete; },
    utf8Decode() { trace.push('utf8'); return options.badEnvelope ? '{}' : '{"operation":"system.hello"}'; },
    dispatch() { trace.push('dispatch'); if (options.dispatchError) throw new Error('send failed'); emitted.push('response'); },
    fail(frame, code) { trace.push('fail:' + code); if (options.failError) throw new Error('fail send failed'); emitted.push(code); },
    console: { log() { trace.push('console'); } },
  };
  vm.runInNewContext(callback, sandbox, { timeout: 1000 });
  // Wrapper records only that the mock host called the callback; it does not observe real Cubase.
  trace.push('callback');
  sandbox.midiInput.mOnSysex({ id: 'mock-device' }, [0xf0, 0xf7]);
  assert.equal(sandbox.runtime.device.id, 'mock-device');
  return { trace, emitted };
}

assert.deepEqual(run(), { trace: ['callback', 'decode', 'reassemble', 'utf8', 'dispatch'], emitted: ['response'] });
assert.deepEqual(run({ partial: true }), { trace: ['callback', 'decode', 'reassemble'], emitted: [] });
assert.deepEqual(run({ decodeError: true }), { trace: ['callback', 'decode', 'fail:PROTOCOL_ERROR'], emitted: ['PROTOCOL_ERROR'] });
assert.deepEqual(run({ badEnvelope: true }), { trace: ['callback', 'decode', 'reassemble', 'utf8', 'fail:PROTOCOL_ERROR'], emitted: ['PROTOCOL_ERROR'] });
assert.deepEqual(run({ dispatchError: true }), { trace: ['callback', 'decode', 'reassemble', 'utf8', 'dispatch', 'fail:OPERATION_FAILED'], emitted: ['OPERATION_FAILED'] });
assert.deepEqual(run({ dispatchError: true, failError: true }), { trace: ['callback', 'decode', 'reassemble', 'utf8', 'dispatch', 'fail:OPERATION_FAILED', 'console'], emitted: [] });
assert.deepEqual(run({ decodeError: true, failError: true }), { trace: ['callback', 'decode', 'fail:PROTOCOL_ERROR', 'console'], emitted: [] });
console.log('PASS: 7 mocked SysEx callback paths; no Cubase or MIDI access');
