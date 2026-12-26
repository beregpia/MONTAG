// Offline interpretation of OCR strings only. No filesystem, Cubase, MCP, screenshots or input.
// Untrusted OCR observations are not evidence of current UI state or permission to mutate it.
const wanted = Object.freeze({
  effect_name: 'ValhallaRoom',
  stereo: 'Стерео',
  count_label: 'Кол-во',
  track_name_label: 'Название',
  add_track_label: 'Добавить трек',
});

export function reviewFxDialogOcr(response) {
  const data = response?.data;
  if (response?.status !== 'Ok' || !data || data.capture_method !== 'PrintWindow.PW_RENDERFULLCONTENT' ||
      data.ocr_available !== true || !Array.isArray(data.ocr_lines) || data.ocr_lines.length > 512) {
    return { status: 'unusable', verified: false, authorized: false };
  }
  const lines = [];
  for (const item of data.ocr_lines) {
    if (typeof item?.text !== 'string' || item.text.length > 512) {
      return { status: 'unusable', verified: false, authorized: false };
    }
    lines.push(item.text.trim());
  }
  const counts = Object.fromEntries(Object.entries(wanted).map(([key, text]) =>
    [key, lines.filter(line => line === text).length]));
  // OCR can return placeholder text and confuse 0/O. Preserve the raw observation; never guess.
  const output = lines.filter(line => line === 'Stereo Out' || line === 'Stereo 0ut');
  const countCandidates = lines.filter(line => /^\d{1,3}$/.test(line));
  return {
    status: 'observed',
    exact_line_counts: counts,
    output_text_candidates: output,
    numeric_line_candidates: countCandidates,
    // No spatial association to fields, no freshness, focus, project, or plug-in identity checks.
    count_field_verified: false,
    name_field_verified: false,
    verified: false,
    authorized: false,
  };
}
