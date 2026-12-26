// Fake MCP responses and fake stdio server only; no Cubase, real broker, MIDI or GUI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { diagnoseMcpBroker, RELEASE_ROOT } from '../music-assistant/cubase-complete-adapter/diagnostics/live-mcp-broker-diagnostics.mjs';
assert.equal(RELEASE_ROOT, ['F:', 'CubaseMCP-build-test', 'montag-pulse-290f2c9-3c7c126c'].join(String.fromCharCode(92)));
import { launchGate } from '../music-assistant/cubase-complete-adapter/diagnostics/live-readonly-project-check.mjs';
const id = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const pack = response => ({ content: [{ type: 'text', text: JSON.stringify(response) }] });
const response = { id, status: 'Ok', data: { status: { status: 'Ok', data: {
  window_title: 'Cubase Pro Проект - MCP-DRUM-TEST', driver_online: false,
  connection_state: 'driver_handshake_timeout', midi_input_available: true, midi_output_available: true } },
  midi_last_error: 'midiOutOpen failed with MMRESULT 4.', paths: { secret: 'PRIVATE_NOT_EXPOSED' } } };
let calls = [];
const diagnostic = await diagnoseMcpBroker(async name => { calls.push(name); return pack(response); });
assert.deepEqual(calls, ['broker_diagnostics_read']);
assert.equal(diagnostic.connection_state, 'driver_handshake_timeout');
assert.equal(diagnostic.midi_last_error.operation, 'midiOutOpen');
assert.equal(diagnostic.midi_last_error.mmresult, 4);
assert(!JSON.stringify(diagnostic).includes('PRIVATE_NOT_EXPOSED'));
await assert.rejects(() => diagnoseMcpBroker(async () => ({ isError: true, content: [] })), /MCP_RESULT_INVALID/);
await assert.rejects(() => diagnoseMcpBroker(async () => pack({ ...response, id: 'unexpected' })), /MCP_RESULT_INVALID/);
const connection = launchGate('IGNORED_BY_FAKE', (exe, args, options) => spawn(exe, [args[0], '--', process.execPath,
  'tests/fixtures/cubase-readonly-mcp-fake.mjs', 'diagnostics-fixture'], options));
try {
  const hello = await connection.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'fake', version: '1' } });
  assert.equal(hello.serverInfo.name, 'montag-readonly-gate-experimental');
  const observed = await diagnoseMcpBroker(name => connection.request('tools/call', { name, arguments: {} }));
  assert.equal(observed.connection_state, 'driver_handshake_timeout');
  assert.equal(observed.midi_last_error.operation, 'midiInOpen');
  assert.equal(observed.midi_last_error.mmresult, 4);
  assert(!JSON.stringify(observed).includes('PRIVATE_FIXTURE'));
} finally { connection.close(); }
console.log('PASS: one fixed MCP broker diagnostic using fake server; no Cubase, broker, MIDI or GUI');
