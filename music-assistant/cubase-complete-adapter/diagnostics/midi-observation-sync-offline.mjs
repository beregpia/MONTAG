// Offline coordination prototype. No network, MIDI, broker, Cubase or filesystem access.
// Caller-supplied monitor/query are NOT trusted as evidence of actual delivery or sender identity.
const counterNames = ['candidate_complete_sysex','hello_like_header','incomplete_sysex','other_complete_sysex','other','invalid'];
function safeCounts(value) {
  if (!value || typeof value !== 'object') return null;
  const result = {};
  for (const name of counterNames) {
    if (!Number.isSafeInteger(value[name]) || value[name] < 0) return null;
    result[name] = value[name];
  }
  return result;
}
function ready(snapshot, maxElapsed) {
  return snapshot?.status === 'ready' && Number.isFinite(snapshot.elapsed_ms) && snapshot.elapsed_ms >= 0 && snapshot.elapsed_ms < maxElapsed && safeCounts(snapshot.counts) !== null;
}

// Single use, including refusals and failures. invokeOnce must itself be bounded and one-shot.
// It may have sent a request even if it throws; NEVER infer that failure authorizes retry.
export function makeOfflineCoordinator(monitor, invokeOnce, settle) {
  if (!monitor || typeof monitor.snapshot !== 'function' || typeof monitor.stop !== 'function' || typeof invokeOnce !== 'function' || typeof settle !== 'function') throw Error('INVALID_COORDINATOR');
  let used = false;
  return async function runOnce() {
    if (used) throw Error('COORDINATOR_ALREADY_USED');
    used = true;
    let report, cleanup = 'not_confirmed';
    try {
      const before = monitor.snapshot();
      // Require at least 60 s of the nominal two-minute observation window to remain.
      if (!ready(before, 60000)) {
        report = {status:'not_started', reason:'OBSERVER_NOT_READY_OR_TOO_LATE', query_attempted:false};
      } else {
        const initial = safeCounts(before.counts);
        let diagnostic;
        try { diagnostic = await invokeOnce(); await settle(); }
        catch { diagnostic = null; }
        const after = monitor.snapshot();
        const final = safeCounts(after?.counts);
        const valid = ready(after, 120000) && final && counterNames.every(name => final[name] >= initial[name]);
        const delta = valid ? Object.fromEntries(counterNames.map(name => [name, final[name] - initial[name]])) : null;
        report = {status: diagnostic === null ? 'query_outcome_unknown' : diagnostic?.status === 'observed' ? 'observed' : 'query_reported_failure', query_attempted:true,
          observer_ready_at_boundaries:!!valid, counter_delta:delta, diagnostic,
          sender_identified:false, cubase_receipt_verified:false, retry_automatically:false};
      }
    } catch {
      report = {status:'stopped', reason:'COORDINATOR_ERROR', query_attempted:'unknown', retry_automatically:false};
    } finally {
      try { const stopped = await monitor.stop('after_check'); cleanup = stopped?.status === 'stopped' && stopped?.stop_reason !== 'close_failed' ? 'reported_closed' : 'not_confirmed'; } catch {}
    }
    return { ...report, monitor_cleanup:cleanup };
  };
}
