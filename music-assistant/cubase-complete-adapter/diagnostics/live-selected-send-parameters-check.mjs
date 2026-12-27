// Read-only observation of the first Send slot on SYNTHETIC_DRUM_01 in MCP-DRUM-TEST.
// The gate request reads a bounded tree with parameters; only the first Send slot is emitted.
// No write, routing, project mutation, plug-in assignment or selection action is performed.
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {launchGate, validateRelease} from './live-readonly-project-check.mjs';
import {unpack, project, selection, runSelectedTreeOnce} from './live-selected-send-tree-check.mjs';

const RELEASE_ROOT = String.raw`F:\CubaseMCP-build-test\montag-pulse-290f2c9-3c7c126c`;
const MANIFEST_HASH = '7cae1d8dce17ecacdb44ca6cf0b1a3f4468ab1f62893096e883c5eb6b36db94c';
const FX_TITLE = 'MONTAG_TEST_VRoom';
const TRACK_TITLE = 'SYNTHETIC_DRUM_01';
const fail = code => Object.assign(new Error(code), {code});
const obj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const nat = x => Number.isSafeInteger(x) && x >= 0;
const text = x => typeof x === 'string' && x.length > 0 && x.length <= 256 && !/[\x00-\x1f\x7f]/.test(x);
function label(x) {
  if (x === null || x === undefined) return null;
  if (typeof x !== 'string' || x.length > 256 || /[\x00-\x1f\x7f]/.test(x)) throw fail('PARAMETER_LABEL_INVALID');
  return x;
}
function numberOrNull(x) {
  if (x === null || x === undefined) return null;
  if (typeof x !== 'number' || !Number.isFinite(x)) throw fail('PARAMETER_VALUE_INVALID');
  return x;
}
function flagOrNull(x) {
  if (x === null || x === undefined) return null;
  if (typeof x !== 'boolean') throw fail('PARAMETER_VALUE_INVALID');
  return x;
}
function typeOrNull(x) {
  if (x === null || x === undefined) return null;
  if (typeof x === 'string') return label(x);
  if (typeof x === 'number' && Number.isFinite(x)) return x;
  throw fail('PARAMETER_VALUE_INVALID');
}
export function fxIdentity(d, epoch, driverEpoch, selectedId) {
  if (d.truncated !== false || d.bank_truncated !== false) throw fail('MIXER_CHANNELS_INCOMPLETE');
  const matches = d.channels.filter(c => c?.title === FX_TITLE);
  if (matches.length !== 1) throw fail('FX_CHANNEL_MISSING_OR_AMBIGUOUS');
  const fx = matches[0];
  if (!text(fx.unique_id) || !nat(fx.runtime_id) || fx.unique_id === selectedId ||
      fx.project_epoch !== epoch || fx.driver_epoch !== driverEpoch) throw fail('FX_CHANNEL_IDENTITY_INVALID');
  return {unique_id:fx.unique_id, runtime_id:fx.runtime_id};
}
function sendSlot(d, selectedId) {
  const l=d?.limits, t=d?.truncation, nodes=d?.nodes;
  if (d?.root !== 'selected_track' || !nat(d.base_object_id) || !Array.isArray(nodes) ||
      nodes.length < 1 || nodes.length > 64 || typeof d.truncated !== 'boolean' ||
      l?.max_nodes !== 64 || l.max_depth !== 2 || l.max_parameters !== 8 || l.include_parameters !== true ||
      !nat(t?.queued_nodes_unvisited) || !nat(t.node_limit_children) || !nat(t.depth_limit_children) ||
      !nat(t.nodes_with_truncated_parameters) ||
      d.truncated !== (t.queued_nodes_unvisited > 0 || t.node_limit_children > 0 || t.depth_limit_children > 0 || t.nodes_with_truncated_parameters > 0))
    throw fail('TREE_RESPONSE_INVALID');
  // Depth and parameter caps can truncate unrelated subtrees. Missing nodes can hide duplicate Send slots.
  if (t.queued_nodes_unvisited !== 0 || t.node_limit_children !== 0) throw fail('TREE_NODES_INCOMPLETE');
  const byId = new Map();
  for (const n of nodes) {
    if (!obj(n) || !nat(n.object_id) || byId.has(n.object_id) || !nat(n.depth) || n.depth > 2 || !nat(n.parameter_total))
      throw fail('TREE_NODE_INVALID');
    if (n.depth === 0) {
      if (byId.size !== 0 || n.parent_id !== -1 || n.object_id !== d.base_object_id ||
          n.unique_id !== selectedId || n.title !== TRACK_TITLE) throw fail('TREE_SELECTION_MISMATCH');
    } else {
      const parent=byId.get(n.parent_id);
      if (!parent || parent.depth !== n.depth - 1) throw fail('TREE_PARENT_INVALID');
    }
    byId.set(n.object_id,n);
  }
  const containers=nodes.filter(n => n.parent_id === d.base_object_id && n.depth === 1 && n.unique_name === 'Sends');
  if (containers.length !== 1) throw fail('SEND_CONTAINER_MISSING_OR_AMBIGUOUS');
  const slots=nodes.filter(n => n.parent_id === containers[0].object_id && n.depth === 2 && n.unique_name === 'Slot');
  if (slots.length !== 1 || slots[0].title !== '1') throw fail('FIRST_SEND_SLOT_MISSING_OR_AMBIGUOUS');
  const slot=slots[0];
  if (!Array.isArray(slot.parameters) || slot.parameters_truncated !== false || slot.parameter_total !== 5 ||
      slot.parameter_total !== slot.parameters.length) throw fail('SEND_PARAMETERS_INCOMPLETE');
  const tags = new Set();
  const parameters=slot.parameters.map(p => {
    if (!obj(p) || !Number.isSafeInteger(p.tag) || tags.has(p.tag)) throw fail('PARAMETER_TAG_INVALID');
    tags.add(p.tag);
    return {tag:p.tag, title:label(p.title), process_value:numberOrNull(p.process_value),
      display_value:label(p.display_value), units:label(p.units), plain_value:numberOrNull(p.plain_value),
      value_type:typeOrNull(p.value_type), edit_locked:flagOrNull(p.edit_locked)};
  });
  return {unique_name:'Slot', title:label(slot.title), parameter_count:slot.parameter_total, parameters,
    tree_truncated:d.truncated, truncation:{depth_limit_children:t.depth_limit_children,
      nodes_with_truncated_parameters:t.nodes_with_truncated_parameters}};
}

