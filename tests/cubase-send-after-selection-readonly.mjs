// Fake-only reservation test, with no Cubase, MIDI, real broker, GUI or network.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {runAfterSelectionOnce} from '../music-assistant/cubase-complete-adapter/diagnostics/live-send-after-selection-check.mjs';
const dir=mkdtempSync(path.join(tmpdir(),'after-selection-test-'));
const file=n=>path.join(dir,n);
const write=(base,result)=>{writeFileSync(file(`${base}-complete.marker`),'closed');writeFileSync(file(`${base}-result.json`),JSON.stringify(result));};
try{
  write('selected-send-parameters',{status:'stopped',reason:'SELECTION_UNAVAILABLE_OR_MISMATCH',retry_automatically:false});
  write('selected-context-diagnostic',{status:'observed',stage:'mixer_selection_diagnostic',selected_title:'MONTAG_TEST_VRoom',checks:{selected_title_expected:false}});
  let calls=0;
  const result=await runAfterSelectionOnce(dir,async()=>{calls++;return {status:'observed'};});
  assert.equal(result.status,'observed');assert.equal(calls,1);
  assert.equal(JSON.parse(readFileSync(file('selected-send-after-selection-result.json'),'utf8')).status,'observed');
  assert.equal(JSON.parse(readFileSync(file('selected-send-parameters-result.json'),'utf8')).status,'stopped');
  await assert.rejects(runAfterSelectionOnce(dir,async()=>{calls++;return {status:'observed'};}));assert.equal(calls,1);
  write('selected-context-diagnostic',{status:'observed',stage:'mixer_selection_diagnostic',selected_title:'OTHER',checks:{selected_title_expected:false}});
  await assert.rejects(runAfterSelectionOnce(dir,async()=>{calls++;return {status:'observed'};}),e=>e.code==='PRIOR_RESULT_MISMATCH');assert.equal(calls,1);
  writeFileSync(file('selected-context-diagnostic-result.json'),'{bad');
  await assert.rejects(runAfterSelectionOnce(dir,async()=>{calls++;return {status:'observed'};}),e=>e.code==='PRIOR_RESULT_INVALID');assert.equal(calls,1);
}finally{rmSync(dir,{recursive:true,force:true});}
const cli='music-assistant/cubase-complete-adapter/diagnostics/live-send-after-selection-check.mjs';
assert.equal(spawnSync(process.execPath,[cli],{timeout:5000}).status,1);
console.log('PASS: distinct post-selection one-shot and prior-result checks; fake only');
