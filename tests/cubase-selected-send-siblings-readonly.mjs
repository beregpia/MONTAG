// Fake response data, fake MCP stdio and temporary files only. No Cubase, MIDI or real broker.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {observeSendSiblings,runSiblingsOnce} from '../music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-siblings-check.mjs';
import {launchGate} from '../music-assistant/cubase-complete-adapter/diagnostics/live-readonly-project-check.mjs';
const pack=data=>({content:[{type:'text',text:JSON.stringify({status:'Ok',data})}]});
const project=()=>({project_title:'Cubase Pro Проект - MCP-DRUM-TEST',project_epoch:'private-epoch',driver:{state:{playing:false,recording:false}}});
const track=()=>({kind:'mixer_channel',title:'SYNTHETIC_DRUM_01',unique_id:'private-id',runtime_id:42,driver_epoch:3,project_epoch:'private-epoch'});
const fx=()=>({kind:'mixer_channel',title:'MONTAG_TEST_VRoom',unique_id:'private-fx',runtime_id:43,driver_epoch:3,project_epoch:'private-epoch'});
const mixer=()=>({scope:'vst_mixer',truncated:false,bank_truncated:false,selected:{...track(),kind:'selected_track'},channels:[track(),fx()]});
const tree=()=>({root:'selected_track',base_object_id:1,truncated:true,limits:{max_nodes:64,max_depth:2,max_parameters:8,include_parameters:true},
  truncation:{queued_nodes_unvisited:0,node_limit_children:0,depth_limit_children:2,nodes_with_truncated_parameters:1},nodes:[
    {object_id:1,parent_id:-1,depth:0,unique_id:'private-id',title:'SYNTHETIC_DRUM_01',parameter_total:40},
    {object_id:2,parent_id:1,depth:1,unique_name:'Sends',title:'Посылы',parameter_total:6},
    {object_id:3,parent_id:2,depth:2,unique_name:'Slot',title:'MONTAG_TEST_VRoom',parameter_total:2,parameters_truncated:false,
      parameters:[{tag:5,title:'Synthetic output',display_value:'MONTAG_TEST_VRoom'}, {tag:6,title:'Synthetic level',process_value:0.2,display_value:'-16.10',units:'dB'}]},
    {object_id:4,parent_id:2,depth:2,unique_name:'Slot 2',title:'2',parameter_total:1,parameters_truncated:false,
      parameters:[{tag:5,title:'Synthetic output',display_value:'None'}]}]});
async function run(change){const calls=[];let ps=0,ms=0;const result=await observeSendSiblings(async name=>{calls.push(name);if(name==='project_read')ps++;if(name==='mixer_channels_read')ms++;let d=name==='project_read'?project():name==='mixer_channels_read'?mixer():tree();if(change)d=change(d,name,{ps,ms});return pack(d);});return {result,calls};}
const {result,calls}=await run();
assert.deepEqual(calls,['project_read','mixer_channels_read','selected_send_parameters_read','mixer_channels_read','project_read']);
assert.equal(result.status,'observed');assert.equal(result.sends.children.length,2);
assert.equal(result.sends.children[0].title,'MONTAG_TEST_VRoom');assert.equal(result.sends.children[0].parameters[1].display_value,'-16.10');
assert.equal(result.sends.children[1].observed_order,2);
for(const x of ['private-id','private-epoch','private-fx','object_id','runtime_id'])assert.ok(!JSON.stringify(result).includes(x),x);
const rejects=(f,code)=>assert.rejects(run(f),e=>e.code===code);
await rejects((d,n)=>{if(n==='project_read')d.driver.state.recording=true;return d;},'PROJECT_OR_TRANSPORT_MISMATCH');
await rejects((d,n)=>{if(n==='mixer_channels_read')d.selected.title='OTHER';return d;},'SELECTION_UNAVAILABLE_OR_MISMATCH');
await rejects((d,n,c)=>{if(n==='mixer_channels_read'&&c.ms===2)d.channels[1].runtime_id++;return d;},'CONTEXT_CHANGED');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.truncation.node_limit_children=1;return d;},'TREE_NODES_INCOMPLETE');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[0].unique_id='bad';return d;},'TREE_SELECTION_MISMATCH');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parent_id=99;return d;},'TREE_PARENT_INVALID');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[1].unique_name='other';return d;},'SEND_CONTAINER_MISSING_OR_AMBIGUOUS');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parameters_truncated=true;return d;},'PARAMETER_LIST_INVALID');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parameters[1].tag=5;return d;},'PARAMETER_TAG_INVALID');
await rejects((d,n)=>{if(n==='selected_send_parameters_read')d.nodes[2].parameters[1].display_value='bad\nvalue';return d;},'LABEL_INVALID');
const connection=launchGate('FAKE_ONLY',(exe,args,options)=>spawn(exe,[args[0],'--',process.execPath,'tests/fixtures/cubase-readonly-mcp-fake.mjs','selected-send-parameters-fixture'],options));
try{
 await connection.request('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fake',version:'1'}});
 const value=await observeSendSiblings(name=>connection.request('tools/call',{name,arguments:{}}));
 assert.equal(value.status,'observed');assert.equal(value.sends.children[0].parameters[0].title,'Synthetic level');
}finally{connection.close();}
const stage=mkdtempSync(path.join(tmpdir(),'send-siblings-test-'));const f=n=>path.join(stage,n);
try{
 let calls=0;await assert.rejects(runSiblingsOnce(stage,async()=>{calls++;return result;}));assert.equal(calls,0);
 writeFileSync(f('selected-send-post-manual-followup-complete.marker'),'closed');
 const prior={status:'stopped',reason:'FIRST_SEND_SLOT_MISSING_OR_AMBIGUOUS',retry_automatically:false};
 writeFileSync(f('selected-send-post-manual-followup-result.json'),JSON.stringify(prior));
 assert.equal((await runSiblingsOnce(stage,async()=>{calls++;return result;})).status,'observed');assert.equal(calls,1);
 assert.equal(JSON.parse(readFileSync(f('selected-send-siblings-result.json'),'utf8')).status,'observed');
 assert.deepEqual(JSON.parse(readFileSync(f('selected-send-post-manual-followup-result.json'),'utf8')),prior);
 await assert.rejects(runSiblingsOnce(stage,async()=>{calls++;return result;}));assert.equal(calls,1);
}finally{rmSync(stage,{recursive:true,force:true});}
assert.equal(spawnSync(process.execPath,['music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-siblings-check.mjs'],{timeout:5000}).status,1);
console.log('PASS: Send sibling observations and one-shot; fake data only');
