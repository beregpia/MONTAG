// Fake MCP fixtures and stdio only. No Cubase, MIDI, real broker, GUI or project mutations.
import assert from 'node:assert/strict';
import {spawn, spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {observeSelectedSendTree, runSelectedTreeOnce} from '../music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-tree-check.mjs';
import {launchGate} from '../music-assistant/cubase-complete-adapter/diagnostics/live-readonly-project-check.mjs';
const pack = data => ({content:[{type:'text',text:JSON.stringify({status:'Ok',data})}]});
const project = () => ({project_title:'Cubase Pro Проект - MCP-DRUM-TEST',project_epoch:'private-epoch',driver:{state:{playing:false,recording:false}}});
const channel = () => ({kind:'mixer_channel',title:'SYNTHETIC_DRUM_01',unique_id:'private-track',runtime_id:42,driver_epoch:3,project_epoch:'private-epoch'});
const mixer = () => ({scope:'vst_mixer',truncated:false,bank_truncated:false,channels:[channel()],selected:{...channel(),kind:'selected_track'}});
const tree = () => ({root:'selected_track',base_object_id:1,truncated:true,
  limits:{max_nodes:128,max_depth:3,max_parameters:0,include_parameters:false},
  truncation:{queued_nodes_unvisited:0,node_limit_children:0,depth_limit_children:2,nodes_with_truncated_parameters:0},
  nodes:[{object_id:1,parent_id:-1,depth:0,unique_id:'private-track',unique_name:'Channel',title:'SYNTHETIC_DRUM_01',parameter_total:3,parameters_omitted:true,parameters:[]},
    {object_id:2,parent_id:1,depth:1,unique_id:'private-sends',unique_name:'Sends',title:'',parameter_total:0,parameters_omitted:true,parameters:[]}]});
async function run(change) {
  const calls=[];let ps=0,ms=0;
  const result=await observeSelectedSendTree(async name=>{
    calls.push(name);if(name==='project_read')ps++;if(name==='mixer_channels_read')ms++;
    let data=name==='project_read'?project():name==='mixer_channels_read'?mixer():tree();
    if(change)data=change(data,name,{ps,ms});
    return pack(data);
  });
  return {result,calls};
}
const {result,calls}=await run();
assert.deepEqual(calls,['project_read','mixer_channels_read','selected_tree_read','mixer_channels_read','project_read']);
assert.equal(result.status,'observed');assert.equal(result.selected_track,'SYNTHETIC_DRUM_01');
assert.equal(result.tree.truncated,true);assert.equal(result.tree.nodes[1].parent_index,0);
assert.equal(result.parameters_read,false);assert.equal(result.project_identity_verified,false);
for(const secret of ['private-track','private-sends','private-epoch','object_id','runtime_id','handle'])assert.ok(!JSON.stringify(result).includes(secret),secret);
const rejects=(f,code)=>assert.rejects(run(f), e=>e.code===code);
await rejects((d,n)=>{if(n==='project_read')d.driver.state.playing=true;return d;},'PROJECT_OR_TRANSPORT_MISMATCH');
await rejects((d,n)=>{if(n==='mixer_channels_read')d.selected.title='OTHER';return d;},'SELECTION_UNAVAILABLE_OR_MISMATCH');
await rejects((d,n)=>{if(n==='mixer_channels_read')d.channels.push(channel());return d;},'SELECTION_AMBIGUOUS');
await rejects((d,n)=>{if(n==='selected_tree_read')d.nodes[0].unique_id='different';return d;},'TREE_SELECTION_MISMATCH');
await rejects((d,n)=>{if(n==='selected_tree_read')d.nodes[0].title='OTHER';return d;},'TREE_SELECTION_MISMATCH');
await rejects((d,n)=>{if(n==='selected_tree_read')d.truncated=false;return d;},'TREE_RESPONSE_INVALID');
await rejects((d,n)=>{if(n==='selected_tree_read')d.nodes[1].parent_id=9;return d;},'TREE_PARENT_INVALID');
await rejects((d,n)=>{if(n==='selected_tree_read')d.nodes[1].title='bad\ntext';return d;},'INVALID_TREE_LABEL');
await rejects((d,n)=>{if(n==='selected_tree_read')d.nodes[1].parameters=[{tag:1}];return d;},'TREE_NODE_INVALID');
await rejects((d,n,c)=>{if(n==='mixer_channels_read'&&c.ms===2){d.selected.driver_epoch++;d.channels[0].driver_epoch++;}return d;},'CONTEXT_CHANGED');
await rejects((d,n,c)=>{if(n==='project_read'&&c.ps===2)d.project_epoch='changed';return d;},'CONTEXT_CHANGED');
await assert.rejects(()=>observeSelectedSendTree(async()=>({isError:true})), e=>e.code==='MCP_RESULT_INVALID');
const connection=launchGate('FAKE_ONLY',(exe,args,options)=>spawn(exe,[args[0],'--',process.execPath,'tests/fixtures/cubase-readonly-mcp-fake.mjs','selected-send-fixture'],options));
try {
 const hello=await connection.request('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'fake-send-tree',version:'1'}});
 assert.equal(hello.serverInfo.name,'montag-readonly-gate-experimental');
 const observed=await observeSelectedSendTree(name=>connection.request('tools/call',{name,arguments:{}}));
 assert.equal(observed.status,'observed');assert.equal(observed.tree.nodes[1].unique_name,'Sends');
 assert.ok(!JSON.stringify(observed).includes('fake-private-id'));
} finally {connection.close();}
const stage=mkdtempSync(path.join(tmpdir(),'selected-send-once-'));
try {
  let called=0, resolveWork;
  const first=runSelectedTreeOnce(stage,()=>{called++;return new Promise(resolve=>{resolveWork=resolve;});});
  await assert.rejects(runSelectedTreeOnce(stage,async()=>{called++;return result;}));
  assert.equal(called,1);
  assert.equal(existsSync(path.join(stage,'selected-send-tree-complete.marker')),false);
  resolveWork(result);
  assert.equal((await first).status,'observed');
  assert.equal(existsSync(path.join(stage,'selected-send-tree-complete.marker')),true);
  assert.equal(JSON.parse(readFileSync(path.join(stage,'selected-send-tree-result.json'),'utf8')).status,'observed');
  await assert.rejects(runSelectedTreeOnce(stage,async()=>{called++;return result;}));assert.equal(called,1);
} finally {rmSync(stage,{recursive:true,force:true});}
const stageFail=mkdtempSync(path.join(tmpdir(),'selected-send-fail-'));
try {
  let called=0;
  const stopped=await runSelectedTreeOnce(stageFail,async()=>{called++;throw Object.assign(new Error('private info'),{code:'QUERY_FAILED'});});
  assert.deepEqual(stopped,{status:'stopped',reason:'QUERY_FAILED',retry_automatically:false});
  assert.ok(!readFileSync(path.join(stageFail,'selected-send-tree-result.json'),'utf8').includes('private info'));
  await assert.rejects(runSelectedTreeOnce(stageFail,async()=>{called++;return result;}));assert.equal(called,1);
} finally {rmSync(stageFail,{recursive:true,force:true});}
const stageOccupied=mkdtempSync(path.join(tmpdir(),'selected-send-occupied-'));
try {
  writeFileSync(path.join(stageOccupied,'selected-send-tree-result.json'),'preserve');let called=0;
  await assert.rejects(runSelectedTreeOnce(stageOccupied,async()=>{called++;return result;}));
  assert.equal(called,0);assert.equal(readFileSync(path.join(stageOccupied,'selected-send-tree-result.json'),'utf8'),'preserve');
} finally {rmSync(stageOccupied,{recursive:true,force:true});}
const stageCompleted=mkdtempSync(path.join(tmpdir(),'selected-send-complete-'));
try {
  writeFileSync(path.join(stageCompleted,'selected-send-tree-complete.marker'),'already done');let called=0;
  await assert.rejects(runSelectedTreeOnce(stageCompleted,async()=>{called++;return result;}));assert.equal(called,0);
} finally {rmSync(stageCompleted,{recursive:true,force:true});}
const cli=fileURLToPath(new URL('../music-assistant/cubase-complete-adapter/diagnostics/live-selected-send-tree-check.mjs',import.meta.url));
assert.equal(spawnSync(process.execPath,[cli],{timeout:5000}).status,1);
console.log('PASS: bounded selected send tree and one-shot persistence; fake MCP only, no Cubase or real MIDI');
