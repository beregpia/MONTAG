// One-shot, user-authorized Windows read-only experiment; no setup, UI input, project writes or retry.
// Launches a pinned local MCP server through readonly-mcp-gate.mjs. That server can start a broker,
// write logs, and perform MIDI handshakes. Named-pipe peer/process identity is NOT authenticated.
// No safety property is implied by a matching title, manifest, response, hash, or driver epoch.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const RELEASE_ROOT = String.raw`F:\CubaseMCP-build-test\montag-pulse-290f2c9-3c7c126c`;
const MANIFEST_HASH = '7cae1d8dce17ecacdb44ca6cf0b1a3f4468ab1f62893096e883c5eb6b36db94c';
const EXPECTED_TITLE = 'Cubase Pro Проект - MCP-DRUM-TEST';
const hash = value => createHash('sha256').update(value).digest('hex');
const fail = reason => Object.assign(new Error(reason), { code: reason });
const validText = text => typeof text === 'string' && text.length <= 300 && !/[\x00-\x1f\x7f]/.test(text);

// Exported for fixture-only tests. Exact manifest hash is only an integrity anchor, not a signature.
export function validateRelease(root, expectedHash) {
  try {
    if (!/^[a-f0-9]{64}$/.test(expectedHash)) throw fail('INVALID_EXPECTED_HASH');
    const rootStat = lstatSync(root);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw fail('UNSAFE_RELEASE_ROOT');
    const manifestPath = path.join(root, 'release-manifest.json');
    const stat = lstatSync(manifestPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 2 * 1024 * 1024) throw fail('UNSAFE_MANIFEST');
    const bytes = readFileSync(manifestPath);
    if (hash(bytes) !== expectedHash) throw fail('MANIFEST_HASH_MISMATCH');
    const manifest = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    if (manifest.schema_version !== 2 || manifest.release_id !== 'montag-pulse-290f2c9-3c7c126c' ||
        manifest.configuration !== 'Release' || manifest.source_dirty !== false ||
        !Array.isArray(manifest.files) || manifest.files.length < 1 || manifest.files.length > 2000) throw fail('UNEXPECTED_MANIFEST');
    const expected = new Map();
    for (const entry of manifest.files) {
      if (typeof entry?.path !== 'string' || !entry.path || entry.path.includes('\\') || entry.path.includes(':') ||
          entry.path.split('/').some(x => !x || x === '.' || x === '..') ||
          !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || entry.bytes > 256 * 1024 * 1024 ||
          typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256)) throw fail('UNSAFE_MANIFEST_ENTRY');
      const key = entry.path.toLowerCase();
      if (key === 'release-manifest.json' || expected.has(key)) throw fail('DUPLICATE_MANIFEST_ENTRY');
      expected.set(key, entry);
    }
    if (!expected.has('cubasecompletemcp.server.exe')) throw fail('SERVER_EXE_MISSING');
    const visited = new Set();
    function walk(directory, prefix = '', depth = 0) {
      if (depth > 16) throw fail('RELEASE_DEPTH_LIMIT');
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw fail('RELEASE_REPARSE_POINT');
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        const full = path.join(directory, entry.name);
        const item = lstatSync(full);
        if (item.isSymbolicLink()) throw fail('RELEASE_REPARSE_POINT');
        if (item.isDirectory()) { walk(full, rel, depth + 1); continue; }
        if (!item.isFile()) throw fail('UNEXPECTED_RELEASE_ITEM');
        if (rel === 'release-manifest.json') continue;
        const key = rel.toLowerCase(), listed = expected.get(key);
        if (!listed || visited.has(key) || rel !== listed.path || item.size !== listed.bytes) throw fail('RELEASE_FILE_MISMATCH');
        if (hash(readFileSync(full)) !== listed.sha256.toLowerCase()) throw fail('RELEASE_HASH_MISMATCH');
        visited.add(key);
      }
    }
    walk(root);
    if (visited.size !== expected.size) throw fail('RELEASE_FILE_MISSING');
    return path.join(root, expected.get('cubasecompletemcp.server.exe').path);
  } catch (e) {
    if (typeof e?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(e.code) && !['ENOENT', 'EACCES', 'EPERM', 'EISDIR'].includes(e.code)) throw e;
    throw fail('RELEASE_UNAVAILABLE_OR_INVALID');
  }
}

function unpack(result) {
  if (result?.isError || !Array.isArray(result?.content) || result.content.length !== 1 ||
      result.content[0]?.type !== 'text' || typeof result.content[0].text !== 'string' || result.content[0].text.length > 2 * 1024 * 1024) throw fail('MCP_RESULT_INVALID');
  let response;
  try { response = JSON.parse(result.content[0].text); } catch { throw fail('MCP_RESULT_INVALID'); }
  if (response?.status !== 'Ok' || !response.data) throw fail('READ_FAILED');
  return response.data;
}

const driverCodes = new Set(['DRIVER_OFFLINE', 'DRIVER_TIMEOUT', 'STALE_SESSION', 'BACKPRESSURE',
  'PROTOCOL_ERROR', 'OPERATION_FAILED', 'STATE_UNKNOWN']);
const describeState = value => value === true ? 'true' : value === false ? 'false' :
  value === null ? 'null' : value === undefined ? 'missing' : 'unexpected_type';

