// Offline experiment only: compares caller-supplied OCR and focus geometry.
// It does not inspect Windows or Cubase, change focus, send input, or verify identity.
// A candidate is NOT authorization to interact with a UI or proof of track type.

const LABELS = { name: 'название', count: 'кол-во' };
const failure = reason => ({ candidate: null, reason, verified: false });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const rectValid = (rect, width, height) => rect &&
  ['x', 'y', 'width', 'height'].every(key => finite(rect[key])) &&
  rect.x >= 0 && rect.y >= 0 && rect.width > 0 && rect.height > 0 &&
  rect.x + rect.width <= width && rect.y + rect.height <= height;

/**
 * Evaluate ONE already-focused native element using OCR label locations.
 * All data is supplied by the caller; no source is trusted or independently verified.
 * Different DPI coordinate spaces are handled by normalization to each image's size.
 */
export function classifyFocusEvidence(input) {
  if (!input || input.windowTitle !== 'Добавить трек' || input.processVerified !== true ||
      input.foreground !== true || input.focusIsChild !== true || input.focusClass !== 'Edit') {
    return failure('window_or_focus_untrusted');
  }
  const { dialog, focusRect, ocr } = input;
  if (!dialog || !finite(dialog.width) || !finite(dialog.height) || dialog.width <= 0 || dialog.height <= 0 ||
      !rectValid(focusRect, dialog.width, dialog.height) || !ocr ||
      !finite(ocr.width) || !finite(ocr.height) || ocr.width <= 0 || ocr.height <= 0 || !Array.isArray(ocr.words)) {
    return failure('invalid_geometry');
  }
  const byField = {};
  for (const [field, expected] of Object.entries(LABELS)) {
    const matches = ocr.words.filter(word => typeof word?.text === 'string' &&
      word.text.toLocaleLowerCase('ru-RU') === expected);
    if (matches.length !== 1 || !rectValid(matches[0], ocr.width, ocr.height)) {
      return failure('missing_duplicate_or_invalid_label');
    }
    const word = matches[0];
    byField[field] = { centerY: (word.y + word.height / 2) / ocr.height, right: (word.x + word.width) / ocr.width };
  }
  // The labels must be on distinct rows in the expected order.
  if (byField.count.centerY - byField.name.centerY < 0.08) return failure('ambiguous_label_rows');

  const focusCenterY = (focusRect.y + focusRect.height / 2) / dialog.height;
  const focusLeft = focusRect.x / dialog.width;
  const candidates = Object.entries(byField).filter(([, label]) =>
    Math.abs(focusCenterY - label.centerY) <= 0.025 && focusLeft > label.right + 0.03);
  if (candidates.length !== 1) return failure('focus_not_unambiguously_aligned');
  return { candidate: candidates[0][0], reason: 'geometry_only_not_identity', verified: false };
}

/** Count evidence is deliberately exact: 11, 01, 1.0 and missing text are not one. */
export function checkOneTrackText(readback) {
  return { matches: typeof readback === 'string' && readback === '1', verified: false };
}

/**
 * Offline OCR experiment using manually supplied words and one observed layout's normalized header area.
 * It does not capture a window, verify a dialog, validate OCR or authorize interaction. A positive result can
 * be produced by arbitrary text in the same area (including an unrelated or malicious window).
 */
export function inspectMidiHeaderCandidate(input) {
  const reject = reason => ({ candidate: null, reason, verified: false, authorized: false });
  if (!input || !finite(input.width) || !finite(input.height) || input.width <= 0 || input.height <= 0 ||
      !Array.isArray(input.words)) return reject('invalid_input');
  if (!input.words.every(word => typeof word?.text === 'string' && rectValid(word, input.width, input.height))) {
    return reject('invalid_word');
  }
  // Derived from only two manually cropped MIDI screenshots; do not use these bounds for live interaction.
  const words = input.words.filter(word => word.text === 'MIDI' &&
    word.x / input.width >= 0.15 && (word.x + word.width) / input.width <= 0.65 &&
    word.y / input.height >= 0.12 && (word.y + word.height) / input.height <= 0.28);
  if (words.length !== 1) return reject('no_unique_header_candidate');
  return { candidate: 'midi_header_text_only', reason: 'ocr_and_geometry_do_not_verify_dialog_type',
    verified: false, authorized: false };
}
