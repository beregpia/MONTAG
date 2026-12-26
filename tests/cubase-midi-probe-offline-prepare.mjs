// Test staging on a synthetic driver and a private mock checker copy with a test-only hash.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const root = mkdtempSync(join(tmpdir(), 'montag-prepare-test-')); let candidateDir;
try {
 const gen=readFileSync(new URL('../music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/MidiRemoteDriverGenerator.cs',import.meta.url),'utf8');
 function raw(name){const key=`private const string ${name} = """\n`,i=gen.indexOf(key),j=gen.indexOf('\n""";',i+key.length);assert.ok(i>=0&&j>i);return gen.slice(i+key.length,j);}
 const head=`'use strict'; var midiremote_api=require('midiremote_api_v1'); var DRIVER_VERSION='0.2.0', PROTOCOL_VERSION=2, DRIVER_CONTRACT_VERSION=2, DRIVER_BUILD_ID='offline-test'; var INPUT_PORT_NAME='CubaseMCP To Cubase', OUTPUT_PORT_NAME='CubaseMCP From Cubase'; var deviceDriver=midiremote_api.makeDeviceDriver('CBMCP','CompleteBridge','CBMCP'); var midiInput=deviceDriver.mPorts.makeMidiInput('in'); var midiOutput=deviceDriver.mPorts.makeMidiOutput('out'); var detection=deviceDriver.makeDetectionUnit(); var portPair=detection.detectPortPair(midiInput,midiOutput); portPair.expectInputNameEquals(INPUT_PORT_NAME); portPair.expectOutputNameEquals(OUTPUT_PORT_NAME);`;
 const driver=[head,raw('ProtocolRuntimeSource'),raw('HostMappingPreamble'),"registerCommand('offline-command','Transport','Start');",raw('HostMappingCallbacksAndDispatch')].join('\n');
 const driverBytes=Buffer.from(driver), syntheticHash=createHash('sha256').update(driverBytes).digest('hex');
 const diag=join(root,'diagnostics'), harnessDir=join(root,'source/tests/CubaseCompleteMcp.Tests/DriverContract'), inputDir=join(root,'input');
 for(const p of [diag,harnessDir,inputDir]) mkdirSync(p,{recursive:true});
 const base=new URL('../music-assistant/cubase-complete-adapter/diagnostics/',import.meta.url);
 for(const name of ['midi-handler-instrumentation-offline.mjs','midi-probe-offline-prepare.mjs']) copyFileSync(new URL(name,base),join(diag,name));
 const check=readFileSync(new URL('midi-driver-offline-check.mjs',base),'utf8').replace('8909d96c973c262c01d8640eb835d7509fd3bc4db8312258302df4294abef1b8',syntheticHash);
 writeFileSync(join(diag,'midi-driver-offline-check.mjs'),check);
 copyFileSync(new URL('../music-assistant/cubase-complete-adapter/source/tests/CubaseCompleteMcp.Tests/DriverContract/driver-contract.mjs',import.meta.url),join(harnessDir,'driver-contract.mjs'));
 const input=join(inputDir,'driver.js');writeFileSync(input,driverBytes);
 const run=spawnSync(process.execPath,[join(diag,'midi-probe-offline-prepare.mjs'),input],{encoding:'utf8',timeout:120000});
 assert.equal(run.status,0,run.stderr+' '+run.stdout);
 const result=JSON.parse(run.stdout.trim());assert.equal(result.status,'ok');assert.equal(result.mock_contract_checks,190);assert.equal(result.mock_hello_only_checks,11);assert.equal(result.installed,false);assert.equal(result.live_test_authorized,false);
 candidateDir=dirname(result.staged_text_file);assert.notEqual(candidateDir,inputDir);assert.equal(readFileSync(input,'utf8'),driver);const staged=readFileSync(result.staged_text_file,'utf8');assert.ok(staged.includes("envelope.operation !== 'system.hello'"));assert.ok(staged.includes('__montagSendCategory'));
 writeFileSync(input,'wrong'); const refused=spawnSync(process.execPath,[join(diag,'midi-probe-offline-prepare.mjs'),input],{encoding:'utf8',timeout:120000});assert.equal(refused.status,1);assert.equal(JSON.parse(refused.stdout).reason,'SOURCE_HASH_MISMATCH');
 console.log('PASS: offline stage creation, synthetic driver mock contracts, pinned hash refusal, source untouched');
} finally {if(candidateDir)rmSync(candidateDir,{recursive:true,force:true});rmSync(root,{recursive:true,force:true});}
