import assert from 'node:assert/strict';
import { inspectSelectionCandidate as inspect } from '../music-assistant/cubase-complete-adapter/diagnostics/mixer-selection-prototype.mjs';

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
console.log('PASS: synthetic data only; no Cubase, driver, MCP, Win32, or action verification.');
