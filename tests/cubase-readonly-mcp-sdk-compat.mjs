// Optional isolated integration check with the real JS MCP SDK and a fake SDK server.
// Requires MONTAG_TEST_MCP_SDK_ROOT pointing to a separate npm prefix containing the SDK.
// No Cubase, real broker, MIDI, GUI or network is used by this test.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const sdkPrefix = process.env.MONTAG_TEST_MCP_SDK_ROOT;
if (!sdkPrefix) throw new Error('Set MONTAG_TEST_MCP_SDK_ROOT to an isolated SDK npm prefix');
const require = createRequire(path.join(path.resolve(sdkPrefix), 'package.json'));
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const self = fileURLToPath(import.meta.url);
const gate = path.resolve(path.dirname(self), '../music-assistant/cubase-complete-adapter/diagnostics/readonly-mcp-gate.mjs');

if (process.argv[2] === 'fake-server') {
  const fake = new Server({ name: 'isolated-fake', version: '1' }, { capabilities: { tools: {} } });
  fake.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [] }));
  fake.setRequestHandler(CallToolRequestSchema, async request => ({ content: [
    { type: 'text', text: JSON.stringify({ fake: true, name: request.params.name, arguments: request.params.arguments }) },
  ] }));
  await fake.connect(new StdioServerTransport());
} else {
  const client = new Client({ name: 'sdk-compat-test', version: '1' });
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [gate, '--', process.execPath, self, 'fake-server'],
    env: { MONTAG_TEST_MCP_SDK_ROOT: sdkPrefix, PATH: process.env.PATH || '', SystemRoot: process.env.SystemRoot || '' },
    stderr: 'pipe' });
  try {
    await client.connect(transport);
    const tools = await client.listTools();
    assert.deepEqual(tools.tools.map(t => t.name), ['broker_diagnostics_read', 'project_read', 'mixer_channels_read', 'selected_tree_read', 'selected_send_parameters_read']);
    const reply = await client.callTool({ name: 'selected_tree_read', arguments: {} });
    const fake = JSON.parse(reply.content[0].text);
    assert.equal(fake.fake, true);
    assert.equal(fake.name, 'cubase_direct');
    assert.equal(fake.arguments.action, 'list');
    assert.equal(fake.arguments.include_parameters, false);
    await assert.rejects(() => client.callTool({ name: 'cubase_command', arguments: { action: 'execute' } }));
    await assert.rejects(() => client.callTool({ name: 'selected_tree_read', arguments: { action: 'set' } }));
    console.log('PASS: real JS MCP SDK client + fake SDK server; no Cubase or broker');
  } finally { await client.close(); }
}
