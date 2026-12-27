// New one-shot after a completed project/transport mismatch. Separate user authorization required.
// Read-only; non-atomic snapshots and unauthenticated pipe peer. No project writes or selection actions.
import path from 'node:path';
import os from 'node:os';
import {lstatSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {liveRead} from './live-selected-send-parameters-check.mjs';
import {runSelectedTreeOnce} from './live-selected-send-tree-check.mjs';
const fail=code=>Object.assign(new Error(code),{code});
export async function runPostManualFollowupOnce(stage,invoke){
  const st=lstatSync(stage);
  if(!st.isDirectory()||st.isSymbolicLink())throw fail('UNSAFE_STAGE');
  const base='selected-send-post-manual';
  const marker=path.join(stage,`${base}-complete.marker`),output=path.join(stage,`${base}-result.json`);
  for(const file of [marker,output]){
    const info=lstatSync(file);
    if(!info.isFile()||info.isSymbolicLink()||info.size>128*1024)throw fail('PRIOR_RESULT_INVALID');
  }
  let prior;try{prior=JSON.parse(readFileSync(output,'utf8'));}catch{throw fail('PRIOR_RESULT_INVALID');}
  if(!prior||typeof prior!=='object'||Array.isArray(prior)||prior.status!=='stopped'||
     prior.reason!=='PROJECT_OR_TRANSPORT_MISMATCH'||prior.retry_automatically!==false)throw fail('PRIOR_RESULT_MISMATCH');
  return runSelectedTreeOnce(stage,invoke,'selected-send-post-manual-followup');
}
async function main(){
  if(process.platform!=='win32'||process.argv.length!==3||process.argv[2]!=='--authorized-post-manual-followup')
    throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const stage=path.join(os.tmpdir(),'montag-confirmation-stage-1e75f495d6884ee39781871e51f3b1c3');
  const result=await runPostManualFollowupOnce(stage,liveRead);
  console.log(JSON.stringify(result,null,2));
  if(result.status!=='observed')process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
  main().catch(error=>{
    const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{2,60}$/.test(error.code)?error.code:'UNEXPECTED_ERROR';
    console.error(JSON.stringify({status:'stopped',reason:code,retry_automatically:false}));process.exitCode=1;
  });
}
