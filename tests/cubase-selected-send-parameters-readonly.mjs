// Fake MCP fixtures and local stdio only. Never contacts Cubase, MIDI or a real broker.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {observeSelectedSendParameters} from '../music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-parameters-check.mjs';
import {runSelectedTreeOnce} from '../music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-tree-check.mjs';
import {launchGate} from '../music-assistant/cubase-complete-adapter/diagnostics/live-readonly-project-check.mjs';
const pack=data=>({content:[{type:'text',text:JSON.stringify({status:'Ok',data})}]});
const project=()=>({project_title:'Cubase Pro Проект - MCP-DRUM-TEST',project_epoch:'private-epoch',driver:{state:{playing:false,recording:false}}});
const track=()=>({kind:'mixer_channel',title:'SYNTHETIC_DRUM_01',unique_id:'private-track',runtime_id:42,driver_epoch:3,project_epoch:'private-epoch'});
const fx=()=>({kind:'mixer_channel',title:'MONTAG_TEST_VRoom',unique_id:'private-fx',runtime_id:43,driver_epoch:3,project_epoch:'private-epoch'});
const mixer=()=>({scope:'vst_mixer',truncated:false,bank_truncated:false,channels:[track(),fx()],selected:{...track(),kind:'selected_track'}});
const tree=()=>({root:'selected_track',base_object_id:1,truncated:true,limits:{max_nodes:64,max_depth:2,max_parameters:8,include_parameters:true},
  truncation:{queued_nodes_unvisited:0,node_limit_children:0,depth_limit_children:2,nodes_with_truncated_parameters:1},
  nodes:[{object_id:1,parent_id:-1,depth:0,unique_id:'private-track',unique_name:'Channel',title:'SYNTHETIC_DRUM_01',parameter_total:40},
    {object_id:2,parent_id:1,depth:1,unique_name:'Sends',title:'Посылы',parameter_total:6},
    {object_id:3,parent_id:2,depth:2,unique_name:'Slot',title:'1',parameter_total:5,parameters_truncated:false,parameters:[
      {tag:5,title:'Synthetic level',process_value:0.25,display_value:'-24',plain_value:-24,units:'dB',value_type:'float',edit_locked:false},
      {tag:6,title:'Synthetic on',process_value:0,display_value:'Off',units:'',value_type:1,edit_locked:false},
      {tag:7,title:'Synthetic A'}, {tag:8,title:'Synthetic B'}, {tag:9,title:'Synthetic C'}]}]});
async function run(change) {
  const calls=[];let ps=0,ms=0;
  const result=await observeSelectedSendParameters(async name=>{
    calls.push(name);if(name==='project_read')ps++;if(name==='mixer_channels_read')ms++;
    let d=name==='project_read'?project():name==='mixer_channels_read'?mixer():tree();
    if(change)d=change(d,name,{ps,ms});return pack(d);
  });
  return {result,calls};
}
const {result,calls}=await run();
assert.deepEqual(calls,['project_read','mixer_channels_read','selected_send_parameters_read','mixer_channels_read','project_read']);
assert.equal(result.status,'observed');assert.equal(result.first_send.parameters.length,5);
assert.equal(result.first_send.parameters[0].display_value,'-24');assert.equal(result.first_send.tree_truncated,true);
assert.equal(result.project_identity_verified,false);assert.equal(result.selection_continuous_not_proven,true);
for(const secret of ['private-track','private-fx','private-epoch','object_id','runtime_id','handle'])assert.ok(!JSON.stringify(result).includes(secret),secret);
const rejects=(f,code)=>assert.rejects(run(f),e=>e.code===code);
await rejects((d,n)=>{if(n==='project_read')d.driver.state.recording=true;return d;},'PROJECT_OR_TRANSPORT_MISMATCH');
await assert.rejects(run((d,n,c)=>{if(n==='project_read'&&c.ps===2)d.driver.state.playing=true;return d;}),e=>
  e.code==='PROJECT_OR_TRANSPORT_MISMATCH' && e.project_check.phase==='after_send_read' && e.project_check.playing==='true');
