// TEST PROTOTYPE ONLY. It deliberately has no Windows pipe connector, executable entry point, or installation path.
// Pass only a synthetic socket. This code is NOT approved for connection to a real broker or Cubase.
// A flag in this module is not user consent. Even exact identity/epoch checks do not authenticate a pipe, prove
// the active project, identify a dialog, or guarantee that this unclassified command won't modify a project.
import { randomUUID } from 'node:crypto';
import { validateStatus, validateList } from './inspect-mixer-selection-readonly.mjs';

const expected = Object.freeze({ category: 'AddTrack', name: 'From Track Presets', action: 'execute' });
const commandId = 'cmd-57653eb8e5b237714eea';
const MAX_REPLY = 1024 * 1024, TIMEOUT = 12000;
const err = code => Object.assign(new Error(code), { code });
const hex = (s, n) => typeof s === 'string' && new RegExp(`^[a-f0-9]{${n}}$`).test(s);
const uuid = s => typeof s === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
const matchesArgs = a => a && Object.keys(a).length === 3 && Object.keys(expected).every(k => a[k] === expected[k]);
const fingerprint = d => JSON.stringify({ epoch: d.selected.project_epoch, driver: d.selected.driver_epoch,
  selected: d.selected.unique_id, channels: d.channels.map(c => [c.bank_index, c.unique_id, c.runtime_id]) });

// One socket, one request at a time, bounded frame, no reconnection and no retry. The transport and its
// request method are private; only the fixed sequence below can issue broker requests.
function framed(socket, timeoutMs) {
  let buffer = Buffer.alloc(0), pending = null, broken = false;
  function fail(code) {
    if (broken) return;
    broken = true;
    const current = pending; pending = null;
    if (current) { clearTimeout(current.timer); current.reject(err(code)); }
    socket.destroy();
  }
  socket.on('data', bytes => {
    if (!pending || broken) return fail('UNEXPECTED_DATA');
    if (buffer.length + bytes.length > MAX_REPLY + 4) return fail('RESPONSE_TOO_LARGE');
    buffer = Buffer.concat([buffer, bytes]);
    if (buffer.length < 4) return;
    const length = buffer.readUInt32BE(0);
    if (!length || length > MAX_REPLY) return fail('INVALID_RESPONSE_LENGTH');
    if (buffer.length < length + 4) return;
    if (buffer.length !== length + 4) return fail('EXTRA_DATA');
    let message;
    try { message = JSON.parse(buffer.subarray(4).toString('utf8')); } catch { return fail('INVALID_JSON'); }
    buffer = Buffer.alloc(0);
    if (!message || message.id !== pending.id) return fail('RESPONSE_ID_MISMATCH');
    const current = pending; pending = null; clearTimeout(current.timer); current.resolve(message);
  });
  socket.on('error', () => fail('SOCKET_ERROR'));
  socket.on('end', () => fail('SOCKET_ENDED'));
  socket.on('close', () => fail('SOCKET_CLOSED'));
  async function request(operation, args, confirmationId) {
    if (broken || pending || socket.destroyed) throw err('SOCKET_UNAVAILABLE');
    const id = randomUUID().replaceAll('-', '');
    const request = { id, operation, arguments: args, client_protocol_version: 2 };
    if (confirmationId) request.confirmation_id = confirmationId;
    const data = Buffer.from(JSON.stringify(request));
    const packet = Buffer.alloc(data.length + 4); packet.writeUInt32BE(data.length); data.copy(packet, 4);
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => fail('SOCKET_TIMEOUT'), timeoutMs);
      pending = { id, resolve, reject, timer };
      try { socket.write(packet, error => { if (error && pending?.id === id) fail('SOCKET_WRITE_FAILED'); }); }
      catch { fail('SOCKET_WRITE_FAILED'); }
    });
  }
  return { request, close: () => fail('CLOSED') };
}
function proposal(reply, epoch, now) {
  const p = reply?.data, plan = p?.plan, expires = Date.parse(p?.expires_at);
  if (reply?.status !== 'RequiresConfirmation' || reply.execution_state !== 'not_started' ||
      p?.operation !== 'command.execute' || p.risk !== 'Confirm' || !hex(p.confirmation_id, 32) ||
      !uuid(p.operation_id) || !hex(p.plan_hash, 64) || !hex(p.arguments_hash, 64) ||
      plan?.operation !== 'command.execute' || plan.risk !== 'Confirm' || plan.classified !== false ||
      !matchesArgs(plan.arguments) || plan.targets?.command !== commandId || plan.targets?.project_epoch !== epoch ||
      !Number.isFinite(expires) || !Number.isFinite(now) || expires <= now) throw err('PLAN_UNEXPECTED');
  return { confirmationId: p.confirmation_id, expires };
}

