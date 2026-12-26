// Synchronization tests use fake monitor/query only. No MIDI, network, broker, or Cubase.
import assert from 'node:assert/strict';
import { makeOfflineCoordinator } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-observation-sync-offline.mjs';
const zero=()=>({candidate_complete_sysex:0,hello_like_header:0,incomplete_sysex:0,other_complete_sysex:0,other:0,invalid:0});
function fixture(){let snap={status:'ready',elapsed_ms:100,counts:zero()},calls=0,stops=0;
 const monitor={snapshot:()=>structuredClone(snap),stop:async()=>{stops++;return {status:'stopped',stop_reason:'after_check'};}};
 return {monitor,change:fn=>fn(snap),calls:()=>calls,stops:()=>stops,invoke:async()=>{calls++;return {status:'observed'};}};}
let f=fixture();
const run=makeOfflineCoordinator(f.monitor,async()=>{const r=await f.invoke();f.change(s=>{s.elapsed_ms=900;s.counts.candidate_complete_sysex=3;s.counts.hello_like_header=3;});return r;},async()=>{});
const result=await run(); assert.equal(result.status,'observed');assert.equal(result.observer_ready_at_boundaries,true);assert.equal(result.counter_delta.hello_like_header,3);assert.equal(result.sender_identified,false);assert.equal(result.cubase_receipt_verified,false);assert.equal(result.monitor_cleanup,'reported_closed');assert.equal(f.calls(),1);assert.equal(f.stops(),1);await assert.rejects(run,/ALREADY_USED/);
f=fixture();f.change(s=>{s.status='stopped';s.elapsed_ms=120000;});const refused=await makeOfflineCoordinator(f.monitor,f.invoke,async()=>{})();assert.equal(refused.status,'not_started');assert.equal(refused.query_attempted,false);assert.equal(f.calls(),0);assert.equal(f.stops(),1);
f=fixture();f.change(s=>s.elapsed_ms=60000);assert.equal((await makeOfflineCoordinator(f.monitor,f.invoke,async()=>{})()).status,'not_started');assert.equal(f.calls(),0);
f=fixture();const expired=await makeOfflineCoordinator(f.monitor,async()=>{const r=await f.invoke();f.change(s=>{s.status='stopped';s.elapsed_ms=120000;});return r;},async()=>{})();assert.equal(expired.observer_ready_at_boundaries,false);assert.equal(expired.counter_delta,null);assert.equal(f.calls(),1);
f=fixture();const badDelta=await makeOfflineCoordinator(f.monitor,async()=>{const r=await f.invoke();f.change(s=>s.counts.hello_like_header=-1);return r;},async()=>{})();assert.equal(badDelta.observer_ready_at_boundaries,false);assert.equal(badDelta.counter_delta,null);
f=fixture();const broken=makeOfflineCoordinator(f.monitor,async()=>{await f.invoke();throw Error('response lost');},async()=>{});const unknown=await broken();assert.equal(unknown.status,'query_outcome_unknown');assert.equal(unknown.query_attempted,true);assert.equal(unknown.retry_automatically,false);assert.equal(f.calls(),1);await assert.rejects(broken,/ALREADY_USED/);
f=fixture();f.monitor.stop=async()=>({status:'stopped',stop_reason:'close_failed'});assert.equal((await makeOfflineCoordinator(f.monitor,f.invoke,async()=>{})()).monitor_cleanup,'not_confirmed');
f=fixture();let finish;const pending=makeOfflineCoordinator(f.monitor,()=>new Promise(resolve=>finish=resolve),async()=>{});const first=pending();await assert.rejects(pending,/ALREADY_USED/);finish({status:'observed'});assert.equal((await first).status,'observed');
console.log('PASS: fake synchronized observation, expiry, unknown outcomes, cleanup and single-use guards');
