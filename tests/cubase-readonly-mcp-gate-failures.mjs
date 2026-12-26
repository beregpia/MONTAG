// Isolated stdio failures against a fake upstream process; no broker, network or Cubase.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';

function launch(mode) {
  const child = spawn(process.execPath, ['music-assistant/cubase-complete-adapter/diagnostics/readonly-mcp-gate.mjs', '--',
    process.execPath, 'tests/fixtures/cubase-readonly-mcp-fake.mjs', mode], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout });
  const waiting = new Map(); let id = 0; let stderr = '';
  child.stderr.on('data', d => { stderr += d; });
  lines.on('line', line => { const response = JSON.parse(line); waiting.get(response.id)?.(response); waiting.delete(response.id); });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const current = ++id;
    const timer = setTimeout(() => reject(new Error(`timeout ${mode}: ${method}; ${stderr}`)), 4000);
    waiting.set(current, value => { clearTimeout(timer); resolve(value); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: current, method, params }) + '\n');
  });
  return { child, call };
}
for (const mode of ['exit-init', 'bad-json']) {
  const { child, call } = launch(mode);
  try {
    const result = await call('initialize', { protocolVersion: '2025-03-26' });
    assert.equal(result.error.code, -32603);
    assert.equal((await call('tools/list')).error.code, -32002);
  } finally { child.stdin.end(); await once(child, 'exit'); }
}
for (const mode of ['exit-call', 'error-call']) {
  const { child, call } = launch(mode);
  try {
    assert.equal((await call('initialize', { protocolVersion: '2025-03-26' })).result.protocolVersion, '2025-03-26');
    assert.equal((await call('tools/call', { name: 'project_read', arguments: {} })).error.code, -32603);
    const after = await call('tools/list');
    if (mode === 'exit-call') assert.equal(after.error.code, -32002);
    else assert.equal(after.result.tools.length, 3);
  } finally { child.stdin.end(); await once(child, 'exit'); }
}
console.log('PASS: fake upstream exit, malformed JSON, and error handling; no real Cubase');
