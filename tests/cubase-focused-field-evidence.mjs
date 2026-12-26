import assert from 'node:assert/strict';
import { classifyFocusEvidence, checkOneTrackText, inspectMidiHeaderCandidate } from '../music-assistant/cubase-complete-adapter/diagnostics/focus-evidence-prototype.mjs';

// Geometry based on one observed layout; no window handles, user data or screenshots are included.
const name = {
  windowTitle: 'Добавить трек', processVerified: true, foreground: true,
  focusIsChild: true, focusClass: 'Edit', dialog: { width: 455, height: 417 },
  focusRect: { x: 249, y: 265, width: 171, height: 17 },
  ocr: { width: 910, height: 833, words: [
    { text: 'Название', x: 81, y: 539, width: 111, height: 18 },
    { text: 'Кол-во', x: 81, y: 659, width: 81, height: 18 },
  ] },
};
const count = structuredClone(name);
count.focusRect = { x: 349, y: 325, width: 71, height: 17 };
assert.deepEqual(classifyFocusEvidence(name), { candidate: 'name', reason: 'geometry_only_not_identity', verified: false });
assert.deepEqual(classifyFocusEvidence(count), { candidate: 'count', reason: 'geometry_only_not_identity', verified: false });
for (const field of ['processVerified', 'foreground', 'focusIsChild']) {
  assert.equal(classifyFocusEvidence({ ...name, [field]: false }).candidate, null);
}
assert.equal(classifyFocusEvidence({ ...name, windowTitle: 'Save As' }).candidate, null);
assert.equal(classifyFocusEvidence({ ...name, focusClass: 'Button' }).candidate, null);
assert.equal(classifyFocusEvidence({ ...name, focusRect: { x: 0, y: 0, width: 500, height: 10 } }).candidate, null);
assert.equal(classifyFocusEvidence({ ...name, focusRect: { x: 249, y: 290, width: 171, height: 17 } }).candidate, null);
const missing = structuredClone(name); missing.ocr.words.pop();
assert.equal(classifyFocusEvidence(missing).candidate, null);
const duplicate = structuredClone(name); duplicate.ocr.words.push({ ...duplicate.ocr.words[0] });
assert.equal(classifyFocusEvidence(duplicate).candidate, null);
const overlap = structuredClone(name); overlap.ocr.words[1].y = 550;
assert.equal(classifyFocusEvidence(overlap).candidate, null);
const left = structuredClone(name); left.focusRect.x = 60;
assert.equal(classifyFocusEvidence(left).candidate, null);
const invalid = structuredClone(name); invalid.ocr.words[0].width = Infinity;
assert.equal(classifyFocusEvidence(invalid).candidate, null);
const scaled = structuredClone(name);
scaled.dialog = { width: 910, height: 834 };
scaled.focusRect = { x: 498, y: 530, width: 342, height: 34 };
assert.equal(classifyFocusEvidence(scaled).candidate, 'name');
for (const value of ['11', '01', '1.0', '1 ', '', 1, null, undefined]) {
  assert.deepEqual(checkOneTrackText(value), { matches: false, verified: false });
}
assert.deepEqual(checkOneTrackText('1'), { matches: true, verified: false });
// Entire input is fabricated or manually transcribed; no source is independently authenticated.
const header = { width: 910, height: 833, words: [{ text: 'MIDI', x: 180, y: 125, width: 200, height: 65 }] };
assert.deepEqual(inspectMidiHeaderCandidate(header), { candidate: 'midi_header_text_only',
  reason: 'ocr_and_geometry_do_not_verify_dialog_type', verified: false, authorized: false });
// The instrument dialog also contains a MIDI input label: outside the header it must not count.
const instrument = { width: 910, height: 833, words: [{ text: 'MIDI', x: 55, y: 332, width: 80, height: 30 }] };
assert.equal(inspectMidiHeaderCandidate(instrument).candidate, null);
assert.equal(inspectMidiHeaderCandidate({ ...header, words: [...header.words, ...header.words] }).candidate, null);
for (const word of [null, { text: 'MIDI', x: -1, y: 125, width: 20, height: 20 },
  { text: 'MIDI', x: 180, y: 125, width: Infinity, height: 65 }]) {
  assert.equal(inspectMidiHeaderCandidate({ ...header, words: [word] }).candidate, null);
}
assert.equal(inspectMidiHeaderCandidate({ ...header, words: [{ ...header.words[0], text: 'MlDI' }] }).candidate, null);
// Tesseract can output exact "MIDI" for source pixels that actually say "MIDl" (lowercase L).
// The prototype sees only the OCR output, so it must never convert that candidate into verification or permission.
const misrecognizedSource = structuredClone(header);
const misrecognized = inspectMidiHeaderCandidate(misrecognizedSource);
assert.equal(misrecognized.candidate, 'midi_header_text_only');
assert.equal(misrecognized.verified, false);
assert.equal(misrecognized.authorized, false);
// Even a perfect-looking input could be supplied by a different window: it NEVER authorizes GUI input.
assert.equal(inspectMidiHeaderCandidate(header).authorized, false);
console.log('PASS: offline focus evidence prototype; no Cubase access or action verification.');
