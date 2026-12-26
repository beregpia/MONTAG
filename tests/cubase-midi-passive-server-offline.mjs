// Server tests only bind ephemeral loopback inside this test process; no MIDI device is accessed.
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeLocalServer } from '../music-assistant/cubase-complete-adapter/diagnostics/midi-passive-monitor-server.mjs';
const server=makeLocalServer();server.listen(0,'127.0.0.1');await once(server,'listening');
const port=server.address().port;
function get(path,options={}){return new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port,path,method:options.method||'GET',headers:options.headers||{}},res=>{let body='';res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});req.on('error',reject);req.end();});}
try {
 const root=await get('/');assert.equal(root.status,200);assert.match(root.body,/Пассивный MIDI-наблюдатель/);
 assert.match(root.headers['content-security-policy'],/connect-src 'none'/);assert.equal(root.headers['cross-origin-resource-policy'],'same-origin');
 for(const p of ['/midi-passive-monitor-ui.mjs','/midi-passive-monitor-core.mjs'])assert.equal((await get(p)).status,200);
 for(const p of ['/../package.json','/?x=1','/other'])assert.equal((await get(p)).status,404);
 assert.equal((await get('/',{method:'POST'})).status,404);assert.equal((await get('/',{headers:{host:`evil.test:${port}`}})).status,404);
 const script=fileURLToPath(new URL('../music-assistant/cubase-complete-adapter/diagnostics/midi-passive-monitor-server.mjs',import.meta.url));
 const noFlag=spawnSync(process.execPath,[script],{encoding:'utf8',timeout:5000});assert.equal(noFlag.status,2);assert.match(noFlag.stderr,/authorization required/);
 console.log('PASS: local-only static server routes, host restrictions, CSP and explicit CLI gate');
} finally {await new Promise(resolve=>server.close(resolve));}
