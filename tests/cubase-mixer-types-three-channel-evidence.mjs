import assert from 'node:assert/strict';
import { inspectWithReader } from '../music-assistant/cubase-complete-adapter/diagnostics/inspect-mixer-selection-readonly.mjs';

// Synthetic regression inspired by the anonymous shape of one Windows observation.
// These fake IDs/objects are NOT copied from the user's Cubase or evidence of plugin identity.
const types = ['OutputChannel', 'MidiChannel', 'Synth'];
const ids = ['fake-output', 'fake-midi', 'fake-synth'];
const channels = types.map((_, bank_index) => ({ bank_index, unique_id: ids[bank_index], runtime_id: 10 + bank_index,
  handle: 'tgt_' + String(bank_index + 1).repeat(32), project_epoch: 'fake-epoch', driver_epoch: 3 }));
const status = () => ({ cubase_running: true, cubase_version: '15.0.6', broker_online: true, driver_online: true,
  connection_state: 'ready', broker_release_id: 'montag-experimental-a5f8cf0', release_mismatch: false,
  pipe_protocol_version: 2, driver_contract_version: 2,
  driver_build_id: 'b9f9d53adc68337f35104e7172daae98d333fe227556bfa1d00a75b7524a1384', driver_epoch: 3,
  midi_input_available: true, midi_output_available: true, loopmidi_process_running: true,
  loopmidi_autostart_attempted: false, cubase_restart_required: false });
const list = () => ({ scope: 'vst_mixer', bank_truncated: false, available_channel_count: 3,
  channels: structuredClone(channels), selected: { unique_id: ids[2], project_epoch: 'fake-epoch', driver_epoch: 3 } });
const snapshot = () => ({ root: 'mixer', base_object_id: 900, truncated: true,
  limits: { max_nodes: 32, max_depth: 1, max_parameters: 0, include_parameters: false },
  truncation: { queued_nodes_unvisited: 0, node_limit_children: 0, depth_limit_children: 10, nodes_with_truncated_parameters: 0 },
  nodes: [{ object_id: 900, parent_id: -1, depth: 0, parameters_omitted: true, parameters: [] },
    ...channels.map(c => ({ object_id: c.runtime_id, unique_id: c.unique_id, unique_name: types[c.bank_index],
      title: 'fictional-private-name', parent_id: 900, depth: 1, parameters_omitted: true, parameters: [] }))] });
const requests = [];
const reader = {
  async request(op, args) {
    requests.push([op, structuredClone(args)]);
    if (op === 'status') return { status: 'Ok', data: status() };
    if (op === 'track' && args.action === 'list') return { status: 'Ok', data: list() };
    if (op === 'direct' && args.action === 'get' && args.include_parameters === false) return { status: 'Ok', data: snapshot() };
    if (op === 'mixer' && args.action === 'get') {
      const c = channels.find(x => x.handle === args.target_handle); assert.ok(c);
      return { status: 'Ok', data: { fresh: true, parameter_tag: 4000, parameter_title: 'Выбрано',
        process_value: c.bank_index === 2 ? 1 : 0, target_handle: c.handle, object_id: c.runtime_id,
        target: { unique_id: c.unique_id, runtime_id: c.runtime_id, bank_index: c.bank_index, relocated: false } } };
    }
    throw new Error('unexpected operation in synthetic test');
  },
  close() { requests.push(['close']); }
};
const result = await inspectWithReader(reader, { includeTypes: true });
assert.deepEqual(result.observations, [
  { bank_index: 0, selected_flag: 0, primary_candidate: false, raw_unique_name: 'OutputChannel' },
  { bank_index: 1, selected_flag: 0, primary_candidate: false, raw_unique_name: 'MidiChannel' },
  { bank_index: 2, selected_flag: 1, primary_candidate: true, raw_unique_name: 'Synth' }
]);
assert.equal(result.status, 'observed'); assert.equal(result.authorized, false); assert.equal(result.verified, false);
assert.deepEqual(requests.map(x => x[0]), ['status', 'track', 'direct', 'mixer', 'mixer', 'mixer', 'track', 'direct', 'close']);
assert.ok(!JSON.stringify(result).includes('fake-synth'));
assert.ok(!JSON.stringify(result).includes('fictional-private-name'));
assert.ok(!JSON.stringify(result).includes('tgt_'));
console.log('PASS: synthetic three-channel session only; does not execute Windows, broker, MIDI driver, Cubase or Nexus.');
