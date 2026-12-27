// Separately authorized diagnostic: project / selected mixer metadata / project, no tree or writes.
// Not an authentication or a proof of continuous selection. Peer/process and MIDI side effects apply.
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {launchGate, validateRelease} from './live-readonly-project-check.mjs';
import {unpack, project, runSelectedTreeOnce} from './live-selected-send-tree-check.mjs';
const RELEASE_ROOT=String.raw`F:\CubaseMCP-build-test\montag-pulse-290f2c9-3c7c126c`;
const MANIFEST_HASH='7cae1d8dce17ecacdb44ca6cf0b1a3f4468ab1f62893096e883c5eb6b36db94c';
const fail=code=>Object.assign(new Error(code),{code});
const isObj=x=>!!x && typeof x==='object' && !Array.isArray(x);
const nat=x=>Number.isSafeInteger(x)&&x>=0;
const validText=x=>typeof x==='string'&&x.length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
export async function observeSelectedContext(call) {
  if(typeof call!=='function')throw fail('READ_ADAPTER_REQUIRED');
  const p1=project(unpack(await call('project_read')));
  const m=unpack(await call('mixer_channels_read'));
  const p2=project(unpack(await call('project_read')));
  if(p1!==p2)throw fail('CONTEXT_CHANGED');
  const s=m?.selected, present=isObj(s), channels=Array.isArray(m.channels)?m.channels:null;
  const name='SYNTHETIC_DRUM_01';
  return {status:'observed', stage:'mixer_selection_diagnostic',
    checks:{scope_vst_mixer:m.scope==='vst_mixer',channels_array:!!channels,
      channel_count_within_limit:!!channels&&channels.length<=64,
      truncated_boolean:typeof m.truncated==='boolean',bank_truncated_boolean:typeof m.bank_truncated==='boolean',
      truncated:typeof m.truncated==='boolean'?m.truncated:null,bank_truncated:typeof m.bank_truncated==='boolean'?m.bank_truncated:null,
      selected_object:present,selected_kind_expected:present&&s.kind==='selected_track',
      selected_title_expected:present&&s.title===name,selected_unique_id_valid:present&&validText(s.unique_id),
      selected_runtime_id_valid:present&&nat(s.runtime_id),selected_driver_epoch_valid:present&&nat(s.driver_epoch),
      selected_project_epoch_matches:present&&s.project_epoch===p1},
    selected_title:present&&validText(s.title)?s.title:null,
    expected_title_channel_count:channels?channels.filter(c=>c?.title===name).length:null,
    project_identity_verified:false,selection_continuous_not_proven:true,
    notes:['Project and mixer reads are non-atomic; pipe peer is not authenticated.',
      'No Send tree or parameter values were read; this observation does not authorize a write.']};
}
async function liveRead(){
  const server=validateRelease(RELEASE_ROOT,MANIFEST_HASH), connection=launchGate(server);
  try{
    const hello=await connection.request('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'montag-selected-context-diagnostic',version:'0.1'}});
    if(hello?.serverInfo?.name!=='montag-readonly-gate-experimental')throw fail('UNEXPECTED_GATE');
    return await observeSelectedContext(name=>connection.request('tools/call',{name,arguments:{}}));
  }finally{connection.close();}
}
async function main(){
  if(process.platform!=='win32'||process.argv.length!==3||process.argv[2]!=='--authorized-selection-diagnostic')throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const stage=path.join(os.tmpdir(),'montag-confirmation-stage-1e75f495d6884ee39781871e51f3b1c3');
  const result=await runSelectedTreeOnce(stage,liveRead,'selected-context-diagnostic');
  console.log(JSON.stringify(result,null,2));
  if(result.status!=='observed')process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
  main().catch(error=>{
    const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{2,60}$/.test(error.code)?error.code:'UNEXPECTED_ERROR';
    console.error(JSON.stringify({status:'stopped',reason:code,retry_automatically:false}));process.exitCode=1;
  });
}
