// In-memory fake host only. Never launches Cubase, MCP, MIDI, a broker or a real write.
import assert from 'node:assert/strict';
import {createFakeSendLevelSimulator} from '../music-assistant/cubase-complete-adapter/diagnostics/send-level-mutation-simulator-offline.mjs';
const fixture=()=>({fixture_kind:'synthetic_only',root:'mixer',project_title:'Cubase Pro Проект - MCP-DRUM-TEST',project_epoch:'p1',driver_epoch:1,session_id:'s1',playing:false,recording:false,channels_truncated:false,
  selected:{unique_id:'track-id',object_id:10},channels:[
    {unique_id:'track-id',object_id:10,title:'SYNTHETIC_DRUM_01',children_truncated:false,children:[
      {unique_id:'sends-id',unique_name:'Sends',object_id:11,children_truncated:false,children:[
        {unique_id:'slot-id',unique_name:'Slot',object_id:12,title:'1- MONTAG_TEST_VRoom',parameters_truncated:false,parameters:[
          {tag:101,title:'Вкл.',process_value:1,display_value:'Вкл.'},
          {tag:102,title:'Уровень',process_value:0.319,display_value:'-16.1',units:'dB',edit_locked:false},
          {tag:103,title:'Пре',process_value:0,display_value:'Выкл.'},{tag:104,title:'Правка',process_value:0,display_value:'Выкл.'},
          {tag:105,title:'Выход',process_value:417,display_value:'MONTAG_TEST_VRoom'}]},
        {unique_id:'slot-2',unique_name:'Slot 2',object_id:13}]}]},
    {unique_id:'fx-id',object_id:20,title:'MONTAG_TEST_VRoom'}]});
const slot=x=>x.channels[0].children[0].children[0];
const initial=fixture(),original=structuredClone(initial),s=createFakeSendLevelSimulator(initial,()=>1000);
const p=s.prepare(-18),a=s.approve(p.token),r=s.commit(a);
assert.equal(r.status,'fake_applied');assert.equal(r.after_db,-18);assert.equal(r.simulation_only,true);assert.equal(r.request_generated,false);
assert.equal(r.replayed,false);assert.equal(s.dispatchCount(),1);assert.equal(slot(s.snapshot()).parameters[1].display_value,'-18.00');
assert.deepEqual(initial,original);assert.equal(s.commit(a).replayed,true);assert.equal(s.dispatchCount(),1);
assert.throws(()=>s.commit({}),e=>e.code==='APPROVAL_INVALID_OR_UNKNOWN');
{
 const v=createFakeSendLevelSimulator(fixture(),()=>1000),p=v.prepare(-18),a=v.approve(p.token),changed=v.snapshot();
 slot(changed).parameters[4].display_value='other destination';v.replaceFakeSnapshot(changed);
 assert.deepEqual(v.commit(a),{status:'not_started',reason:'ROUTING_MISMATCH',request_generated:false,replayed:false});
 assert.equal(v.dispatchCount(),0);v.replaceFakeSnapshot(fixture());assert.equal(v.commit(a).replayed,true);assert.equal(v.dispatchCount(),0);
}
for(const fault of ['unknown_before_effect','unknown_after_effect','post_read_mismatch']){
 const v=createFakeSendLevelSimulator(fixture(),()=>1000),p=v.prepare(-18),a=v.approve(p.token),pending=v.approve(v.prepare(-18).token);
 const result=v.commit(a,fault);assert.equal(result.status,'unknown');assert.equal(result.request_generated,false);assert.equal(v.dispatchCount(),1);
 assert.equal(v.commit(a).replayed,true);assert.equal(v.commit(a).status,'unknown');assert.equal(v.dispatchCount(),1);
 assert.throws(()=>v.prepare(-18),e=>e.code==='UNKNOWN_OUTCOME_REQUIRES_REVIEW');
 assert.equal(v.commit(pending).reason,'UNKNOWN_OUTCOME_REQUIRES_REVIEW');assert.equal(v.dispatchCount(),1);
 if(fault==='unknown_before_effect')assert.equal(slot(v.snapshot()).parameters[1].display_value,'-16.1');
 if(fault==='unknown_after_effect')assert.equal(slot(v.snapshot()).parameters[1].display_value,'-18.00');
}
{
 let time=1000;const v=createFakeSendLevelSimulator(fixture(),()=>time),p=v.prepare(-18),a=v.approve(p.token);time+=30001;
 assert.equal(v.commit(a).reason,'APPROVAL_EXPIRED');assert.equal(v.dispatchCount(),0);assert.equal(v.commit(a).replayed,true);
}
{
 const v=createFakeSendLevelSimulator(fixture(),()=>1000),p=v.prepare(-18),a=v.approve(p.token);
 assert.throws(()=>v.commit(a,'unexpected'),e=>e.code==='FAULT_MODE_INVALID');assert.equal(v.dispatchCount(),0);
 assert.equal(v.commit(a).status,'fake_applied');assert.equal(v.dispatchCount(),1);
}
console.log('PASS: fake Send simulator, stale context, replay and unknown-outcome latch; no real host access');
