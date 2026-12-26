// Synthetic in-process and local TCP tests only: no Windows, Cubase, real broker, MIDI or Nexus.
import assert from 'node:assert/strict';
import net from 'node:net';
import { makeReader } from '../music-assistant/cubase-complete-adapter/diagnostics/inspect-mixer-selection-readonly.mjs';
import { inspectSelectedSlot, inspectTree } from '../music-assistant/cubase-complete-adapter/diagnostics/inspect-selected-slot-experimental.mjs';

const handle = 'tgt_' + 'a'.repeat(32);
const status = () => ({ cubase_running: true, cubase_version: '15.0.6', broker_online: true, driver_online: true,
  connection_state: 'ready', broker_release_id: 'montag-experimental-a5f8cf0', release_mismatch: false,
  pipe_protocol_version: 2, driver_contract_version: 2,
  driver_build_id: 'b9f9d53adc68337f35104e7172daae98d333fe227556bfa1d00a75b7524a1384', driver_epoch: 3,
  midi_input_available: true, midi_output_available: true, loopmidi_process_running: true,
  loopmidi_autostart_attempted: false, cubase_restart_required: false });
const list = () => ({ scope: 'vst_mixer', bank_truncated: false, available_channel_count: 1,
  selected: { unique_id: 'fake-track', project_epoch: 'fake-epoch', driver_epoch: 3 },
  channels: [{ unique_id: 'fake-track', runtime_id: 20, bank_index: 0, handle, project_epoch: 'fake-epoch', driver_epoch: 3 }] });
const node = (id, parent_id, depth, unique_name, unique_id, title) => ({ object_id: id, parent_id, depth,
  unique_name, unique_id, title, parameters_omitted: true, parameters: [], parameter_total: 0 });
const tree = () => ({ root: 'selected_track', base_object_id: 1, truncated: true,
  limits: { max_nodes: 128, max_depth: 2, max_parameters: 0, include_parameters: false },
  truncation: { queued_nodes_unvisited: 0, node_limit_children: 0, depth_limit_children: 4, nodes_with_truncated_parameters: 0 },
  nodes: [node(1, -1, 0, 'Synth', 'fake-track', 'private track'),
    node(2, 1, 1, 'Slot', 'fake-slot-id', 'slot'), node(3, 1, 1, 'Inserts', 'fake-inserts', 'inserts'),
    node(4, 2, 2, 'fake-plugin-class', 'fake-plugin-id', 'Fictional plugin')] });
const query = { action: 'get', root: 'selected_track', max_nodes: 128, max_depth: 2, max_parameters: 0, include_parameters: false };

async function fakeRun(change) {
  let trees = 0, lists = 0, statuses = 0, closed = false; const calls = [];
  const reader = { async request(op, args) {
    calls.push([op, structuredClone(args)]);
    if (op === 'direct') { assert.deepEqual(args, query); trees++; }
    if (op === 'track') lists++;
    if (op === 'status') statuses++;
    let reply = { status: 'Ok', data: op === 'status' ? status() : op === 'track' ? list() : tree() };
    if (change) reply = change(reply, op, { trees, lists, statuses });
    return reply;
  }, close() { closed = true; } };
  try { return { result: await inspectSelectedSlot(reader), calls }; }
  finally { assert.equal(closed, true); }
}
const { result, calls } = await fakeRun();
assert.deepEqual(calls.map(c => c[0]), ['status', 'track', 'direct', 'direct', 'track', 'status']);
assert.equal(result.status, 'observed'); assert.equal(result.verified, false); assert.equal(result.authorized, false);
assert.deepEqual(result.observation, { root_unique_name: 'Synth', slot_candidates: 1,
  candidate_children: [{ unique_name: 'fake-plugin-class', title: 'Fictional plugin' }],
  node_limit_children: 0, depth_limit_children: 4, truncated: true });
