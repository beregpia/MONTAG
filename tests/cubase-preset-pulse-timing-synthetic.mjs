// OFFLINE ONLY: fake sampling model and extracted generated-driver code, not Cubase or Windows.
// Sampling at this particular point is an assumption; actual host timing and effects are unverified.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs', import.meta.url), 'utf8');
function between(start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a); return source.slice(a, b);
}
const callbacks = between('function setSurface(value, number)', 'function stateSnapshot()');
const execute = between('function executeCommand(args)', '// ---- mixer and direct access');
const candidate = 'cmd-57653eb8e5b237714eea', other = 'synthetic-other';
assert.match(execute, /if \(args\.id === 'cmd-57653eb8e5b237714eea'\) \{ pressLatched\(runtime\.commandValues\[index\]\); \}/);
assert.match(execute, /else \{ pulse\(runtime\.commandValues\[index\]\); \}/);
assert.match(execute, /pendingReleases\.indexOf\(runtime\.commandValues\[index\]\) !== -1/);
function fakeDriver(capability = null) {
  const states = [0, 0], changes = [[], []];
  const values = states.map((_, i) => ({ setProcessValue(_device, value) { states[i] = value; changes[i].push(value); } }));
  const runtime = { device: {}, mapping: {}, revision: 0, commandIndex: { [candidate]: 0, [other]: 1 }, commandValues: values };
  const page = {};
  const context = vm.createContext({ runtime, page,
    commandCapability: () => ({ can_perform: capability }),
    receipt: (action, sent, extra) => ({ action, mutation_sent: sent, ...extra }),
    assertSelected: () => { throw new Error('unexpected selection guard'); },
    codedError: (code, message) => Object.assign(new Error(message), { code }) });
  vm.runInContext(callbacks + '\n' + execute, context, { timeout: 1000 });
  return { runtime, page, context, states, changes };
}
{
  const d = fakeDriver(); const receipt = d.context.executeCommand({ id: candidate });
  assert.equal(receipt.mutation_sent, true);
  // Fictional host assumption: it samples AFTER request callback but BEFORE idle callback.
  assert.equal(d.states[0], 1); assert.deepEqual(d.changes[0], [1]);
  assert.throws(() => d.context.executeCommand({ id: candidate }), error => error.code === 'COMMAND_PRESS_PENDING');
  assert.equal(d.runtime.revision, 1); assert.deepEqual(d.changes[0], [1]);
  d.page.mOnIdle(d.runtime.device, d.runtime.mapping);
  assert.equal(d.states[0], 0); assert.deepEqual(d.changes[0], [1, 0]);
  // Demonstrates only that the local guard clears after fake idle, not that a real retry is safe.
  d.context.executeCommand({ id: candidate }); assert.deepEqual(d.changes[0], [1, 0, 1]);
  d.page.mOnIdle(d.runtime.device, d.runtime.mapping); assert.deepEqual(d.changes[0], [1, 0, 1, 0]);
}
{
  const d = fakeDriver(); d.context.executeCommand({ id: other });
  assert.equal(d.states[1], 0); assert.deepEqual(d.changes[1], [1, 0]);
  d.page.mOnIdle(d.runtime.device, d.runtime.mapping); assert.deepEqual(d.changes[1], [1, 0]);
}
{
  const d = fakeDriver(false);
  assert.throws(() => d.context.executeCommand({ id: candidate }), error => error.code === 'COMMAND_NOT_PERFORMABLE');
  assert.deepEqual(d.changes[0], []); assert.equal(d.runtime.revision, 0);
}
{
  const d = fakeDriver();
  assert.throws(() => d.context.executeCommand({ id: candidate, requires_target: true }), error => error.code === 'TARGET_CONTEXT_UNSAFE');
  assert.deepEqual(d.changes[0], []); assert.equal(d.runtime.revision, 0);
}
console.log('PASS: synthetic driver and hypothetical sampling model; not a real Cubase test or proof of safety.');
