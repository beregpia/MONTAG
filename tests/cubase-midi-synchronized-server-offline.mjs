// Loopback HTTP with a fake status runner only. No Cubase, real MIDI, broker, or browser.
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeSynchronizedServer } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-synchronized-monitor-server.mjs';
const stage=mkdtempSync(join(tmpdir(),'montag-sync-test-')); let server,server2,server3,server4,server5; const token='a'.repeat(32);let calls=0,resolveQuery;
async function listen(s){s.listen(0,'127.0.0.1');await once(s,'listening');return s.address().port;}
function request(port,method,path,headers={},body=''){return new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port,path,method,headers},res=>{let text='';res.on('data',c=>text+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,text}));});req.on('error',reject);req.end(body);});}
async function close(s){if(s?.listening)await new Promise(resolve=>s.close(resolve));}
try {
 server=makeSynchronizedServer({stage,token,invokeStatus:()=>{calls++;return new Promise(resolve=>resolveQuery=resolve);}});const port=await listen(server), origin=`http://127.0.0.1:${port}`;
 const home=await request(port,'GET','/');assert.equal(home.status,200);assert.ok(home.text.includes(token));assert.match(home.headers['content-security-policy'],/connect-src 'self'/);assert.equal(home.headers['cross-origin-resource-policy'],'same-origin');
 for(const path of ['/midi-synchronized-monitor-ui.mjs','/midi-passive-monitor-core.mjs','/midi-observation-sync-offline.mjs'])assert.equal((await request(port,'GET',path)).status,200);
 assert.equal((await request(port,'GET','/query')).status,404);assert.equal((await request(port,'GET','/?extra=1')).status,404);
 assert.equal((await request(port,'POST','/query',{origin,'x-montag-token':'wrong'})).status,403);
 assert.equal((await request(port,'POST','/query',{origin:'https://elsewhere.invalid','x-montag-token':token})).status,403);
 assert.equal((await request(port,'POST','/query',{origin,'x-montag-token':token,'content-length':'1'},'x')).status,400);
 assert.equal((await request(port,'OPTIONS','/query',{origin})).status,404);assert.equal(calls,0);assert.equal(existsSync(join(stage,'synchronized-query-once.marker')),false);
 const first=request(port,'POST','/query',{origin,'x-montag-token':token});
 while(!resolveQuery)await new Promise(resolve=>setImmediate(resolve));
 const concurrent=await request(port,'POST','/query',{origin,'x-montag-token':token});assert.equal(concurrent.status,409);assert.equal(calls,1);
 assert.equal(existsSync(join(stage,'synchronized-result-complete.marker')),false);
 resolveQuery({status:'observed',driver_online:false});const response=await first;assert.equal(response.status,200);assert.equal(JSON.parse(response.text).status,'observed');
 assert.equal(existsSync(join(stage,'synchronized-result-complete.marker')),true);
 assert.equal(JSON.parse(readFileSync(join(stage,'synchronized-status-result.json'),'utf8')).driver_online,false);
 await close(server);server2=makeSynchronizedServer({stage,token,invokeStatus:async()=>{calls++;return {status:'observed'};}});const port2=await listen(server2);
 const again=await request(port2,'POST','/query',{origin:`http://127.0.0.1:${port2}`,'x-montag-token':token});assert.equal(again.status,409);assert.equal(calls,1);
 const stage2=mkdtempSync(join(tmpdir(),'montag-sync-error-'));
 try {server3=makeSynchronizedServer({stage:stage2,token,invokeStatus:async()=>{throw Error('secret should not leak');}});const p=await listen(server3);const fail=await request(p,'POST','/query',{origin:`http://127.0.0.1:${p}`,'x-montag-token':token});assert.equal(JSON.parse(fail.text).reason,'QUERY_OUTCOME_UNKNOWN');assert.ok(!fail.text.includes('secret'));assert.ok(existsSync(join(stage2,'synchronized-query-once.marker')));} finally {await close(server3);rmSync(stage2,{recursive:true,force:true});}
 const stage3=mkdtempSync(join(tmpdir(),'montag-sync-timeout-'));let aborted=false;
 try {server4=makeSynchronizedServer({stage:stage3,token,statusTimeoutMs:25,invokeStatus:({signal})=>new Promise((_resolve,reject)=>{signal.addEventListener('abort',()=>{aborted=true;reject(Error('cancelled'));},{once:true});})});const p=await listen(server4);const timed=await request(p,'POST','/query',{origin:`http://127.0.0.1:${p}`,'x-montag-token':token});assert.equal(JSON.parse(timed.text).reason,'QUERY_OUTCOME_UNKNOWN');assert.equal(aborted,true);assert.ok(existsSync(join(stage3,'synchronized-query-once.marker')));assert.equal((await request(p,'POST','/query',{origin:`http://127.0.0.1:${p}`,'x-montag-token':token})).status,409);} finally {await close(server4);rmSync(stage3,{recursive:true,force:true});}
 const stage4=mkdtempSync(join(tmpdir(),'montag-sync-disconnect-'));let notifyStart,notifyAbort;
 const started=new Promise(resolve=>notifyStart=resolve), abortedSignal=new Promise(resolve=>notifyAbort=resolve);
 try {
  server5=makeSynchronizedServer({stage:stage4,token,invokeStatus:({signal})=>new Promise((_resolve,reject)=>{signal.addEventListener('abort',()=>{notifyAbort();reject(Error('cancelled'));},{once:true});notifyStart();})});
  const p=await listen(server5);const req=http.request({host:'127.0.0.1',port:p,path:'/query',method:'POST',headers:{origin:`http://127.0.0.1:${p}`,'x-montag-token':token}});req.on('error',()=>{});req.end();
  await started;req.destroy();await abortedSignal;await new Promise(resolve=>setImmediate(resolve));
  assert.equal(JSON.parse(readFileSync(join(stage4,'synchronized-status-result.json'),'utf8')).reason,'QUERY_OUTCOME_UNKNOWN');
  assert.equal((await request(p,'POST','/query',{origin:`http://127.0.0.1:${p}`,'x-montag-token':token})).status,409);
 } finally {await close(server5);rmSync(stage4,{recursive:true,force:true});}
 const cli=fileURLToPath(new URL('../music-assistant/cubase-complete-adapter/diagnostics/midi-synchronized-monitor-server.mjs',import.meta.url));const noFlag=spawnSync(process.execPath,[cli],{encoding:'utf8',timeout:5000});assert.equal(noFlag.status,2);
 console.log('PASS: synchronized loopback server guards, fake single query, persistent marker and error handling');
} finally {await close(server);await close(server2);await close(server3);await close(server4);await close(server5);rmSync(stage,{recursive:true,force:true});}
