import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inspectDriver, EXPECTED_DRIVER_SHA256 } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-driver-offline-check.mjs';
const source = readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs', import.meta.url), 'utf8');
function portion(begin, end) { const i = source.indexOf(begin), j = source.indexOf(end, i); assert.ok(i >= 0 && j > i); return source.slice(i, j); }
const fixture = portion('function sendEnvelope(', '\nfunction decodeChunk(') + '\n' + portion('midiInput.mOnSysex = function', '\n\npage.mOnActivate = function');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
for (const text of [fixture, fixture.replaceAll('\n', '\r\n')]) {
  const bytes = Buffer.from(text);
  assert.equal(inspectDriver(bytes, digest(bytes)).status, 'ok');
  assert.equal(inspectDriver(bytes).reason, 'SOURCE_HASH_MISMATCH');
}
const malformed = Buffer.from([0xff, 0xfe]);
assert.equal(inspectDriver(malformed, digest(malformed)).reason, 'SOURCE_OR_PROTOTYPE_CHECK_FAILED');
const other = Buffer.from('var a = 1;');
assert.equal(inspectDriver(other, digest(other)).reason, 'SOURCE_OR_PROTOTYPE_CHECK_FAILED');
assert.equal(EXPECTED_DRIVER_SHA256, '8909d96c973c262c01d8640eb835d7509fd3bc4db8312258302df4294abef1b8');
console.log('PASS: offline pinned hash, LF/CRLF anchors, syntax and refusal checks');
