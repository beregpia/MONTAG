// Fake duplex and synthetic replies only; no Cubase, broker, MIDI, GUI, network or file writes.
import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';
import { BROKER_PIPE_PATH, queryOnce, summarize } from '../music-assistant/cubase-complete-adapter/diagnostics/live-broker-midi-diagnostics.mjs';
// Compare independent character codes so the Windows namespace cannot be accidentally overescaped.
assert.deepEqual(Array.from(BROKER_PIPE_PATH, x => x.charCodeAt(0)), [
  92, 92, 46, 92, 112, 105, 112, 101, 92,
  ...Array.from('CubaseCompleteMcp.v2', x => x.charCodeAt(0))
]);
const status = { cubase_running: true, window_title: 'Cubase Pro Проект - MCP-DRUM-TEST', midi_input_available: true,
  midi_output_available: true, driver_online: false, connection_state: 'driver_handshake_timeout',
  loopmidi_process_running: true, loopmidi_autostart_attempted: false, loopmidi_autostart_result: 'ready_existing',
  cubase_restart_required: false, driver_contract_version: null, driver_build_id: null };
const response = id => ({ id, status: 'Ok', data: { status: { status: 'Ok', data: status },
  broker_release_id: 'montag-pulse-290f2c9-3c7c126c', midi_last_error: 'midiInOpen failed with MMRESULT 4.',
  paths: { private: 'MUST_NOT_BE_EXPOSED' }, event_state: { title: 'PRIVATE' } } });
const expected = summarize(response('id'), 'id');
assert.equal(expected.midi_last_error.kind, 'winmm_failure');
assert.equal(expected.midi_last_error.operation, 'midiInOpen');
assert.equal(expected.midi_last_error.mmresult, 4);
assert.equal(expected.driver_online, false);
assert.equal(expected.window_title_matches_expected, true);
assert.equal(expected.broker_release_matches_expected, true);
assert(!JSON.stringify(expected).includes('PRIVATE'));
assert(!JSON.stringify(expected).includes('MUST_NOT_BE_EXPOSED'));
assert.throws(() => summarize(response('wrong'), 'id'), /DIAGNOSTICS_RESPONSE_INVALID/);
assert.equal(summarize({ ...response('id'), data: { ...response('id').data, midi_last_error: 'Private Path' } }, 'id').midi_last_error.kind, 'unrecognized');
assert.equal(summarize({ ...response('id'), data: { ...response('id').data, midi_last_error: null } }, 'id').midi_last_error.kind, 'none_reported');
assert.equal(summarize({ ...response('id'), data: { ...response('id').data, midi_last_error: 'Required loopMIDI ports were not found. Secret' } }, 'id').midi_last_error.kind, 'required_ports_not_found');

class FakeSocket extends Duplex {
  constructor(mode) {
    super(); this.mode = mode; this.frames = [];
    process.nextTick(() => this.emit(mode === 'connect-error' ? 'error' : 'connect',
      ...(mode === 'connect-error' ? [Object.assign(new Error('private'), { code: 'ENOENT' })] : [])));
  }
  _read() {}
  _write(chunk, encoding, callback) {
    this.frames.push(Buffer.from(chunk));
    const request = JSON.parse(chunk.subarray(4).toString());
    assert.equal(chunk.readUInt32BE(0), chunk.length - 4);
    assert.equal(request.operation, 'diagnostics');
    assert.deepEqual(request.arguments, { action: 'status' });
    assert.equal(request.client_protocol_version, 2);
    assert.equal(Object.hasOwn(request, 'confirmation_id'), false);
    if (this.mode === 'never') { callback(); return; }
    if (this.mode === 'io-error') { process.nextTick(() => this.emit('error', Object.assign(new Error('private'), { code: 'EPIPE' }))); callback(); return; }
    const result = response(this.mode === 'wrong' ? 'bad' : request.id);
    const body = Buffer.from(JSON.stringify(result));
    const frame = Buffer.alloc(4 + body.length); frame.writeUInt32BE(body.length); body.copy(frame, 4);
    process.nextTick(() => { this.push(frame.subarray(0, 3)); this.push(frame.subarray(3)); });
    callback();
  }
}
const fake = new FakeSocket('valid');
const observed = await queryOnce(fake, 2000);
assert.equal(fake.frames.length, 1);
assert.equal(observed.midi_last_error.mmresult, 4);
await assert.rejects(() => queryOnce(new FakeSocket('wrong'), 2000), /DIAGNOSTICS_RESPONSE_INVALID/);
await assert.rejects(() => queryOnce(new FakeSocket('connect-error'), 2000), /BROKER_CONNECT_ENOENT/);
await assert.rejects(() => queryOnce(new FakeSocket('io-error'), 2000), /BROKER_IO_EPIPE/);
await assert.rejects(() => queryOnce(new FakeSocket('never'), 20), /BROKER_TIMEOUT/);
console.log('PASS: synthetic broker diagnostics over fake duplex; no Cubase, broker, MIDI, GUI or network');
