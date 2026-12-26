import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { validateRelease, invokeDoctor, runCombined } from '../music-assistant/cubase-complete-adapter/diagnostics/inspect-mixer-selection-combined.mjs';

const hash = b => createHash('sha256').update(b).digest('hex');
const root = mkdtempSync(path.join(tmpdir(), 'cubase-combined-mock-'));
const names = ['CubaseCompleteMcp.Cli.exe', 'CubaseCompleteMcp.Cli.dll', 'CubaseCompleteMcp.Broker.exe',
  'CubaseCompleteMcp.Broker.dll', 'CubaseCompleteMcp.Core.dll'];
const manifest = { schema_version: 2, release_id: 'montag-experimental-a5f8cf0', source_dirty: false,
  configuration: 'Release', candidate_git_sha: 'a5f8cf03a241e85550b550bc85dae57e253ee732',
  pipe_protocol_version: 2, driver_contract_version: 2, files: names.map(name => {
    const content = Buffer.from('fake-' + name); writeFileSync(path.join(root, name), content);
    return { path: name, bytes: content.length, sha256: hash(content), role: 'fictional' };
  }) };
function saveManifest(m = manifest) { const data = Buffer.from(JSON.stringify(m)); writeFileSync(path.join(root, 'release-manifest.json'), data); return hash(data); }
const expectedHash = saveManifest();
try {
  assert.equal(validateRelease(root, expectedHash, 5), path.join(root, names[0]));
  assert.throws(() => validateRelease(root, '0'.repeat(64), 5), e => e.code === 'MANIFEST_HASH_MISMATCH');
  writeFileSync(path.join(root, names[1]), 'corrupted');
  assert.throws(() => validateRelease(root, expectedHash, 5), e => ['RELEASE_FILE_INVALID', 'RELEASE_FILE_HASH_MISMATCH'].includes(e.code));
  writeFileSync(path.join(root, names[1]), Buffer.from('fake-' + names[1]));
  writeFileSync(path.join(root, 'unlisted.dll'), 'unlisted');
  assert.throws(() => validateRelease(root, expectedHash, 5), e => e.code === 'RELEASE_CONTENTS_UNEXPECTED');
  rmSync(path.join(root, 'unlisted.dll'));
  const bad = structuredClone(manifest); bad.files[0].path = '../escape';
  const badHash = saveManifest(bad);
  assert.throws(() => validateRelease(root, badHash, 5), e => e.code === 'MANIFEST_ENTRY_INVALID');
  saveManifest();
  const target = path.join(root, names[0]); rmSync(target); symlinkSync(names[1], target);
  assert.throws(() => validateRelease(root, expectedHash, 5), e => e.code === 'RELEASE_FILE_INVALID');
} finally { rmSync(root, { recursive: true, force: true }); }

function fakeSpawn({ output = '{}', exit = 0, error = false, hang = false, onSpawn } = {}) {
  return (cli, args, opts) => {
    onSpawn?.(cli, args, opts);
    const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter();
    c.killed = false; c.kill = () => { c.killed = true; };
    queueMicrotask(() => {
      if (error) return c.emit('error', new Error('private detail'));
      if (hang) return;
      const b = Buffer.from(output);
      c.stdout.emit('data', b.subarray(0, 2)); c.stdout.emit('data', b.subarray(2));
      c.emit('close', exit);
    });
    return c;
  };
}
let spawnChecked = false;
const doc = await invokeDoctor('/fixture/Cli.exe', fakeSpawn({ output: '{"ok":true}', onSpawn: (cli, args, opts) => {
  spawnChecked = true; assert.equal(cli, '/fixture/Cli.exe'); assert.deepEqual(args, ['doctor']);
  assert.equal(opts.env.CUBASE_COMPLETE_MCP_AUTO_START_LOOPMIDI, '0');
  assert.equal('CUBASE_COMPLETE_MCP_BROKER' in opts.env, false); assert.equal(opts.windowsHide, true);
  assert.deepEqual(opts.stdio, ['ignore', 'pipe', 'ignore']);
} }));
assert.equal(spawnChecked, true); assert.equal(doc.ok, true);
// Model real byte-stream ordering: CLI exit can precede the final stdout chunk.
const exitBeforeData = () => {
  const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
  queueMicrotask(() => { c.stdout.emit('data', Buffer.from('{"ok":')); c.emit('exit', 0);
    queueMicrotask(() => c.stdout.emit('data', Buffer.from('true}'))); });
  return c;
};
assert.equal((await invokeDoctor('/fixture/Cli.exe', exitBeforeData)).ok, true);
const exitedWithIncompleteData = () => {
  const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
  queueMicrotask(() => { c.stdout.emit('data', Buffer.from('{')); c.emit('exit', 0); });
  return c;
};
await assert.rejects(invokeDoctor('/fixture/Cli.exe', exitedWithIncompleteData, 20), e => e.code === 'DOCTOR_OUTPUT_INCOMPLETE');
// POSIX simulation: a CLI emits JSON and exits while a descendant holds its stdout/stderr open.
// This is not proof that .NET on Windows actually inherits the handles in the user's setup.
const fakeCli = `const {spawn}=require('node:child_process');const p=spawn(process.execPath,['-e','setTimeout(()=>{},1200)'],{stdio:'inherit'});p.unref();console.log('{"ok":true}')`;
let childStreamsClosed = false;
const inheritedSpawn = (_cli, _args, opts) => {
  const c = spawn(process.execPath, ['-e', fakeCli], opts);
  c.on('close', () => { childStreamsClosed = true; });
  return c;
};
assert.equal((await invokeDoctor(process.cwd() + '/fixture.exe', inheritedSpawn, 800)).ok, true);
assert.equal(childStreamsClosed, false, 'result must not wait for the descendant to close inherited streams');
for (const [config, code] of [[{ exit: 1 }, 'DOCTOR_EXIT_FAILED'], [{ output: 'broken' }, 'DOCTOR_OUTPUT_INVALID'],
  [{ error: true }, 'DOCTOR_START_FAILED'], [{ hang: true }, 'DOCTOR_TIMEOUT'],
  [{ output: 'x'.repeat(2 * 1024 * 1024 + 1) }, 'DOCTOR_OUTPUT_TOO_LARGE']]) {
  await assert.rejects(invokeDoctor('/fake', fakeSpawn(config), 20), e => e.code === code && !e.message.includes('private'));
}

