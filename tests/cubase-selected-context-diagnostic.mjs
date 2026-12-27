// Local fake MCP only; no Cubase, MIDI, broker, GUI or network.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {observeSelectedContext} from '../music-assistant/cubase-complete-adapter/diagnostics/live-selected-context-diagnostic.mjs';
import {runSelectedTreeOnce} from '../music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-tree-check.mjs';
const pack=data=>({content:[{type:'text',text:JSON.stringify({status:'Ok',data})}]});
const proj=()=>({project_title:'Cubase Pro Проект - MCP-DRUM-TEST',project_epoch:'private-epoch',driver:{state:{playing:false,recording:false}}});
const mixer=()=>({scope:'vst_mixer',truncated:false,bank_truncated:false,selected:{kind:'selected_track',title:'SYNTHETIC_DRUM_01',unique_id:'private-id',runtime_id:5,driver_epoch:3,project_epoch:'private-epoch'},channels:[{title:'SYNTHETIC_DRUM_01'}]});
async function run(change){
  const calls=[];let pc=0;
  const value=await observeSelectedContext(async name=>{calls.push(name);let d=name==='project_read'?proj():mixer();if(name==='project_read')pc++;if(change)d=change(d,name,pc);return pack(d);});
  return {value,calls};
}
const {value,calls}=await run();
assert.deepEqual(calls,['project_read','mixer_channels_read','project_read']);
assert.equal(value.status,'observed');
for(const [key,v] of Object.entries(value.checks))assert.equal(v,key==='truncated'||key==='bank_truncated'?false:true,key);
assert.equal(value.expected_title_channel_count,1);
assert.ok(!JSON.stringify(value).includes('private-id'));assert.ok(!JSON.stringify(value).includes('private-epoch'));
const wrong=await run((d,n)=>{if(n==='mixer_channels_read')d.selected.title='MONTAG_TEST_VRoom';return d;});
assert.equal(wrong.value.checks.selected_title_expected,false);assert.equal(wrong.value.selected_title,'MONTAG_TEST_VRoom');
const missing=await run((d,n)=>{if(n==='mixer_channels_read')d.selected=null;return d;});
assert.equal(missing.value.checks.selected_object,false);assert.equal(missing.value.selected_title,null);
const invalid=await run((d,n)=>{if(n==='mixer_channels_read'){d.selected.title='bad\nname';d.selected.runtime_id='bad';d.channels=null;}return d;});
assert.equal(invalid.value.selected_title,null);assert.equal(invalid.value.checks.selected_runtime_id_valid,false);assert.equal(invalid.value.checks.channels_array,false);
await assert.rejects(run((d,n,i)=>{if(n==='project_read'&&i===2)d.project_epoch='changed';return d;}),e=>e.code==='CONTEXT_CHANGED');
await assert.rejects(run((d,n)=>{if(n==='project_read')d.driver.state.playing=true;return d;}),e=>e.code==='PROJECT_OR_TRANSPORT_MISMATCH');
const stage=mkdtempSync(path.join(tmpdir(),'selected-context-test-'));
try{
  let calls=0;
  const result=await runSelectedTreeOnce(stage,async()=>{calls++;return value;},'selected-context-diagnostic');
  assert.equal(result.status,'observed');assert.equal(calls,1);
  assert.equal(JSON.parse(readFileSync(path.join(stage,'selected-context-diagnostic-result.json'),'utf8')).status,'observed');
  await assert.rejects(runSelectedTreeOnce(stage,async()=>{calls++;return value;},'selected-context-diagnostic'));assert.equal(calls,1);
}finally{rmSync(stage,{recursive:true,force:true});}
const cli='music-assistant/cubase-complete-adapter/diagnostics/live-selected-context-diagnostic.mjs';
assert.equal(spawnSync(process.execPath,[cli],{timeout:5000}).status,1);
console.log('PASS: selection diagnostic and one-shot; fake data only, no Cubase or MIDI');
