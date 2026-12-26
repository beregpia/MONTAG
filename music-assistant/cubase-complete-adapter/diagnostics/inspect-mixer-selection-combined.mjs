// Experimental Windows diagnostic, NOT installed into Cubase, MONTAG, or the MCP server.
// One explicit run: validate the previously identified release, invoke its CLI doctor once,
// then (only on a narrowly accepted result) connect once to the existing broker for read requests.
// Doctor may start the broker. Broker startup can update its journal; an existing broker may start
// loopMIDI during its handshake. Broker/driver may change internal state or retry reads. No GUI input,
// track creation, plugin assignment, deletion, duplication, or broker termination is requested here.
// A successful result is NOT authorization to change a Cubase project. Never automatically retry.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { inspectDoctorCandidate } from './doctor-pipe-preflight-prototype.mjs';
import { connectExistingBroker, inspectWithReader } from './inspect-mixer-selection-readonly.mjs';

const ROOT = String.raw`F:\CubaseCompleteMCP-adapted`;
const MANIFEST_SHA = 'd8e1268be5c4247f82960d3418eed773a92b414e973b2b42cad2d01f93885e0b';
const RELEASE = 'montag-experimental-a5f8cf0';
const CANDIDATE = 'a5f8cf03a241e85550b550bc85dae57e253ee732';
const MAX_FILE_BYTES = 256 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 2 * 1024 * 1024;
const DOCTOR_TIMEOUT_MS = 30000;
const fail = code => Object.assign(new Error(code), { code });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

// Strict path and contents validation against the previously recorded manifest hash. Hashes provide
// consistency with that recorded artifact, not signature verification or protection against all local races.
// Exports/parameters make offline fixture testing possible; the entry point supplies only fixed constants.
export function validateRelease(root, expectedManifestSha, expectedCount = 65) {
  try {
    if (lstatSync(root).isSymbolicLink() || !lstatSync(root).isDirectory()) throw fail('RELEASE_PATH_UNSAFE');
    const manifestPath = path.join(root, 'release-manifest.json');
    const stat = lstatSync(manifestPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_MANIFEST_BYTES) throw fail('MANIFEST_UNSAFE');
    const bytes = readFileSync(manifestPath);
    if (hash(bytes) !== expectedManifestSha) throw fail('MANIFEST_HASH_MISMATCH');
    const manifest = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
    if (manifest.schema_version !== 2 || manifest.release_id !== RELEASE || manifest.source_dirty !== false ||
        manifest.configuration !== 'Release' || manifest.candidate_git_sha !== CANDIDATE || manifest.pipe_protocol_version !== 2 ||
        manifest.driver_contract_version !== 2 || !Array.isArray(manifest.files) || manifest.files.length !== expectedCount)
      throw fail('MANIFEST_UNEXPECTED');
    const seen = new Set();
    for (const entry of manifest.files) {
      if (!entry || typeof entry.path !== 'string' || !entry.path || entry.path.includes('\\') ||
          entry.path.startsWith('/') || entry.path.includes(':') || entry.path.includes('\0') ||
          !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || entry.bytes > MAX_FILE_BYTES ||
          typeof entry.sha256 !== 'string' || !/^[0-9a-f]{64}$/i.test(entry.sha256)) throw fail('MANIFEST_ENTRY_INVALID');
      const parts = entry.path.split('/');
      if (parts.some(part => !part || part === '.' || part === '..')) throw fail('MANIFEST_ENTRY_INVALID');
      const folded = entry.path.toLowerCase();
      if (seen.has(folded)) throw fail('MANIFEST_ENTRY_INVALID');
      seen.add(folded);
      let current = root;
      for (const [index, part] of parts.entries()) {
        current = path.join(current, part);
        const item = lstatSync(current);
        if (item.isSymbolicLink() || (index < parts.length - 1 && !item.isDirectory()) ||
            (index === parts.length - 1 && (!item.isFile() || item.size !== entry.bytes)))
          throw fail('RELEASE_FILE_INVALID');
      }
      if (hash(readFileSync(current)) !== entry.sha256.toLowerCase()) throw fail('RELEASE_FILE_HASH_MISMATCH');
    }
    // Refuse unexpected files, directories or links rather than permitting extra local payloads.
    let visited = 0;
    function walk(dir, prefix = '') {
      for (const name of readdirSync(dir)) {
        if (++visited > 1024) throw fail('RELEASE_CONTENTS_UNEXPECTED');
        const relative = prefix ? `${prefix}/${name}` : name;
        const full = path.join(dir, name), item = lstatSync(full);
        if (item.isSymbolicLink()) throw fail('RELEASE_CONTENTS_UNEXPECTED');
        if (item.isDirectory()) walk(full, relative);
        else if (!item.isFile() || (relative !== 'release-manifest.json' && !seen.has(relative.toLowerCase())))
          throw fail('RELEASE_CONTENTS_UNEXPECTED');
      }
    }
    walk(root);
    for (const name of ['CubaseCompleteMcp.Cli.exe', 'CubaseCompleteMcp.Cli.dll',
      'CubaseCompleteMcp.Broker.exe', 'CubaseCompleteMcp.Broker.dll', 'CubaseCompleteMcp.Core.dll'])
      if (!seen.has(name.toLowerCase())) throw fail('RELEASE_COMPONENT_MISSING');
    return path.join(root, 'CubaseCompleteMcp.Cli.exe');
  } catch (e) {
    if (e.code && /^(RELEASE_|MANIFEST_)/.test(e.code)) throw e;
    throw fail('RELEASE_UNAVAILABLE_OR_INVALID');
  }
}

