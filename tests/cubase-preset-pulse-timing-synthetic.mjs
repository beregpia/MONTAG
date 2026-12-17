// OFFLINE HYPOTHESIS ONLY. No Cubase, driver, broker, Windows, MIDI or input.
// The fake host samples a value at a deliberately chosen point. It does not model Cubase scheduling.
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
const oldPulse = 'pulse(runtime.commandValues[index]);';
assert.equal(execute.split(oldPulse).length, 2);
const candidate = 'cmd-57653eb8e5b237714eea', other = 'synthetic-other';
// Candidate-specific replacement exists ONLY as a string inside this test, never in the generated driver.
const experimental = execute.replace(oldPulse, `if (args.id === '${candidate}') { pressLatched(runtime.commandValues[index]); } else { ${oldPulse} }`);
function simulate(commandCode, id) {
  let state = 0; const values = [];
  const value = { setProcessValue(_device, v) { state = v; values.push(v); } };
  const runtime = { device: {}, mapping: {}, revision: 0, commandIndex: { [candidate]: 0, [other]: 0 }, commandValues: [value] };
  const page = {};
  const context = vm.createContext({ runtime, page,
    commandCapability: () => ({ can_perform: null }),
    receipt: (action, sent, extra) => ({ action, mutation_sent: sent, ...extra }),
    assertSelected: () => { throw new Error('unexpected selection guard'); },
    codedError: (code, message) => Object.assign(new Error(message), { code }) });
  vm.runInContext(callbacks + '\n' + commandCode, context, { timeout: 1000 });
  const receipt = context.executeCommand({ id });
  // Fictional host assumption: it samples AFTER request callback but BEFORE idle callback.
  const sampledBeforeIdle = state;
  page.mOnIdle(runtime.device, runtime.mapping);
  return { sampledBeforeIdle, afterIdle: state, values, sent: receipt.mutation_sent };
}
assert.deepEqual(simulate(execute, candidate), { sampledBeforeIdle: 0, afterIdle: 0, values: [1, 0], sent: true });
assert.deepEqual(simulate(experimental, candidate), { sampledBeforeIdle: 1, afterIdle: 0, values: [1, 0], sent: true });
assert.deepEqual(simulate(experimental, other), { sampledBeforeIdle: 0, afterIdle: 0, values: [1, 0], sent: true });
console.log('PASS: hypothetical sampling model only; not evidence of actual Cubase timing or a safe fix.');
