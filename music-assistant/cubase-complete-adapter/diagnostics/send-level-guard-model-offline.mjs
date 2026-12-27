// OFFLINE SIMULATION ONLY. This module does not connect to MCP, Cubase, MIDI, files or processes.
// It produces no host request, handles or executable write. Approval tokens below are fake in-memory
// capabilities for exercising state transitions; they are NOT user authentication or a deployable guard.
import {isDeepStrictEqual} from 'node:util';
const fail=code=>Object.assign(new Error(code),{code});
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const nat=x=>Number.isSafeInteger(x)&&x>=0;
const text=x=>typeof x==='string'&&x.length>0&&x.length<=256&&!/[\x00-\x1f\x7f]/.test(x);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
function unique(items,predicate,code){const found=items.filter(predicate);if(found.length!==1)throw fail(code);return found[0];}
function parameters(slot){
  if(!Array.isArray(slot.parameters)||slot.parameters.length!==5||slot.parameters_truncated!==false)throw fail('PARAMETERS_INCOMPLETE');
  const tags=new Set();
  for(const p of slot.parameters){if(!isObj(p)||!nat(p.tag)||tags.has(p.tag)||!text(p.title))throw fail('PARAMETERS_INVALID');tags.add(p.tag);}
  return slot.parameters;
}
// Input is an artificial, normalized fixture, NOT a real MCP/DirectAccess schema.
function inspect(snapshot){
  if(!isObj(snapshot)||snapshot.fixture_kind!=='synthetic_only'||snapshot.root!=='mixer'||
    snapshot.project_title!=='Cubase Pro Проект - MCP-DRUM-TEST'||!text(snapshot.project_epoch)||
    !nat(snapshot.driver_epoch)||!text(snapshot.session_id)||snapshot.playing!==false||snapshot.recording!==false)
    throw fail('CONTEXT_INVALID');
  if(snapshot.channels_truncated!==false||!Array.isArray(snapshot.channels)||snapshot.channels.length<2||snapshot.channels.length>64||!isObj(snapshot.selected))throw fail('MIXER_INCOMPLETE');
  const ids=new Set(),uids=new Set();
  for(const c of snapshot.channels){
    if(!isObj(c)||!nat(c.object_id)||!text(c.unique_id)||ids.has(c.object_id)||uids.has(c.unique_id)||!text(c.title))throw fail('CHANNELS_AMBIGUOUS');
    ids.add(c.object_id);uids.add(c.unique_id);
  }
  const channel=unique(snapshot.channels,c=>c.title==='SYNTHETIC_DRUM_01','CHANNEL_AMBIGUOUS');
  const fx=unique(snapshot.channels,c=>c.title==='MONTAG_TEST_VRoom','FX_AMBIGUOUS');
  if(channel.object_id===fx.object_id||snapshot.selected.unique_id!==channel.unique_id||snapshot.selected.object_id!==channel.object_id)throw fail('SELECTION_MISMATCH');
  if(channel.children_truncated!==false||!Array.isArray(channel.children)||channel.children.length>64)throw fail('CHANNEL_TREE_INCOMPLETE');
  for(const child of channel.children){
    if(!isObj(child)||!nat(child.object_id)||ids.has(child.object_id)||!text(child.unique_name))throw fail('CHANNEL_CHILDREN_AMBIGUOUS');
    ids.add(child.object_id);
  }
  const sends=unique(channel.children,c=>c.unique_name==='Sends','SEND_CONTAINER_AMBIGUOUS');
  if(!nat(sends.object_id)||!text(sends.unique_id)||sends.object_id===channel.object_id||sends.children_truncated!==false||!Array.isArray(sends.children)||sends.children.length<1||sends.children.length>64)throw fail('SEND_TREE_INCOMPLETE');
  const siblings=new Set(),siblingUids=new Set();
  for(const child of sends.children){
    if(!isObj(child)||!nat(child.object_id)||siblings.has(child.object_id)||ids.has(child.object_id)||
      !text(child.unique_id)||siblingUids.has(child.unique_id)||!text(child.unique_name))throw fail('SEND_CHILDREN_AMBIGUOUS');
    siblings.add(child.object_id);siblingUids.add(child.unique_id);
  }
  const slot=unique(sends.children,c=>c.unique_name==='Slot','SEND_SLOT_AMBIGUOUS');
  if(!text(slot.unique_id)||slot.title!=='1- MONTAG_TEST_VRoom')throw fail('SEND_SLOT_MISMATCH');
  const ps=parameters(slot);
  const level=unique(ps,p=>p.title==='Уровень','LEVEL_AMBIGUOUS');
  const dest=unique(ps,p=>p.title==='Выход','DESTINATION_AMBIGUOUS');
  const enabled=unique(ps,p=>p.title==='Вкл.','ENABLED_AMBIGUOUS');
  const pre=unique(ps,p=>p.title==='Пре','PRE_AMBIGUOUS');
  const edit=unique(ps,p=>p.title==='Правка','EDIT_AMBIGUOUS');
  if(dest.display_value!=='MONTAG_TEST_VRoom'||!finite(dest.process_value)||enabled.display_value!=='Вкл.'||enabled.process_value!==1||
    pre.display_value!=='Выкл.'||pre.process_value!==0||edit.display_value!=='Выкл.'||!finite(edit.process_value))throw fail('ROUTING_MISMATCH');
  if(level.edit_locked!==false||level.units!=='dB'||!finite(level.process_value)||level.process_value<0||level.process_value>1||
    typeof level.display_value!=='string'||!/^-(?:0|[1-9]\d?)(?:\.\d{1,2})?$/.test(level.display_value))throw fail('LEVEL_INVALID_OR_LOCKED');
  const current=Number(level.display_value);
  if(!finite(current)||current < -60 || current > 0)throw fail('LEVEL_OUT_OF_RANGE');
  return {project_title:snapshot.project_title,project_epoch:snapshot.project_epoch,driver_epoch:snapshot.driver_epoch,session_id:snapshot.session_id,
    selected_unique_id:snapshot.selected.unique_id,selected_object_id:snapshot.selected.object_id,
    channel_unique_id:channel.unique_id,channel_object_id:channel.object_id,fx_unique_id:fx.unique_id,fx_object_id:fx.object_id,
    sends_unique_id:sends.unique_id,sends_object_id:sends.object_id,slot_unique_id:slot.unique_id,slot_object_id:slot.object_id,
    slot_unique_name:slot.unique_name,slot_title:slot.title,level_tag:level.tag,level_title:level.title,level_process:level.process_value,
    level_display:level.display_value,level_locked:level.edit_locked,enabled_tag:enabled.tag,enabled_process:enabled.process_value,
    enabled_display:enabled.display_value,dest_tag:dest.tag,dest_process:dest.process_value,dest_display:dest.display_value,
    pre_tag:pre.tag,pre_process:pre.process_value,pre_display:pre.display_value,edit_tag:edit.tag,
    edit_process:edit.process_value,edit_display:edit.display_value,current_db:current};
}
export function createSendLevelGuardModel(clock=()=>Date.now()){
  if(typeof clock!=='function')throw fail('CLOCK_INVALID');
  const proposals=new WeakMap(),approvals=new WeakMap();
  const now=()=>{const n=clock();if(!finite(n))throw fail('CLOCK_INVALID');return n;};
  // Bounds apply only to the fake model and are not a safety proof for the real signal chain.
  function prepare(snapshot,desiredDb){
    const captured=inspect(snapshot);
    if(!finite(desiredDb)||desiredDb < -60||desiredDb > 0||Math.abs(desiredDb*100-Math.round(desiredDb*100))>1e-8||
      desiredDb>=captured.current_db||captured.current_db-desiredDb>3) throw fail('DESIRED_LEVEL_REJECTED');
    const issued=now(),token=Object.freeze({});
    proposals.set(token,{captured,desiredDb,issued});
    return {token,summary:{track:'SYNTHETIC_DRUM_01',send_destination:'MONTAG_TEST_VRoom',
      before_db:captured.current_db,desired_db:desiredDb,expires_after_ms:30000,simulation_only:true}};
  }
  // Simulates an approval transition; a real deployment would need an authenticated human approval path.
  function approve(token){
    const plan=isObj(token)?proposals.get(token):undefined;if(!plan)throw fail('PROPOSAL_INVALID_OR_USED');
    proposals.delete(token);
    const t=now();if(t<plan.issued||t-plan.issued>30000)throw fail('PROPOSAL_EXPIRED');
    const approval=Object.freeze({});approvals.set(approval,plan);return approval;
  }
  // Fail-closed and single-use even on mismatch. No host write is performed or generated.
  function simulate(approval,snapshot){
    const plan=isObj(approval)?approvals.get(approval):undefined;if(!plan)throw fail('APPROVAL_INVALID_OR_USED');
    approvals.delete(approval);
    const t=now();if(t<plan.issued||t-plan.issued>30000)throw fail('APPROVAL_EXPIRED');
    const current=inspect(snapshot);
    if(!isDeepStrictEqual(current,plan.captured))throw fail('CONTEXT_CHANGED');
    return {status:'simulation_permitted',write_performed:false,request_generated:false,before_db:current.current_db,desired_db:plan.desiredDb};
  }
  return Object.freeze({prepare,approve,simulate});
}