for (const secret of ['fake-track', 'private track', 'fake-slot-id', 'tgt_', 'fake-epoch']) assert.ok(!JSON.stringify(result).includes(secret));
const rejects = (change, code) => assert.rejects(fakeRun(change), e => e.code === code);
await rejects((r, op) => { if (op === 'direct') r.data.nodes[0].unique_id = 'other'; return r; }, 'TREE_SELECTION_MISMATCH');
await rejects((r, op, c) => { if (op === 'direct' && c.trees === 2) r.data.nodes[3].title = 'Different'; return r; }, 'TREE_CHANGED');
await rejects((r, op, c) => { if (op === 'track' && c.lists === 2) r.data.selected.project_epoch = r.data.channels[0].project_epoch = 'different'; return r; }, 'CONTEXT_CHANGED');
await rejects((r, op, c) => { if (op === 'status' && c.statuses === 2) r.data.driver_epoch = 4; return r; }, 'DRIVER_EPOCH_CHANGED');
await rejects((r, op) => { if (op === 'direct') r.data.nodes[3].parent_id = 999; return r; }, 'TREE_PARENT_INVALID');
await rejects((r, op) => { if (op === 'direct') r.data.nodes.push(node(5, 1, 1, 'Slot', 'other', 'slot')); return r; }, 'MULTIPLE_SLOT_CANDIDATES');
await rejects((r, op) => { if (op === 'direct') r.data.nodes[3].object_id = 2; return r; }, 'TREE_NODE_INVALID');
await rejects((r, op) => { if (op === 'direct') r.data.nodes[3].title = 'bad\ntext'; return r; }, 'TREE_NODE_INVALID');
await rejects((r, op) => { if (op === 'direct') r.data.limits.include_parameters = true; return r; }, 'TREE_RESPONSE_INVALID');
await rejects((r, op) => { if (op === 'status') r.data.driver_online = false; return r; }, 'HOST_STATUS_UNSUPPORTED_OR_UNREADY');
const truncated = tree(); truncated.truncation.node_limit_children = 7;
assert.equal(inspectTree({ status: 'Ok', data: truncated }, 'fake-track').summary.node_limit_children, 7);
const missing = tree(); missing.nodes.splice(3, 1); missing.truncation.node_limit_children = 7;
assert.deepEqual(inspectTree({ status: 'Ok', data: missing }, 'fake-track').summary.candidate_children, []);

// Exercise the production read-only request allowlist and framing against a local synthetic TCP peer.
const callsOnWire = [], sockets = new Set();
const server = net.createServer(socket => {
  sockets.add(socket); socket.on('close', () => sockets.delete(socket)); let pending = Buffer.alloc(0);
  socket.on('data', chunk => {
    pending = Buffer.concat([pending, chunk]);
    while (pending.length >= 4 && pending.length >= 4 + pending.readUInt32BE(0)) {
      const n = pending.readUInt32BE(0), request = JSON.parse(pending.subarray(4, n + 4)); pending = pending.subarray(n + 4);
      callsOnWire.push(request); const data = request.operation === 'status' ? status() : request.operation === 'track' ? list() : tree();
      const payload = Buffer.from(JSON.stringify({ id: request.id, status: 'Ok', data })); const frame = Buffer.alloc(payload.length + 4);
      frame.writeUInt32BE(payload.length); payload.copy(frame, 4); socket.write(frame.subarray(0, 2)); socket.write(frame.subarray(2));
    }
  });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const socket = net.createConnection(server.address().port, '127.0.0.1');
try {
  const reader = makeReader(socket);
  await assert.rejects(reader.request('direct', { ...query, max_nodes: 129 }), e => e.code === 'REQUEST_NOT_ALLOWED');
  await assert.rejects(reader.request('direct', { ...query, include_parameters: true }), e => e.code === 'REQUEST_NOT_ALLOWED');
  await assert.rejects(reader.request('plugin', { action: 'inspect_slot', object_id: 2 }), e => e.code === 'REQUEST_NOT_ALLOWED');
  await assert.rejects(reader.request('direct', { ...query, action: 'set' }), e => e.code === 'REQUEST_NOT_ALLOWED');
  assert.equal(callsOnWire.length, 0);
  const value = await inspectSelectedSlot(reader); assert.deepEqual(value, result);
  assert.deepEqual(callsOnWire.map(x => x.operation), ['status', 'track', 'direct', 'direct', 'track', 'status']);
  assert.ok(callsOnWire.filter(x => x.operation === 'direct').every(x => JSON.stringify(x.arguments) === JSON.stringify(query)));
} finally { socket.destroy(); for (const s of sockets) s.destroy(); await new Promise(resolve => server.close(resolve)); }
console.log('PASS: synthetic and local TCP mock only; no Windows, real broker, MIDI driver, Cubase or Nexus.');
