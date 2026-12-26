import assert from 'node:assert/strict';
import { reviewFxDialogOcr } from '../music-assistant/cubase-complete-adapter/diagnostics/fx-dialog-ocr-offline.mjs';

const response = texts => ({ status: 'Ok', data: { capture_method: 'PrintWindow.PW_RENDERFULLCONTENT',
  ocr_available: true, ocr_lines: texts.map(text => ({ text })) } });
const observed = reviewFxDialogOcr(response(['Добавить трек', 'Эффект', 'ValhallaRoom', 'Стерео',
  'Stereo 0ut', 'Название', 'Ввод имени', 'Кол-во', 'Добавить трек', 'Отмена']));
assert.equal(observed.status, 'observed');
assert.equal(observed.exact_line_counts.effect_name, 1);
assert.equal(observed.exact_line_counts.add_track_label, 2);
assert.deepEqual(observed.output_text_candidates, ['Stereo 0ut']);
assert.deepEqual(observed.numeric_line_candidates, []);
assert.equal(observed.count_field_verified, false);
assert.equal(observed.name_field_verified, false);
assert.equal(observed.verified, false);
assert.equal(observed.authorized, false);
const misleading = reviewFxDialogOcr(response(['ValhallaRoom', 'ValhallaRoom', '1', 'Stereo Out']));
assert.equal(misleading.exact_line_counts.effect_name, 2);
assert.deepEqual(misleading.numeric_line_candidates, ['1']);
assert.equal(misleading.count_field_verified, false); // number may be elsewhere
assert.equal(misleading.authorized, false);
for (const bad of [null, {}, { status: 'Error', data: {} }, response([null]), response(Array(513).fill('x')),
  { ...response([]), data: { ...response([]).data, capture_method: 'none' } }]) {
  assert.deepEqual(reviewFxDialogOcr(bad), { status: 'unusable', verified: false, authorized: false });
}
console.log('PASS: synthetic OCR interpretation only; no Cubase, input or authorization');
