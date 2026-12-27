// Separate one-shot after a selection mismatch: requires a new user authorization.
// Read-only, same non-atomic/unauthenticated limitations as the original observation.
import path from 'node:path';
import os from 'node:os';
import {lstatSync,readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {liveRead} from './live-selected-send-parameters-check.mjs';
import {runSelectedTreeOnce} from './live-selected-send-tree-check.mjs';
const fail=code=>Object.assign(new Error(code),{code});
function readResult(stage,base){
  const marker=path.join(stage,`${base}-complete.marker`), output=path.join(stage,`${base}-result.json`);
  for(const file of [marker,output]){
    const st=lstatSync(file);
    if(!st.isFile()||st.isSymbolicLink()||st.size>128*1024)throw fail('PRIOR_RESULT_INVALID');
  }
  let d;try{d=JSON.parse(readFileSync(output,'utf8'));}catch{throw fail('PRIOR_RESULT_INVALID');}
  if(!d||typeof d!=='object'||Array.isArray(d))throw fail('PRIOR_RESULT_INVALID');
  return d;
}
// Previous completed results anchor this *new* attempt, not current project or selection.
export async function runAfterSelectionOnce(stage,invoke){
  const st=lstatSync(stage);
  if(!st.isDirectory()||st.isSymbolicLink())throw fail('UNSAFE_STAGE');
  const prior=readResult(stage,'selected-send-parameters');
  const diagnostic=readResult(stage,'selected-context-diagnostic');
  if(prior.status!=='stopped'||prior.reason!=='SELECTION_UNAVAILABLE_OR_MISMATCH'||
     diagnostic.status!=='observed'||diagnostic.stage!=='mixer_selection_diagnostic'||
     diagnostic.selected_title!=='MONTAG_TEST_VRoom'||diagnostic.checks?.selected_title_expected!==false)
    throw fail('PRIOR_RESULT_MISMATCH');
  return runSelectedTreeOnce(stage,invoke,'selected-send-after-selection');
}
async function main(){
  if(process.platform!=='win32'||process.argv.length!==3||process.argv[2]!=='--authorized-send-after-selection')
    throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const stage=path.join(os.tmpdir(),'montag-confirmation-stage-1e75f495d6884ee39781871e51f3b1c3');
  const result=await runAfterSelectionOnce(stage,liveRead);
  console.log(JSON.stringify(result,null,2));
  if(result.status!=='observed')process.exitCode=1;
}
if(process.argv[1]&&path.resolve(process.argv[1])===path.resolve(fileURLToPath(import.meta.url))){
  main().catch(error=>{
    const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{2,60}$/.test(error.code)?error.code:'UNEXPECTED_ERROR';
    console.error(JSON.stringify({status:'stopped',reason:code,retry_automatically:false}));process.exitCode=1;
  });
}
