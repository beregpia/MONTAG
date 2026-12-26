// Passive Web MIDI monitor core. No outputs, MIDI sends, raw message storage, or network calls.
// Opening a port can still fail or interfere with other clients. This is not proof of Cubase receipt.
export const TARGET_PORT = 'CubaseMCP To Cubase';
export function classifyMessage(data) {
  if (!data || !Number.isSafeInteger(data.length) || data.length < 1) return 'invalid';
  if (data[0] !== 0xf0) return 'other';
  if (data.length < 5 || data[data.length - 1] !== 0xf7) return 'incomplete_sysex';
  return data[1] === 0x7d && data[2] === 0x43 && data[3] === 0x42 ? 'candidate_complete_sysex' : 'other_complete_sysex';
}

// requestAccess is injected for mock testing; duration is bounded in real and mock use.
export async function startPassiveMonitor(requestAccess, options = {}) {
  const durationMs = options.durationMs ?? 120000;
  if (typeof requestAccess !== 'function' || !Number.isInteger(durationMs) || durationMs < 1000 || durationMs > 120000) throw Error('INVALID_MONITOR_OPTIONS');
  const signal = options.signal;
  if (signal && (typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw Error('INVALID_MONITOR_OPTIONS');
  if (signal?.aborted) throw Error('MONITOR_CANCELLED');
  const access = await requestAccess({ sysex: true });
  if (signal?.aborted) throw Error('MONITOR_CANCELLED');
  if (!access || access.sysexEnabled !== true || !access.inputs || typeof access.inputs.values !== 'function') throw Error('SYSEX_PERMISSION_UNAVAILABLE');
  const matches = Array.from(access.inputs.values()).filter(port => port && port.name === TARGET_PORT && port.type === 'input');
  if (matches.length !== 1) throw Error('INPUT_NOT_UNIQUE');
  const port = matches[0];
  if (port.state !== 'connected' || typeof port.open !== 'function' || typeof port.close !== 'function') throw Error('INPUT_UNAVAILABLE');
  let closed = false, timer = null, updateTimer = null, stopReason = null, startedAt = null;
  const counts = { candidate_complete_sysex: 0, incomplete_sysex: 0, other_complete_sysex: 0, other: 0, invalid: 0 };
  function snapshot() { return { status: closed ? 'stopped' : 'ready', stop_reason: stopReason, elapsed_ms: startedAt === null ? 0 : Math.max(0, Date.now() - startedAt), counts: { ...counts }, sender_identified: false, cubase_receipt_verified: false }; }
  const onAbort = () => { void stop('cancelled'); };
  async function stop(reason = 'user') {
    if (closed) return snapshot();
    closed = true; stopReason = reason; if (timer !== null) clearTimeout(timer); if (updateTimer !== null) clearTimeout(updateTimer);
    if (signal) signal.removeEventListener('abort', onAbort);
    port.onmidimessage = null; access.onstatechange = null;
    try { await port.close(); } catch { stopReason = 'close_failed'; }
    const result = snapshot(); if (typeof options.onStop === 'function') options.onStop(result); return result;
  }
  try {
    await port.open();
    if (signal?.aborted) throw Error('MONITOR_CANCELLED');
    if (port.state !== 'connected' || port.connection !== 'open') throw Error('INPUT_NOT_OPEN');
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) throw Error('MONITOR_CANCELLED');
    startedAt = Date.now();
    port.onmidimessage = event => {
      if (closed) return;
      if (Date.now() - startedAt >= durationMs) { void stop('time_limit'); return; }
      const type = classifyMessage(event && event.data);
      counts[type] += 1;
      if (typeof options.onUpdate === 'function' && updateTimer === null) {
        updateTimer = setTimeout(() => { updateTimer = null; if (!closed) { try { options.onUpdate(snapshot()); } catch {} } }, 100);
      }
    };
    access.onstatechange = () => { if (port.state !== 'connected') void stop('port_disconnected'); };
    timer = setTimeout(() => { void stop('time_limit'); }, durationMs);
    return { snapshot, stop };
  } catch (error) {
    if (signal) signal.removeEventListener('abort', onAbort);
    port.onmidimessage = null; access.onstatechange = null;
    try { await port.close(); } catch { /* no claim that closing succeeded */ }
    throw error;
  }
}
