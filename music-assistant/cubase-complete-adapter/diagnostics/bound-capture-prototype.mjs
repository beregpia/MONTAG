// OFFLINE ONLY. Compares supplied synthetic observations; does not read Windows or Cubase and never authorizes input.
// Equal observations before and after a capture cannot prove the window/focus did not change in between.
import { inspectMidiHeaderCandidate } from './focus-evidence-prototype.mjs';

const fail = reason => ({ consistent_candidate: false, reason, verified: false, authorized: false });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const validId = value => typeof value === 'string' && value.length > 0 && value !== '0';
const validRect = rect => rect && ['x', 'y', 'width', 'height'].every(key => finite(rect[key])) &&
  rect.width > 0 && rect.height > 0;
const equalRect = (a, b) => validRect(a) && validRect(b) &&
  ['x', 'y', 'width', 'height'].every(key => a[key] === b[key]);

function validObservation(value) {
  return value && Number.isSafeInteger(value.processId) && value.processId > 0 &&
    validId(value.processStart) && validId(value.projectEpoch) && validId(value.windowHandle) &&
    value.foregroundHandle === value.windowHandle && value.windowTitle === 'Добавить трек' &&
    value.visible === true && value.dpiContext === 'per-monitor-v2' && Number.isSafeInteger(value.dpi) && value.dpi > 0 &&
    validId(value.focusHandle) && value.focusClass === 'Edit' && value.focusIsChild === true &&
    validRect(value.windowRect) && validRect(value.focusRect) &&
    value.focusRect.x >= 0 && value.focusRect.y >= 0 &&
    value.focusRect.x + value.focusRect.width <= value.windowRect.width &&
    value.focusRect.y + value.focusRect.height <= value.windowRect.height && finite(value.atMs);
}

/**
 * Screen and focus observations are caller-supplied and could be wrong or forged. Bounds use a single caller-declared
 * per-monitor-v2 coordinate space; merely naming this context does not prove it was actually active. Project epochs
 * may not be stable identities. Even the success result is NOT proof of dialog type, focus identity, or safety.
 */
export function compareBoundCapture(input) {
  if (!input || typeof input !== 'object') return fail('invalid_or_untrusted_observation');
  const { before, capture, after } = input;
  if (!validObservation(before) || !validObservation(after)) return fail('invalid_or_untrusted_observation');
  const keys = ['processId', 'processStart', 'projectEpoch', 'windowHandle', 'foregroundHandle', 'windowTitle',
    'visible', 'dpiContext', 'dpi', 'focusHandle', 'focusClass', 'focusIsChild'];
  if (keys.some(key => before[key] !== after[key]) || !equalRect(before.windowRect, after.windowRect) ||
      !equalRect(before.focusRect, after.focusRect)) return fail('context_changed');
  if (!capture || capture.processId !== before.processId || capture.windowHandle !== before.windowHandle ||
      capture.width !== before.windowRect.width || capture.height !== before.windowRect.height ||
      !finite(capture.atMs) || capture.atMs < before.atMs || capture.atMs > after.atMs ||
      after.atMs - before.atMs > 2000) return fail('capture_unbound_or_stale');
  const header = inspectMidiHeaderCandidate({ width: capture.width, height: capture.height, words: capture.ocrWords });
  if (!header.candidate) return fail('header_unreadable_or_ambiguous');
  return { consistent_candidate: true, reason: 'synthetic_comparison_only_no_action_authorized',
    verified: false, authorized: false };
}
