// One explicitly authorized read-only inspection of SYNTHETIC_DRUM_01 in MCP-DRUM-TEST.
// Uses the existing fixed read-only MCP gate. No send, plug-in, selection or project mutation.
// Ancillary processes, logs and MIDI handshakes are possible. Pipe peer is not authenticated.
import path from 'node:path';
import os from 'node:os';
import { closeSync, existsSync, fsyncSync, lstatSync, openSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateRelease, launchGate } from './live-readonly-project-check.mjs';

const RELEASE_ROOT = String.raw`F:\CubaseMCP-build-test\montag-pulse-290f2c9-3c7c126c`;
const MANIFEST_HASH = '7cae1d8dce17ecacdb44ca6cf0b1a3f4468ab1f62893096e883c5eb6b36db94c';
const EXPECTED_TITLE = 'Cubase Pro Проект - MCP-DRUM-TEST';
const EXPECTED_TRACK = 'SYNTHETIC_DRUM_01';
const fail = code => Object.assign(new Error(code), {code});
const isObject = x => !!x && typeof x === 'object' && !Array.isArray(x);
const nat = x => Number.isSafeInteger(x) && x >= 0;
const bounded = x => typeof x === 'string' && x.length > 0 && x.length <= 256 && !/[\x00-\x1f\x7f]/.test(x);
const safeLabel = x => x === null || x === undefined ? null :
  typeof x === 'string' && x.length <= 256 && !/[\x00-\x1f\x7f]/.test(x) ? x : (() => { throw fail('INVALID_TREE_LABEL'); })();

export function unpack(result) {
  if (result?.isError || !Array.isArray(result?.content) || result.content.length !== 1 ||
      result.content[0]?.type !== 'text' || typeof result.content[0].text !== 'string' ||
      result.content[0].text.length > 2 * 1024 * 1024) throw fail('MCP_RESULT_INVALID');
  let response;
  try { response = JSON.parse(result.content[0].text); } catch { throw fail('MCP_RESULT_INVALID'); }
  if (response?.status !== 'Ok' || !isObject(response.data)) throw fail('READ_FAILED');
  return response.data;
}
export function project(d) {
  if (d.project_title !== EXPECTED_TITLE || !bounded(d.project_epoch) ||
      d.driver?.state?.playing !== false || d.driver?.state?.recording !== false)
    throw fail('PROJECT_OR_TRANSPORT_MISMATCH');
  return d.project_epoch;
}
export function selection(d, projectEpoch) {
  const s = d?.selected;
  if (d?.scope !== 'vst_mixer' || !Array.isArray(d.channels) || d.channels.length > 64 ||
      typeof d.bank_truncated !== 'boolean' || typeof d.truncated !== 'boolean' ||
      !isObject(s) || s.kind !== 'selected_track' || s.title !== EXPECTED_TRACK ||
      !bounded(s.unique_id) || !nat(s.runtime_id) || !nat(s.driver_epoch) || s.project_epoch !== projectEpoch)
    throw fail('SELECTION_UNAVAILABLE_OR_MISMATCH');
  const named = d.channels.filter(c => c?.title === EXPECTED_TRACK);
  const matching = d.channels.filter(c => c?.unique_id === s.unique_id);
  if (named.length !== 1 || matching.length !== 1 || named[0] !== matching[0] ||
      matching[0].runtime_id !== s.runtime_id || matching[0].driver_epoch !== s.driver_epoch ||
      matching[0].project_epoch !== projectEpoch) throw fail('SELECTION_AMBIGUOUS');
  return {unique_id:s.unique_id, runtime_id:s.runtime_id, driver_epoch:s.driver_epoch};
}
function tree(d, selectedId) {
  const l=d?.limits, t=d?.truncation, nodes=d?.nodes;
  if (d?.root !== 'selected_track' || !nat(d.base_object_id) || !Array.isArray(nodes) ||
      nodes.length < 1 || nodes.length > 128 || typeof d.truncated !== 'boolean' ||
      l?.max_nodes !== 128 || l.max_depth !== 3 || l.max_parameters !== 0 || l.include_parameters !== false ||
      !nat(t?.queued_nodes_unvisited) || !nat(t.node_limit_children) || !nat(t.depth_limit_children) ||
      t.nodes_with_truncated_parameters !== 0 ||
      d.truncated !== (t.queued_nodes_unvisited > 0 || t.node_limit_children > 0 || t.depth_limit_children > 0))
    throw fail('TREE_RESPONSE_INVALID');
  const indices = new Map(), summary = [];
  for (const n of nodes) {
    if (!isObject(n) || !nat(n.object_id) || indices.has(n.object_id) || !nat(n.depth) || n.depth > 3 ||
        !nat(n.parameter_total) || n.parameters_omitted !== true || !Array.isArray(n.parameters) || n.parameters.length !== 0)
      throw fail('TREE_NODE_INVALID');
    const name = safeLabel(n.unique_name), title = safeLabel(n.title), type = safeLabel(n.type);
    let parentIndex = null;
    if (n.depth === 0) {
      if (summary.length !== 0 || n.object_id !== d.base_object_id || n.parent_id !== -1 || n.unique_id !== selectedId || n.title !== EXPECTED_TRACK)
        throw fail('TREE_SELECTION_MISMATCH');
    } else {
      parentIndex = indices.get(n.parent_id);
      if (parentIndex === undefined || summary[parentIndex].depth !== n.depth - 1) throw fail('TREE_PARENT_INVALID');
    }
    indices.set(n.object_id, summary.length);
    summary.push({depth:n.depth, parent_index:parentIndex, unique_name:name, title, type, parameter_count:n.parameter_total});
  }
  return {nodes:summary, truncated:d.truncated, truncation:{
    queued_nodes_unvisited:t.queued_nodes_unvisited, node_limit_children:t.node_limit_children,
    depth_limit_children:t.depth_limit_children, nodes_with_truncated_parameters:t.nodes_with_truncated_parameters}};
}