const release = 'montag-experimental-a5f8cf0';
function ready() { return { cubase_running: true, broker_error: null, requesting_client_release_id: release,
  active_broker_release_id: release, broker_status: { status: 'Ok', data: { client_release_id: release,
    broker_release_id: release, release_mismatch: false, pipe_name: 'CubaseCompleteMcp.v2', pipe_protocol_version: 2,
    status: { status: 'Ok', data: { cubase_running: true, broker_online: true, driver_online: true, connection_state: 'ready',
      midi_input_available: true, midi_output_available: true, loopmidi_process_running: true,
      loopmidi_autostart_attempted: false, cubase_restart_required: false, client_release_id: release,
      broker_release_id: release, release_mismatch: false, pipe_protocol_version: 2, driver_contract_version: 2,
      driver_build_id: 'b9f9d53adc68337f35104e7172daae98d333fe227556bfa1d00a75b7524a1384' } } } } }; }
let calls = [];
const params = { validate: () => { calls.push('validate'); return '/fixture/Cli.exe'; },
  doctor: async () => { calls.push('doctor'); return ready(); }, connect: () => { calls.push('connect'); return {}; },
  inspect: async () => { calls.push('inspect'); return { authorized: false, verified: false }; }, clock: () => 1 };
assert.equal((await runCombined(params)).authorized, false);
assert.deepEqual(calls, ['validate', 'doctor', 'connect', 'inspect']);
calls = [];
await assert.rejects(runCombined({ ...params, validate: () => { throw Object.assign(new Error('bad'), { code: 'MANIFEST_HASH_MISMATCH' }); } }), e => e.code === 'MANIFEST_HASH_MISMATCH');
assert.deepEqual(calls, []);
calls = [];
await assert.rejects(runCombined({ ...params, doctor: async () => { calls.push('doctor'); const r = ready(); r.broker_status.data.status.data.driver_online = false; return r; } }), e => e.code === 'PREFLIGHT_HOST_NOT_READY');
assert.deepEqual(calls, ['validate', 'doctor']);
calls = [];
let clock = 0;
await assert.rejects(runCombined({ ...params, clock: () => (clock += 10001) }), e => e.code === 'PREFLIGHT_DIAGNOSTIC_TIMING_UNUSABLE');
assert.deepEqual(calls, ['validate', 'doctor']);
calls = [];
await assert.rejects(runCombined({ ...params, connect: () => { calls.push('connect'); throw Object.assign(new Error('offline'), { code: 'PIPE_ERROR_CONNECT_ENOENT' }); } }), e => e.code === 'PIPE_ERROR_CONNECT_ENOENT');
assert.deepEqual(calls, ['validate', 'doctor', 'connect']);
console.log('PASS: fake files, fake process and synthetic doctor response only; no Windows, real CLI, broker, Cubase or Nexus.');
