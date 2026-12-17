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
    // One bounded, no-parameter mixer tree read is permitted for the separate type experiment.
    const typeRead = operation === 'direct' && args?.action === 'get' && args.root === 'mixer' &&
      args.max_nodes === 32 && args.max_depth === 1 && args.max_parameters === 0 &&
      args.include_parameters === false && Object.keys(args).length === 6;
    // Dedicated bounded, parameter-free tree read for the separate selected-slot experiment.
    const slotTreeRead = operation === 'direct' && args?.action === 'get' && args.root === 'selected_track' &&
      args.max_nodes === 128 && args.max_depth === 2 && args.max_parameters === 0 &&
      args.include_parameters === false && Object.keys(args).length === 6;
    if (!statusRead && !trackRead && !mixerRead && !typeRead && !slotTreeRead) return Promise.reject(err('REQUEST_NOT_ALLOWED'));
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

export function validateStatus(response) {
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

export function validateList(response) {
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

// Offline-match the mixer's shallow DirectAccess tree to an already validated track/list response.
// Host-reported unique_name is raw metadata, not a verified track type or plugin identification.
export function extractMixerTypes(response, channels) {
  const d = response?.data, limits = d?.limits, t = d?.truncation, nodes = d?.nodes;
  if (response?.status !== 'Ok' || d?.root !== 'mixer' || !Array.isArray(nodes) || nodes.length < 2 || nodes.length > 32 ||
      !Number.isSafeInteger(d.base_object_id) || limits?.max_nodes !== 32 || limits.max_depth !== 1 ||
      limits.max_parameters !== 0 || limits.include_parameters !== false || t?.queued_nodes_unvisited !== 0 ||
      t.node_limit_children !== 0 || t.nodes_with_truncated_parameters !== 0 ||
      !Number.isSafeInteger(t.depth_limit_children) || t.depth_limit_children < 0 || !Array.isArray(channels) || !channels.length)
    throw err('TYPE_SNAPSHOT_INCOMPLETE');
  const [root, ...children] = nodes;
  if (!root || root.depth !== 0 || root.parent_id !== -1 || root.object_id !== d.base_object_id ||
      nodes.some(n => !n || n.parameters_omitted !== true || !Array.isArray(n.parameters) || n.parameters.length !== 0))
    throw err('TYPE_SNAPSHOT_INVALID');
  const seen = new Map();
  for (let index = 0; index < children.length; index++) {
    const n = children[index];
    if (n.depth !== 1 || n.parent_id !== d.base_object_id || !Number.isSafeInteger(n.object_id) ||
        typeof n.unique_id !== 'string' || !n.unique_id || typeof n.unique_name !== 'string' ||
        !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(n.unique_name)) throw err('TYPE_SNAPSHOT_INVALID');
    const match = channels.filter(c => c.runtime_id === n.object_id && c.unique_id === n.unique_id);
    if (match.length !== 1) throw err('TYPE_SNAPSHOT_IDENTITY_MISMATCH');
    const channel = match[0], prior = seen.get(n.object_id);
    if (prior && (prior.unique_id !== n.unique_id || prior.unique_name !== n.unique_name))
      throw err('TYPE_SNAPSHOT_AMBIGUOUS');
    if (!prior && channel.bank_index !== index) throw err('TYPE_SNAPSHOT_IDENTITY_MISMATCH');
    seen.set(n.object_id, { unique_id: n.unique_id, unique_name: n.unique_name });
  }
  if (seen.size !== channels.length || channels.some(c => !seen.has(c.runtime_id)))
    throw err('TYPE_SNAPSHOT_IDENTITY_MISMATCH');
  return { types: channels.map(c => seen.get(c.runtime_id).unique_name),
    // Internal only: includes ephemeral IDs for comparing the two snapshots, never returned to console.
    fingerprint: JSON.stringify(children.map(n => [n.object_id, n.unique_id, n.unique_name])) };
}

const TYPE_REQUEST = Object.freeze({ action: 'get', root: 'mixer', max_nodes: 32, max_depth: 1,
  max_parameters: 0, include_parameters: false });

// Values are sequential, not atomic; title-derived project_epoch is not a project identity.
// The optional type experiment is synthetic-only; a previous flags-only version ran once on Windows.
export async function inspectWithReader(reader, { includeTypes = false } = {}) {
  try {
    // Same pipe connection: this client remains active between status and track reads.
    // A successful status cannot authenticate the broker, lock the project, or undo handshake side effects.
    const driverEpoch = validateStatus(await reader.request('status', {}));
    const first = validateList(await reader.request('track', { action: 'list' }));
    if (first.selected.driver_epoch !== driverEpoch) throw err('DRIVER_EPOCH_CHANGED');
    const firstTypes = includeTypes ? extractMixerTypes(await reader.request('direct', TYPE_REQUEST), first.channels) : null;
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
    if (includeTypes) {
      const finalTypes = extractMixerTypes(await reader.request('direct', TYPE_REQUEST), last.channels);
      if (firstTypes.fingerprint !== finalTypes.fingerprint) throw err('TYPE_SNAPSHOT_CHANGED');
      observations.forEach((observation, i) => { observation.raw_unique_name = firstTypes.types[i]; });
    }
    return { status: 'observed', observations, notes: [
      'Read-only samples of mixer channels only; values may be stale, incomplete, or change between reads.',
      ...(includeTypes ? ['Raw unique names are host-reported metadata, not independently verified track or plugin types.'] : []),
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
