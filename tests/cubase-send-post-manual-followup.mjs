// Local fake data and temporary files only. No Cubase, real broker, MIDI or GUI.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {runPostManualFollowupOnce} from '../music-assistant/cubase-complete-adapter/diagnostics/live-send-post-manual-followup-check.mjs';
import {observeSelectedSendParameters} from '../music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-parameters-check.mjs';
const pack=data=>({content:[{type:'text',text:JSON.stringify({status:'Ok',data})}]});
const stage=mkdtempSync(path.join(tmpdir(),'send-followup-'));
const f=n=>path.join(stage,n);
try{
  let calls=0;
  await assert.rejects(runPostManualFollowupOnce(stage,async()=>{calls++;return {status:'observed'};}));assert.equal(calls,0);
  writeFileSync(f('selected-send-post-manual-complete.marker'),'closed');
  writeFileSync(f('selected-send-post-manual-result.json'),JSON.stringify({status:'stopped',reason:'PROJECT_OR_TRANSPORT_MISMATCH',retry_automatically:false}));
  const result=await runPostManualFollowupOnce(stage,async()=>{calls++;return observeSelectedSendParameters(async()=>pack({project_title:'OTHER PRIVATE TITLE',project_epoch:'epoch',driver:{state:{playing:false,recording:null}}}));});
  assert.equal(result.status,'stopped');assert.equal(result.reason,'PROJECT_OR_TRANSPORT_MISMATCH');
  assert.deepEqual(result.project_check,{phase:'before_send_read',title_matches_expected:false,epoch_valid:true,playing:'false',recording:'null'});
  assert.ok(!JSON.stringify(result).includes('OTHER PRIVATE TITLE'));
  assert.deepEqual(JSON.parse(readFileSync(f('selected-send-post-manual-followup-result.json'),'utf8')),result);
  await assert.rejects(runPostManualFollowupOnce(stage,async()=>{calls++;return {status:'observed'};}));assert.equal(calls,1);
  writeFileSync(f('selected-send-post-manual-result.json'),JSON.stringify({status:'observed'}));
  await assert.rejects(runPostManualFollowupOnce(stage,async()=>{calls++;return {status:'observed'};}),e=>e.code==='PRIOR_RESULT_MISMATCH');assert.equal(calls,1);
}finally{rmSync(stage,{recursive:true,force:true});}
const cli='music-assistant/cubase-complete-adapter/diagnostics/live-send-post-manual-followup-check.mjs';
assert.equal(spawnSync(process.execPath,[cli],{timeout:5000}).status,1);
console.log('PASS: post-manual follow-up one-shot and sanitized failure details; fake only');
