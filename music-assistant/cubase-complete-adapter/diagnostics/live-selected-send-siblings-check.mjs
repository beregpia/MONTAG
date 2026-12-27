// Separately authorized bounded Send-children observation. No writes or selection actions.
// Host labels and sibling order are observations, not proof of slot or routing semantics.
import path from 'node:path';
import os from 'node:os';
import {lstatSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {launchGate,validateRelease} from './live-readonly-project-check.mjs';
import {unpack,selection,runSelectedTreeOnce} from './live-selected-send-tree-check.mjs';
import {fxIdentity,checkedProject} from './live-selected-send-parameters-check.mjs';
const RELEASE_ROOT=String.raw`F:\CubaseMCP-build-test\montag-pulse-290f2c9-3c7c126c`;
const MANIFEST_HASH='7cae1d8dce17ecacdb44ca6cf0b1a3f4468ab1f62893096e883c5eb6b36db94c';
const fail=code=>Object.assign(new Error(code),{code});
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const nat=x=>Number.isSafeInteger(x)&&x>=0;
function label(x){if(x===null||x===undefined)return null;if(typeof x!=='string'||x.length>256||/[\x00-\x1f\x7f]/.test(x))throw fail('LABEL_INVALID');return x;}
function num(x){if(x===null||x===undefined)return null;if(typeof x!=='number'||!Number.isFinite(x))throw fail('VALUE_INVALID');return x;}
function bool(x){if(x===null||x===undefined)return null;if(typeof x!=='boolean')throw fail('VALUE_INVALID');return x;}
function type(x){if(x===null||x===undefined)return null;if(typeof x==='string')return label(x);if(typeof x==='number'&&Number.isFinite(x))return x;throw fail('VALUE_INVALID');}
function tree(d,id){
  const l=d?.limits,t=d?.truncation,nodes=d?.nodes;
  if(d?.root!=='selected_track'||!nat(d.base_object_id)||!Array.isArray(nodes)||nodes.length<1||nodes.length>64||
    typeof d.truncated!=='boolean'||l?.max_nodes!==64||l.max_depth!==2||l.max_parameters!==8||l.include_parameters!==true||
    !nat(t?.queued_nodes_unvisited)||!nat(t.node_limit_children)||!nat(t.depth_limit_children)||!nat(t.nodes_with_truncated_parameters)||
    d.truncated!==(t.queued_nodes_unvisited>0||t.node_limit_children>0||t.depth_limit_children>0||t.nodes_with_truncated_parameters>0))throw fail('TREE_RESPONSE_INVALID');
  if(t.queued_nodes_unvisited!==0||t.node_limit_children!==0)throw fail('TREE_NODES_INCOMPLETE');
  const byId=new Map();
  for(const n of nodes){
    if(!obj(n)||!nat(n.object_id)||byId.has(n.object_id)||!nat(n.depth)||n.depth>2||!nat(n.parameter_total))throw fail('TREE_NODE_INVALID');
    if(n.depth===0){if(byId.size!==0||n.parent_id!==-1||n.object_id!==d.base_object_id||n.unique_id!==id||n.title!=='SYNTHETIC_DRUM_01')throw fail('TREE_SELECTION_MISMATCH');}
    else{const p=byId.get(n.parent_id);if(!p||p.depth!==n.depth-1)throw fail('TREE_PARENT_INVALID');}
    byId.set(n.object_id,n);
  }
  const sends=nodes.filter(n=>n.parent_id===d.base_object_id&&n.depth===1&&n.unique_name==='Sends');
  if(sends.length!==1)throw fail('SEND_CONTAINER_MISSING_OR_AMBIGUOUS');
  const children=nodes.filter(n=>n.parent_id===sends[0].object_id&&n.depth===2);
  if(children.length===0||children.length>64)throw fail('SEND_CHILDREN_MISSING_OR_INVALID');
  const observed=children.map((n,index)=>{
    if(!Array.isArray(n.parameters)||typeof n.parameters_truncated!=='boolean'||
      n.parameters_truncated!==(n.parameter_total>8)||n.parameters.length!==Math.min(n.parameter_total,8))throw fail('PARAMETER_LIST_INVALID');
    const tags=new Set();
    const parameters=n.parameters.map(p=>{
      if(!obj(p)||!Number.isSafeInteger(p.tag)||tags.has(p.tag))throw fail('PARAMETER_TAG_INVALID');tags.add(p.tag);
      return {tag:p.tag,title:label(p.title),process_value:num(p.process_value),display_value:label(p.display_value),units:label(p.units),
        plain_value:num(p.plain_value),value_type:type(p.value_type),edit_locked:bool(p.edit_locked)};
    });
    return {observed_order:index+1,unique_name:label(n.unique_name),title:label(n.title),parameter_count:n.parameter_total,
      parameters_truncated:n.parameters_truncated,parameters};
  });
  return {children:observed,tree_truncated:d.truncated,truncation:{depth_limit_children:t.depth_limit_children,
    nodes_with_truncated_parameters:t.nodes_with_truncated_parameters}};
}
export async function observeSendSiblings(call){
  if(typeof call!=='function')throw fail('READ_ADAPTER_REQUIRED');
  const p1=checkedProject(unpack(await call('project_read')),'before_send_read');
  const m1=unpack(await call('mixer_channels_read')),s1=selection(m1,p1),f1=fxIdentity(m1,p1,s1.driver_epoch,s1.unique_id);
  const data=tree(unpack(await call('selected_send_parameters_read')),s1.unique_id);
  const m2=unpack(await call('mixer_channels_read')),s2=selection(m2,p1),f2=fxIdentity(m2,p1,s2.driver_epoch,s2.unique_id);
  const p2=checkedProject(unpack(await call('project_read')),'after_send_read');
  if(p1!==p2||s1.unique_id!==s2.unique_id||s1.runtime_id!==s2.runtime_id||s1.driver_epoch!==s2.driver_epoch||
    f1.unique_id!==f2.unique_id||f1.runtime_id!==f2.runtime_id)throw fail('CONTEXT_CHANGED');
  return {status:'observed',project_title:'Cubase Pro Проект - MCP-DRUM-TEST',selected_track:'SYNTHETIC_DRUM_01',
    fx_channel_title:'MONTAG_TEST_VRoom',sends:data,project_identity_verified:false,selection_continuous_not_proven:true,
    notes:['Child names, titles and observed order are host labels, not independently verified slot identities.',
      'Values are observations only; parameter tags are ephemeral and must not be reused for writes.',
      'Non-atomic snapshots and an unauthenticated pipe do not prove routing or audible signal.']};
}
export async function runSiblingsOnce(stage,invoke){
  const st=lstatSync(stage);if(!st.isDirectory()||st.isSymbolicLink())throw fail('UNSAFE_STAGE');
  const base='selected-send-post-manual-followup';
  const marker=path.join(stage,`${base}-complete.marker`),output=path.join(stage,`${base}-result.json`);
  for(const file of [marker,output]){const s=lstatSync(file);if(!s.isFile()||s.isSymbolicLink()||s.size>128*1024)throw fail('PRIOR_RESULT_INVALID');}
  let prior;try{prior=JSON.parse(readFileSync(output,'utf8'));}catch{throw fail('PRIOR_RESULT_INVALID');}
  if(!obj(prior)||prior.status!=='stopped'||prior.reason!=='FIRST_SEND_SLOT_MISSING_OR_AMBIGUOUS'||prior.retry_automatically!==false)throw fail('PRIOR_RESULT_MISMATCH');
  return runSelectedTreeOnce(stage,invoke,'selected-send-siblings');
}
async function liveRead(){
  const server=validateRelease(RELEASE_ROOT,MANIFEST_HASH),connection=launchGate(server);
  try{
    const hello=await connection.request('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'montag-send-siblings',version:'0.1'}});
    if(hello?.serverInfo?.name!=='montag-readonly-gate-experimental')throw fail('UNEXPECTED_GATE');
    return await observeSendSiblings(name=>connection.request('tools/call',{name,arguments:{}}));
  }finally{connection.close();}
}
async function main(){
  if(process.platform!=='win32'||process.argv.length!==3||process.argv[2]!=='--authorized-send-siblings-read')throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const stage=path.join(os.tmpdir(),'montag-confirmation-stage-1e75f495d6884ee39781871e51f3b1c3');
  const result=await runSiblingsOnce(stage,liveRead);console.log(JSON.stringify(result,null,2));if(result.status!=='observed')process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
  main().catch(error=>{const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{2,60}$/.test(error.code)?error.code:'UNEXPECTED_ERROR';
    console.error(JSON.stringify({status:'stopped',reason:code,retry_automatically:false}));process.exitCode=1;});
}
