// OFFLINE diagnostic over caller-supplied DirectAccess-shaped data; it NEVER authorizes commands.
// Tag 4000 is an experimental candidate from a forum example, not a validated Cubase contract.
const fail = reason => ({ candidate: false, reason, verified: false, authorized: false });
const SELECTED_TAG = 4000;

// Caller supplies a compact mixer.get response and expected ID; neither is independently authenticated here.
// A selected-track mirror can be returned instead of a targeted read, so it must not pass this check.
export function inspectCompactSelectionCandidate(response, expectedUniqueId) {
  const data = response?.data;
  if (response?.status !== 'Ok' || !data || data.fresh !== true || data.parameter_tag !== SELECTED_TAG ||
      data.parameter_title !== 'Выбрано' || typeof expectedUniqueId !== 'string' || !expectedUniqueId ||
      data.target?.unique_id !== expectedUniqueId || ![0, 1].includes(data.process_value))
    return fail('unusable_compact_read');
  return { candidate: true, selected_value: data.process_value, reason: 'synthetic_compact_read_only',
    verified: false, authorized: false };
}

export function inspectSelectionCandidate(snapshot, expectedUniqueId) {
  if (!snapshot || snapshot.root !== 'mixer' || !Array.isArray(snapshot.nodes) ||
      !Number.isSafeInteger(snapshot.base_object_id) || typeof expectedUniqueId !== 'string' || !expectedUniqueId ||
      !snapshot.limits || snapshot.limits.include_parameters !== true || !snapshot.truncation ||
      !Number.isSafeInteger(snapshot.truncation.queued_nodes_unvisited) ||
      !Number.isSafeInteger(snapshot.truncation.node_limit_children) ||
      snapshot.truncation.queued_nodes_unvisited !== 0 || snapshot.truncation.node_limit_children !== 0)
    return fail('invalid_or_incomplete_snapshot');
  const rootNodes = snapshot.nodes.filter(n => n?.depth === 0 && n.object_id === snapshot.base_object_id);
  if (rootNodes.length !== 1 || snapshot.nodes.some(n => !n || !Number.isSafeInteger(n.depth) || n.depth < 0 ||
      (n.depth === 1 && n.parent_id !== snapshot.base_object_id))) return fail('invalid_structure');
  const channels = snapshot.nodes.filter(n => n.depth === 1 && n.parent_id === snapshot.base_object_id);
  if (channels.length === 0) return fail('no_channels');
  const ids = new Set(), objectIds = new Set(), selected = [];
  for (const channel of channels) {
    if (typeof channel.unique_id !== 'string' || !channel.unique_id || !Number.isSafeInteger(channel.object_id) ||
        ids.has(channel.unique_id) || objectIds.has(channel.object_id)) return fail('ambiguous_channel_identity');
    ids.add(channel.unique_id); objectIds.add(channel.object_id);
    if (!Array.isArray(channel.parameters) || channel.parameters_truncated !== false ||
        !Number.isSafeInteger(channel.parameter_total) || channel.parameter_total !== channel.parameters.length)
      return fail('channel_parameters_incomplete');
    const matches = channel.parameters.filter(p => p && p.tag === SELECTED_TAG);
    if (matches.length !== 1 || ![0, 1].includes(matches[0].process_value)) return fail('selection_value_unavailable');
    if (matches[0].process_value === 1) selected.push(channel.unique_id);
  }
  if (selected.length !== 1 || selected[0] !== expectedUniqueId) return fail('selection_not_single_expected_candidate');
  // This says nothing about tracks absent from the mixer, racing selection, tag semantics, or plugin contents.
  return { candidate: true, reason: 'synthetic_mixer_candidate_only_no_action_authorized',
    channel_count: channels.length, verified: false, authorized: false };
}