export function checkedProject(d, phase) {
  try { return project(d); }
  catch (error) {
    if (error?.code !== 'PROJECT_OR_TRANSPORT_MISMATCH') throw error;
    const state = x => x === true ? 'true' : x === false ? 'false' : x === null ? 'null' : x === undefined ? 'missing' : 'invalid';
    error.project_check = {phase, title_matches_expected:d?.project_title === 'Cubase Pro Проект - MCP-DRUM-TEST',
      epoch_valid:text(d?.project_epoch), playing:state(d?.driver?.state?.playing), recording:state(d?.driver?.state?.recording)};
    throw error;
  }
}
export async function observeSelectedSendParameters(call) {
  if (typeof call !== 'function') throw fail('READ_ADAPTER_REQUIRED');
  const p1=checkedProject(unpack(await call('project_read')),'before_send_read');
  const m1=unpack(await call('mixer_channels_read'));
  const s1=selection(m1,p1), f1=fxIdentity(m1,p1,s1.driver_epoch,s1.unique_id);
  const slot=sendSlot(unpack(await call('selected_send_parameters_read')),s1.unique_id);
  const m2=unpack(await call('mixer_channels_read'));
  const s2=selection(m2,p1), f2=fxIdentity(m2,p1,s2.driver_epoch,s2.unique_id);
  const p2=checkedProject(unpack(await call('project_read')),'after_send_read');
  if (p1 !== p2 || s1.unique_id !== s2.unique_id || s1.runtime_id !== s2.runtime_id || s1.driver_epoch !== s2.driver_epoch ||
      f1.unique_id !== f2.unique_id || f1.runtime_id !== f2.runtime_id) throw fail('CONTEXT_CHANGED');
  return {status:'observed', project_title:'Cubase Pro Проект - MCP-DRUM-TEST', selected_track:TRACK_TITLE,
    fx_channel_title:FX_TITLE, first_send:slot, project_identity_verified:false, selection_continuous_not_proven:true,
    notes:['Read-only snapshots are non-atomic; a channel title is not proof of type, plug-in or routing.',
      'The unique name Slot and title 1 are host labels, not independent proof of first-slot semantics.',
      'Parameter tags and values are ephemeral observations; no routing semantics or write safety are established.',
      'A bounded parameter tree may omit objects; the pipe peer is not authenticated.']};
}
export async function liveRead() {
  const server=validateRelease(RELEASE_ROOT,MANIFEST_HASH), connection=launchGate(server);
  try {
    const hello=await connection.request('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'montag-send-parameters',version:'0.1'}});
    if (hello?.serverInfo?.name !== 'montag-readonly-gate-experimental') throw fail('UNEXPECTED_GATE');
    return await observeSelectedSendParameters(name=>connection.request('tools/call',{name,arguments:{}}));
  } finally {connection.close();}
}
async function main() {
  if (process.platform !== 'win32' || process.argv.length !== 3 || process.argv[2] !== '--authorized-send-parameters-read')
    throw fail('WINDOWS_EXPLICIT_READONLY_REQUIRED');
  const stage=path.join(os.tmpdir(),'montag-confirmation-stage-1e75f495d6884ee39781871e51f3b1c3');
  const result=await runSelectedTreeOnce(stage,liveRead,'selected-send-parameters');
  console.log(JSON.stringify(result,null,2));
  if (result.status !== 'observed') process.exitCode=1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(error=>{
    const code=typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(error.code) ? error.code : 'UNEXPECTED_ERROR';
    console.error(JSON.stringify({status:'stopped',reason:code,retry_automatically:false}));process.exitCode=1;
  });
}
