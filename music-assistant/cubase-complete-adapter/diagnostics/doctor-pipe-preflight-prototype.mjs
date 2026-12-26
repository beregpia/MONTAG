// Offline candidate only: consumes caller-supplied hypothetical doctor output and monotonic timestamps.
// Does not run doctor, start processes, read files, connect to a pipe, or authorize Cubase changes.
// Based on source a5f8cf0; exact doctor output on the user's machine has NOT been validated here.
const EXPECTED_RELEASE = 'montag-experimental-a5f8cf0';
const EXPECTED_DRIVER_BUILD = 'b9f9d53adc68337f35104e7172daae98d333fe227556bfa1d00a75b7524a1384';
const MAX_DOCTOR_AGE_MS = 10000;
const MAX_AFTER_FINISH_MS = 1000;
const stopped = reason => ({ candidate: false, reason, verified: false, authorized: false });

export function inspectDoctorCandidate({ doctor, exitCode, startedMs, finishedMs, nowMs } = {}) {
  if (![startedMs, finishedMs, nowMs].every(Number.isFinite) ||
      startedMs < 0 || finishedMs < startedMs || nowMs < finishedMs ||
      nowMs - startedMs > MAX_DOCTOR_AGE_MS || nowMs - finishedMs > MAX_AFTER_FINISH_MS)
    return stopped('diagnostic_timing_unusable');
  if (exitCode !== 0 || !doctor || doctor.broker_error != null || doctor.cubase_running !== true)
    return stopped('doctor_not_ready');
  const reply = doctor.broker_status;
  const diagnostics = reply?.data;
  const statusReply = diagnostics?.status;
  const status = statusReply?.data;
  if (reply?.status !== 'Ok' || statusReply?.status !== 'Ok' || !status ||
      doctor.requesting_client_release_id !== EXPECTED_RELEASE ||
      doctor.active_broker_release_id !== EXPECTED_RELEASE ||
      diagnostics.client_release_id !== EXPECTED_RELEASE ||
      diagnostics.broker_release_id !== EXPECTED_RELEASE || diagnostics.release_mismatch !== false ||
      status.client_release_id !== EXPECTED_RELEASE || status.broker_release_id !== EXPECTED_RELEASE ||
      status.release_mismatch !== false || diagnostics.pipe_name !== 'CubaseCompleteMcp.v2' ||
      diagnostics.pipe_protocol_version !== 2 || status.pipe_protocol_version !== 2 ||
      status.driver_contract_version !== 2 || status.driver_build_id !== EXPECTED_DRIVER_BUILD)
    return stopped('unexpected_broker_or_driver');
  if (status.cubase_running !== true || status.broker_online !== true || status.driver_online !== true ||
      status.connection_state !== 'ready' || status.midi_input_available !== true ||
      status.midi_output_available !== true || status.loopmidi_process_running !== true ||
      status.loopmidi_autostart_attempted !== false || status.cubase_restart_required !== false)
    return stopped('host_not_ready');
  // Timestamps only limit how old the supplied output can be; they do not authenticate it or lock the broker.
  // This is not permission to run doctor, launch loopMIDI, connect to the host, or change anything in Cubase.
  return { candidate: true, reason: 'synthetic_recent_doctor_candidate_only', verified: false, authorized: false };
}