export function invokeDoctor(cli, spawnImpl = spawn, timeoutMs = DOCTOR_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    let settled = false, stdout = [], size = 0, exitCode = null, exited = false;
    // If this launches a new broker, disable its loopMIDI autostart. This has no effect on a broker
    // already running in another process; it may retain different settings.
    const env = { ...process.env, CUBASE_COMPLETE_MCP_AUTO_START_LOOPMIDI: '0' };
    delete env.CUBASE_COMPLETE_MCP_BROKER;
    let child;
    // Doctor writes its JSON to stdout. Ignore stderr rather than leaving a broker descendant
    // holding a logging pipe whose reader will disappear when this diagnostic ends.
    try { child = spawnImpl(cli, ['doctor'], { cwd: path.dirname(cli), env, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); }
    catch { reject(fail('DOCTOR_START_FAILED')); return; }
    const timer = setTimeout(() => stop(exited ? 'DOCTOR_OUTPUT_INCOMPLETE' : 'DOCTOR_TIMEOUT'), timeoutMs);
    function unrefStreams() {
      // Descendants may inherit these pipe handles. Do not keep this process alive merely waiting
      // for a broker's inherited handles to close. The broker is not killed or otherwise controlled.
      child.stdout.unref?.(); child.unref?.();
    }
    function stop(code) {
      if (settled) return;
      settled = true; clearTimeout(timer);
      // Only attempt to stop the CLI child if it is still running. Never terminate the broker.
      if (!exited) { try { child.kill(); } catch { /* process may have already exited */ } }
      unrefStreams();
      reject(fail(code));
    }
    function tryFinish() {
      if (settled || !exited) return;
      if (exitCode !== 0) return stop('DOCTOR_EXIT_FAILED');
      let result;
      try { result = JSON.parse(Buffer.concat(stdout).toString('utf8').replace(/^\uFEFF/, '')); }
      catch { return; } // output may still be arriving after 'exit'; stay bounded by timer/size
      settled = true; clearTimeout(timer); unrefStreams(); resolve(result);
    }
    child.stdout.on('data', chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) return stop('DOCTOR_OUTPUT_TOO_LARGE');
      stdout.push(chunk); tryFinish();
    });
    child.stdout.on('error', () => stop('DOCTOR_STDOUT_ERROR'));
    child.on('error', () => stop('DOCTOR_START_FAILED'));
    child.on('exit', code => { exited = true; exitCode = code; tryFinish(); });
    child.on('close', code => {
      // 'close' is useful to identify invalid output, but may be delayed by inherited handles.
      if (!exited) { exited = true; exitCode = code; }
      tryFinish();
      if (!settled) stop('DOCTOR_OUTPUT_INVALID');
    });
  });
}

export async function runCombined({ validate, doctor, connect, inspect = inspectWithReader, clock = () => performance.now() }) {
  const cli = validate(); // validate before launching any executable
  const startedMs = clock();
  const doctorResult = await doctor(cli);
  const finishedMs = clock();
  const gate = inspectDoctorCandidate({ doctor: doctorResult, exitCode: 0, startedMs, finishedMs, nowMs: clock() });
  if (!gate.candidate) throw fail('PREFLIGHT_' + gate.reason.toUpperCase());
  // One connection only. No retry if broker exits or the pipe cannot be opened.
  return await inspect(connect());
}

export function validateKnownWindowsRelease() {
  if (process.platform !== 'win32') throw fail('WINDOWS_REQUIRED');
  return validateRelease(ROOT, MANIFEST_SHA);
}

async function main() {
  const result = await runCombined({
    validate: validateKnownWindowsRelease,
    doctor: invokeDoctor,
    connect: connectExistingBroker
  });
  console.log(JSON.stringify(result, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(e => {
    console.error(JSON.stringify({ status: 'stopped', reason: typeof e.code === 'string' ? e.code : 'UNEXPECTED_ERROR',
      verified: false, authorized: false }));
    process.exitCode = 1;
  });
}
