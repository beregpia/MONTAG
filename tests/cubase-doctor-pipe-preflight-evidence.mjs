import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectDoctorCandidate } from '../music-assistant/cubase-complete-adapter/diagnostics/doctor-pipe-preflight-prototype.mjs';

// Fictional doctor response shaped from the a5f8cf0 CLI and broker sources; not a real Windows response.
const release = 'montag-experimental-a5f8cf0';
const build = 'b9f9d53adc68337f35104e7172daae98d333fe227556bfa1d00a75b7524a1384';
function input() {
  const status = { cubase_running: true, broker_online: true, driver_online: true, connection_state: 'ready',
    midi_input_available: true, midi_output_available: true, loopmidi_process_running: true,
    loopmidi_autostart_attempted: false, cubase_restart_required: false, client_release_id: release,
    broker_release_id: release, release_mismatch: false, pipe_protocol_version: 2, driver_contract_version: 2,
    driver_build_id: build };
  return { exitCode: 0, startedMs: 100, finishedMs: 1000, nowMs: 1500, doctor: {
    cubase_running: true, broker_error: null, requesting_client_release_id: release, active_broker_release_id: release,
    broker_status: { status: 'Ok', data: { client_release_id: release, broker_release_id: release,
      release_mismatch: false, pipe_name: 'CubaseCompleteMcp.v2', pipe_protocol_version: 2,
      status: { status: 'Ok', data: status } } }
  } };
}
const test = (change, reason) => { const x = input(); change(x); const actual = inspectDoctorCandidate(x);
  assert.equal(actual.candidate, false); assert.equal(actual.reason, reason);
  assert.equal(actual.verified, false); assert.equal(actual.authorized, false); };
const yes = inspectDoctorCandidate(input());
assert.deepEqual(yes, { candidate: true, reason: 'synthetic_recent_doctor_candidate_only', verified: false, authorized: false });
const d = x => x.doctor.broker_status.data;
const s = x => d(x).status.data;
test(x => { x.exitCode = 1; }, 'doctor_not_ready');
test(x => { x.doctor.broker_error = 'offline'; }, 'doctor_not_ready');
test(x => { x.doctor.broker_status.status = 'Error'; }, 'unexpected_broker_or_driver');
test(x => { d(x).status.status = 'Offline'; }, 'unexpected_broker_or_driver');
test(x => { d(x).broker_release_id = 'different'; }, 'unexpected_broker_or_driver');
test(x => { s(x).release_mismatch = true; }, 'unexpected_broker_or_driver');
test(x => { d(x).pipe_name = 'other'; }, 'unexpected_broker_or_driver');
test(x => { s(x).driver_contract_version = 1; }, 'unexpected_broker_or_driver');
test(x => { s(x).driver_build_id = 'different'; }, 'unexpected_broker_or_driver');
test(x => { s(x).driver_online = false; }, 'host_not_ready');
test(x => { s(x).connection_state = 'driver_handshake_timeout'; }, 'host_not_ready');
test(x => { s(x).midi_output_available = false; }, 'host_not_ready');
test(x => { s(x).loopmidi_process_running = false; }, 'host_not_ready');
test(x => { s(x).loopmidi_autostart_attempted = true; }, 'host_not_ready');
test(x => { x.nowMs = 10200; }, 'diagnostic_timing_unusable');
test(x => { x.nowMs = 2001; }, 'diagnostic_timing_unusable');
test(x => { x.finishedMs = 99; }, 'diagnostic_timing_unusable');
test(x => { x.nowMs = NaN; }, 'diagnostic_timing_unusable');
assert.equal(inspectDoctorCandidate().candidate, false);

// Static source checks only: do not instantiate or execute .NET, CLI, broker, or Cubase.
const cli = readFileSync('music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Cli/Program.cs', 'utf8');
const reads = readFileSync('music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Broker/CubaseController.Reads.cs', 'utf8');
const client = readFileSync('music-assistant/cubase-complete-adapter/source/src/CubaseCompleteMcp.Core/BrokerClient.cs', 'utf8');
assert.match(cli, /BrokerRequest\(Guid\.NewGuid\(\)\.ToString\("N"\), "diagnostics"\)/);
assert.match(cli, /broker_status = brokerStatus/);
assert.match(reads, /\["status"\] = JsonSerializer\.SerializeToNode\(status, PipeProtocol\.JsonOptions\)/);
assert.match(reads, /\["pipe_name"\] = CubaseConstants\.PipeName/);
assert.match(client, /StartBroker\(\)/);
console.log('PASS: synthetic doctor output and static source checks only; no CLI, pipe, Windows, Cubase, or Nexus.');
