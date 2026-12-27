// Fake local files and injected function only: no real Cubase, broker, MIDI, GUI or network.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {runPostManualOnce} from '../music-assistant/cubase-complete-adapter/diagnostics/live-send-post-manual-check.mjs';
const stage=mkdtempSync(path.join(tmpdir(),'post-manual-test-'));
const f=n=>path.join(stage,n);
const previous={status:'observed',selected_track:'SYNTHETIC_DRUM_01',fx_channel_title:'MONTAG_TEST_VRoom',first_send:{unique_name:'Slot',title:'1'}};
try{
  let calls=0;
  await assert.rejects(runPostManualOnce(stage,async()=>{calls++;return {status:'observed'};}));assert.equal(calls,0);
  writeFileSync(f('selected-send-after-selection-complete.marker'),'closed');
  writeFileSync(f('selected-send-after-selection-result.json'),JSON.stringify(previous));
  const result=await runPostManualOnce(stage,async()=>{calls++;return {status:'observed'};});
  assert.equal(result.status,'observed');assert.equal(calls,1);
  assert.equal(JSON.parse(readFileSync(f('selected-send-post-manual-result.json'),'utf8')).status,'observed');
  assert.deepEqual(JSON.parse(readFileSync(f('selected-send-after-selection-result.json'),'utf8')),previous);
  await assert.rejects(runPostManualOnce(stage,async()=>{calls++;return {status:'observed'};}));assert.equal(calls,1);
  writeFileSync(f('selected-send-after-selection-result.json'),JSON.stringify({...previous,selected_track:'OTHER'}));
  await assert.rejects(runPostManualOnce(stage,async()=>{calls++;return {status:'observed'};}),e=>e.code==='PRIOR_RESULT_MISMATCH');assert.equal(calls,1);
  writeFileSync(f('selected-send-after-selection-result.json'),'{bad');
  await assert.rejects(runPostManualOnce(stage,async()=>{calls++;return {status:'observed'};}),e=>e.code==='PRIOR_RESULT_INVALID');assert.equal(calls,1);
}finally{rmSync(stage,{recursive:true,force:true});}
const cli='music-assistant/cubase-complete-adapter/diagnostics/live-send-post-manual-check.mjs';
assert.equal(spawnSync(process.execPath,[cli],{timeout:5000}).status,1);
console.log('PASS: post-manual read reservation and prior-result checks; fake only');
