import assert from 'node:assert/strict';
import { compareBoundCapture } from '../music-assistant/cubase-complete-adapter/diagnostics/bound-capture-prototype.mjs';

// Synthetic data only: an internally consistent report is NOT evidence that Windows supplied it.
const observation = {
  processId: 42, processStart: 'synthetic-start', projectEpoch: 'synthetic-project',
  windowHandle: 'dialog-1', foregroundHandle: 'dialog-1', windowTitle: 'Добавить трек', visible: true,
  dpiContext: 'per-monitor-v2', dpi: 192, focusHandle: 'edit-1', focusClass: 'Edit', focusIsChild: true,
  windowRect: { x: 100, y: 100, width: 910, height: 833 },
  focusRect: { x: 498, y: 530, width: 342, height: 34 }, atMs: 1000,
};
const good = {
  before: observation,
  capture: { processId: 42, windowHandle: 'dialog-1', width: 910, height: 833, atMs: 1100,
    ocrWords: [{ text: 'MIDI', x: 180, y: 125, width: 200, height: 65 }] },
  after: { ...structuredClone(observation), atMs: 1200 },
};
const result = compareBoundCapture(good);
assert.deepEqual(result, { consistent_candidate: true, reason: 'synthetic_comparison_only_no_action_authorized',
  verified: false, authorized: false });
const negative = (section, key, value, reason) => {
  const item = structuredClone(good);
  item[section][key] = value;
  const answer = compareBoundCapture(item);
  assert.equal(answer.consistent_candidate, false, `${section}.${key}`);
  assert.equal(answer.verified, false);
  assert.equal(answer.authorized, false);
  if (reason) assert.equal(answer.reason, reason);
};
for (const [key, value] of [
  ['processId', 43], ['processStart', 'reused-pid'], ['projectEpoch', 'different-project'],
  ['windowHandle', 'other-dialog'], ['foregroundHandle', 'other-window'], ['windowTitle', 'Open'],
  ['visible', false], ['dpiContext', 'unaware'], ['dpi', 144], ['focusHandle', 'other-edit'],
  ['focusClass', 'Button'], ['focusIsChild', false],
  ['windowRect', { ...observation.windowRect, x: 101 }],
  ['focusRect', { ...observation.focusRect, y: 531 }],
]) negative('after', key, value);
for (const [key, value] of [
  ['processId', 43], ['windowHandle', 'other-dialog'], ['width', 455], ['height', 417],
  ['atMs', 999], ['ocrWords', []], ['ocrWords', [{ text: 'MIDI', x: 55, y: 332, width: 80, height: 30 }]],
]) negative('capture', key, value);
negative('after', 'atMs', 4000, 'capture_unbound_or_stale');
negative('before', 'processStart', '', 'invalid_or_untrusted_observation');
negative('before', 'projectEpoch', '', 'invalid_or_untrusted_observation');
negative('before', 'focusRect', { x: 900, y: 530, width: 40, height: 34 }, 'invalid_or_untrusted_observation');
negative('before', 'windowRect', { x: 100, y: 100, width: Infinity, height: 833 }, 'invalid_or_untrusted_observation');
assert.equal(compareBoundCapture(null).authorized, false);
assert.equal(compareBoundCapture({}).authorized, false);
// A fake or stale-in-between input can still satisfy all the tests. Neither candidate nor a matching screenshot is a permit.
assert.equal(compareBoundCapture(structuredClone(good)).authorized, false);
console.log('PASS: synthetic capture/focus coherence only; not Windows, OCR accuracy, type verification, or input safety.');
