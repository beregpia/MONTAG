// TEST ONLY: one local fake server and client. Never connect to the real broker or Cubase.
// Optional --windows-pipe-mock uses a fresh random test-only pipe per scenario; no endpoint is accepted from callers.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { makePresetClient } from '../music-assistant/cubase-complete-adapter/diagnostics/preset-command-pipe-prototype.mjs';
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--windows-pipe-mock')) throw new Error('Unsupported test argument');
const windowsPipe = args.length === 1;
if (windowsPipe && process.platform !== 'win32') throw new Error('The Windows named-pipe mock requires Windows');
const fixed = { category: 'AddTrack', name: 'From Track Presets', action: 'execute' };
const confirmation = 'a'.repeat(32), epoch = 'fictional-project-epoch', operation = '12345678-1234-1234-1234-123456789abc';
const now = Date.parse('2026-01-01T00:00:00Z');
const status = () => ({ cubase_running: true, cubase_version: '15.0.6', broker_online: true, driver_online: true,
  connection_state: 'ready', broker_release_id: 'montag-experimental-a5f8cf0', release_mismatch: false,
  pipe_protocol_version: 2, driver_contract_version: 2,
  driver_build_id: 'b9f9d53adc68337f35104e7172daae98d333fe227556bfa1d00a75b7524a1384', driver_epoch: 3,
  midi_input_available: true, midi_output_available: true, loopmidi_process_running: true,
  loopmidi_autostart_attempted: false, cubase_restart_required: false });
const list = () => ({ scope: 'vst_mixer', bank_truncated: false, available_channel_count: 1,
  selected: { unique_id: 'fictional-uid', project_epoch: epoch, driver_epoch: 3 },
  channels: [{ unique_id: 'fictional-uid', runtime_id: 20, bank_index: 0, handle: 'tgt_' + 'b'.repeat(32),
    project_epoch: epoch, driver_epoch: 3 }] });
