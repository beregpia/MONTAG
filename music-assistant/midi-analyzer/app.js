(function () {
  'use strict';
  const input = document.getElementById('midi-file');
  const status = document.getElementById('status');
  const output = document.getElementById('report');
  const clear = document.getElementById('clear');
  let generation = 0;
  clear.addEventListener('click', function () {
    generation++; input.value = ''; output.value = ''; status.textContent = 'Пока файл не выбран.';
  });
  input.addEventListener('change', async function () {
    const current = ++generation, file = input.files && input.files[0];
    output.value = '';
    if (!file) { status.textContent = 'Пока файл не выбран.'; return; }
    if (file.size > MontagMidiAnalyzer.MAX_FILE) { status.textContent = 'Ошибка: файл больше 16 МБ.'; return; }
    status.textContent = 'Читаем выбранный файл…';
    try {
      const bytes = await file.arrayBuffer();
      if (current !== generation) return;
      const result = MontagMidiAnalyzer.analyze(bytes);
      output.value = 'Файл: ' + file.name.replace(/[\x00-\x1f\x7f]/g, ' ') + '\n\n' + MontagMidiAnalyzer.report(result);
      status.textContent = 'Готово. Файл не изменён.';
    } catch (error) {
      if (current !== generation) return;
      status.textContent = 'Не удалось прочитать MIDI: ' + (error && error.message ? error.message : 'неизвестная ошибка');
    }
  });
})();
