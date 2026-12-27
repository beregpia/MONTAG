// Pure fake state-machine test. No MCP, Cubase, MIDI, real broker, network or file mutation.
import assert from 'node:assert/strict';
import {createSendLevelGuardModel} from '../music-assistant/cubase-complete-adapter/diagnostics/send-level-guard-model-offline.mjs';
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
const level=x=>slot(x).parameters[1],dest=x=>slot(x).parameters[4],on=x=>slot(x).parameters[0];
const code=(error,c)=>error?.code===c;
let time=1000;
const guard=createSendLevelGuardModel(()=>time);
const prepared=guard.prepare(fixture(),-18);
assert.deepEqual(prepared.summary,{track:'SYNTHETIC_DRUM_01',send_destination:'MONTAG_TEST_VRoom',before_db:-16.1,desired_db:-18,expires_after_ms:30000,simulation_only:true});
assert.ok(!JSON.stringify(prepared.summary).includes('track-id'));
const approval=guard.approve(prepared.token);
assert.throws(()=>guard.approve(prepared.token),e=>code(e,'PROPOSAL_INVALID_OR_USED'));
assert.throws(()=>guard.simulate({},fixture()),e=>code(e,'APPROVAL_INVALID_OR_USED'));
assert.deepEqual(guard.simulate(approval,fixture()),{status:'simulation_permitted',write_performed:false,request_generated:false,before_db:-16.1,desired_db:-18});
assert.throws(()=>guard.simulate(approval,fixture()),e=>code(e,'APPROVAL_INVALID_OR_USED'));
for(const bad of [-16.1,-16,-10,-19.2,-18.001,-61,1,NaN,Infinity,'-18'])assert.throws(()=>guard.prepare(fixture(),bad),e=>code(e,'DESIRED_LEVEL_REJECTED'));
const rejected=[
  [x=>{x.root='selected_track';},'CONTEXT_INVALID'],[x=>{x.fixture_kind='real';},'CONTEXT_INVALID'],
  [x=>{x.project_title='other';},'CONTEXT_INVALID'],[x=>{x.playing=true;},'CONTEXT_INVALID'],[x=>{x.recording=null;},'CONTEXT_INVALID'],
  [x=>{x.channels_truncated=true;},'MIXER_INCOMPLETE'],[x=>{x.selected.unique_id='other';},'SELECTION_MISMATCH'],
  [x=>{x.channels.push({...x.channels[0]});},'CHANNELS_AMBIGUOUS'],
  [x=>{x.channels.push({...x.channels[0],object_id:99,unique_id:'other'});},'CHANNEL_AMBIGUOUS'],
  [x=>{x.channels.push({...x.channels[1],object_id:99,unique_id:'other'});},'FX_AMBIGUOUS'],
  [x=>{x.channels[0].children_truncated=true;},'CHANNEL_TREE_INCOMPLETE'],
  [x=>{x.channels[0].children.push({unique_name:'EQ',object_id:11});},'CHANNEL_CHILDREN_AMBIGUOUS'],
  [x=>{x.channels[0].children.push({unique_name:'Sends',object_id:99});},'SEND_CONTAINER_AMBIGUOUS'],
  [x=>{x.channels[0].children[0].children_truncated=true;},'SEND_TREE_INCOMPLETE'],
  [x=>{x.channels[0].children[0].children[1].object_id=12;},'SEND_CHILDREN_AMBIGUOUS'],
  [x=>{x.channels[0].children[0].children.push({unique_name:'Slot',unique_id:'slot-3',object_id:99});},'SEND_SLOT_AMBIGUOUS'],
  [x=>{x.channels[0].children[0].children[1].unique_id='slot-id';},'SEND_CHILDREN_AMBIGUOUS'],
  [x=>{slot(x).title='1';},'SEND_SLOT_MISMATCH'],[x=>{slot(x).parameters_truncated=true;},'PARAMETERS_INCOMPLETE'],
  [x=>{slot(x).parameters.pop();},'PARAMETERS_INCOMPLETE'],[x=>{level(x).tag=101;},'PARAMETERS_INVALID'],
  [x=>{slot(x).parameters[2].title='Уровень';},'LEVEL_AMBIGUOUS'],
  [x=>{dest(x).display_value='Other';},'ROUTING_MISMATCH'],[x=>{dest(x).process_value=null;},'ROUTING_MISMATCH'],
  [x=>{on(x).process_value=0;},'ROUTING_MISMATCH'],[x=>{slot(x).parameters[2].process_value=1;},'ROUTING_MISMATCH'],
  [x=>{slot(x).parameters[3].display_value='Вкл.';},'ROUTING_MISMATCH'],[x=>{level(x).edit_locked=true;},'LEVEL_INVALID_OR_LOCKED'],
  [x=>{level(x).units='';},'LEVEL_INVALID_OR_LOCKED'],[x=>{level(x).process_value=417;},'LEVEL_INVALID_OR_LOCKED'],
  [x=>{level(x).display_value='-infinity';},'LEVEL_INVALID_OR_LOCKED'],[x=>{level(x).display_value='-70';},'LEVEL_OUT_OF_RANGE']
];
for(const [mutate,expected] of rejected){const x=fixture();mutate(x);assert.throws(()=>guard.prepare(x,-18),e=>code(e,expected),expected);}
const changed=[
 x=>{x.project_epoch='p2';},x=>{x.driver_epoch++;},x=>{x.session_id='s2';},
 x=>{x.channels[0].unique_id='other';x.selected.unique_id='other';},x=>{x.channels[0].object_id=30;x.selected.object_id=30;},
 x=>{x.channels[1].unique_id='fx2';},x=>{x.channels[1].object_id=25;},x=>{x.channels[0].children[0].unique_id='sends2';},
 x=>{slot(x).unique_id='slot2';},x=>{slot(x).object_id=17;},x=>{level(x).tag=106;},
 x=>{level(x).process_value=0.3;},x=>{level(x).display_value='-17.0';},x=>{dest(x).process_value=418;},
 x=>{slot(x).parameters[2].tag=110;},x=>{slot(x).parameters[3].process_value=0.5;}
];
for(const mutate of changed){
  const p=guard.prepare(fixture(),-18),a=guard.approve(p.token),x=fixture();mutate(x);
  assert.throws(()=>guard.simulate(a,x),e=>code(e,'CONTEXT_CHANGED'));
  assert.throws(()=>guard.simulate(a,fixture()),e=>code(e,'APPROVAL_INVALID_OR_USED'));
}
{
 const x=fixture(),p=guard.prepare(x,-18),a=guard.approve(p.token);
 slot(x).object_id=17;
 assert.throws(()=>guard.simulate(a,x),e=>code(e,'CONTEXT_CHANGED'));
 assert.throws(()=>guard.simulate(a,fixture()),e=>code(e,'APPROVAL_INVALID_OR_USED'));
}
{
 const p=guard.prepare(fixture(),-18);time+=30001;
 assert.throws(()=>guard.approve(p.token),e=>code(e,'PROPOSAL_EXPIRED'));
 assert.throws(()=>guard.approve(p.token),e=>code(e,'PROPOSAL_INVALID_OR_USED'));
}
{
 const p=guard.prepare(fixture(),-18),a=guard.approve(p.token);time+=30001;
 assert.throws(()=>guard.simulate(a,fixture()),e=>code(e,'APPROVAL_EXPIRED'));
 assert.throws(()=>guard.simulate(a,fixture()),e=>code(e,'APPROVAL_INVALID_OR_USED'));
}
{
 const p=guard.prepare(fixture(),-18);time--;
 assert.throws(()=>guard.approve(p.token),e=>code(e,'PROPOSAL_EXPIRED'));
}
{
 const other=createSendLevelGuardModel(()=>time),p=guard.prepare(fixture(),-18);
 assert.throws(()=>other.approve(p.token),e=>code(e,'PROPOSAL_INVALID_OR_USED'));
}
assert.throws(()=>createSendLevelGuardModel(null),e=>code(e,'CLOCK_INVALID'));
assert.throws(()=>createSendLevelGuardModel(()=>NaN).prepare(fixture(),-18),e=>code(e,'CLOCK_INVALID'));
console.log('PASS: fake-only Send level approval model, context/target/routing guards, expiry and replay refusal; no live write');
