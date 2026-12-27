import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { routeTool } from '../music-assistant/cubase-complete-adapter/diagnostics/readonly-mcp-gate.mjs';

assert.equal(routeTool('cubase_direct', { action: 'set' }), null);
assert.equal(routeTool('selected_tree_read', { action: 'set' }), null);
assert.equal(routeTool('selected_send_parameters_read', { action: 'set' }), null);
assert.equal(routeTool('selected_send_parameters_read', { max_nodes: 1024 }), null);
assert.equal(routeTool('__proto__', {}), null);
assert.equal(routeTool('selected_tree_read', []), null);
assert.deepEqual(routeTool('project_read', {}), { name: 'cubase_project', arguments: { action: 'get' } });
assert.deepEqual(routeTool('broker_diagnostics_read', {}), { name: 'cubase_diagnostics', arguments: { action: 'status' } });
assert.equal(routeTool('broker_diagnostics_read', { action: 'operation_status' }), null);

const gate = spawn(process.execPath, ['music-assistant/cubase-complete-adapter/diagnostics/readonly-mcp-gate.mjs', '--', process.execPath, 'tests/fixtures/cubase-readonly-mcp-fake.mjs'], { stdio: ['pipe', 'pipe', 'pipe'] });
const lines = createInterface({ input: gate.stdout });
const pending = new Map(); let nextId = 1; let stderr = '';
gate.stderr.on('data', data => { stderr += data; });
lines.on('line', line => { const msg = JSON.parse(line); const resolve = pending.get(msg.id); if (resolve) { pending.delete(msg.id); resolve(msg); } });
function call(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`gate timeout: ${method}; stderr=${stderr}`)), 3000);
    pending.set(id, msg => { clearTimeout(timer); resolve(msg); });
    gate.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}
try {
  const before = await call('tools/list'); assert.equal(before.error.code, -32002);
  const init = await call('initialize', { protocolVersion: '2025-03-26', clientInfo: { name: 'test', version: '1' }, capabilities: {} });
  assert.equal(init.result.serverInfo.name, 'montag-readonly-gate-experimental');
  const list = await call('tools/list');
  assert.deepEqual(list.result.tools.map(t => t.name), ['broker_diagnostics_read', 'project_read', 'mixer_channels_read', 'selected_tree_read', 'selected_send_parameters_read']);
  assert.equal((await call('tools/call', { name: 'cubase_command', arguments: { action: 'execute' } })).error.code, -32602);
  assert.equal((await call('tools/call', { name: 'selected_tree_read', arguments: { action: 'set' } })).error.code, -32602);
  assert.equal((await call('tools/call', { name: 'project_read', arguments: {}, extra: true })).error.code, -32602);
  assert.equal((await call('resources/read', { uri: 'anything' })).error.code, -32601);
  for (const [name, expected] of [
    ['broker_diagnostics_read', { name: 'cubase_diagnostics', arguments: { action: 'status' } }],
    ['project_read', { name: 'cubase_project', arguments: { action: 'get' } }],
    ['mixer_channels_read', { name: 'cubase_track', arguments: { action: 'list' } }],
    ['selected_tree_read', { name: 'cubase_direct', arguments: { action: 'list', root: 'selected_track', max_nodes: 128, max_depth: 3, max_parameters: 0, include_parameters: false } }],
    ['selected_send_parameters_read', { name: 'cubase_direct', arguments: { action: 'list', root: 'selected_track', max_nodes: 64, max_depth: 2, max_parameters: 8, include_parameters: true } }],
  ]) {
    const result = await call('tools/call', { name, arguments: {} });
    const echo = JSON.parse(result.result.content[0].text);
    assert.equal(echo.method, 'tools/call'); assert.deepEqual(echo.params, expected);
  }
  console.log('PASS: fake MCP only; fixed read routes, no Cubase, broker, MIDI, or GUI');
} finally { gate.stdin.end(); gate.kill(); }
