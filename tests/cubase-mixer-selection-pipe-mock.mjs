import assert from 'node:assert/strict';
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { makeReader, inspectWithReader, extractMixerTypes } from '../music-assistant/cubase-complete-adapter/diagnostics/inspect-mixer-selection-readonly.mjs';

// Only synthetic local TCP peers: no Windows named pipe, Cubase, LM Studio, or real MIDI driver.
const handles = ['tgt_' + 'a'.repeat(32), 'tgt_' + 'b'.repeat(32)];
const channels = [
  { unique_id: 'uid1', runtime_id: 11, bank_index: 0, handle: handles[0], project_epoch: 'epoch', driver_epoch: 3 },
  { unique_id: 'uid2', runtime_id: 12, bank_index: 1, handle: handles[1], project_epoch: 'epoch', driver_epoch: 3 },
];
const status = () => ({ cubase_running: true, cubase_version: '15.0.6', broker_online: true,
  driver_online: true, connection_state: 'ready', broker_release_id: 'montag-experimental-a5f8cf0',
  release_mismatch: false, pipe_protocol_version: 2, driver_contract_version: 2,
  driver_build_id: 'b9f9d53adc68337f35104e7172daae98d333fe227556bfa1d00a75b7524a1384', driver_epoch: 3,
  midi_input_available: true, midi_output_available: true, loopmidi_process_running: true,
  loopmidi_autostart_attempted: false, cubase_restart_required: false });
const list = () => ({ scope: 'vst_mixer', bank_truncated: false, available_channel_count: channels.length,
  channels: structuredClone(channels), selected: { unique_id: 'uid1', project_epoch: 'epoch', driver_epoch: 3 } });
const read = handle => { const c = channels.find(x => x.handle === handle); return {
  fresh: true, parameter_tag: 4000, parameter_title: 'Выбрано', process_value: c.bank_index === 0 ? 1 : 0,
  target_handle: handle, object_id: c.runtime_id, target: { unique_id: c.unique_id, runtime_id: c.runtime_id,
    bank_index: c.bank_index, relocated: false } }; };
const snapshot = () => ({ root: 'mixer', base_object_id: 900, truncated: true,
  limits: { max_nodes: 32, max_depth: 1, max_parameters: 0, include_parameters: false },
  truncation: { queued_nodes_unvisited: 0, node_limit_children: 0, depth_limit_children: 5, nodes_with_truncated_parameters: 0 },
  nodes: [{ object_id: 900, parent_id: -1, depth: 0, parameters_omitted: true, parameters: [] },
    ...channels.map(c => ({ object_id: c.runtime_id, unique_id: c.unique_id, parent_id: 900, depth: 1,
      unique_name: c.bank_index === 0 ? 'MidiChannel' : 'OutputChannel', title: 'private title', parameters_omitted: true, parameters: [] }))] });

