import assert from 'node:assert/strict';
import { inspectSelectionCandidate as inspect, inspectCompactSelectionCandidate as compact } from '../music-assistant/cubase-complete-adapter/diagnostics/mixer-selection-prototype.mjs';

// Synthetic DirectAccess-shaped data only. Tag meaning and completeness are NOT validated on Cubase.
const channel = (id, uid, selected) => ({ object_id: id, unique_id: uid, depth: 1, parent_id: 10,
  parameters: [{ tag: 4000, process_value: selected }], parameter_total: 1, parameters_truncated: false });
const fixture = { root: 'mixer', base_object_id: 10,
  nodes: [{ object_id: 10, depth: 0, parent_id: -1 }, channel(11, 'template', 1), channel(12, 'other', 0)],
  limits: { include_parameters: true }, truncation: { queued_nodes_unvisited: 0, node_limit_children: 0 } };
function check(item, id = 'template') { const r = inspect(item, id); assert.equal(r.verified, false); assert.equal(r.authorized, false); return r; }
assert.equal(check(fixture).candidate, true);
// A Windows selected_track response had tag 4000 titled "Выбрано" and an unrelated repeated tag 50004.
// This synthetic mixer fixture merely checks how the offline prototype handles that shape.
const repeatedUnrelated = structuredClone(fixture);
repeatedUnrelated.nodes[1].parameters = [{ tag: 4000, title: 'Выбрано', process_value: 1 },
  { tag: 50004, process_value: 0 }, { tag: 50004, process_value: 0 }];
repeatedUnrelated.nodes[1].parameter_total = 3;
assert.equal(check(repeatedUnrelated).candidate, true);
const scenario = (edit, reason) => { const f = structuredClone(fixture); edit(f); assert.equal(check(f).reason, reason); };
scenario(x => { x.nodes[2].parameters[0].process_value = 1; }, 'selection_not_single_expected_candidate');
scenario(x => { x.nodes[1].parameters[0].process_value = 0; }, 'selection_not_single_expected_candidate');
scenario(x => { x.nodes[2].parameters = []; x.nodes[2].parameter_total = 0; }, 'selection_value_unavailable');
scenario(x => { x.nodes[2].parameters[0].process_value = 0.5; }, 'selection_value_unavailable');
scenario(x => { x.nodes[2].parameters_truncated = true; }, 'channel_parameters_incomplete');
scenario(x => { x.nodes[2].parameters.push({ tag: 4000, process_value: 0 }); x.nodes[2].parameter_total++; }, 'selection_value_unavailable');
scenario(x => { x.nodes[2].object_id = 11; }, 'ambiguous_channel_identity');
scenario(x => { x.nodes[2].unique_id = 'template'; }, 'ambiguous_channel_identity');
scenario(x => { x.truncation.node_limit_children = 1; }, 'invalid_or_incomplete_snapshot');
scenario(x => { x.nodes[2].parent_id = 999; }, 'invalid_structure');
assert.equal(check(fixture, 'other').reason, 'selection_not_single_expected_candidate');
assert.equal(inspect(null, 'template').authorized, false);

// The broker may return a selected-track mirror instead of a targeted parameter read.
// Fake compact responses: no live mixer.get of tag 4000 has been made on Windows.
const compactResponse = { status: 'Ok', data: { fresh: true, parameter_tag: 4000,
  parameter_title: 'Выбрано', process_value: 1, target: { unique_id: 'template' } } };
function checkCompact(input, expected = 'template') { const r = compact(input, expected); assert.equal(r.verified, false); assert.equal(r.authorized, false); return r; }
assert.equal(checkCompact(compactResponse).selected_value, 1);
assert.equal(checkCompact({ ...compactResponse, data: { ...compactResponse.data, process_value: 0 } }).selected_value, 0);
assert.equal(checkCompact({ status: 'Ok', data: { fresh: false, state: {} } }).reason, 'unusable_compact_read');
assert.equal(checkCompact({ ...compactResponse, data: { ...compactResponse.data, parameter_tag: 1024 } }).reason, 'unusable_compact_read');
assert.equal(checkCompact({ ...compactResponse, data: { ...compactResponse.data, parameter_title: 'Other' } }).reason, 'unusable_compact_read');
assert.equal(checkCompact(compactResponse, 'other').reason, 'unusable_compact_read');
assert.equal(checkCompact({ ...compactResponse, data: { ...compactResponse.data, process_value: 0.5 } }).reason, 'unusable_compact_read');
assert.equal(checkCompact({ status: 'Error' }).reason, 'unusable_compact_read');
console.log('PASS: synthetic data only; no Cubase, driver, MCP, Win32, or action verification.');
