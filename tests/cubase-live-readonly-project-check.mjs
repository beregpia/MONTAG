// Fake data and temp fixtures only. Never starts the real MCP server, MIDI or Cubase.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launchGate, observeProjectAndChannels, stopReport, validateRelease } from '../music-assistant/cubase-complete-adapter/diagnostics/live-readonly-project-check.mjs';
const hash = x => createHash('sha256').update(x).digest('hex');
const temp = mkdtempSync(path.join(os.tmpdir(), 'montag-release-fixture-'));
try {
  const file = Buffer.from('FAKE NOT EXECUTABLE');
  writeFileSync(path.join(temp, 'CubaseCompleteMcp.Server.exe'), file);
  const manifest = Buffer.from(JSON.stringify({ schema_version: 2, release_id: 'montag-pulse-290f2c9-3c7c126c',
    configuration: 'Release', source_dirty: false, files: [{ path: 'CubaseCompleteMcp.Server.exe', bytes: file.length, sha256: hash(file) }] }));
  writeFileSync(path.join(temp, 'release-manifest.json'), manifest);
  assert.equal(validateRelease(temp, hash(manifest)), path.join(temp, 'CubaseCompleteMcp.Server.exe'));
  assert.throws(() => validateRelease(temp, '0'.repeat(64)), /MANIFEST_HASH_MISMATCH/);
  writeFileSync(path.join(temp, 'extra.dll'), 'unexpected');
  assert.throws(() => validateRelease(temp, hash(manifest)), /RELEASE_FILE_MISMATCH/);
  rmSync(path.join(temp, 'extra.dll'));
  writeFileSync(path.join(temp, 'CubaseCompleteMcp.Server.exe'), Buffer.from('FAKE NOT EXECUTABLF'));
  assert.throws(() => validateRelease(temp, hash(manifest)), /RELEASE_HASH_MISMATCH/);
} finally { rmSync(temp, { recursive: true, force: true }); }
const pack = data => ({ content: [{ type: 'text', text: JSON.stringify({ status: 'Ok', data }) }] });
const project = epoch => ({ project_title: 'Cubase Pro Проект - MCP-DRUM-TEST', project_epoch: epoch,
  driver: { state: { playing: false, recording: false } } });
const channels = { scope: 'vst_mixer', available_channel_count: 2, truncated: false, bank_truncated: false,
  channels: [{ title: 'Stereo Out', handle: 'MUST_NOT_BE_EXPOSED' }, { title: 'FAKE' }] };
let calls = [];
const result = await observeProjectAndChannels(async name => { calls.push(name); return pack(name === 'project_read' ? project('epoch-A') : channels); });
assert.deepEqual(calls, ['project_read', 'mixer_channels_read', 'project_read']);
assert.deepEqual(result.channel_titles, ['Stereo Out', 'FAKE']);
assert.equal(result.verified_project_identity, false);
assert.equal(JSON.stringify(result).includes('MUST_NOT_BE_EXPOSED'), false);
let count = 0;
await assert.rejects(() => observeProjectAndChannels(async name => name === 'project_read' ? pack(project(++count === 1 ? 'a' : 'b')) : pack(channels)), /PROJECT_CONTEXT_CHANGED/);
await assert.rejects(() => observeProjectAndChannels(async () => pack({ ...project('a'), project_title: 'different' })), /PROJECT_OR_TRANSPORT_MISMATCH/);
await assert.rejects(() => observeProjectAndChannels(async () => pack({ ...project('a'), driver: { state: { playing: false, recording: true } } })), /PROJECT_OR_TRANSPORT_MISMATCH/);
calls = [];
try {
  await observeProjectAndChannels(async name => { calls.push(name); return pack({ ...project('private-epoch'), project_title: 'private-title', driver: { error: 'DRIVER_OFFLINE' } }); });
  assert.fail('expected initial mismatch');
} catch (error) {
  assert.deepEqual(calls, ['project_read']);
  assert.deepEqual(stopReport(error), { status: 'stopped', reason: 'PROJECT_OR_TRANSPORT_MISMATCH', retry_automatically: false,
    details: { stage: 'before_channels', title_matches_expected: false, epoch_present_and_valid: true,
      driver_response: 'error', driver_error_code: 'DRIVER_OFFLINE', playing: 'missing', recording: 'missing' } });
  assert(!JSON.stringify(stopReport(error)).includes('private'));
}
calls = []; count = 0;
try {
  await observeProjectAndChannels(async name => {
    calls.push(name);
    return pack(name === 'mixer_channels_read' ? channels : ++count === 1 ? project('a') : { ...project('a'), driver: { state: { playing: null, recording: false }, error: 'secret error detail' } });
  });
  assert.fail('expected final mismatch');
} catch (error) {
  assert.deepEqual(calls, ['project_read', 'mixer_channels_read', 'project_read']);
  const report = stopReport(error);
  assert.equal(report.details.stage, 'after_channels');
  assert.equal(report.details.playing, 'null');
  assert.equal(report.details.recording, 'false');
  assert.equal(report.details.driver_error_code, 'OTHER_OR_MISSING_CODE');
  assert(!JSON.stringify(report).includes('secret'));
  assert(!JSON.stringify(report).includes('MUST_NOT_BE_EXPOSED'));
}
assert.deepEqual(stopReport(new Error('private')), { status: 'stopped', reason: 'UNEXPECTED_ERROR', retry_automatically: false });
await assert.rejects(() => observeProjectAndChannels(async () => ({ isError: true, content: [] })), /MCP_RESULT_INVALID/);
const fakeConnection = launchGate('IGNORED_BY_FAKE', (exe, args, options) =>
  spawn(exe, [args[0], '--', process.execPath, 'tests/fixtures/cubase-readonly-mcp-fake.mjs', 'live-fixture'], options));
try {
  const hello = await fakeConnection.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'fake-test', version: '1' } });
  assert.equal(hello.serverInfo.name, 'montag-readonly-gate-experimental');
  const liveFixture = await observeProjectAndChannels(name => fakeConnection.request('tools/call', { name, arguments: {} }));
  assert.equal(liveFixture.project_epoch, 'fixture-epoch');
  assert.deepEqual(liveFixture.channel_titles, ['Stereo Out', 'FAKE']);
} finally { fakeConnection.close(); }
console.log('PASS: fake manifests, stdio chain and observation fixtures; no real server or Cubase');
