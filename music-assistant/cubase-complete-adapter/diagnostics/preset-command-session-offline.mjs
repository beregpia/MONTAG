// OFFLINE DESIGN STUDY ONLY. No network, named pipe, Cubase, LM Studio, GUI, file I/O, or executable entry point.
// A caller supplies a fictional transport, clock, and connection identity. Do not connect this to a real broker:
// it has not been security-reviewed, cannot authenticate the pipe or project, and is not an approval mechanism.
// Comparing fake connection identities and a title-derived project epoch cannot prove real-world continuity.
const COMMAND_ID = 'cmd-57653eb8e5b237714eea';
const ARGUMENTS = Object.freeze({ category: 'AddTrack', name: 'From Track Presets', action: 'execute' });
const stopped = (reason, outcome = 'not_started') => ({ status: 'stopped', reason, outcome, verified: false, authorized: false });
const exactArgs = args => args && Object.keys(args).length === 3 && Object.keys(ARGUMENTS).every(k => args[k] === ARGUMENTS[k]);
const hex = (s, length) => typeof s === 'string' && new RegExp(`^[a-f0-9]{${length}}$`).test(s);
const uuid = s => typeof s === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);

export function makeOfflinePresetSession({ send, connection, now }) {
  if (typeof send !== 'function' || typeof connection !== 'function' || typeof now !== 'function') throw new TypeError('fictional test adapters required');
  let phase = 'new', owner = null, proposal = null;
  async function prepare() {
    if (phase !== 'new') return stopped('already_used');
    phase = 'planning';
    const before = connection();
    if (!before) { phase = 'done'; return stopped('no_connection'); }
    let reply;
    try { reply = await send({ operation: 'command', arguments: { ...ARGUMENTS } }); }
    catch { phase = 'done'; return stopped('plan_response_lost', 'unknown'); }
    const p = reply?.data, plan = p?.plan, time = Date.parse(p?.expires_at), current = now();
    if (connection() !== before) { phase = 'done'; return stopped('connection_changed', 'unknown'); }
    if (reply?.status !== 'RequiresConfirmation' || reply.execution_state !== 'not_started' ||
        p?.operation !== 'command.execute' || p.risk !== 'Confirm' || !hex(p.confirmation_id, 32) ||
        !uuid(p.operation_id) || !hex(p.plan_hash, 64) || !hex(p.arguments_hash, 64) ||
        plan?.operation !== 'command.execute' || plan.risk !== 'Confirm' || plan.classified !== false ||
        !exactArgs(plan.arguments) || plan.targets?.command !== COMMAND_ID ||
        typeof plan.targets?.project_epoch !== 'string' || !plan.targets.project_epoch ||
        !Number.isFinite(time) || !Number.isFinite(current) || time <= current) {
      phase = 'done'; return stopped('unexpected_plan', 'unknown');
    }
    // Retain only the fields needed for this synthetic study; never return confirmation secrets.
    owner = before;
    proposal = { id: p.confirmation_id, expires: time, token: Object.freeze({}) };
    phase = 'awaiting_confirmation';
    return { status: 'candidate', token: proposal.token, verified: false, authorized: false };
  }
  async function confirm(candidate, approved) {
    if (phase !== 'awaiting_confirmation') return stopped('not_awaiting_confirmation');
    if (candidate !== proposal.token || approved !== true) { phase = 'done'; return stopped('approval_missing'); }
    const current = now();
    if (!Number.isFinite(current) || current >= proposal.expires) { phase = 'done'; return stopped('plan_expired'); }
    if (connection() !== owner) { phase = 'done'; return stopped('connection_changed'); }
    const confirmationId = proposal.id;
    // Mark consumed BEFORE awaiting IO: concurrent calls, lost replies and exceptions cannot dispatch twice.
    phase = 'done'; proposal = null;
    try {
      const reply = await send({ operation: 'command', arguments: { ...ARGUMENTS }, confirmation_id: confirmationId });
      // A response is evidence only. The caller must not infer from it that any specific dialog appeared.
      return { status: 'response', outcome: typeof reply?.execution_state === 'string' ? reply.execution_state : 'unknown',
        reply_status: typeof reply?.status === 'string' ? reply.status : 'unknown', verified: false, authorized: false };
    } catch { return stopped('confirmation_response_lost', 'unknown'); }
  }
  return { prepare, confirm };
}
