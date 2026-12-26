// Reconstructs a mock-only driver from the generator's raw fragments, not from an installed Cubase driver.
// Runs the existing driver-contract harness for both variants. All host operations are mocked.
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { instrumentForOfflineTesting, instrumentHelloOnlyForOfflineTesting, classifySendMarkersForOfflineTesting } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-handler-instrumentation-offline.mjs';

const src = readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs', import.meta.url), 'utf8');
function raw(name) {
  const prefix = `private const string ${name} = """\n`;
  const start = src.indexOf(prefix); assert.ok(start >= 0 && src.indexOf(prefix, start + prefix.length) < 0);
  const end = src.indexOf('\n""";', start + prefix.length); assert.ok(end > start);
  return src.slice(start + prefix.length, end);
}
const header = `'use strict';
var midiremote_api = require('midiremote_api_v1');
var DRIVER_VERSION = '0.2.0', PROTOCOL_VERSION = 2, DRIVER_CONTRACT_VERSION = 2, DRIVER_BUILD_ID = 'offline-only';
var INPUT_PORT_NAME = 'CubaseMCP To Cubase', OUTPUT_PORT_NAME = 'CubaseMCP From Cubase';
var deviceDriver = midiremote_api.makeDeviceDriver('CBMCP', 'CompleteBridge', 'CBMCP');
var midiInput = deviceDriver.mPorts.makeMidiInput('Cubase Complete MCP Command Input');
var midiOutput = deviceDriver.mPorts.makeMidiOutput('Cubase Complete MCP Feedback Output');
var detection = deviceDriver.makeDetectionUnit();
var portPair = detection.detectPortPair(midiInput, midiOutput);
portPair.expectInputNameEquals(INPUT_PORT_NAME); portPair.expectOutputNameEquals(OUTPUT_PORT_NAME);
`;
const mockDriver = [header, raw('ProtocolRuntimeSource'), raw('HostMappingPreamble'), "registerCommand('offline-command','Transport','Start');", raw('HostMappingCallbacksAndDispatch')].join('\n');
const harness = new URL('../music-assistant/cubase-complete-adapter/source/tests/CubaseCompleteMcp.Tests/DriverContract/driver-contract.mjs', import.meta.url);
const tmp = mkdtempSync(join(tmpdir(), 'montag-offline-driver-'));
try {
  const summaries = [];
  for (const [name, text] of [['baseline', mockDriver], ['instrumented', instrumentForOfflineTesting(mockDriver)], ['classified', classifySendMarkersForOfflineTesting(instrumentForOfflineTesting(mockDriver))]]) {
    const file = join(tmp, name + '.js'); writeFileSync(file, text, { flag: 'wx' });
    const result = spawnSync(process.execPath, [fileURLToPath(harness), file], { encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
    assert.equal(result.error, undefined, `${name}: ${result.error}`);
    assert.equal(result.status, 0, `${name}: ${result.stderr}\n${result.stdout.slice(-3000)}`);
    const summary = JSON.parse(result.stdout.trim().split('\n').findLast(line => line.startsWith('{')));
    assert.deepEqual(summary.failures, []); assert.ok(summary.checks >= 100);
    summaries.push(summary);
  }
  assert.deepEqual(summaries[1], summaries[0], 'contract summary changed');
  assert.deepEqual(summaries[2], summaries[0], 'classified contract summary changed');
  const harnessText = readFileSync(harness, 'utf8');
  const split = harnessText.indexOf("scenario('hello and capabilities'");
  assert.ok(split > 0 && harnessText.indexOf("scenario('hello and capabilities'", split + 1) < 0);
  const helloHarness = harnessText.slice(0, split) + `
scenario('hello-only', {}, function (host) {
  var hello = ok(host, 'hello', 'system.hello', { client_nonce: 'n1' });
  check('nonce matches', !!hello && hello.client_nonce === 'n1');
  var before = JSON.stringify(host.calls);
  ['status.get', 'command.execute', 'transport.set', 'track.set', 'mixer.set', 'plugin.set', 'direct.set', 'project.set'].forEach(function (name) {
    var result = send(host, name, {});
    check('blocked ' + name, result.terminal === null && result.all.length === 0);
  });
  check('no mock host calls by blocked commands', JSON.stringify(host.calls) === before);
});
console.log(JSON.stringify({checks: checks, failures: failures}));
if (failures.length) process.exitCode = 1;
`;
  const restricted = join(tmp, 'hello-only.js'), isolatedHarness = join(tmp, 'hello-harness.mjs');
  writeFileSync(restricted, classifySendMarkersForOfflineTesting(instrumentHelloOnlyForOfflineTesting(mockDriver)), {flag:'wx'});
  writeFileSync(isolatedHarness, helloHarness, {flag:'wx'});
  const limited = spawnSync(process.execPath, [isolatedHarness, restricted], {encoding:'utf8', timeout:120000, maxBuffer:16 * 1024 * 1024});
  assert.equal(limited.error, undefined); assert.equal(limited.status, 0, limited.stdout + '\n' + limited.stderr);
  const limitedSummary = JSON.parse(limited.stdout.trim().split('\n').findLast(line => line.startsWith('{')));
  assert.equal(limitedSummary.checks, 11); assert.deepEqual(limitedSummary.failures, []);
  console.log(`PASS: ${summaries[0].checks} mock contract checks for baseline and instrumented, plus ${limitedSummary.checks} hello-only checks; no live Cubase`);
} finally { rmSync(tmp, { recursive: true, force: true }); }
