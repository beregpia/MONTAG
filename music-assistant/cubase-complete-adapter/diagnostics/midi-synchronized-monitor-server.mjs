// Experimental synchronized monitor server. Live use requires fresh explicit user approval.
// Starting the server alone does not open MIDI, start MCP/broker, or send a request.
import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync, lstatSync, openSync, writeFileSync, closeSync, fsyncSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RELEASE_ROOT, diagnoseMcpBroker } from './live-mcp-broker-diagnostics.mjs';
import { validateRelease, launchGate } from './live-readonly-project-check.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RELEASE_MANIFEST_HASH = '7cae1d8dce17ecacdb44ca6cf0b1a3f4468ab1f62893096e883c5eb6b36db94c';
const MAX_RESPONSE_BYTES = 128 * 1024;
const STATIC = new Map([
  ['/midi-synchronized-monitor-ui.mjs', 'midi-synchronized-monitor-ui.mjs'],
  ['/midi-passive-monitor-core.mjs', 'midi-passive-monitor-core.mjs'],
  ['/midi-observation-sync-offline.mjs', 'midi-observation-sync-offline.mjs'],
]);
function validateDirectory(stage) {
  if (typeof stage !== 'string' || !stage || !lstatSync(stage).isDirectory() || lstatSync(stage).isSymbolicLink()) throw Error('UNSAFE_STAGE');
}
// The injection interface allows tests to exercise HTTP and persistence without Cubase or MIDI.
export function makeSynchronizedServer({ stage, invokeStatus, token = randomBytes(16).toString('hex'), statusTimeoutMs = 40000 }) {
  validateDirectory(stage);
  if (!/^[a-f0-9]{32}$/.test(token) || typeof invokeStatus !== 'function' || !Number.isInteger(statusTimeoutMs) || statusTimeoutMs < 10 || statusTimeoutMs > 40000) throw Error('INVALID_CONFIGURATION');
  const marker = join(stage, 'synchronized-query-once.marker');
  const resultFile = join(stage, 'synchronized-status-result.json');
  const completedFile = join(stage, 'synchronized-result-complete.marker');
  const template = readFileSync(join(HERE, 'midi-synchronized-monitor.html'), 'utf8');
  if (template.split('__MONTAG_SESSION_TOKEN__').length !== 2) throw Error('INVALID_TEMPLATE');
  const page = Buffer.from(template.replace('__MONTAG_SESSION_TOKEN__', token));
  const files = new Map([...STATIC].map(([url, name]) => [url, readFileSync(join(HERE, name))]));
  let claimed = false;
  return http.createServer(async (req, res) => {
    const origin = `http://127.0.0.1:${res.socket.localPort}`;
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin'); res.setHeader('Connection', 'close');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    function reject(status) { res.writeHead(status); res.end(); }
    function json(status, value) { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify(value)); }
    if (req.headers.host !== `127.0.0.1:${res.socket.localPort}`) return reject(404);
    if (req.method === 'GET' && req.url === '/') { res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}); res.end(page); return; }
    if (req.method === 'GET' && files.has(req.url)) { res.writeHead(200, {'Content-Type':'text/javascript; charset=utf-8'}); res.end(files.get(req.url)); return; }
    if (req.method !== 'POST' || req.url !== '/query') return reject(404);
    if (req.headers.origin !== origin || req.headers['x-montag-token'] !== token) return reject(403);
    if (req.headers['transfer-encoding'] || (req.headers['content-length'] && req.headers['content-length'] !== '0')) return reject(400);
    if (claimed) return json(409, {status:'stopped', reason:'ALREADY_CLAIMED', retry_automatically:false});
    claimed = true; // Reserve synchronously, including refusals; never retry within this server.
    let fd = null;
    try {
      if (existsSync(completedFile)) throw Error('PREEXISTING_COMPLETION');
      writeFileSync(marker, 'query reserved; do not retry\n', {flag:'wx', mode:0o600});
      fd = openSync(resultFile, 'wx', 0o600);
    } catch {
      if (fd !== null) closeSync(fd);
      return json(409, {status:'stopped', reason:'RESERVATION_FAILED', retry_automatically:false});
    }
    let result;
    const controller = new AbortController(), deadline = Date.now() + statusTimeoutMs;
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    if (res.destroyed) controller.abort();
    const timer = setTimeout(() => controller.abort(), statusTimeoutMs);
    try {
      const cancelled = new Promise((_, reject) => {
        if (controller.signal.aborted) reject(Error('CANCELLED'));
        else controller.signal.addEventListener('abort', () => reject(Error('CANCELLED')), {once:true});
      });
      const work = Promise.resolve().then(() => {
        if (controller.signal.aborted || Date.now() >= deadline) throw Error('CANCELLED');
        return invokeStatus({signal:controller.signal, deadline});
      });
      result = await Promise.race([work, cancelled]);
      if (controller.signal.aborted || Date.now() >= deadline) { controller.abort(); throw Error('DEADLINE_EXCEEDED'); }
      const text = JSON.stringify(result);
      if (!text || Buffer.byteLength(text) > MAX_RESPONSE_BYTES) throw Error('INVALID_RESULT');
    } catch {
      result = {status:'stopped', reason:'QUERY_OUTCOME_UNKNOWN', retry_automatically:false};
    } finally {
      clearTimeout(timer); res.removeListener('close', onClose);
    }
    try {
      writeFileSync(fd, JSON.stringify(result, null, 2) + '\n');
      fsyncSync(fd); closeSync(fd); fd = null;
      writeFileSync(completedFile, 'result persisted\n', {flag:'wx', mode:0o600});
    } catch {
      result = {status:'stopped', reason:'RESULT_PERSISTENCE_FAILED_OUTCOME_UNKNOWN', retry_automatically:false};
    } finally { if (fd !== null) closeSync(fd); }
    if (!res.destroyed) return json(200, result);
  });
}
async function liveStatus({signal, deadline}) {
  function ensureActive() { if (signal.aborted || Date.now() >= deadline) throw Error('REQUEST_EXPIRED'); }
  ensureActive();
  const serverPath = validateRelease(RELEASE_ROOT, RELEASE_MANIFEST_HASH);
  // Release validation can be synchronous and slow; never start a late request after the deadline.
  await new Promise(resolve => setImmediate(resolve));
  ensureActive();
  const connection = launchGate(serverPath);
  const abort = () => connection.close();
  signal.addEventListener('abort', abort, {once:true});
  try {
    ensureActive();
    const hello = await connection.request('initialize', { protocolVersion:'2025-03-26', capabilities:{}, clientInfo:{name:'montag-synchronized-monitor',version:'0.1'} });
    if (hello?.serverInfo?.name !== 'montag-readonly-gate-experimental') throw Error('UNEXPECTED_GATE');
    ensureActive();
    return await diagnoseMcpBroker(name => { ensureActive(); return connection.request('tools/call', {name, arguments:{}}); });
  } finally { signal.removeEventListener('abort', abort); connection.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.platform !== 'win32' || process.argv.length !== 4 || process.argv[2] !== '--authorized-synchronized-one-shot') {
    console.error('Windows and explicit synchronized one-shot authorization required.'); process.exitCode = 2;
  } else {
    try {
      const server = makeSynchronizedServer({stage:process.argv[3], invokeStatus:liveStatus});
      server.listen(0, '127.0.0.1', () => console.log(`Local only: http://127.0.0.1:${server.address().port}/`));
      server.on('error', () => { console.error('LOCAL_SERVER_ERROR'); process.exitCode = 1; });
      setTimeout(() => server.close(), 300000).unref();
    } catch { console.error('LOCAL_SERVER_SETUP_FAILED'); process.exitCode = 1; }
  }
}
