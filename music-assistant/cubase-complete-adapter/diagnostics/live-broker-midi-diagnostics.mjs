// One user-authorized broker diagnostics read. Does not start a server or request project mutations.
// The existing broker may start loopMIDI, perform MIDI handshakes/retries and update logs/state.
// Named-pipe peer identity is not authenticated; output never authorizes a later action.
import net from 'node:net';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const BROKER_PIPE_PATH = String.raw`\\.\pipe\CubaseCompleteMcp.v2`;
const RELEASE = 'montag-pulse-290f2c9-3c7c126c';
const DRIVER_BUILD = '783dae30054f3ff4be4ea77eea8c2b9d4f2f605db797e74fa5e54b81b65f4527';
const MAX_BYTES = 2 * 1024 * 1024;
const fail = code => Object.assign(new Error(code), { code });
const flag = value => value === true ? true : value === false ? false : null;
const knownConnection = new Set(['ready', 'driver_contract_mismatch', 'loopmidi_missing', 'loopmidi_start_failed', 'ports_missing', 'cubase_restart_required', 'driver_handshake_timeout']);
const knownAutostart = new Set(['ready_existing', 'loopmidi_missing', 'invalid_executable', 'autostart_cooldown', 'process_running_ports_missing', 'autostart_disabled', 'loopmidi_start_failed', 'started_ports_ready', 'ports_timeout', 'not_checked']);

function midiError(value) {
  if (value === null || value === undefined) return { kind: 'none_reported' };
  if (typeof value !== 'string') return { kind: 'unrecognized' };
  if (value.startsWith('Required loopMIDI ports were not found.')) return { kind: 'required_ports_not_found' };
  const match = /^(midiInOpen|midiOutOpen|midiInStart|midiInPrepareHeader|midiInAddBuffer) failed with MMRESULT (\d{1,10})\.$/.exec(value);
  if (!match) return { kind: 'unrecognized' };
  const number = Number(match[2]);
  if (!Number.isSafeInteger(number) || number > 4294967295) return { kind: 'unrecognized' };
  return { kind: 'winmm_failure', operation: match[1], mmresult: number };
}

export function summarize(response, id) {
  if (!response || response.id !== id || response.status !== 'Ok' || !response.data ||
      response.data.status?.status !== 'Ok' || !response.data.status.data || typeof response.data.status.data !== 'object') throw fail('DIAGNOSTICS_RESPONSE_INVALID');
  const d = response.data, s = d.status.data;
  return {
    status: 'observed',
    cubase_running: flag(s.cubase_running),
    window_title_matches_expected: s.window_title === 'Cubase Pro Проект - MCP-DRUM-TEST',
    broker_release_matches_expected: d.broker_release_id === RELEASE,
    midi_input_available: flag(s.midi_input_available), midi_output_available: flag(s.midi_output_available),
    driver_online: flag(s.driver_online),
    connection_state: knownConnection.has(s.connection_state) ? s.connection_state : 'unrecognized',
    loopmidi_process_running: flag(s.loopmidi_process_running),
    loopmidi_autostart_attempted: flag(s.loopmidi_autostart_attempted),
    loopmidi_autostart_result: knownAutostart.has(s.loopmidi_autostart_result) ? s.loopmidi_autostart_result : 'unrecognized',
    cubase_restart_required: flag(s.cubase_restart_required),
    driver_contract_version: Number.isSafeInteger(s.driver_contract_version) && s.driver_contract_version >= 0 && s.driver_contract_version <= 999 ? s.driver_contract_version : null,
    driver_build_matches_expected: s.driver_build_id === DRIVER_BUILD,
    midi_last_error: midiError(d.midi_last_error),
    notes: ['Last MIDI error may be absent or stale; one snapshot is not atomic.', 'Release and window title do not authenticate the pipe peer or prove project identity.', 'No permission for project changes is implied.']
  };
}

// Test injects a fake duplex stream; the CLI connects only to the fixed local Windows pipe.
export function queryOnce(socket, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const id = randomUUID().replaceAll('-', '');
    let done = false, sent = false, buffer = Buffer.alloc(0);
    const timer = setTimeout(() => finish(fail('BROKER_TIMEOUT')), timeoutMs);
    function finish(error, result) {
      if (done) return;
      done = true; clearTimeout(timer); socket.destroy();
      if (error) reject(error); else resolve(result);
    }
    socket.on('connect', () => {
      if (sent) return finish(fail('DUPLICATE_CONNECT'));
      sent = true;
      const payload = Buffer.from(JSON.stringify({ id, operation: 'diagnostics', arguments: { action: 'status' }, client_protocol_version: 2 }), 'utf8');
      const frame = Buffer.alloc(4 + payload.length); frame.writeUInt32BE(payload.length, 0); payload.copy(frame, 4);
      socket.write(frame, error => { if (error) finish(fail('BROKER_WRITE_ERROR')); });
    });
    socket.on('data', chunk => {
      if (!sent || !Buffer.isBuffer(chunk)) return finish(fail('BROKER_RESPONSE_INVALID'));
      if (buffer.length + chunk.length > MAX_BYTES + 4) return finish(fail('BROKER_RESPONSE_TOO_LARGE'));
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length < 4) return;
      const length = buffer.readUInt32BE(0);
      if (!length || length > MAX_BYTES) return finish(fail('BROKER_RESPONSE_INVALID'));
      if (buffer.length < 4 + length) return;
      if (buffer.length !== 4 + length) return finish(fail('BROKER_RESPONSE_INVALID'));
      try { finish(null, summarize(JSON.parse(buffer.subarray(4).toString('utf8')), id)); }
      catch (error) { finish(error?.code === 'DIAGNOSTICS_RESPONSE_INVALID' ? error : fail('BROKER_RESPONSE_INVALID')); }
    });
    socket.on('error', error => {
      const known = new Set(['ENOENT', 'EACCES', 'EPERM', 'EBUSY', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT']);
      const code = known.has(error?.code) ? error.code : 'OTHER';
      finish(fail(`BROKER_${sent ? 'IO' : 'CONNECT'}_${code}`));
    });
    socket.on('end', () => finish(fail('BROKER_CLOSED')));
    socket.on('close', () => finish(fail('BROKER_CLOSED')));
  });
}

async function main() {
  if (process.platform !== 'win32' || process.argv.length !== 3 || process.argv[2] !== '--authorized-broker-diagnostics') throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const result = await queryOnce(net.createConnection(BROKER_PIPE_PATH));
  console.log(JSON.stringify(result, null, 2));
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(error.code) ? error.code : 'UNEXPECTED_ERROR';
    console.error(JSON.stringify({ status: 'stopped', reason: code, retry_automatically: false }));
    process.exitCode = 1;
  });
}