await rejects((d,n)=>{if(n==='mixer_channels_read')d.selected.title='OTHER';return d;},'SELECTION_UNAVAILABLE_OR_MISMATCH');
await rejects((d,n)=>{if(n==='mixer_channels_read')d.channels=d.channels.filter(c=>c.title!=='MONTAG_TEST_VRoom');return d;},'FX_CHANNEL_MISSING_OR_AMBIGUOUS');
await rejects((d,n)=>{if(n==='mixer_channels_read')d.channels.push(fx());return d;},'FX_CHANNEL_MISSING_OR_AMBIGUOUS');
await rejects((d,n)=>{if(n==='mixer_channels_read')d.truncated=true;return d;},'MIXER_CHANNELS_INCOMPLETE');
await rejects((d,n,c)=>{if(n==='mixer_channels_read'&&c.ms===2)d.channels[1].runtime_id++;return d;},'CONTEXT_CHANGED');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[0].unique_id='other';return d;},'TREE_SELECTION_MISMATCH');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parent_id=99;return d;},'TREE_PARENT_INVALID');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[1].unique_name='other';return d;},'SEND_CONTAINER_MISSING_OR_AMBIGUOUS');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].unique_name='Slot 2';return d;},'FIRST_SEND_SLOT_MISSING_OR_AMBIGUOUS');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].title='2';return d;},'FIRST_SEND_SLOT_MISSING_OR_AMBIGUOUS');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.truncation.node_limit_children=1;return d;},'TREE_NODES_INCOMPLETE');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parameters_truncated=true;return d;},'SEND_PARAMETERS_INCOMPLETE');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parameters[1].tag=5;return d;},'PARAMETER_TAG_INVALID');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parameters[1].title='bad\ntext';return d;},'PARAMETER_LABEL_INVALID');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parameters[1].process_value='bad';return d;},'PARAMETER_VALUE_INVALID');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.limits.include_parameters=false;return d;},'TREE_RESPONSE_INVALID');
const connection=launchGate('FAKE_ONLY',(exe,args,options)=>spawn(exe,[args[0],'--',process.execPath,'tests/fixtures/cubase-readonly-mcp-fake.mjs','selected-send-parameters-fixture'],options));
try {
  const hello=await connection.request('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fake-send-params',version:'1'}});
  assert.equal(hello.serverInfo.name,'montag-readonly-gate-experimental');
  const value=await observeSelectedSendParameters(name=>connection.request('tools/call',{name,arguments:{}}));
  assert.equal(value.status,'observed');assert.equal(value.first_send.parameters[0].title,'Synthetic level');
  assert.ok(!JSON.stringify(value).includes('fixture-track-id'));
} finally {connection.close();}
const stage=mkdtempSync(path.join(tmpdir(),'selected-send-parameters-'));
try {
  let calls=0;
  await runSelectedTreeOnce(stage,async()=>({status:'observed'}));
  const observed=await runSelectedTreeOnce(stage,async()=>{calls++;return result;},'selected-send-parameters');
  assert.equal(observed.status,'observed');assert.equal(calls,1);
  assert.equal(JSON.parse(readFileSync(path.join(stage,'selected-send-parameters-result.json'),'utf8')).status,'observed');
  await assert.rejects(runSelectedTreeOnce(stage,async()=>{calls++;return result;},'selected-send-parameters'));assert.equal(calls,1);
  await assert.rejects(runSelectedTreeOnce(stage,async()=>{calls++;return result;},'../unsafe'));assert.equal(calls,1);
} finally {rmSync(stage,{recursive:true,force:true});}
const cli=fileURLToPath(new URL('../music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-parameters-check.mjs',import.meta.url));
assert.equal(spawnSync(process.execPath,[cli],{timeout:5000}).status,1);
console.log('PASS: bounded first-send parameter observation; fake MCP only, no Cubase or real MIDI');
