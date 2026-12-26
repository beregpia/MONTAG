import { startPassiveMonitor } from './midi-passive-monitor-core.mjs';
import { makeOfflineCoordinator } from './midi-observation-sync-offline.mjs';
const start=document.getElementById('start'), query=document.getElementById('query'), stop=document.getElementById('stop');
const notice=document.getElementById('notice'), result=document.getElementById('result');
const token=document.querySelector('meta[name="montag-session"]').content;
let monitor=null, attempted=false, queryAttempted=false;
const controller=new AbortController();
function show(value){result.textContent=JSON.stringify(value,null,2);}
start.addEventListener('click',async()=>{
  if(attempted)return; attempted=true; start.disabled=true;
  notice.textContent='Запрос разрешения и открытие входа…';
  try {
    if(typeof navigator.requestMIDIAccess!=='function')throw Error('WEB_MIDI_UNAVAILABLE');
    monitor=await startPassiveMonitor(options=>navigator.requestMIDIAccess(options),{
      signal:controller.signal,
      onUpdate:snapshot=>{if(!queryAttempted)show(snapshot);},
      onStop:snapshot=>{query.disabled=true;stop.disabled=true;if(!queryAttempted){show(snapshot);notice.textContent='Наблюдатель остановлен. Запрос не выполнялся.';}},
    });
    show(monitor.snapshot());query.disabled=false;stop.disabled=false;
    notice.textContent='Наблюдатель готов. Нажми кнопку одного запроса в течение первой минуты.';
  } catch {
    notice.textContent='Не удалось открыть вход с SysEx. Запрос не выполнялся; закрой вкладку.';
    show({status:'stopped',reason:'INPUT_ACCESS_FAILED',query_attempted:false});
  }
});
query.addEventListener('click',async()=>{
  if(!monitor||queryAttempted)return;
  queryAttempted=true;query.disabled=true;
  notice.textContent='Выполняется единственный запрос. Не закрывай вкладку; повтор невозможен.';
  const execute=async()=>{
    const abort=new AbortController(), timer=setTimeout(()=>abort.abort(),45000);
    try {
      const response=await fetch('/query',{method:'POST',headers:{'X-Montag-Token':token},signal:abort.signal,cache:'no-store'});
      if(!response.ok)throw Error('QUERY_HTTP_ERROR');
      return await response.json();
    } finally {clearTimeout(timer);}
  };
  const run=makeOfflineCoordinator(monitor,execute,()=>new Promise(resolve=>setTimeout(resolve,250)));
  const summary=await run(); show(summary);stop.disabled=true;
  notice.textContent='Готово или остановлено. Сохрани результат; повторять запрос нельзя. Закрой вкладку.';
});
stop.addEventListener('click',async()=>{if(monitor)await monitor.stop('user');});
window.addEventListener('pagehide',()=>controller.abort());