async function scenario(change, assertResult) {
  const requests = []; let listCount = 0, snapshotCount = 0;
  const connections = new Set();
  const server = net.createServer(socket => {
    connections.add(socket); socket.on('close', () => connections.delete(socket));
    let buffer = Buffer.alloc(0);
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32BE(0)) {
        const length = buffer.readUInt32BE(0);
        const request = JSON.parse(buffer.subarray(4, 4 + length).toString('utf8'));
        buffer = buffer.subarray(4 + length); requests.push(request);
        if (request.operation === 'track') listCount++;
        if (request.operation === 'direct') snapshotCount++;
        let reply = { id: request.id, status: 'Ok', data: request.operation === 'status' ? status() :
          request.operation === 'track' ? list() : request.operation === 'direct' ? snapshot() : read(request.arguments.target_handle) };
        reply = change ? change(reply, request, listCount, snapshotCount) : reply;
        const bytes = Buffer.from(JSON.stringify(reply)); const frame = Buffer.alloc(4 + bytes.length);
        frame.writeUInt32BE(bytes.length, 0); bytes.copy(frame, 4);
        // Explicitly fragment headers and payloads to model ordinary byte-stream behavior.
        socket.write(frame.subarray(0, 2)); socket.write(frame.subarray(2, 11)); socket.write(frame.subarray(11));
      }
    });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const socket = net.createConnection(server.address().port, '127.0.0.1');
  try { await assertResult(makeReader(socket), requests); }
  finally {
    socket.destroy(); for (const c of connections) c.destroy();
    await new Promise(resolve => server.close(resolve));
  }
}
const success = async (reader, reqs) => {
  const result = await inspectWithReader(reader);
  assert.equal(result.status, 'observed'); assert.equal(result.verified, false); assert.equal(result.authorized, false);
  assert.deepEqual(result.observations.map(x => x.selected_flag), [1, 0]);
  assert.deepEqual(result.observations.map(x => x.primary_candidate), [true, false]);
  assert.deepEqual(reqs.map(x => [x.operation, x.arguments.action]), [['status',undefined], ['track','list'], ['mixer','get'], ['mixer','get'], ['track','list']]);
  assert.ok(reqs.every(x => x.client_protocol_version === 2));
  assert.ok(!JSON.stringify(result).includes('uid1')); assert.ok(!JSON.stringify(result).includes('tgt_'));
};
await scenario(null, success);
await scenario(null, async (reader, reqs) => {
  const result = await inspectWithReader(reader, { includeTypes: true });
  assert.deepEqual(result.observations.map(x => x.raw_unique_name), ['MidiChannel', 'OutputChannel']);
  assert.deepEqual(reqs.map(x => x.operation), ['status', 'track', 'direct', 'mixer', 'mixer', 'track', 'direct']);
  assert.equal(result.verified, false); assert.equal(result.authorized, false);
  assert.ok(!JSON.stringify(result).includes('uid1')); assert.ok(!JSON.stringify(result).includes('private title'));
});
await scenario((reply, req) => { if (req.operation === 'mixer') reply.data.process_value = 1; return reply; }, async reader => {
  const result = await inspectWithReader(reader);
  assert.deepEqual(result.observations.map(x => x.selected_flag), [1, 1]); assert.equal(result.authorized, false);
});
await scenario((reply, req) => { if (req.operation === 'mixer') reply.data.process_value = 1; return reply; }, async reader => {
  const result = await inspectWithReader(reader, { includeTypes: true });
  assert.deepEqual(result.observations.map(x => x.selected_flag), [1, 1]);
  assert.equal(result.verified, false); assert.equal(result.authorized, false);
});
const rejects = code => async reader => assert.rejects(inspectWithReader(reader), e => e.code === code);
const typedRejects = code => async reader => assert.rejects(inspectWithReader(reader, { includeTypes: true }), e => e.code === code);
await scenario((reply, req) => { if (req.operation === 'direct') reply.data.truncation.node_limit_children = 1; return reply; }, async (reader, reqs) => {
  await assert.rejects(inspectWithReader(reader, { includeTypes: true }), e => e.code === 'TYPE_SNAPSHOT_INCOMPLETE');
  assert.deepEqual(reqs.map(x => x.operation), ['status', 'track', 'direct']);
});
await scenario((reply, req) => { if (req.operation === 'direct') reply.data.nodes[2].unique_id = 'different'; return reply; }, typedRejects('TYPE_SNAPSHOT_IDENTITY_MISMATCH'));
await scenario((reply, req) => { if (req.operation === 'direct') reply.data.nodes.splice(2, 1); return reply; }, typedRejects('TYPE_SNAPSHOT_IDENTITY_MISMATCH'));
await scenario((reply, req) => { if (req.operation === 'direct') [reply.data.nodes[1], reply.data.nodes[2]] = [reply.data.nodes[2], reply.data.nodes[1]]; return reply; }, typedRejects('TYPE_SNAPSHOT_IDENTITY_MISMATCH'));
await scenario((reply, req) => { if (req.operation === 'direct') reply.data.nodes[2].unique_name = 'Title with spaces'; return reply; }, typedRejects('TYPE_SNAPSHOT_INVALID'));
await scenario((reply, req, count, snapshots) => { if (req.operation === 'direct' && snapshots === 2) reply.data.nodes[2].unique_name = 'ChangedChannel'; return reply; }, typedRejects('TYPE_SNAPSHOT_CHANGED'));
// Duplicate object IDs in raw snapshots can be host aliases, not additional channels.
const aliasChannels = [channels[0], { ...channels[1], bank_index: 2 }];
const alias = snapshot(); alias.nodes.splice(2, 0, structuredClone(alias.nodes[1]));
assert.deepEqual(extractMixerTypes({ status: 'Ok', data: alias }, aliasChannels).types, ['MidiChannel', 'OutputChannel']);
const inconsistentAlias = structuredClone(alias); inconsistentAlias.nodes[2].unique_name = 'Other';
assert.throws(() => extractMixerTypes({ status: 'Ok', data: inconsistentAlias }, aliasChannels), e => e.code === 'TYPE_SNAPSHOT_AMBIGUOUS');
await scenario((reply, req) => { if (req.operation === 'status') reply.data.driver_online = false; return reply; }, async (reader, reqs) => {
  await assert.rejects(inspectWithReader(reader), e => e.code === 'HOST_STATUS_UNSUPPORTED_OR_UNREADY');
  assert.deepEqual(reqs.map(x => x.operation), ['status']);
});
await scenario((reply, req) => { if (req.operation === 'status') reply.data.broker_release_id = 'other'; return reply; }, rejects('HOST_STATUS_UNSUPPORTED_OR_UNREADY'));
await scenario((reply, req) => { if (req.operation === 'status') reply.data.loopmidi_autostart_attempted = true; return reply; }, rejects('HOST_STATUS_UNSUPPORTED_OR_UNREADY'));
await scenario((reply, req) => { if (req.operation === 'status') reply.data.driver_epoch = 4; return reply; }, rejects('DRIVER_EPOCH_CHANGED'));
await scenario((reply, req) => { if (req.operation === 'mixer') reply.data = { fresh: false }; return reply; }, async (reader, reqs) => {
  await assert.rejects(inspectWithReader(reader), e => e.code === 'SELECTION_READ_UNAVAILABLE_OR_STALE');
  assert.deepEqual(reqs.map(x => x.operation), ['status', 'track', 'mixer']);
});
await scenario((reply, req) => { if (req.operation === 'mixer') reply.data.parameter_tag = 1024; return reply; }, rejects('SELECTION_READ_UNAVAILABLE_OR_STALE'));
await scenario((reply, req) => { if (req.operation === 'mixer') reply.data.target.unique_id = 'wrong'; return reply; }, rejects('SELECTION_READ_UNAVAILABLE_OR_STALE'));
await scenario((reply, req) => { if (req.operation === 'mixer') reply.data.target_handle = handles[1]; return reply; }, rejects('SELECTION_READ_UNAVAILABLE_OR_STALE'));
await scenario((reply, req) => { if (req.operation === 'mixer') reply.data.target.relocated = true; return reply; }, rejects('SELECTION_READ_UNAVAILABLE_OR_STALE'));
await scenario((reply, req, count) => { if (req.operation === 'track' && count === 2) { reply.data.selected.driver_epoch++; for (const c of reply.data.channels) c.driver_epoch++; } return reply; }, rejects('CONTEXT_CHANGED'));
await scenario((reply, req, count) => { if (req.operation === 'track' && count === 2) reply.data.selected.unique_id = 'uid2'; return reply; }, rejects('CONTEXT_CHANGED'));
await scenario((reply, req) => { if (req.operation === 'track') reply.data.bank_truncated = true; return reply; }, rejects('LIST_INCOMPLETE_OR_UNSUPPORTED'));
await scenario((reply, req) => { if (req.operation === 'track') reply.data.channels[1].runtime_id = 11; return reply; }, rejects('AMBIGUOUS_CHANNEL_LIST'));
await scenario(reply => ({ ...reply, id: 'different' }), rejects('RESPONSE_ID_MISMATCH'));
await scenario(null, async (reader, reqs) => {
  await assert.rejects(reader.request('mixer', { action: 'set', parameter_tag: 4000, target_handle: handles[0] }), e => e.code === 'REQUEST_NOT_ALLOWED');
  await assert.rejects(reader.request('track', { action: 'duplicate' }), e => e.code === 'REQUEST_NOT_ALLOWED');
  await assert.rejects(reader.request('direct', { action: 'set', root: 'mixer', max_nodes: 32, max_depth: 1, max_parameters: 0, include_parameters: false }), e => e.code === 'REQUEST_NOT_ALLOWED');
  await assert.rejects(reader.request('direct', { action: 'get', root: 'mixer', max_nodes: 32, max_depth: 1, max_parameters: 0, include_parameters: true }), e => e.code === 'REQUEST_NOT_ALLOWED');
  await assert.rejects(reader.request('direct', { action: 'get', root: 'selected_track', max_nodes: 32, max_depth: 1, max_parameters: 0, include_parameters: false }), e => e.code === 'REQUEST_NOT_ALLOWED');
  assert.equal(reqs.length, 0); reader.close();
});
// Exercise bounded, non-sensitive socket error diagnostics without contacting a pipe.
for (const [connected, errorCode, expected] of [
  [false, 'ENOENT', 'PIPE_ERROR_CONNECT_ENOENT'],
  [true, 'EPIPE', 'PIPE_ERROR_CONNECTED_EPIPE'],
  [false, 'secret-or-unknown', 'PIPE_ERROR_CONNECT_OTHER'],
]) {
  const socket = new EventEmitter();
  socket.destroyed = false;
  socket.write = () => true;
  socket.destroy = () => { socket.destroyed = true; };
  const reader = makeReader(socket);
  if (connected) socket.emit('connect');
  const response = reader.request('track', { action: 'list' });
  socket.emit('error', Object.assign(new Error('private path that must not be emitted'), { code: errorCode }));
  await assert.rejects(response, e => e.code === expected && !e.message.includes('private'));
  assert.equal(socket.destroyed, true);
  reader.close();
}
console.log('PASS: local mock broker only; no Windows named pipe, .NET, real MCP, Cubase, Nexus or input.');