// A failure report reveals no raw title, epoch, driver message, channel data or handles.
function projectMismatchDetails(d, stage) {
  const driver = d?.driver;
  const isDriverObject = driver && typeof driver === 'object' && !Array.isArray(driver);
  const hasDriverError = !!isDriverObject && Object.hasOwn(driver, 'error');
  return { stage, title_matches_expected: d?.project_title === EXPECTED_TITLE,
    epoch_present_and_valid: !!d?.project_epoch && validText(d.project_epoch),
    driver_response: !isDriverObject ? 'missing_or_invalid' : hasDriverError ? 'error' : 'present',
    driver_error_code: hasDriverError ? (driverCodes.has(driver.error) ? driver.error : 'OTHER_OR_MISSING_CODE') : null,
    playing: describeState(driver?.state?.playing), recording: describeState(driver?.state?.recording) };
}

export function stopReport(error) {
  const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(error.code) ? error.code : 'UNEXPECTED_ERROR';
  const result = { status: 'stopped', reason: code, retry_automatically: false };
  if (code === 'PROJECT_OR_TRANSPORT_MISMATCH' && error.details) result.details = error.details;
  return result;
}

// The injected call adapter is used by mock tests too; it receives no writes or dynamic tool names.
export async function observeProjectAndChannels(call) {
  if (typeof call !== 'function') throw fail('READ_ADAPTER_REQUIRED');
  const readProject = async stage => {
    const d = unpack(await call('project_read'));
    if (d.project_title !== EXPECTED_TITLE || !validText(d.project_epoch) || !d.project_epoch ||
        d.driver?.state?.playing !== false || d.driver?.state?.recording !== false) {
      throw Object.assign(fail('PROJECT_OR_TRANSPORT_MISMATCH'), { details: projectMismatchDetails(d, stage) });
    }
    return d;
  };
  const before = await readProject('before_channels');
  const channels = unpack(await call('mixer_channels_read'));
  if (channels.scope !== 'vst_mixer' || !Array.isArray(channels.channels) || channels.channels.length > 256 ||
      typeof channels.truncated !== 'boolean' || typeof channels.bank_truncated !== 'boolean' ||
      !Number.isSafeInteger(channels.available_channel_count) || channels.available_channel_count < 0 ||
      channels.channels.some(c => !validText(c?.title))) throw fail('CHANNEL_READ_INVALID');
  const after = await readProject('after_channels');
  if (before.project_epoch !== after.project_epoch || before.project_title !== after.project_title) throw fail('PROJECT_CONTEXT_CHANGED');
  return { status: 'observed', project_title: before.project_title, project_epoch: before.project_epoch,
    transport: { playing: false, recording: false }, mixer_scope: channels.scope,
    available_channel_count: channels.available_channel_count, listed_channel_count: channels.channels.length,
    truncated: channels.truncated, bank_truncated: channels.bank_truncated,
    channel_titles: channels.channels.map(c => c.title), verified_project_identity: false,
    notes: ['Title and epoch do not uniquely identify a project.', 'Two snapshots are not atomic.',
      'Read-only observation is not authorization for subsequent actions.'] };
}

export function launchGate(serverPath, spawnImpl = spawn) {
  const gate = path.join(path.dirname(fileURLToPath(import.meta.url)), 'readonly-mcp-gate.mjs');
  const env = { ...process.env, CUBASE_COMPLETE_MCP_AUTO_START_LOOPMIDI: '0' };
  delete env.CUBASE_COMPLETE_MCP_BROKER;
  const child = spawnImpl(process.execPath, [gate, '--', serverPath], { shell: false, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const pending = new Map(); let nextId = 0, closed = false;
  const stop = () => {
    if (closed) return; closed = true;
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(fail('GATE_CLOSED')); }
    pending.clear(); lines.close(); child.stdin.destroy(); if (!child.killed) child.kill();
  };
  child.on('error', stop); child.on('exit', stop); child.stdin.on('error', stop);
  lines.on('line', line => {
    if (line.length > 4 * 1024 * 1024) { stop(); return; }
    let msg; try { msg = JSON.parse(line); } catch { stop(); return; }
    const p = pending.get(msg?.id); if (!p) return;
    pending.delete(msg.id); clearTimeout(p.timer);
    if (msg.error || !Object.hasOwn(msg, 'result')) p.reject(fail('GATE_REQUEST_FAILED')); else p.resolve(msg.result);
  });
  const request = (method, params) => new Promise((resolve, reject) => {
    if (closed) { reject(fail('GATE_CLOSED')); return; }
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(fail('GATE_TIMEOUT')); }, 20000);
    pending.set(id, { resolve, reject, timer });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const close = () => {
    if (closed) return;
    closed = true;
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(fail('GATE_CLOSED')); }
    pending.clear();
    // EOF lets the gate close its own upstream server. Broker lifetime is not controlled here.
    child.stdin.end();
    const timer = setTimeout(() => { if (!child.killed && child.exitCode === null) child.kill(); }, 1500);
    timer.unref();
    child.once('exit', () => { clearTimeout(timer); lines.close(); });
  };
  return { request, close };
}

async function main() {
  if (process.platform !== 'win32' || process.argv.length !== 3 || process.argv[2] !== '--authorized-readonly') throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const server = validateRelease(RELEASE_ROOT, MANIFEST_HASH);
  const connection = launchGate(server);
  try {
    const hello = await connection.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'montag-readonly-check', version: '0.1' } });
    if (hello?.serverInfo?.name !== 'montag-readonly-gate-experimental') throw fail('UNEXPECTED_GATE');
    const observed = await observeProjectAndChannels(name => connection.request('tools/call', { name, arguments: {} }));
    console.log(JSON.stringify(observed, null, 2));
  } finally { connection.close(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    console.error(JSON.stringify(stopReport(error)));
    process.exitCode = 1;
  });
}