// Dependency injection is for fake MCP tests only. Each supplied route is fixed by the closed gate.
export async function observeSelectedSendTree(call) {
  if (typeof call !== 'function') throw fail('READ_ADAPTER_REQUIRED');
  const p1 = project(unpack(await call('project_read')));
  const s1 = selection(unpack(await call('mixer_channels_read')), p1);
  const observed = tree(unpack(await call('selected_tree_read')), s1.unique_id);
  const s2 = selection(unpack(await call('mixer_channels_read')), p1);
  const p2 = project(unpack(await call('project_read')));
  if (p1 !== p2 || s1.unique_id !== s2.unique_id || s1.runtime_id !== s2.runtime_id || s1.driver_epoch !== s2.driver_epoch)
    throw fail('CONTEXT_CHANGED');
  return {status:'observed', project_title:EXPECTED_TITLE, selected_track:EXPECTED_TRACK,
    tree:observed, parameters_read:false, project_identity_verified:false, selection_continuous_not_proven:true,
    notes:['Snapshots are non-atomic; raw host labels do not prove routing or capabilities.',
      'Parameters and send destinations were not read; truncated trees may omit elements.',
      'Observations do not authorize project changes or establish the identity of the pipe peer.']};
}
// Persistent create-new reservation prevents this CLI from accidentally repeating a read after a failure.
// The injected function is used by offline tests; failure to persist means unknown outcome, never retry.
export async function runSelectedTreeOnce(stage, invoke, prefix = 'selected-send-tree') {
  if (typeof stage !== 'string' || typeof invoke !== 'function' ||
      !['selected-send-tree', 'selected-send-parameters', 'selected-context-diagnostic', 'selected-send-after-selection', 'selected-send-post-manual', 'selected-send-post-manual-followup', 'selected-send-siblings'].includes(prefix)) throw fail('INVALID_ONCE_CONFIGURATION');
  const st = lstatSync(stage);
  if (!st.isDirectory() || st.isSymbolicLink()) throw fail('UNSAFE_STAGE');
  const marker = path.join(stage, `${prefix}.once`);
  const output = path.join(stage, `${prefix}-result.json`);
  const complete = path.join(stage, `${prefix}-complete.marker`);
  if (existsSync(complete)) throw fail('PREEXISTING_COMPLETION');
  const markFd = openSync(marker, 'wx', 0o600);
  try { writeFileSync(markFd, 'reserved; do not retry\n'); fsyncSync(markFd); }
  finally { closeSync(markFd); }
  const outFd = openSync(output, 'wx', 0o600);
  let result;
  try {
    try {
      result = await invoke();
      if (!isObject(result)) throw fail('RESULT_INVALID');
    } catch (error) {
      const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(error.code) ? error.code : 'UNEXPECTED_ERROR';
      result = {status:'stopped', reason:code, retry_automatically:false};
      const d=error?.project_check, states=['true','false','null','missing','invalid'];
      if (code === 'PROJECT_OR_TRANSPORT_MISMATCH' && isObject(d) &&
          ['before_send_read','after_send_read'].includes(d.phase) && typeof d.title_matches_expected === 'boolean' &&
          typeof d.epoch_valid === 'boolean' && states.includes(d.playing) && states.includes(d.recording)) {
        result.project_check={phase:d.phase,title_matches_expected:d.title_matches_expected,epoch_valid:d.epoch_valid,
          playing:d.playing,recording:d.recording};
      }
    }
    const text = JSON.stringify(result, null, 2) + '\n';
    if (Buffer.byteLength(text) > 128 * 1024) throw fail('RESULT_TOO_LARGE');
    try { writeFileSync(outFd, text); fsyncSync(outFd); }
    catch { throw fail('RESULT_PERSISTENCE_FAILED_OUTCOME_UNKNOWN'); }
  } finally { closeSync(outFd); }
  try { writeFileSync(complete, 'result closed\n', {flag:'wx', mode:0o600}); }
  catch { throw fail('RESULT_PERSISTENCE_FAILED_OUTCOME_UNKNOWN'); }
  return result;
}
async function liveRead() {
  const server = validateRelease(RELEASE_ROOT, MANIFEST_HASH);
  const connection = launchGate(server);
  try {
    const hello = await connection.request('initialize', {protocolVersion:'2025-03-26', capabilities:{}, clientInfo:{name:'montag-selected-send-check',version:'0.1'}});
    if (hello?.serverInfo?.name !== 'montag-readonly-gate-experimental') throw fail('UNEXPECTED_GATE');
    return await observeSelectedSendTree(name => connection.request('tools/call', {name, arguments:{}}));
  } finally { connection.close(); }
}
async function main() {
  if (process.platform !== 'win32' || process.argv.length !== 3 || process.argv[2] !== '--authorized-selected-tree-read')
    throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const stage = path.join(os.tmpdir(), 'montag-confirmation-stage-1e75f495d6884ee39781871e51f3b1c3');
  const result = await runSelectedTreeOnce(stage, liveRead);
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'observed') process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(error => {
    const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(error.code) ? error.code : 'UNEXPECTED_ERROR';
    console.error(JSON.stringify({status:'stopped', reason:code, retry_automatically:false}));
    process.exitCode = 1;
  });
}