const plan = () => ({ status: 'RequiresConfirmation', execution_state: 'not_started', data: {
  confirmation_id: confirmation, operation: 'command.execute', risk: 'Confirm', operation_id: operation,
  plan_hash: 'c'.repeat(64), arguments_hash: 'd'.repeat(64), expires_at: new Date(now + 300000).toISOString(),
  plan: { operation: 'command.execute', risk: 'Confirm', classified: false, arguments: { ...fixed },
    targets: { project_epoch: epoch, command: 'cmd-57653eb8e5b237714eea' } }
} });
async function scenario(change, check, options = {}) {
  const requests = [], connections = new Set(); let statusCount = 0, listCount = 0, commands = 0, connectionCount = 0;
  const server = net.createServer(socket => {
    connectionCount++; connections.add(socket); socket.on('close', () => connections.delete(socket));
    let buffer = Buffer.alloc(0);
    socket.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4 && buffer.length >= 4 + buffer.readUInt32BE(0)) {
        const n = buffer.readUInt32BE(0), request = JSON.parse(buffer.subarray(4, 4 + n).toString('utf8'));
        buffer = buffer.subarray(4 + n); requests.push(request);
        options.onRequest?.(request);
        assert.equal(request.client_protocol_version, 2);
        if (request.operation === 'status') statusCount++;
        else if (request.operation === 'track') listCount++;
        else if (request.operation === 'command') { commands++; assert.deepEqual(request.arguments, fixed); }
        else throw new Error('unexpected operation');
        let reply = request.operation === 'status' ? { status: 'Ok', data: status() } :
          request.operation === 'track' ? { status: 'Ok', data: list() } : commands === 1 ? plan() :
          { status: 'Unverified', execution_state: 'unknown' };
        reply = { id: request.id, ...reply };
        if (change) reply = change(reply, request, { statusCount, listCount, commands });
        if (reply === null) { socket.destroy(); return; }
        if (reply?.testNoReply === true) return;
        if (Buffer.isBuffer(reply?.testRaw)) { socket.write(reply.testRaw); return; }
        const payload = Buffer.from(JSON.stringify(reply)), frame = Buffer.alloc(payload.length + 4);
        frame.writeUInt32BE(payload.length); payload.copy(frame, 4);
        socket.write(frame.subarray(0, 2)); socket.write(frame.subarray(2, 9)); socket.write(frame.subarray(9));
      }
    });
  });
  // Fresh local-only endpoint for every scenario. No CLI/env override, discovery, fallback or reconnect.
  // A random name is collision avoidance, NOT server authentication or an access-control boundary.
  const prefix = String.raw`\\.\pipe\montag-preset-mock-`;
  const endpoint = prefix + randomUUID();
  assert.match(endpoint.slice(prefix.length), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    if (windowsPipe) server.listen(endpoint, resolve);
    else server.listen(0, '127.0.0.1', resolve);
  });
  const socket = windowsPipe ? net.createConnection({ path: endpoint }) : net.createConnection(server.address().port, '127.0.0.1');
  const client = makePresetClient(socket, { timeoutMs: options.timeoutMs ?? 1000, clock: options.clock || (() => now) });
  try { await check(client, requests); assert.ok(connectionCount <= 1); }
  finally { socket.destroy(); for (const s of connections) s.destroy(); await new Promise(resolve => server.close(resolve)); }
}
async function runSynthetic(client, approved = true) {
  const candidate = await client.prepare();
  return candidate.status === 'candidate' ? client.confirm(candidate, approved) : candidate;
}
await scenario(null, async (client, requests) => {
  const result = await runSynthetic(client);
  assert.deepEqual(result, { status: 'response', reply_status: 'Unverified', outcome: 'unknown', verified: false, authorized: false });
  assert.deepEqual(requests.map(r => r.operation), ['status', 'track', 'command', 'status', 'track', 'command']);
  assert.equal(requests[2].confirmation_id, undefined); assert.equal(requests[5].confirmation_id, confirmation);
  assert.ok(requests.every(r => !('operation_id' in r)));
  assert.ok(!JSON.stringify(result).includes(confirmation)); assert.ok(!JSON.stringify(result).includes('fictional-uid'));
  assert.equal((await client.prepare()).reason, 'ALREADY_USED'); assert.equal(requests.length, 6);
});
await scenario(null, async (client, requests) => {
  const candidate = await client.prepare();
  assert.equal(candidate.status, 'candidate'); assert.equal(candidate.risk, 'Confirm');
  assert.equal(candidate.classified, false); assert.equal(candidate.authorized, false);
  assert.deepEqual(candidate.arguments, fixed); assert.equal(candidate.command_id, 'cmd-57653eb8e5b237714eea');
  assert.equal(candidate.expires_at, new Date(now + 300000).toISOString());
  assert.deepEqual(candidate.context, { project_epoch: epoch, driver_epoch: 3, selected_unique_id: 'fictional-uid', visible_channel_count: 1 });
  assert.ok(Object.isFrozen(candidate) && Object.isFrozen(candidate.context) && Object.isFrozen(candidate.arguments));
  assert.ok(!JSON.stringify(candidate).includes(confirmation));
  assert.deepEqual(requests.map(r => r.operation), ['status', 'track', 'command']);
  assert.ok(requests.every(r => !r.confirmation_id));
  const cancelled = client.cancel(); assert.equal(cancelled.reason, 'CANCELLED'); assert.equal(cancelled.outcome, 'not_started');
  assert.equal((await client.confirm(candidate, true)).reason, 'NOT_AWAITING_CONFIRMATION'); assert.equal(requests.length, 3);
});
await scenario(null, async (client, requests) => {
  const candidate = await client.prepare();
  const r = await client.confirm({ ...candidate }, true); // Same visible data, different object.
  assert.equal(r.reason, 'APPROVAL_MISSING'); assert.equal(r.outcome, 'not_started');
  assert.equal(requests.length, 3); assert.equal((await client.confirm(candidate, true)).reason, 'NOT_AWAITING_CONFIRMATION');
});
await scenario(null, async (client, requests) => {
  const r = await runSynthetic(client, false); assert.equal(r.reason, 'APPROVAL_MISSING'); assert.equal(r.outcome, 'not_started'); assert.equal(requests.length, 3);
});
await scenario(null, async (client, requests) => {
  const first = client.prepare();
  assert.equal((await client.prepare()).reason, 'ALREADY_USED');
  const cancelled = client.cancel(); assert.equal(cancelled.reason, 'CANCELLED');
  await first; assert.ok(requests.every(r => !r.confirmation_id));
});
let signalPlan;
const planReceived = new Promise(resolve => { signalPlan = resolve; });
await scenario((r, req) => req.operation === 'command' ? { testNoReply: true } : r, async (client, requests) => {
  const first = client.prepare(); await planReceived;
  const cancellation = client.cancel(); assert.equal(cancellation.reason, 'CANCELLED');
  assert.equal(cancellation.outcome, 'unknown');
  const r = await first; assert.equal(r.outcome, 'unknown'); assert.equal(requests.length, 3);
}, { onRequest: req => { if (req.operation === 'command') signalPlan(); } });
await scenario(null, async (client, requests) => {
  const candidate = await client.prepare();
  const first = client.confirm(candidate, true);
  const cancellation = client.cancel(); assert.equal(cancellation.reason, 'CONFIRMATION_IN_PROGRESS');
  assert.equal(cancellation.outcome, 'unknown'); await first;
  assert.equal(requests.filter(r => r.confirmation_id).length, 1);
});
let current = now;
await scenario(null, async (client, requests) => {
  const candidate = await client.prepare(); current = now + 300001;
  const r = await client.confirm(candidate, true); assert.equal(r.reason, 'PLAN_EXPIRED');
  assert.equal(r.outcome, 'not_started'); assert.equal(requests.length, 3);
}, { clock: () => current });
const rejects = (code, count, outcome = 'not_started') => async (client, requests) => {
  const r = await runSynthetic(client); assert.equal(r.reason, code); assert.equal(r.outcome, outcome); assert.equal(requests.length, count);
  assert.equal((await client.prepare()).reason, 'ALREADY_USED');
};
await scenario((r, req) => { if (req.operation === 'status') r.data.driver_online = false; return r; }, rejects('HOST_STATUS_UNSUPPORTED_OR_UNREADY', 1));
await scenario((r, req) => { if (req.operation === 'track') r.data.bank_truncated = true; return r; }, rejects('LIST_INCOMPLETE_OR_UNSUPPORTED', 2));
for (const changePlan of [
  p => { p.plan.arguments.name = 'Track Preset: Open Browser'; },
  p => { p.plan.arguments.extra = 1; },
  p => { p.plan.targets.command = 'other'; },
  p => { p.plan.targets.project_epoch = 'wrong'; },
  p => { p.confirmation_id = 'invalid'; },
  p => { p.expires_at = new Date(now).toISOString(); }
]) await scenario((r, req, counts) => { if (req.operation === 'command' && counts.commands === 1) changePlan(r.data); return r; }, rejects('PLAN_UNEXPECTED', 3, 'unknown'));
await scenario((r, req, counts) => { if (req.operation === 'status' && counts.statusCount === 2) r.data.driver_epoch = 4; return r; }, rejects('DRIVER_EPOCH_CHANGED', 4));
await scenario((r, req, counts) => { if (req.operation === 'track' && counts.listCount === 2) r.data.selected.project_epoch = r.data.channels[0].project_epoch = 'different'; return r; }, rejects('CONTEXT_CHANGED', 5));
await scenario((r, req, counts) => { if (req.operation === 'command' && counts.commands === 2) return null; return r; }, async (client, requests) => {
  const r = await runSynthetic(client); assert.equal(r.outcome, 'unknown'); assert.ok(['SOCKET_ENDED', 'SOCKET_CLOSED', 'SOCKET_ERROR'].includes(r.reason));
  assert.equal(requests.length, 6); assert.equal((await client.prepare()).reason, 'ALREADY_USED');
});
await scenario((r, req, counts) => { if (req.operation === 'command' && counts.commands === 1) return null; return r; }, async (client, requests) => {
  const r = await runSynthetic(client); assert.equal(r.outcome, 'unknown'); assert.equal(requests.length, 3);
  assert.equal((await client.prepare()).reason, 'ALREADY_USED');
});
await scenario((r, req, counts) => { if (req.operation === 'command' && counts.commands === 1) r.id = 'wrong'; return r; }, rejects('RESPONSE_ID_MISMATCH', 3, 'unknown'));
await scenario(null, async (client, requests) => {
  const candidate = await client.prepare();
  const first = client.confirm(candidate, true); const concurrent = await client.confirm(candidate, true);
  assert.equal(concurrent.reason, 'NOT_AWAITING_CONFIRMATION'); assert.equal(concurrent.outcome, 'unknown');
  await first; assert.equal(requests.filter(r => r.confirmation_id).length, 1);
});
let calls = 0;
await scenario(null, rejects('PLAN_EXPIRED', 5), { clock: () => ++calls < 3 ? now : now + 300001 });
// Invalid frames and silence at each potentially mutating stage must not trigger a retry.
for (const [raw, reason] of [
  [Buffer.alloc(4), 'INVALID_RESPONSE_LENGTH'],
  [Buffer.from([0, 16, 0, 1]), 'INVALID_RESPONSE_LENGTH'],
  [Buffer.from([0, 0, 0, 1, 0x7b]), 'INVALID_JSON']
]) for (const stage of [1, 2]) {
  await scenario((r, req, counts) => req.operation === 'command' && counts.commands === stage ? { testRaw: raw } : r,
    rejects(reason, stage === 1 ? 3 : 6, 'unknown'));
}
for (const stage of [1, 2]) {
  await scenario((r, req, counts) => req.operation === 'command' && counts.commands === stage ? { testNoReply: true } : r,
    rejects('SOCKET_TIMEOUT', stage === 1 ? 3 : 6, 'unknown'), { timeoutMs: 50 });
}
console.log(`PASS: ${windowsPipe ? 'Windows named-pipe' : 'local TCP'} mock only; no real broker, GUI, MIDI, Cubase or Nexus.`);
