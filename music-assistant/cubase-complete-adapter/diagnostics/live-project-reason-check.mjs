// One authorized project read only. Does not read channels or send project mutations.
// The server may start a broker, log, or perform MIDI handshakes. Pipe peer is unauthenticated.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchGate, validateRelease } from './live-readonly-project-check.mjs';

const RELEASE_ROOT = String.raw`F:\CubaseMCP-build-test\montag-pulse-290f2c9-3c7c126c`;
const MANIFEST_HASH = '7cae1d8dce17ecacdb44ca6cf0b1a3f4468ab1f62893096e883c5eb6b36db94c';
const EXPECTED_TITLE = 'Cubase Pro Проект - MCP-DRUM-TEST';
const fail = code => Object.assign(new Error(code), { code });
const state = value => value === true ? 'true' : value === false ? 'false' : value === null ? 'null' : value === undefined ? 'missing' : 'unexpected_type';

export async function diagnoseProject(call) {
  if (typeof call !== 'function') throw fail('READ_ADAPTER_REQUIRED');
  const result = await call('project_read');
  if (result?.isError || !Array.isArray(result?.content) || result.content.length !== 1 ||
      result.content[0]?.type !== 'text' || typeof result.content[0].text !== 'string' || result.content[0].text.length > 2 * 1024 * 1024) throw fail('MCP_RESULT_INVALID');
  let response;
  try { response = JSON.parse(result.content[0].text); } catch { throw fail('MCP_RESULT_INVALID'); }
  if (response?.status !== 'Ok' || !response.data || typeof response.data !== 'object' || Array.isArray(response.data)) throw fail('READ_FAILED');
  const d = response.data;
  const epochValid = typeof d.project_epoch === 'string' && d.project_epoch.length > 0 && d.project_epoch.length <= 300 && !/[\x00-\x1f\x7f]/.test(d.project_epoch);
  return {
    status: 'diagnosed',
    title_matches_expected: d.project_title === EXPECTED_TITLE,
    epoch_present_and_valid: epochValid,
    driver_response: d.driver && typeof d.driver === 'object' && !Array.isArray(d.driver)
      ? ('error' in d.driver ? 'error' : 'present') : 'missing_or_invalid',
    // Only fixed known codes are exposed; do not print upstream messages or arbitrary strings.
    driver_error_code: ['DRIVER_OFFLINE', 'DRIVER_TIMEOUT', 'STALE_SESSION', 'BACKPRESSURE',
      'PROTOCOL_ERROR', 'OPERATION_FAILED', 'STATE_UNKNOWN'].includes(d.driver?.error)
      ? d.driver.error : (d.driver && Object.hasOwn(d.driver, 'error') ? 'OTHER_OR_MISSING_CODE' : null),
    playing: state(d.driver?.state?.playing),
    recording: state(d.driver?.state?.recording),
    notes: ['One project snapshot only; no channel read.', 'Screen and response may describe different moments.', 'No project identity or authorization for mutations is established.']
  };
}

async function main() {
  if (process.platform !== 'win32' || process.argv.length !== 3 || process.argv[2] !== '--authorized-project-diagnostic') throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const server = validateRelease(RELEASE_ROOT, MANIFEST_HASH);
  const connection = launchGate(server);
  try {
    const hello = await connection.request('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'montag-project-diagnostic', version: '0.1' } });
    if (hello?.serverInfo?.name !== 'montag-readonly-gate-experimental') throw fail('UNEXPECTED_GATE');
    const result = await diagnoseProject(name => connection.request('tools/call', { name, arguments: {} }));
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
