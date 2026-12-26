// One authorized MCP diagnostics/status call via the fixed read-only gate and pinned release.
// The server may start a broker. Broker/client may retry read transmissions, start loopMIDI,
// update logs or perform MIDI handshakes. The existing broker's environment cannot be changed.
// Pipe peer identity is not authenticated and no output authorizes subsequent actions.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRelease, launchGate } from './live-readonly-project-check.mjs';
import { summarize } from './live-broker-midi-diagnostics.mjs';

export const RELEASE_ROOT = String.raw`F:\CubaseMCP-build-test\montag-pulse-290f2c9-3c7c126c`;
const MANIFEST_HASH = '7cae1d8dce17ecacdb44ca6cf0b1a3f4468ab1f62893096e883c5eb6b36db94c';
const fail = code => Object.assign(new Error(code), { code });

export async function diagnoseMcpBroker(call) {
  if (typeof call !== 'function') throw fail('READ_ADAPTER_REQUIRED');
  const result = await call('broker_diagnostics_read');
  if (result?.isError || !Array.isArray(result?.content) || result.content.length !== 1 ||
      result.content[0]?.type !== 'text' || typeof result.content[0].text !== 'string' || result.content[0].text.length > 2 * 1024 * 1024) throw fail('MCP_RESULT_INVALID');
  let response;
  try { response = JSON.parse(result.content[0].text); } catch { throw fail('MCP_RESULT_INVALID'); }
  if (typeof response?.id !== 'string' || !/^[a-f0-9]{32}$/.test(response.id)) throw fail('MCP_RESULT_INVALID');
  return summarize(response, response.id);
}

async function main() {
  if (process.platform !== 'win32' || process.argv.length !== 3 || process.argv[2] !== '--authorized-broker-start-and-diagnostics') throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const server = validateRelease(RELEASE_ROOT, MANIFEST_HASH);
  const connection = launchGate(server);
  try {
    const hello = await connection.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'montag-mcp-broker-diagnostics', version: '0.1' } });
    if (hello?.serverInfo?.name !== 'montag-readonly-gate-experimental') throw fail('UNEXPECTED_GATE');
    const result = await diagnoseMcpBroker(name => connection.request('tools/call', { name, arguments: {} }));
    console.log(JSON.stringify(result, null, 2));
  } finally { connection.close(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(error.code) ? error.code : 'UNEXPECTED_ERROR';
    console.error(JSON.stringify({ status: 'stopped', reason: code, retry_automatically: false }));
    process.exitCode = 1;
  });
}
