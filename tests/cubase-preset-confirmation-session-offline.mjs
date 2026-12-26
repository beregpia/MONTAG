// Fictional in-memory broker and clocks only. No Node network imports and no actual Cubase actions.
import assert from 'node:assert/strict';
import { makeOfflinePresetSession } from '../music-assistant/cubase-complete-adapter/diagnostics/preset-command-session-offline.mjs';
const args = { category: 'AddTrack', name: 'From Track Presets', action: 'execute' };
const cid = 'a'.repeat(32), op = '12345678-1234-1234-1234-123456789abc';
const baseNow = Date.parse('2026-01-01T00:00:00Z');
const plan = () => ({ status: 'RequiresConfirmation', execution_state: 'not_started', data: {
  confirmation_id: cid, operation: 'command.execute', risk: 'Confirm', operation_id: op,
  plan_hash: 'b'.repeat(64), arguments_hash: 'c'.repeat(64), expires_at: new Date(baseNow + 300000).toISOString(),
  plan: { operation: 'command.execute', risk: 'Confirm', classified: false, arguments: { ...args },
    targets: { project_epoch: 'synthetic-epoch', command: 'cmd-57653eb8e5b237714eea' } }
} });
function fixture({ alterPlan = x => x, loseCommit = false, delayedCommit = null } = {}) {
  let connection = {}, current = baseNow, consumed = false; const calls = [];
  const fake = makeOfflinePresetSession({ connection: () => connection, now: () => current, send: async request => {
    calls.push(structuredClone(request));
    assert.equal(request.operation, 'command'); assert.deepEqual(request.arguments, args);
    if (!request.confirmation_id) return alterPlan(plan());
    assert.equal(request.confirmation_id, cid); assert.equal(consumed, false); consumed = true;
    if (delayedCommit) await delayedCommit;
    if (loseCommit) throw new Error('fictional pipe closed after possible dispatch');
    return { status: 'Unverified', execution_state: 'unknown' };
  } });
  return { fake, calls, reconnect: () => { connection = {}; }, advance: ms => { current += ms; } };
}
const f = fixture(); const candidate = await f.fake.prepare();
assert.equal(candidate.status, 'candidate'); assert.equal(candidate.verified, false); assert.equal(candidate.authorized, false);
assert.ok(!JSON.stringify(candidate).includes(cid));
const observed = await f.fake.confirm(candidate.token, true);
assert.deepEqual(observed, { status: 'response', outcome: 'unknown', reply_status: 'Unverified', verified: false, authorized: false });
assert.equal((await f.fake.confirm(candidate.token, true)).reason, 'not_awaiting_confirmation');
assert.equal((await f.fake.prepare()).reason, 'already_used');
assert.deepEqual(f.calls, [{ operation: 'command', arguments: args },
  { operation: 'command', arguments: args, confirmation_id: cid }]);

for (const alterPlan of [
  x => { x.data.plan.arguments.name = 'Track Preset: Open Browser'; return x; },
  x => { x.data.plan.arguments.extra = true; return x; },
  x => { x.data.plan.targets.command = 'wrong'; return x; },
  x => { x.data.plan.targets.project_epoch = ''; return x; },
  x => { x.data.confirmation_id = 'bad'; return x; },
  x => { x.data.operation_id = 'bad'; return x; },
  x => { x.execution_state = 'unknown'; return x; },
  x => { x.status = 'Ok'; return x; },
  x => { x.data.expires_at = 'bad'; return x; },
  x => { x.data.expires_at = new Date(baseNow).toISOString(); return x; }
]) {
  const t = fixture({ alterPlan }); const result = await t.fake.prepare();
  assert.equal(result.reason, 'unexpected_plan'); assert.equal(result.outcome, 'unknown');
  assert.equal((await t.fake.confirm({}, true)).reason, 'not_awaiting_confirmation'); assert.equal(t.calls.length, 1);
}
{
  const t = fixture(); const p = await t.fake.prepare(); t.reconnect();
  assert.equal((await t.fake.confirm(p.token, true)).reason, 'connection_changed'); assert.equal(t.calls.length, 1);
}
{
  const t = fixture(); const p = await t.fake.prepare(); t.advance(300000);
  assert.equal((await t.fake.confirm(p.token, true)).reason, 'plan_expired'); assert.equal(t.calls.length, 1);
}
for (const [token, approval] of [[null, true], ['right', false]]) {
  const t = fixture(); const p = await t.fake.prepare();
  assert.equal((await t.fake.confirm(token === 'right' ? p.token : token, approval)).reason, 'approval_missing');
  assert.equal(t.calls.length, 1);
}
{
  const t = fixture({ loseCommit: true }); const p = await t.fake.prepare(); const result = await t.fake.confirm(p.token, true);
  assert.equal(result.reason, 'confirmation_response_lost'); assert.equal(result.outcome, 'unknown');
  assert.equal((await t.fake.confirm(p.token, true)).reason, 'not_awaiting_confirmation'); assert.equal(t.calls.length, 2);
}
{
  let release; const delayedCommit = new Promise(resolve => { release = resolve; });
  const t = fixture({ delayedCommit }); const p = await t.fake.prepare();
  const first = t.fake.confirm(p.token, true); const concurrent = await t.fake.confirm(p.token, true);
  assert.equal(concurrent.reason, 'not_awaiting_confirmation'); assert.equal(t.calls.length, 2);
  release(); await first;
}
{
  const identity = {}; let count = 0;
  const x = makeOfflinePresetSession({ connection: () => identity, now: () => baseNow, send: async () => { count++; throw new Error('lost'); } });
  const result = await x.prepare(); assert.equal(result.outcome, 'unknown'); assert.equal(result.reason, 'plan_response_lost');
  assert.equal((await x.prepare()).reason, 'already_used'); assert.equal(count, 1);
}
console.log('PASS: fictional in-memory sessions only; no real broker, Windows, MIDI, GUI or Cubase.');
