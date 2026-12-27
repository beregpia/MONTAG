// IN-MEMORY SIMULATOR ONLY. No MCP, MIDI, Cubase, file, process, network, timer, or real host adapter.
// Its tokens, journal and toy level conversion are not authentication, persistence or real Cubase behavior.
import {createSendLevelGuardModel} from './send-level-guard-model-offline.mjs';
const fail=code=>Object.assign(new Error(code),{code});
const clone=x=>structuredClone(x);
export function createFakeSendLevelSimulator(initialFixture,clock=()=>Date.now()){
  const guard=createSendLevelGuardModel(clock),entries=new WeakMap();
  let state=clone(initialFixture),dispatches=0,uncertain=false;
  function prepare(desiredDb){
    if(uncertain)throw fail('UNKNOWN_OUTCOME_REQUIRES_REVIEW');
    return guard.prepare(state,desiredDb);
  }
  function approve(token){
    if(uncertain)throw fail('UNKNOWN_OUTCOME_REQUIRES_REVIEW');
    const approval=guard.approve(token);entries.set(approval,{result:null});return approval;
  }
  // This changes only a private synthetic fixture and exists solely to emulate another actor before commit.
  function replaceFakeSnapshot(next){state=clone(next);}
  function snapshot(){return clone(state);}
  function commit(approval,fault='none'){
    const entry=approval&&typeof approval==='object'?entries.get(approval):undefined;
    if(!entry)throw fail('APPROVAL_INVALID_OR_UNKNOWN');
    if(entry.result)return {...entry.result,replayed:true};
    if(uncertain){entry.result={status:'not_started',reason:'UNKNOWN_OUTCOME_REQUIRES_REVIEW',request_generated:false};return {...entry.result,replayed:false};}
    if(!['none','unknown_before_effect','unknown_after_effect','post_read_mismatch'].includes(fault))throw fail('FAULT_MODE_INVALID');
    let permit;
    try{permit=guard.simulate(approval,state);}
    catch(error){
      const code=typeof error?.code==='string'&&/^[A-Z][A-Z0-9_]{2,60}$/.test(error.code)?error.code:'SIMULATION_FAILED';
      entry.result={status:'not_started',reason:code,request_generated:false};return {...entry.result,replayed:false};
    }
    // Synchronous fake callback follows the guard; no real host call or externally usable request exists.
    dispatches++;
    if(fault!=='unknown_before_effect'){
      const track=state.channels.find(c=>c.title==='SYNTHETIC_DRUM_01');
      const sends=track.children.find(c=>c.unique_name==='Sends');
      const slot=sends.children.find(c=>c.unique_name==='Slot');
      const level=slot.parameters.find(p=>p.title==='Уровень');
      level.display_value=fault==='post_read_mismatch'?'fake-unexpected-value':permit.desired_db.toFixed(2);
      level.process_value=(permit.desired_db+60)/60; // arbitrary toy mapping, NOT a Cubase mapping
    }
    // The read-back is another read of the fake fixture, not Cubase or evidence of an audible signal.
    const track=state.channels.find(c=>c.title==='SYNTHETIC_DRUM_01');
    const sends=track.children.find(c=>c.unique_name==='Sends');
    const slot=sends.children.find(c=>c.unique_name==='Slot');
    const display=slot.parameters.find(p=>p.title==='Уровень').display_value;
    const readback=typeof display==='string'&&/^-(?:0|[1-9]\d?)(?:\.\d{1,2})?$/.test(display)?Number(display):NaN;
    if(fault==='unknown_before_effect'||fault==='unknown_after_effect'||!Number.isFinite(readback)||Math.abs(readback-permit.desired_db)>0.005){
      uncertain=true;entry.result={status:'unknown',reason:'FAKE_DISPATCH_OUTCOME_UNCONFIRMED',request_generated:false};
    }else{
      entry.result={status:'fake_applied',simulation_only:true,request_generated:false,before_db:permit.before_db,after_db:readback};
    }
    return {...entry.result,replayed:false};
  }
  return Object.freeze({prepare,approve,commit,replaceFakeSnapshot,snapshot,dispatchCount:()=>dispatches});
}
