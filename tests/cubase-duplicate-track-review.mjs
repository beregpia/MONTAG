import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Source review and a deliberately simplified mathematical example, not an execution of Cubase or .NET.
const root = '../music-assistant/cubase-complete-adapter/source/src/';
const exec = readFileSync(new URL(root + 'CubaseCompleteMcp.Broker/CubaseController.Execution.cs', import.meta.url), 'utf8');
const plan = readFileSync(new URL(root + 'CubaseCompleteMcp.Broker/CubaseController.Planning.cs', import.meta.url), 'utf8');
const generator = readFileSync(new URL(root + 'CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs', import.meta.url), 'utf8');
const section = (s, start, end) => {
  const a = s.indexOf(start), b = s.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `cannot find ${start} ... ${end}`);
  return s.slice(a, b);
};
const duplicatePlan = section(plan, 'case "duplicate":', 'case "next":');
assert.ok(duplicatePlan.includes('RequireCommand("Project", "Duplicate Tracks")'));
assert.ok(duplicatePlan.includes('await PinSelectedAsync'));
const guarded = section(exec, 'private JsonObject GuardedCommand', 'private async Task<BrokerResponse> SelectedTrackCommandAsync');
assert.ok(guarded.includes('["expected_selected"]'));
const observer = section(exec, 'private async Task<BrokerResponse> SelectedTrackCommandAsync', 'private async Task<BrokerResponse> CommandExecuteAsync');
assert.ok(observer.includes('ids.Count(id => !beforeIds.Contains(id)) == 1'));
assert.ok(observer.includes('ReadChannelsAsync'));
const capability = section(generator, 'function commandCapability(args)', '// ---- mixer and direct access');
assert.ok(capability.includes('binding.canPerform ? binding.canPerform(runtime.mapping) : null'));
assert.ok(capability.includes('capability.can_perform === false'));

// Same model used by the postcondition: one observed new ID in a limited bank is not a global creation count.
const bankReportsOneNew = (before, after) => after.filter(id => !before.includes(id)).length === 1;
assert.equal(bankReportsOneNew(['a', 'b'], ['a', 'c']), true); // bank changed/reordered; no creation assumed
assert.equal(bankReportsOneNew(['a', 'b'], ['a', 'b', 'c']), true); // another actual change might be outside the observed bank
// The real guard compares one selected identity, not an asserted complete multi-selection set.
const selectedIdentityMatches = (plannedFirst, observedFirst) => plannedFirst === observedFirst;
assert.equal(selectedIdentityMatches('nexus', 'nexus'), true); // says nothing about additional selected tracks
console.log('PASS: source checks and hypothetical examples only; no .NET, command dispatch, Cubase, or Nexus execution.');
