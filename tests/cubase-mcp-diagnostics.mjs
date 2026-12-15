import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const path = new URL('../music-assistant/mcp/server.ps1', import.meta.url);
const bytes = readFileSync(path);
const src = bytes.subarray(3).toString('utf8');
const check = readFileSync(new URL('../music-assistant/mcp/check.ps1', import.meta.url));
const bat = readFileSync(new URL('../music-assistant/mcp/PROVERKA.bat', import.meta.url), 'utf8');

test('Windows PowerShell: UTF-8 BOM и CRLF', () => {
  for (const data of [bytes, check]) {
    assert.deepEqual([...data.subarray(0, 3)], [239, 187, 191]);
    assert.doesNotMatch(data.subarray(3).toString('utf8'), /(?<!\r)\n/);
  }
  assert.doesNotMatch(bat, /(?<!\r)\n/);
  assert.match(bat, /%~dp0check\.ps1/);
});

test('MCP заявляет только диагностику, без MIDI-ввода/вывода и сетевого доступа', () => {
  assert.match(src, /Get-Process -Name 'Cubase\*'/);
  assert.match(src, /midiInGetNumDevs/);
  assert.match(src, /midiOutGetDevCaps/);
  assert.match(src, /midiRemoteConnectionTested = \$false/);
  assert.match(src, /trackListAvailable = \$false/);
  assert.doesNotMatch(src, /\b(midiInOpen|midiOutOpen|midiOutShortMsg|midiOutLongMsg|SendKeys|Start-Process|Stop-Process|SetForegroundWindow|Set-ExecutionPolicy|Invoke-WebRequest|Invoke-RestMethod|WebClient|HttpClient|TcpClient)\b/i);
  assert.doesNotMatch(src, /MainWindowTitle|Get-Content|Set-Content|WriteAllText|WriteAllBytes/);
});

test('MCP имеет оба диагностических инструмента и отказывает неизвестным', () => {
  assert.match(src, /'initialize'/);
  assert.match(src, /'tools\/list'/);
  assert.match(src, /'tools\/call'/);
  assert.match(src, /'cubase_process_status'/);
  assert.match(src, /'midi_port_inventory'/);
  assert.match(src, /-32602 'Unknown tool'/);
  assert.match(src, /PSObject\.Properties\['id'\]/);
});

test('живой MCP-протокол и вызовы в Windows', { skip: process.platform !== 'win32', timeout: 40000 }, async () => {
  const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(path)], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let err = '';
  child.stderr.on('data', chunk => { err += chunk; });
  lines.on('line', line => {
    const message = JSON.parse(line);
    const resolve = pending.get(message.id);
    if (resolve) { pending.delete(message.id); resolve(message); }
  });
  const rpc = (id, method, params = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MCP response timeout, stderr: ${err}`)), 25000);
    pending.set(id, value => { clearTimeout(timer); resolve(value); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  try {
    const init = await rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.serverInfo.name, 'montag-cubase-diagnostics');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const list = await rpc(2, 'tools/list');
    assert.deepEqual(list.result.tools.map(t => t.name).sort(), ['cubase_process_status', 'midi_port_inventory']);
    for (const [id, name] of [[3, 'cubase_process_status'], [4, 'midi_port_inventory']]) {
      const response = await rpc(id, 'tools/call', { name, arguments: {} });
      assert.equal(response.result.isError, false);
      const content = JSON.parse(response.result.content[0].text);
      if (name === 'cubase_process_status') assert.equal(content.midiRemoteConnectionTested, false);
      else { assert.ok(Array.isArray(content.inputs)); assert.ok(Array.isArray(content.outputs)); }
    }
    const bad = await rpc(5, 'tools/call', { name: 'unknown', arguments: {} });
    assert.equal(bad.error.code, -32602);
  } finally { lines.close(); child.kill(); }
});
