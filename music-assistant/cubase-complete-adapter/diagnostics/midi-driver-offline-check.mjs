// Read-only local check: read the exact driver file, validate its pinned hash, transform only in memory,
// and parse both scripts for syntax. No eval, MIDI, Cubase, broker, file writes or networking.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Script } from 'node:vm';
import { pathToFileURL } from 'node:url';
import { instrumentForOfflineTesting } from './midi-handler-instrumentation-offline.mjs';

export const EXPECTED_DRIVER_SHA256 = '8909d96c973c262c01d8640eb835d7509fd3bc4db8312258302df4294abef1b8';
export function inspectDriver(bytes, expected = EXPECTED_DRIVER_SHA256) {
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expected) return { status: 'stopped', reason: 'SOURCE_HASH_MISMATCH' };
  try {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    new Script(source, { filename: 'offline-original.js' });
    const altered = instrumentForOfflineTesting(source);
    new Script(altered, { filename: 'offline-prototype.js' });
    return { status: 'ok', source_hash_matches: true, anchors_match: true, original_syntax: 'ok', prototype_syntax: 'ok', installed_or_loaded_version_verified: false, driver_modified: false, live_test_authorized: false };
  } catch {
    return { status: 'stopped', reason: 'SOURCE_OR_PROTOTYPE_CHECK_FAILED', driver_modified: false, live_test_authorized: false };
  }
}
function main() {
  if (process.argv.length !== 3) { console.log(JSON.stringify({ status: 'stopped', reason: 'EXPECTED_ONE_DRIVER_PATH' })); process.exitCode = 2; return; }
  let bytes;
  try { bytes = readFileSync(process.argv[2]); }
  catch { console.log(JSON.stringify({ status: 'stopped', reason: 'FILE_READ_FAILED' })); process.exitCode = 1; return; }
  const result = inspectDriver(bytes);
  console.log(JSON.stringify(result));
  if (result.status !== 'ok') process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
