// Full fake-UI/fake-MIDI + loopback server + fake one-shot diagnostic; no Cubase or MIDI access.
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import vm from 'node:vm';
import { makeSynchronizedServer } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-synchronized-monitor-server.mjs';
import { startPassiveMonitor, TARGET_PORT } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-passive-monitor-core.mjs';
import { makeOfflineCoordinator } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-observation-sync-offline.mjs';
const tmp=mkdtempSync(join(tmpdir(),'montag-sync-integration-'));let server;
try {
 const token='c'.repeat(32);let calls=0;
 const port={name:TARGET_PORT,type:'input',state:'connected',connection:'closed',opens:0,closes:0,async open(){this.opens++;this.connection='open';},async close(){this.closes++;this.connection='closed';}};
 const access={sysexEnabled:true,inputs:new Map([['1',port]])};
 server=makeSynchronizedServer({stage:tmp,token,invokeStatus:async()=>{calls++;port.onmidimessage({data:[0xf0,0x7d,0x43,0x42,1,0xf7]});return {status:'observed',driver_online:false};}});
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin=`http://127.0.0.1:${server.address().port}`;
 const source=readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/midi-synchronized-monitor-ui.mjs',import.meta.url),'utf8').replace("import { startPassiveMonitor } from './midi-passive-monitor-core.mjs';",'').replace("import { makeOfflineCoordinator } from './midi-observation-sync-offline.mjs';",'');
 const elements=Object.fromEntries(['start','query','stop','notice','result'].map(id=>[id,{disabled:true,textContent:'',handlers:{},addEventListener(e,fn){this.handlers[e]=fn;}}]));
 const sandbox={document:{getElementById:id=>elements[id],querySelector:()=>({content:token})},window:{addEventListener(){}},AbortController,setTimeout,clearTimeout,startPassiveMonitor,makeOfflineCoordinator,navigator:{requestMIDIAccess:async()=>access},fetch:(url,opts)=>fetch(origin+url,{...opts,headers:{...opts.headers,origin}})};
 vm.runInNewContext(source,sandbox,{timeout:1000});assert.equal(calls,0);assert.equal(port.opens,0);
 await elements.start.handlers.click();assert.equal(port.opens,1);assert.equal(calls,0);
 await elements.query.handlers.click();const result=JSON.parse(elements.result.textContent);assert.equal(calls,1);assert.equal(result.status,'observed');assert.equal(result.observer_ready_at_boundaries,true);assert.equal(result.counter_delta.candidate_complete_sysex,1);assert.equal(result.cubase_receipt_verified,false);assert.equal(port.closes,1);assert.ok(existsSync(join(tmp,'synchronized-query-once.marker')));
 await elements.query.handlers.click();assert.equal(calls,1);
 console.log('PASS: synchronized fake UI, MIDI input, loopback server, one query and teardown');
} finally {if(server?.listening)await new Promise(resolve=>server.close(resolve));rmSync(tmp,{recursive:true,force:true});}
