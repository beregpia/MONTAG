// Diagnostic only: sequential read requests to the already-running local Cubase Complete broker.
// Does not start a broker, send GUI input, request Cubase writes, or save response data.
// The broker's MIDI handshake may start loopMIDI if ports are unavailable; internal state/logging may change.
// The driver can retry reads internally; the pipe endpoint could be impersonated. Observations are not atomic.
// This script never authorizes a write and is NOT integrated with MCP or its broker.
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const PIPE = String.raw`\\.\pipe\CubaseCompleteMcp.v2`;
const MAX_REPLY_BYTES = 1024 * 1024;
const MAX_CHANNELS = 8;
const TIMEOUT_MS = 12000;
const EXPECTED_RELEASE = 'montag-experimental-a5f8cf0';
const EXPECTED_DRIVER_BUILD = 'b9f9d53adc68337f35104e7172daae98d333fe227556bfa1d00a75b7524a1384';
const err = code => Object.assign(new Error(code), { code });

// Test code may inject a stream; the executable entry point always uses the fixed Windows named pipe.
export function makeReader(socket) {
  let buffer = Buffer.alloc(0), pending = null, broken = false, connected = false;
  function fail(code) {
    broken = true;
    const task = pending; pending = null;
    if (task) { clearTimeout(task.timer); task.reject(err(code)); }
    socket.destroy();
  }
  socket.on('data', chunk => {
    if (!pending || broken) return fail('UNEXPECTED_PIPE_DATA');
    if (buffer.length + chunk.length > MAX_REPLY_BYTES + 4) return fail('RESPONSE_TOO_LARGE');
    buffer = Buffer.concat([buffer, chunk]);
    if (buffer.length < 4) return;
    const length = buffer.readUInt32BE(0);
    if (length === 0 || length > MAX_REPLY_BYTES) return fail('INVALID_RESPONSE_LENGTH');
    if (buffer.length < 4 + length) return;
    if (buffer.length !== 4 + length) return fail('EXTRA_PIPE_DATA');
    let response;
    try { response = JSON.parse(buffer.subarray(4).toString('utf8')); }
    catch { return fail('INVALID_RESPONSE_JSON'); }
    buffer = Buffer.alloc(0);
    if (!response || response.id !== pending.id) return fail('RESPONSE_ID_MISMATCH');
    const task = pending; pending = null; clearTimeout(task.timer); task.resolve(response);
  });
  socket.on('connect', () => { connected = true; });
  socket.on('error', error => {
    // Only emit a bounded set of system error codes, never paths or host-provided error text.
    const known = new Set(['ENOENT', 'EACCES', 'EPERM', 'EBUSY', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'ETIMEDOUT']);
    const code = known.has(error?.code) ? error.code : 'OTHER';
    fail(`PIPE_ERROR_${connected ? 'CONNECTED' : 'CONNECT'}_${code}`);
  });
  socket.on('end', () => { if (pending) fail('PIPE_ENDED'); });
  socket.on('close', () => { if (pending) fail('PIPE_CLOSED'); });

  function request(operation, args) {
    // A closed allowlist: the client cannot issue any mutation or arbitrary broker request.
    const statusRead = operation === 'status' && args && Object.keys(args).length === 0;
    const trackRead = operation === 'track' && args?.action === 'list' && Object.keys(args).length === 1;
    const mixerRead = operation === 'mixer' && args?.action === 'get' && args.parameter_tag === 4000 &&
      typeof args.target_handle === 'string' && /^tgt_[0-9a-f]{32}$/.test(args.target_handle) && Object.keys(args).length === 3;
    if (!statusRead && !trackRead && !mixerRead) return Promise.reject(err('REQUEST_NOT_ALLOWED'));
    if (broken || pending || socket.destroyed) return Promise.reject(err('PIPE_UNAVAILABLE'));
    const id = randomUUID().replaceAll('-', '');
    const payload = Buffer.from(JSON.stringify({ id, operation, arguments: args, client_protocol_version: 2 }), 'utf8');
    const frame = Buffer.alloc(4 + payload.length);
    frame.writeUInt32BE(payload.length, 0); payload.copy(frame, 4);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail('PIPE_TIMEOUT'), TIMEOUT_MS);
      pending = { id, resolve, reject, timer };
      socket.write(frame, error => { if (error && pending?.id === id) fail('PIPE_WRITE_ERROR'); });
    });
  }
  return { request, close: () => { broken = true; socket.destroy(); } };
}

function validateStatus(response) {
  const d = response?.data;
  if (response?.status !== 'Ok' || d?.cubase_running !== true || d.cubase_version !== '15.0.6' ||
      d.broker_online !== true || d.driver_online !== true || d.connection_state !== 'ready' ||
      d.broker_release_id !== EXPECTED_RELEASE || d.release_mismatch !== false ||
      d.pipe_protocol_version !== 2 || d.driver_contract_version !== 2 || d.driver_build_id !== EXPECTED_DRIVER_BUILD ||
      !Number.isSafeInteger(d.driver_epoch) || d.driver_epoch < 0 || d.midi_input_available !== true ||
      d.midi_output_available !== true || d.loopmidi_process_running !== true ||
      d.loopmidi_autostart_attempted !== false || d.cubase_restart_required !== false)
    throw err('HOST_STATUS_UNSUPPORTED_OR_UNREADY');
  return d.driver_epoch;
}

