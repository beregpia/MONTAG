// Experimental diagnostic only; not installed, never automatic. No GUI input or project writes.
// Uses an existing fixed release and broker preflight. Doctor may start the broker; broker/handshake
// may start loopMIDI, update journals or retry host reads. Named pipe is not authenticated.
// Two bounded snapshots are NOT atomic and cannot establish slot semantics, Nexus, empty events,
// global selection, or authorization. Never issue plugin.get/inspect_slot or persist raw snapshots.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateKnownWindowsRelease, invokeDoctor, runCombined } from './inspect-mixer-selection-combined.mjs';
import { connectExistingBroker, validateStatus, validateList } from './inspect-mixer-selection-readonly.mjs';

const fail = code => Object.assign(new Error(code), { code });
const QUERY = Object.freeze({ action: 'get', root: 'selected_track', max_nodes: 128, max_depth: 2,
  max_parameters: 0, include_parameters: false });
const safeString = value => typeof value === 'string' && value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);
const nat = x => Number.isSafeInteger(x) && x >= 0;

// Validate and summarize a bounded tree, retaining its ephemeral IDs only inside the process.
export function inspectTree(response, selectedId) {
  const d = response?.data, l = d?.limits, t = d?.truncation, nodes = d?.nodes;
  if (response?.status !== 'Ok' || d?.root !== 'selected_track' || !nat(d.base_object_id) ||
      l?.max_nodes !== 128 || l.max_depth !== 2 || l.max_parameters !== 0 || l.include_parameters !== false ||
      !Array.isArray(nodes) || nodes.length < 1 || nodes.length > 128 || typeof d.truncated !== 'boolean' ||
      !nat(t?.queued_nodes_unvisited) || !nat(t?.node_limit_children) || !nat(t?.depth_limit_children) ||
      t.nodes_with_truncated_parameters !== 0 || t.queued_nodes_unvisited !== 0 ||
      d.truncated !== (t.node_limit_children > 0 || t.depth_limit_children > 0)) throw fail('TREE_RESPONSE_INVALID');
  const objects = new Map();
  for (const n of nodes) {
    if (!n || !nat(n.object_id) || objects.has(n.object_id) || !safeString(n.unique_name) ||
        !safeString(n.unique_id) || !n.unique_id || !safeString(n.title) || !nat(n.depth) || n.depth > 2 ||
        n.parameters_omitted !== true || !Array.isArray(n.parameters) || n.parameters.length !== 0 || !nat(n.parameter_total))
      throw fail('TREE_NODE_INVALID');
    if (n.depth === 0) {
      if (objects.size || n.parent_id !== -1 || n.object_id !== d.base_object_id || n.unique_id !== selectedId)
        throw fail('TREE_SELECTION_MISMATCH');
    } else {
      const parent = objects.get(n.parent_id);
      if (!parent || parent.depth !== n.depth - 1) throw fail('TREE_PARENT_INVALID');
    }
    objects.set(n.object_id, n);
  }
  const root = nodes[0];
  const slots = nodes.filter(n => n.depth === 1 && n.parent_id === root.object_id && n.unique_name === 'Slot');
  if (slots.length > 1) throw fail('MULTIPLE_SLOT_CANDIDATES');
  const children = slots.length ? nodes.filter(n => n.depth === 2 && n.parent_id === slots[0].object_id) : [];
  if (children.length > 8) throw fail('TOO_MANY_SLOT_CHILDREN');
  // The entire observed tree, including the root identity and parent links, is compared twice locally.
  const fingerprint = JSON.stringify({ nodes: nodes.map(n => [n.object_id, n.parent_id, n.depth, n.unique_name,
    n.unique_id, n.title, n.parameter_total]), truncated: d.truncated, truncation: t });
  return { fingerprint, summary: { root_unique_name: root.unique_name, slot_candidates: slots.length,
    candidate_children: children.map(n => ({ unique_name: n.unique_name, title: n.title })),
    node_limit_children: t.node_limit_children, depth_limit_children: t.depth_limit_children,
    truncated: d.truncated } };
}

function listFingerprint(d) {
  return JSON.stringify({ epoch: d.selected.project_epoch, driver: d.selected.driver_epoch,
    selected: d.selected.unique_id, channels: d.channels.map(c => [c.bank_index, c.unique_id, c.runtime_id]) });
}

export async function inspectSelectedSlot(reader) {
  try {
    const epoch = validateStatus(await reader.request('status', {}));
    const before = validateList(await reader.request('track', { action: 'list' }));
    if (before.selected.driver_epoch !== epoch) throw fail('DRIVER_EPOCH_CHANGED');
    const first = inspectTree(await reader.request('direct', QUERY), before.selected.unique_id);
    const second = inspectTree(await reader.request('direct', QUERY), before.selected.unique_id);
    if (first.fingerprint !== second.fingerprint) throw fail('TREE_CHANGED');
    const after = validateList(await reader.request('track', { action: 'list' }));
    if (listFingerprint(before) !== listFingerprint(after)) throw fail('CONTEXT_CHANGED');
    if (validateStatus(await reader.request('status', {})) !== epoch) throw fail('DRIVER_EPOCH_CHANGED');
    return { status: 'observed', observation: first.summary, verified: false, authorized: false,
      notes: ['Slot is only a raw host label, not proof of an instrument slot or Nexus.',
        'Children may be absent or omitted; snapshots are non-atomic and do not prove track emptiness or single selection.'] };
  } finally { reader.close(); }
}

async function main() {
  const result = await runCombined({ validate: validateKnownWindowsRelease, doctor: invokeDoctor,
    connect: connectExistingBroker, inspect: inspectSelectedSlot });
  console.log(JSON.stringify(result, null, 2));
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main().catch(e => {
    const allowed = typeof e.code === 'string' && /^[A-Z0-9_]{1,96}$/.test(e.code) ? e.code : 'UNEXPECTED_ERROR';
    console.error(JSON.stringify({ status: 'stopped', reason: allowed, verified: false, authorized: false }));
    process.exitCode = 1;
  });
}
