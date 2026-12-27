// Reconstruct a test-only driver from the current C# raw JS literals with a synthetic one-command catalog.
// This does NOT invoke .NET, generate a release, connect to MIDI, run Cubase, or test a real Steinberg host.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const base = 'music-assistant/cubase-complete-adapter/source';
const source = readFileSync(`${base}/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs`, 'utf8');
// The experimental setter must remain unreachable until broker/approval integration is designed and reviewed.
assert.equal((source.match(/experimentalUnwiredGuardedSendLevel/g) || []).length, 1);
assert.ok(!readFileSync(`${base}/src/CubaseCompleteMcp.Core/MidiProtocolV2.cs`, 'utf8').includes('["send.set"]'));
const literal = name => {
  const match = source.match(new RegExp(`private const string ${name} = """\\r?\\n([\\s\\S]*?)\\r?\\n""";`));
  assert.ok(match, `missing literal ${name}`); return match[1] + '\n';
};
const header = `"use strict";
var midiremote_api = require('midiremote_api_v1');
var DRIVER_VERSION = '0.2.0', PROTOCOL_VERSION = 2, DRIVER_CONTRACT_VERSION = 2;
var DRIVER_BUILD_ID = 'offline-study';
var INPUT_PORT_NAME = 'CubaseMCP To Cubase', OUTPUT_PORT_NAME = 'CubaseMCP From Cubase';
var deviceDriver = midiremote_api.makeDeviceDriver('CBMCP','CompleteBridge','CBMCP');
var midiInput = deviceDriver.mPorts.makeMidiInput('Cubase Complete MCP Command Input');
var midiOutput = deviceDriver.mPorts.makeMidiOutput('Cubase Complete MCP Feedback Output');
var detection = deviceDriver.makeDetectionUnit();
var portPair = detection.detectPortPair(midiInput, midiOutput);
portPair.expectInputNameEquals(INPUT_PORT_NAME); portPair.expectOutputNameEquals(OUTPUT_PORT_NAME);
if (detection.mPlatformFilter && detection.mPlatformFilter.expectPlatformWindows) detection.mPlatformFilter.expectPlatformWindows();
\n`;
const script = header + literal('ProtocolRuntimeSource') + '\n' + literal('HostMappingPreamble') +
  "\nregisterCommand('study-command','Project','Duplicate Tracks');\n\n" + literal('HostMappingCallbacksAndDispatch');
const temporary = mkdtempSync(join(tmpdir(), 'cubase-slot-scope-offline-'));
try {
  const driver = join(temporary, 'synthetic-driver.js'); writeFileSync(driver, script);
  const result = spawnSync(process.execPath, [`${base}/tests/CubaseCompleteMcp.Tests/DriverContract/driver-contract.mjs`, driver],
    { encoding: 'utf8', timeout: 30000, maxBuffer: 1024 * 1024 });
  assert.equal(result.status, 0, `mock harness failed: ${result.error?.message ?? result.stderr}`);
  const summary = JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1));
  assert.deepEqual(summary.failures, []); assert.ok(summary.checks >= 188);
  assert.ok(summary.groups['PLUGIN-READ-01 slot object must remain in target subtree'] >= 17);
  assert.ok(summary.groups['SEND-WRITE-AUDIT root and child semantics'] >= 5);
  assert.ok(summary.groups['GUARDED-SEND-UNWIRED successful fake callback'] >= 4);
  assert.ok(Object.keys(summary.groups).filter(x => x.startsWith('GUARDED-SEND-UNWIRED refuses ')).length >= 31);
  assert.ok(summary.groups['GUARDED-SEND-UNWIRED fake level change during reads'] >= 2);
  assert.ok(summary.groups['GUARDED-SEND-UNWIRED fake level change at last precondition'] >= 2);
  assert.ok(summary.groups['GUARDED-SEND-UNWIRED fake destination change at last precondition'] >= 2);
  assert.ok(summary.groups['GUARDED-SEND-UNWIRED fake exception before setter'] >= 1);
  assert.ok(summary.groups['GUARDED-SEND-UNWIRED fake exception after setter'] >= 2);
  assert.ok(summary.groups['GUARDED-SEND-UNWIRED fake routing race limitation'] >= 2);
  console.log(`PASS: ${summary.checks} checks on reconstructed JS and mock host only; no .NET, Windows, Cubase or Nexus.`);
} finally { rmSync(temporary, { recursive: true, force: true }); }
