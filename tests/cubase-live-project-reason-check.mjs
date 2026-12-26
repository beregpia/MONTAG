// Fake fixtures and fake stdio server only. Never starts Cubase, broker or MIDI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { diagnoseProject } from '../music-assistant/cubase-complete-adapter/diagnostics/live-project-reason-check.mjs';
import { launchGate } from '../music-assistant/cubase-complete-adapter/diagnostics/live-readonly-project-check.mjs';
const pack = data => ({ content: [{ type: 'text', text: JSON.stringify({ status: 'Ok', data }) }] });
const base = { project_title: 'Cubase Pro Проект - MCP-DRUM-TEST', project_epoch: 'epoch', driver: { state: { playing: false, recording: false } } };
let calls = [];
const result = await diagnoseProject(async name => { calls.push(name); return pack(base); });
assert.deepEqual(calls, ['project_read']);
assert.equal(result.title_matches_expected, true);
assert.equal(result.epoch_present_and_valid, true);
assert.equal(result.driver_response, 'present');
assert.equal(result.driver_error_code, null);
assert.equal(result.playing, 'false');
assert.equal(result.recording, 'false');
const unknown = await diagnoseProject(async () => pack({ project_title: 'private', project_epoch: '', driver: { state: { playing: null, recording: true } } }));
assert.equal(unknown.title_matches_expected, false);
assert.equal(unknown.epoch_present_and_valid, false);
assert.equal(unknown.playing, 'null');
assert.equal(unknown.recording, 'true');
assert(!JSON.stringify(unknown).includes('private'));
const err = await diagnoseProject(async () => pack({ ...base, driver: { error: 'private diagnostic' } }));
assert.equal(err.driver_response, 'error');
assert.equal(err.driver_error_code, 'OTHER_OR_MISSING_CODE');
assert.equal(err.playing, 'missing');
assert(!JSON.stringify(err).includes('private diagnostic'));
for (const code of ['DRIVER_OFFLINE', 'DRIVER_TIMEOUT', 'STALE_SESSION', 'BACKPRESSURE', 'PROTOCOL_ERROR', 'OPERATION_FAILED', 'STATE_UNKNOWN']) {
  const diagnostic = await diagnoseProject(async () => pack({ ...base, driver: { error: code } }));
  assert.equal(diagnostic.driver_error_code, code);
}
const strange = await diagnoseProject(async () => pack({ ...base, driver: { state: { playing: 'false', recording: 0 } } }));
assert.equal(strange.playing, 'unexpected_type');
assert.equal(strange.recording, 'unexpected_type');
await assert.rejects(() => diagnoseProject(async () => ({ isError: true, content: [] })), /MCP_RESULT_INVALID/);
const connection = launchGate('IGNORED_BY_FAKE', (exe, args, options) => spawn(exe, [args[0], '--', process.execPath, 'tests/fixtures/cubase-readonly-mcp-fake.mjs', 'live-fixture'], options));
try {
  await connection.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'fake-test', version: '1' } });
  const observed = await diagnoseProject(name => connection.request('tools/call', { name, arguments: {} }));
  assert.equal(observed.title_matches_expected, true);
  assert.equal(observed.playing, 'false');
} finally { connection.close(); }
console.log('PASS: project diagnosis fake fixtures and fake stdio only; no Cubase, broker or MIDI');
