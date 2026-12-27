// EXPERIMENTAL: fixed read-only MCP relay; not installed or live-validated.
// Run only against a trusted upstream server. Broker startup/reads may have ancillary side effects.
// This process has no write-tool route; it does not authenticate the upstream or Cubase state.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const routes = Object.freeze({
  broker_diagnostics_read: Object.freeze({ name: 'cubase_diagnostics', arguments: Object.freeze({ action: 'status' }), description: 'Read broker diagnostics; connection may start a broker or perform MIDI handshakes.' }),
  project_read: Object.freeze({ name: 'cubase_project', arguments: Object.freeze({ action: 'get' }), description: 'Read the open project title and host state; title is not a unique project identity.' }),
  mixer_channels_read: Object.freeze({ name: 'cubase_track', arguments: Object.freeze({ action: 'list' }), description: 'Read the current mixer channel bank; it may be incomplete.' }),
  selected_tree_read: Object.freeze({ name: 'cubase_direct', arguments: Object.freeze({ action: 'list', root: 'selected_track', max_nodes: 128, max_depth: 3, max_parameters: 0, include_parameters: false }), description: 'Read a bounded tree of the selected track without parameter values; inspect truncation.' }),
  selected_send_parameters_read: Object.freeze({ name: 'cubase_direct', arguments: Object.freeze({ action: 'list', root: 'selected_track', max_nodes: 64, max_depth: 2, max_parameters: 8, include_parameters: true }), description: 'Read a bounded selected-track tree with parameter values; inspect truncation and do not infer routing semantics.' }),
});
const json = value => JSON.stringify(value) + '\n';
const replyError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const validId = id => typeof id === 'string' || (Number.isSafeInteger(id) && id >= 0);
const emptyObject = value => value !== null && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0;

export function routeTool(name, args) {
  if (typeof name !== 'string' || !Object.hasOwn(routes, name) || !emptyObject(args)) return null;
  const route = routes[name];
  return { name: route.name, arguments: { ...route.arguments } };
}

function toolList() {
  return Object.entries(routes).map(([name, route]) => ({ name, description: route.description,
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } }));
}

export function runGate(command, args = [], streams = { input: process.stdin, output: process.stdout }) {
  if (typeof command !== 'string' || !command || !Array.isArray(args) || args.some(a => typeof a !== 'string')) throw new TypeError('upstream command required');
  const child = spawn(command, args, { shell: false, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  const upstream = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const downstream = createInterface({ input: streams.input, crlfDelay: Infinity });
  const pending = new Map(), downstreamIds = new Set();
  let nextId = 1, initialized = false, upstreamReady = false, upstreamFailed = false, closed = false;
  const write = x => { if (!closed) streams.output.write(json(x)); };
  const failUpstream = () => {
    if (upstreamFailed) return;
    upstreamFailed = true;
    upstreamReady = false;
    for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('UPSTREAM_CLOSED')); }
    pending.clear();
    upstream.close();
    child.stdin.destroy();
    if (!child.killed) child.kill();
  };
  const stop = () => {
    if (closed) return;
    closed = true;
    failUpstream();
    downstream.close();
  };
  const upstreamCall = (method, params) => new Promise((resolve, reject) => {
    if (closed || upstreamFailed || !child.stdin.writable) return reject(new Error('UPSTREAM_UNAVAILABLE'));
    if (pending.size >= 8) return reject(new Error('TOO_MANY_REQUESTS'));
    const id = nextId++;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('UPSTREAM_TIMEOUT')); }, 15000);
    pending.set(id, { resolve, reject, timer });
    child.stdin.write(json({ jsonrpc: '2.0', id, method, params }));
  });
  upstream.on('line', line => {
    if (line.length > 8 * 1024 * 1024) return failUpstream();
    let message; try { message = JSON.parse(line); } catch { return failUpstream(); }
    if (!message || message.jsonrpc !== '2.0' || !Number.isSafeInteger(message.id)) return; // notifications ignored
    const p = pending.get(message.id);
    if (!p) return;
    pending.delete(message.id); clearTimeout(p.timer);
    if (message.error || !Object.hasOwn(message, 'result')) p.reject(new Error('UPSTREAM_ERROR'));
    else p.resolve(message.result);
  });
  child.on('error', failUpstream); child.on('exit', failUpstream); child.stdin.on('error', failUpstream);
  downstream.on('close', stop);
  downstream.on('line', async line => {
    if (line.length > 1024 * 1024) { write(replyError(null, -32600, 'Request too large')); return; }
    let message; try { message = JSON.parse(line); } catch { write(replyError(null, -32700, 'Invalid JSON')); return; }
    if (!message || Array.isArray(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      write(replyError(message?.id, -32600, 'Invalid request')); return;
    }
    if (!Object.hasOwn(message, 'id')) return; // notifications never reach upstream
    if (!validId(message.id)) { write(replyError(null, -32600, 'Invalid request id')); return; }
    const id = message.id;
    if (downstreamIds.has(id)) { write(replyError(id, -32600, 'Duplicate in-flight request id')); return; }
    if (downstreamIds.size >= 16) { write(replyError(id, -32000, 'Too many requests')); return; }
    downstreamIds.add(id);
    try {
      if (message.method === 'initialize') {
        if (initialized) { write(replyError(id, -32600, 'Already initialized')); return; }
        initialized = true;
        const upstreamInit = await upstreamCall('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'montag-readonly-gate', version: '0.1.0' } });
        if (typeof upstreamInit?.protocolVersion !== 'string') throw new Error('UPSTREAM_INIT_INVALID');
        child.stdin.write(json({ jsonrpc: '2.0', method: 'notifications/initialized' }));
        upstreamReady = true;
        const requested = message.params?.protocolVersion;
        const version = ['2024-11-05', '2025-03-26', '2025-06-18'].includes(requested) ? requested : '2025-03-26';
        write({ jsonrpc: '2.0', id, result: { protocolVersion: version, capabilities: { tools: {} }, serverInfo: { name: 'montag-readonly-gate-experimental', version: '0.1.0' } } });
      } else if (!upstreamReady) write(replyError(id, -32002, 'Not initialized'));
      else if (message.method === 'ping') write({ jsonrpc: '2.0', id, result: {} });
      else if (message.method === 'tools/list') write({ jsonrpc: '2.0', id, result: { tools: toolList() } });
      else if (message.method === 'tools/call') {
        const params = message.params;
        const route = params && Object.keys(params).every(k => ['name', 'arguments'].includes(k)) ? routeTool(params.name, params.arguments ?? {}) : null;
        if (!route) { write(replyError(id, -32602, 'Tool or arguments not permitted')); return; }
        const result = await upstreamCall('tools/call', route);
        write({ jsonrpc: '2.0', id, result });
      } else write(replyError(id, -32601, 'Method not permitted'));
    } catch { write(replyError(id, -32603, 'Upstream unavailable or returned an error; no retry')); }
    finally { downstreamIds.delete(id); }
  });
  return { close: stop };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const i = process.argv.indexOf('--');
  if (i < 0 || !process.argv[i + 1]) { console.error('Usage: node readonly-mcp-gate.mjs -- <trusted-upstream-executable> [arguments...]'); process.exitCode = 2; }
  else runGate(process.argv[i + 1], process.argv.slice(i + 2));
}
