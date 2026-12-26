// Fake MCP server for isolated tests. No networking, broker, MIDI, Cubase, or filesystem writes.
import { createInterface } from 'node:readline';
const input = createInterface({ input: process.stdin });
input.on('line', line => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const mode = process.argv[2] || 'normal';
  if ((mode === 'exit-init' && message.method === 'initialize') || (mode === 'exit-call' && message.method === 'tools/call')) process.exit(7);
  if (mode === 'bad-json' && message.method === 'initialize') { process.stdout.write('not-json\n'); return; }
  if (mode === 'error-call' && message.method === 'tools/call') {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: 'fake error' } }) + '\n'); return;
  }
  let result;
  if (message.method === 'initialize') result = { protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'fake', version: '1' } };
  else if (mode === 'live-fixture') {
    let data;
    if (message.params?.name === 'cubase_project' && message.params.arguments?.action === 'get')
      data = { project_title: 'Cubase Pro Проект - MCP-DRUM-TEST', project_epoch: 'fixture-epoch', driver: { state: { playing: false, recording: false } } };
    else if (message.params?.name === 'cubase_track' && message.params.arguments?.action === 'list')
      data = { scope: 'vst_mixer', available_channel_count: 2, truncated: false, bank_truncated: false, channels: [{ title: 'Stereo Out' }, { title: 'FAKE' }] };
    else process.exit(9);
    result = { content: [{ type: 'text', text: JSON.stringify({ status: 'Ok', data }) }] };
  } else result = { content: [{ type: 'text', text: JSON.stringify({ method: message.method, params: message.params }) }] };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\n');
});
