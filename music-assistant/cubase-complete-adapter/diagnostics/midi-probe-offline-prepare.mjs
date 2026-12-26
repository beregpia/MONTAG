// Offline staging ONLY. Never modifies the source driver or opens Cubase/MIDI/broker.
// Generates a hello-only research prototype in a fresh OS temp directory, after source-hash and mock checks.
// A full MIDI Remote driver still has other code and host callbacks: this is NOT a live-safe guarantee.
import { readFileSync, writeFileSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { EXPECTED_DRIVER_SHA256 } from './midi-driver-offline-check.mjs';
import { instrumentForOfflineTesting, instrumentHelloOnlyForOfflineTesting, classifySendMarkersForOfflineTesting } from './midi-handler-instrumentation-offline.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
function checkInside(root, child) { const p = relative(root, child); return p === '' || (!p.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')) && p !== '..' && !isAbsolute(p)); }
function runHarness(harness, script) {
  const run = spawnSync(process.execPath, [harness, script], { encoding:'utf8', timeout:120000, maxBuffer:32*1024*1024, windowsHide:true });
  if (run.error || run.status !== 0 || run.signal) throw Error('MOCK_HARNESS_FAILED');
  const line = run.stdout.trim().split(/\r?\n/).findLast(x => x.startsWith('{'));
  if (!line) throw Error('MOCK_SUMMARY_MISSING');
  const summary = JSON.parse(line);
  if (!Number.isInteger(summary.checks) || !Array.isArray(summary.failures) || summary.failures.length) throw Error('MOCK_CHECK_FAILED');
  return summary;
}
function main() {
  if (process.argv.length !== 3) throw Error('EXPECTED_ONE_DRIVER_PATH');
  const driver = realpathSync(process.argv[2]);
  const bytes = readFileSync(driver);
  if (hash(bytes) !== EXPECTED_DRIVER_SHA256) throw Error('SOURCE_HASH_MISMATCH');
  const original = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
  const full = classifySendMarkersForOfflineTesting(instrumentForOfflineTesting(original));
  const restricted = classifySendMarkersForOfflineTesting(instrumentHelloOnlyForOfflineTesting(original));
  new vm.Script(original); new vm.Script(full); new vm.Script(restricted);
  const testHarness = fileURLToPath(new URL('../source/tests/CubaseCompleteMcp.Tests/DriverContract/driver-contract.mjs', import.meta.url));
  const harnessText = readFileSync(testHarness, 'utf8');
  const needle = "scenario('hello and capabilities'", split = harnessText.indexOf(needle);
  if (split < 0 || harnessText.indexOf(needle, split + 1) >= 0) throw Error('HARNESS_ANCHOR_MISMATCH');
  const isolatedHarness = harnessText.slice(0, split) + `
scenario('hello-only', {}, function (host) {
  var hello = ok(host, 'hello', 'system.hello', {client_nonce: 'n1'});
  check('nonce matches', !!hello && hello.client_nonce === 'n1');
  var before = JSON.stringify(host.calls);
  ['status.get', 'command.execute', 'transport.set', 'track.set', 'mixer.set', 'plugin.set', 'direct.set', 'project.set'].forEach(function (name) {
    var result = send(host, name, {}); check('blocked ' + name, result.terminal === null && result.all.length === 0);
  });
  check('no mock host calls by blocked commands', JSON.stringify(host.calls) === before);
});
console.log(JSON.stringify({checks:checks, failures:failures}));
if (failures.length) process.exitCode = 1;
`;
  const tmpRoot = realpathSync(tmpdir());
  if (checkInside(dirname(driver), tmpRoot)) throw Error('TEMP_IS_IN_DRIVER_DIRECTORY');
  const stage = mkdtempSync(join(tmpRoot, 'montag-probe-offline-'));
  let keep = false;
  try {
    const baselinePath = join(stage, 'baseline.txt'), fullPath = join(stage, 'mock-instrumented.txt');
    const candidate = join(stage, 'hello-only-NOT-INSTALLABLE.txt'), restrictedHarness = join(stage, 'mock-hello-harness.mjs');
    for (const [p, text] of [[baselinePath, original], [fullPath, full], [candidate, restricted], [restrictedHarness, isolatedHarness]]) writeFileSync(p, text, {flag:'wx'});
    const baseline = runHarness(testHarness, baselinePath), instrumented = runHarness(testHarness, fullPath);
    if (baseline.checks < 100 || JSON.stringify(baseline) !== JSON.stringify(instrumented)) throw Error('MOCK_CONTRACT_MISMATCH');
    const limited = runHarness(restrictedHarness, candidate);
    if (limited.checks !== 11) throw Error('MOCK_HELLO_CHECK_COUNT');
    // Never leave additional executable copies behind after success.
    rmSync(baselinePath); rmSync(fullPath); rmSync(restrictedHarness);
    keep = true;
    console.log(JSON.stringify({status:'ok', source_hash_matches:true, mock_contract_checks:baseline.checks, mock_hello_only_checks:limited.checks, prototype_sha256:hash(Buffer.from(restricted)), staged_text_file:candidate, installed:false, live_test_authorized:false}));
  } finally { if (!keep) rmSync(stage, {recursive:true, force:true}); }
}
try { main(); } catch (e) { console.log(JSON.stringify({status:'stopped',reason:typeof e?.message === 'string' && /^[A-Z_]+$/.test(e.message) ? e.message : 'OFFLINE_PREPARE_FAILED',installed:false,live_test_authorized:false})); process.exitCode=1; }
