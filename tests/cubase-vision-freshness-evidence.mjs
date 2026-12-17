import assert from 'node:assert/strict';
import { evaluateVisionFreshness as evaluate } from '../music-assistant/cubase-complete-adapter/diagnostics/vision-freshness-prototype.mjs';

// All data are fictional. These tests neither run a model nor authorize input.
const obs = { processId: 12, processStart: 'start', projectEpoch: 'epoch', windowHandle: 'dialog',
  foregroundHandle: 'dialog', focusHandle: 'edit', focusClass: 'Edit', windowRect: '0,0,910,833',
  focusRect: '497,530,839,564', dpi: 192, atMs: 1000 };
const sha256 = 'a'.repeat(64);
const fixture = { before: { ...obs }, capture: { atMs: 1100, sha256 },
  afterCapture: { ...obs, atMs: 1200 }, response: { atMs: 1300, captureSha256: sha256, trackType: 'midi' },
  beforeDecision: { ...obs, atMs: 1400 } };
const inspect = value => {
  const result = evaluate(value);
  assert.equal(result.authorized, false);
  assert.equal(result.verified, false);
  return result;
};
assert.equal(inspect(fixture).candidate, true);
const mutate = (fn, reason) => { const item = structuredClone(fixture); fn(item); assert.equal(inspect(item).reason, reason); };
mutate(x => { x.beforeDecision.atMs = 241100; x.response.atMs = 241000; }, 'too_old');
mutate(x => { x.beforeDecision.focusHandle = 'other'; }, 'context_changed');
mutate(x => { x.beforeDecision.projectEpoch = 'another'; }, 'context_changed');
mutate(x => { x.afterCapture.windowHandle = 'other'; x.afterCapture.foregroundHandle = 'other'; }, 'context_changed');
mutate(x => { x.response.captureSha256 = 'b'.repeat(64); }, 'invalid_or_unbound_response');
mutate(x => { x.response.atMs = 1150; }, 'invalid_or_unbound_response');
mutate(x => { x.response.trackType = 'instrument'; }, 'not_midi_candidate');
mutate(x => { x.response.trackType = 'MIDI'; }, 'not_midi_candidate');
mutate(x => { x.capture.atMs = 900; }, 'invalid_capture');
mutate(x => { x.beforeDecision.atMs = 1100; }, 'invalid_capture');
mutate(x => { x.before.projectEpoch = ''; }, 'invalid_observation');
mutate(x => { x.beforeDecision = null; }, 'invalid_observation');
assert.equal(inspect(null).reason, 'invalid_input');
console.log('PASS: fictional data only; no model, Windows, Cubase, input or action verification.');
