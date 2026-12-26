// Web MIDI input-monitor tests use only fake ports. No MIDI device or browser is accessed.
import assert from 'node:assert/strict';
import { TARGET_PORT, classifyMessage, hasHelloLikeHeader, startPassiveMonitor } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-passive-monitor-core.mjs';
assert.equal(classifyMessage([0xf0,0x7d,0x43,0x42,1,0xf7]),'candidate_complete_sysex');
assert.equal(classifyMessage([0xf0,0x7d,0x43,0x42,1]),'incomplete_sysex');
assert.equal(classifyMessage([0xf0,1,2,3,0xf7]),'other_complete_sysex');
assert.equal(classifyMessage([0x90,60,100]),'other'); assert.equal(classifyMessage([]),'invalid');
function fakeWire(kind=1, opcode=1, session=0, chunkCount=1) {
 const payloadLength=170, raw=new Uint8Array(28+payloadLength+4);
 raw.set([0x43,0x42,0x32,2,kind,0],0);raw[9]=session;raw[18]=opcode>>8;raw[19]=opcode&255;raw[23]=chunkCount;raw[27]=payloadLength;
 const packed=[];for(let i=0;i<raw.length;i+=7){let mask=0;const chunk=raw.slice(i,i+7);for(let j=0;j<chunk.length;j++)if(chunk[j]&128)mask|=1<<j;packed.push(mask,...Array.from(chunk,x=>x&127));}
 return Uint8Array.from([0xf0,0x7d,0x43,0x42,...packed,0xf7]);
}
const helloLike=fakeWire(); assert.equal(helloLike.length,236); assert.equal(hasHelloLikeHeader(helloLike),true);
assert.equal(hasHelloLikeHeader(fakeWire(2)),false); assert.equal(hasHelloLikeHeader(fakeWire(1,2)),false); assert.equal(hasHelloLikeHeader(fakeWire(1,1,1)),false); assert.equal(hasHelloLikeHeader(fakeWire(1,1,0,2)),false);
const truncated=helloLike.slice(0,-1); assert.equal(hasHelloLikeHeader(truncated),false);
const badHeader=helloLike.slice();badHeader[5]=255;assert.equal(hasHelloLikeHeader(badHeader),false);
const wrongSize=Uint8Array.from([...helloLike.slice(0,-1),0,0xf7]);assert.equal(hasHelloLikeHeader(wrongSize),false);
function fixture(){
 const p={name:TARGET_PORT,type:'input',state:'connected',connection:'closed',onmidimessage:null,opens:0,closes:0,
  async open(){this.opens++;this.connection='open';},async close(){this.closes++;this.connection='closed';}};
 const a={sysexEnabled:true,inputs:new Map([['in',p]]),onstatechange:null};
 Object.defineProperty(a,'outputs',{get(){throw Error('OUTPUT_ACCESS_FORBIDDEN');}});
 return {p,a};
}
let {p,a}=fixture(), requested;
const monitor=await startPassiveMonitor(async opts=>{requested=opts;return a},{durationMs:60000});
assert.deepEqual(requested,{sysex:true}); assert.equal(monitor.snapshot().status,'ready'); assert.equal(p.opens,1);
p.onmidimessage({data:new Uint8Array([0xf0,0x7d,0x43,0x42,1,0xf7])});
p.onmidimessage({data:helloLike});
p.onmidimessage({data:new Uint8Array([0xf0,0x7d,0x43,0x42,1])});
p.onmidimessage({data:new Uint8Array([0x90,60,100])});
const snap=monitor.snapshot(); assert.deepEqual(snap.counts,{candidate_complete_sysex:2,hello_like_header:1,incomplete_sysex:1,other_complete_sysex:0,other:1,invalid:0});
assert.equal(snap.sender_identified,false); assert.equal(snap.cubase_receipt_verified,false);
assert.ok(!JSON.stringify(snap).includes('240')); assert.ok(!JSON.stringify(snap).includes(TARGET_PORT));
assert.equal((await monitor.stop()).status,'stopped'); assert.equal(p.closes,1); assert.equal(p.onmidimessage,null);
await monitor.stop(); assert.equal(p.closes,1);
({p,a}=fixture()); a.inputs.set('another',{...p}); await assert.rejects(()=>startPassiveMonitor(async()=>a),/INPUT_NOT_UNIQUE/); assert.equal(p.opens,0);
({p,a}=fixture()); a.sysexEnabled=false; await assert.rejects(()=>startPassiveMonitor(async()=>a),/SYSEX_PERMISSION_UNAVAILABLE/); assert.equal(p.opens,0);
({p,a}=fixture()); p.open=async function(){this.opens++;this.connection='pending';}; await assert.rejects(()=>startPassiveMonitor(async()=>a),/INPUT_NOT_OPEN/); assert.equal(p.closes,1);
await assert.rejects(()=>startPassiveMonitor(async()=>fixture().a,{durationMs:120001}),/INVALID_MONITOR_OPTIONS/);
({p,a}=fixture()); const m2=await startPassiveMonitor(async()=>a,{durationMs:60000}); p.state='disconnected'; a.onstatechange(); await new Promise(resolve=>setImmediate(resolve)); assert.equal(m2.snapshot().stop_reason,'port_disconnected'); assert.equal(p.closes,1);
({p,a}=fixture()); const aborter=new AbortController(); const m3=await startPassiveMonitor(async()=>a,{durationMs:60000,signal:aborter.signal}); aborter.abort(); await new Promise(resolve=>setImmediate(resolve)); assert.equal(m3.snapshot().stop_reason,'cancelled'); assert.equal(p.closes,1);
({p,a}=fixture()); const pendingAbort=new AbortController(); let finishOpen; p.open=async function(){await new Promise(resolve=>{finishOpen=resolve;});this.connection='open';}; const pending=startPassiveMonitor(async()=>a,{durationMs:60000,signal:pendingAbort.signal}); await new Promise(resolve=>setImmediate(resolve)); pendingAbort.abort(); finishOpen(); await assert.rejects(()=>pending,/MONITOR_CANCELLED/); assert.equal(p.closes,1);
({p,a}=fixture()); const initialAbort=new AbortController(); initialAbort.abort(); let accessed=false; await assert.rejects(()=>startPassiveMonitor(async()=>{accessed=true;return a;},{signal:initialAbort.signal}),/MONITOR_CANCELLED/); assert.equal(accessed,false);
const realNow=Date.now; let clock=10000; Date.now=()=>clock;
try { ({p,a}=fixture()); const m4=await startPassiveMonitor(async()=>a,{durationMs:1000}); clock+=1001; p.onmidimessage({data:[0xf0,0x7d,0x43,0x42,0xf7]}); await new Promise(resolve=>setImmediate(resolve)); assert.equal(m4.snapshot().stop_reason,'time_limit'); assert.equal(m4.snapshot().counts.candidate_complete_sysex,0); assert.equal(p.closes,1); } finally { Date.now=realNow; }
console.log('PASS: passive monitor fake inputs, bounded run, privacy, teardown and refusal checks');