// Fictional two-stage protocol study only. No UI exists here: a boolean, a candidate object, and
// a caller saying it displayed the plan cannot establish informed human consent. Never use with a real broker.
export function makePresetClient(socket, { timeoutMs = TIMEOUT, clock = () => Date.now() } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > TIMEOUT) throw new TypeError('invalid timeout');
  const pipe = framed(socket, timeoutMs);
  let phase = 'new', stage = 'preflight', pending = null;
  const stopped = (reason, outcome = 'not_started') => ({ status: 'stopped', reason, outcome, verified: false, authorized: false });
  const code = error => typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code) ? error.code : 'UNEXPECTED_ERROR';
  function finish() { phase = 'done'; pending = null; pipe.close(); }

  async function prepare() {
    if (phase !== 'new') return stopped('ALREADY_USED', 'unknown');
    phase = 'preparing';
    try {
      const driverEpoch = validateStatus(await pipe.request('status', {}));
      const first = validateList(await pipe.request('track', { action: 'list' }));
      if (first.selected.driver_epoch !== driverEpoch) throw err('DRIVER_EPOCH_CHANGED');
      stage = 'plan_attempted';
      const reply = await pipe.request('command', { ...expected });
      const p = proposal(reply, first.selected.project_epoch, clock());
      // Return selected fields only, never confirmation ID or the broker's free-form summary.
      // Context identifiers are still untrusted text, not reliable identity or a project lock.
      const candidate = Object.freeze({
        status: 'candidate', operation: 'command.execute', arguments: expected,
        command_id: commandId, risk: 'Confirm', classified: false,
        expires_at: new Date(p.expires).toISOString(),
        context: Object.freeze({ project_epoch: first.selected.project_epoch, driver_epoch: driverEpoch,
          selected_unique_id: first.selected.unique_id, visible_channel_count: first.channels.length }),
        warning: 'Synthetic only. The command effect, context and server identity are not verified.',
        verified: false, authorized: false
      });
      pending = { candidate, confirmationId: p.confirmationId, expires: p.expires,
        driverEpoch, fingerprint: fingerprint(first) };
      phase = 'awaiting_confirmation';
      return candidate;
    } catch (error) {
      const result = stopped(code(error), stage === 'plan_attempted' ? 'unknown' : 'not_started');
      finish(); return result;
    }
  }

  async function confirm(candidate, syntheticApproval = false) {
    if (phase !== 'awaiting_confirmation') return stopped('NOT_AWAITING_CONFIRMATION', 'unknown');
    // Reserve before any await; no parallel confirmation can use this candidate.
    phase = 'confirming';
    try {
      if (candidate !== pending.candidate || syntheticApproval !== true) throw err('APPROVAL_MISSING');
      let now = clock();
      if (!Number.isFinite(now) || now >= pending.expires) throw err('PLAN_EXPIRED');
      if (validateStatus(await pipe.request('status', {})) !== pending.driverEpoch) throw err('DRIVER_EPOCH_CHANGED');
      const last = validateList(await pipe.request('track', { action: 'list' }));
      if (fingerprint(last) !== pending.fingerprint) throw err('CONTEXT_CHANGED');
      now = clock();
      if (!Number.isFinite(now) || now >= pending.expires) throw err('PLAN_EXPIRED');
      // No retries. Conservatively mark the outcome unknown before starting any write.
      stage = 'confirmation_attempted';
      const result = await pipe.request('command', { ...expected }, pending.confirmationId);
      const replyStatus = ['Ok', 'Error', 'Offline', 'Unsupported', 'Unverified', 'RequiresConfirmation'].includes(result?.status) ? result.status : 'unknown';
      const outcome = ['not_started', 'not_applied', 'applied', 'unknown', 'not_applicable'].includes(result?.execution_state) ? result.execution_state : 'unknown';
      return { status: 'response', reply_status: replyStatus, outcome, verified: false, authorized: false };
    } catch (error) {
      return stopped(code(error), stage === 'confirmation_attempted' ? 'unknown' : 'not_started');
    } finally { finish(); }
  }

  function cancel() {
    if (phase === 'confirming') return stopped('CONFIRMATION_IN_PROGRESS', 'unknown');
    if (phase === 'done') return stopped('ALREADY_USED', 'unknown');
    const uncertain = phase === 'preparing' && stage === 'plan_attempted';
    finish();
    return stopped('CANCELLED', uncertain ? 'unknown' : 'not_started');
  }
  return { prepare, confirm, cancel };
}
