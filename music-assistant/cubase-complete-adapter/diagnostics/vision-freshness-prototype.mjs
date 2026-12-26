// OFFLINE ONLY: evaluates caller-supplied, fictional data. Never connects to LM Studio or Cubase.
// A match cannot prove identity, provenance, freshness between samples, field semantics, or safety.
const fail = reason => ({ candidate: false, reason, verified: false, authorized: false });
const MAX_AGE_MS = 2000; // Illustrative only, not a validated safety limit.
const keys = ['processId', 'processStart', 'projectEpoch', 'windowHandle', 'foregroundHandle',
  'focusHandle', 'focusClass', 'windowRect', 'focusRect', 'dpi'];
const token = value => typeof value === 'string' && value.length > 0 && value !== '0';
const id = value => Number.isSafeInteger(value) && value > 0;
function validObservation(o) {
  return o && id(o.processId) && token(o.processStart) && token(o.projectEpoch) &&
    token(o.windowHandle) && o.foregroundHandle === o.windowHandle && token(o.focusHandle) &&
    o.focusClass === 'Edit' && token(o.windowRect) && token(o.focusRect) && id(o.dpi) &&
    Number.isSafeInteger(o.atMs) && o.atMs >= 0;
}
const sameContext = (a, b) => keys.every(k => a[k] === b[k]);

export function evaluateVisionFreshness(input) {
  if (!input || typeof input !== 'object') return fail('invalid_input');
  const { before, afterCapture, beforeDecision, capture, response } = input;
  if (![before, afterCapture, beforeDecision].every(validObservation)) return fail('invalid_observation');
  if (!sameContext(before, afterCapture) || !sameContext(afterCapture, beforeDecision)) return fail('context_changed');
  if (!capture || !Number.isSafeInteger(capture.atMs) || capture.atMs < before.atMs ||
      capture.atMs > afterCapture.atMs || afterCapture.atMs > beforeDecision.atMs ||
      !/^[0-9a-f]{64}$/.test(capture.sha256 ?? '')) return fail('invalid_capture');
  if (!response || response.captureSha256 !== capture.sha256 || !Number.isSafeInteger(response.atMs) ||
      response.atMs < afterCapture.atMs || response.atMs > beforeDecision.atMs) return fail('invalid_or_unbound_response');
  if (beforeDecision.atMs - capture.atMs > MAX_AGE_MS) return fail('too_old');
  // This is only a fabricated structured candidate; the existing LM Studio probe returns free text.
  if (response.trackType !== 'midi') return fail('not_midi_candidate');
  return { candidate: true, reason: 'synthetic_candidate_only_no_action_authorized', verified: false, authorized: false };
}