function validateList(response) {
  const d = response?.data;
  if (response?.status !== 'Ok' || !d || d.scope !== 'vst_mixer' || d.bank_truncated !== false ||
      !Array.isArray(d.channels) || d.channels.length === 0 || d.channels.length > MAX_CHANNELS ||
      d.available_channel_count !== d.channels.length || !d.selected || typeof d.selected.unique_id !== 'string' ||
      !d.selected.unique_id || typeof d.selected.project_epoch !== 'string' || !d.selected.project_epoch ||
      !Number.isSafeInteger(d.selected.driver_epoch) || d.selected.driver_epoch < 0)
    throw err('LIST_INCOMPLETE_OR_UNSUPPORTED');
  const ids = new Set(), handles = new Set(), objectIds = new Set(), indexes = new Set();
  for (const c of d.channels) {
    if (!c || typeof c.unique_id !== 'string' || !c.unique_id || !Number.isSafeInteger(c.runtime_id) || c.runtime_id <= 0 ||
        !Number.isSafeInteger(c.bank_index) || c.bank_index < 0 || typeof c.handle !== 'string' ||
        !/^tgt_[0-9a-f]{32}$/.test(c.handle) || c.project_epoch !== d.selected.project_epoch ||
        c.driver_epoch !== d.selected.driver_epoch || ids.has(c.unique_id) || handles.has(c.handle) ||
        objectIds.has(c.runtime_id) || indexes.has(c.bank_index)) throw err('AMBIGUOUS_CHANNEL_LIST');
    ids.add(c.unique_id); handles.add(c.handle); objectIds.add(c.runtime_id); indexes.add(c.bank_index);
  }
  if (!ids.has(d.selected.unique_id)) throw err('SELECTED_CHANNEL_NOT_IN_LIST');
  return d;
}

// Returns anonymous per-channel flags. Equal snapshots do not prove no intervening changes; title-derived project_epoch
// is not a project identity. Only read-only mocked use is tested on Linux; no real Windows/Cubase execution yet.
export async function inspectWithReader(reader) {
  try {
    // Same pipe connection: this client remains active between status and track reads.
    // A successful status cannot authenticate the broker, lock the project, or undo handshake side effects.
    const driverEpoch = validateStatus(await reader.request('status', {}));
    const first = validateList(await reader.request('track', { action: 'list' }));
    if (first.selected.driver_epoch !== driverEpoch) throw err('DRIVER_EPOCH_CHANGED');
    const observations = [];
    for (const c of first.channels) {
      const reply = await reader.request('mixer', { action: 'get', parameter_tag: 4000, target_handle: c.handle });
      const data = reply?.data;
      if (reply?.status !== 'Ok' || data?.fresh !== true || data.parameter_tag !== 4000 ||
          data.parameter_title !== 'Выбрано' || ![0, 1].includes(data.process_value) ||
          data.target_handle !== c.handle || data.target?.unique_id !== c.unique_id || data.target?.runtime_id !== c.runtime_id ||
          data.target?.bank_index !== c.bank_index || data.target?.relocated !== false ||
          data.object_id !== c.runtime_id) throw err('SELECTION_READ_UNAVAILABLE_OR_STALE');
      observations.push({ bank_index: c.bank_index, selected_flag: data.process_value,
        primary_candidate: c.unique_id === first.selected.unique_id });
    }
    const last = validateList(await reader.request('track', { action: 'list' }));
    const fingerprint = d => JSON.stringify({ epoch: d.selected.project_epoch, driver: d.selected.driver_epoch, selected: d.selected.unique_id,
      channels: d.channels.map(c => [c.bank_index, c.unique_id, c.runtime_id]) });
    if (fingerprint(first) !== fingerprint(last)) throw err('CONTEXT_CHANGED');
    return { status: 'observed', observations, notes: [
      'Read-only samples of mixer channels only; values may be stale, incomplete, or change between reads.',
      'No proof of full project selection, Nexus, identity, causality, or action safety.'
    ], verified: false, authorized: false };
  } finally { reader.close(); }
}

export function connectExistingBroker() {
  if (process.platform !== 'win32') throw err('WINDOWS_REQUIRED');
  // Register handlers immediately; never launch/restart the broker or retry.
  return makeReader(net.createConnection(PIPE));
}

async function run() {
  const reader = connectExistingBroker();
  const result = await inspectWithReader(reader);
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  run().catch(e => {
    console.error(JSON.stringify({ status: 'stopped', reason: typeof e.code === 'string' ? e.code : 'UNEXPECTED_ERROR',
      verified: false, authorized: false }));
    process.exitCode = 1;
  });
}
