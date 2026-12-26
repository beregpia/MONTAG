import { startPassiveMonitor } from './midi-passive-monitor-core.mjs';
const start = document.getElementById('start');
const stop = document.getElementById('stop');
const notice = document.getElementById('notice');
const result = document.getElementById('result');
let monitor = null, attempted = false;
const controller = new AbortController();
function show(value) { result.textContent = JSON.stringify(value, null, 2); }
start.addEventListener('click', async () => {
  if (attempted) return;
  attempted = true;
  start.disabled = true; // One attempt per page; never auto-reopen or retry.
  notice.textContent = 'Запрос разрешения и открытие входа…';
  try {
    if (typeof navigator.requestMIDIAccess !== 'function') throw Error('WEB_MIDI_UNAVAILABLE');
    monitor = await startPassiveMonitor(options => navigator.requestMIDIAccess(options), {
      signal: controller.signal,
      onUpdate: show,
      onStop: snapshot => { show(snapshot); stop.disabled = true; notice.textContent = 'Остановлено. Скопируй результат и закрой вкладку.'; },
    });
    show(monitor.snapshot()); stop.disabled = false;
    notice.textContent = 'Наблюдатель готов. Дождись согласованной проверки. Автоостановка приблизительно через две минуты.';
  } catch {
    notice.textContent = 'Не удалось открыть ровно один вход с SysEx. Повторно не запускай; закрой вкладку и сообщи об ошибке.';
    show({ status: 'stopped', reason: 'INPUT_ACCESS_FAILED', sender_identified: false, cubase_receipt_verified: false });
  }
});
stop.addEventListener('click', async () => { if (monitor) await monitor.stop('user'); });
window.addEventListener('pagehide', () => controller.abort());
