// Prototype for offline testing ONLY. No CLI, file writes, process launches, MIDI or Cubase access.
// Not an installation/deployment tool. Transformed drivers retain all mutation capabilities.
// The caller must supply a source string; no authenticity or installed-version check is made here.
const markers = {
  input: 'midiInput.mOnSysex = function (activeDevice, message) {\n    var frame = null, complete = null, envelope;',
  decoded: "if (!envelope || typeof envelope.operation !== 'string') { throw new Error('invalid request envelope'); } }",
  parseError: "catch (error) { try { fail(frame || null, 'PROTOCOL_ERROR'",
  dispatch: 'try { dispatch(complete, envelope); }',
  dispatchError: "catch (failure) { try { fail(complete, failure && failure.code ? failure.code : 'OPERATION_FAILED'",
  send: 'midiOutput.sendMidi(runtime.device, encodeChunk(kind, requestId, opcode, index, count, chunk));',
};

function replaceExactlyOnce(source, oldText, replacement, label) {
  const pattern = oldText.split('\n').map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\r?\\n');
  const matches = [...source.matchAll(new RegExp(pattern, 'g'))];
  if (matches.length !== 1) throw new Error('Unexpected source anchor: ' + label);
  const { index } = matches[0];
  const actual = matches[0][0];
  return source.slice(0, index) + replacement(actual) + source.slice(index + actual.length);
}

// No raw payload, nonce, project information, exception text, or identifiers are logged.
// Limit each static marker to three invocations; ignore any console failure.
const helper = `var __montagProbeCounts = {};
function __montagProbe(stage) {
    try {
        var count = __montagProbeCounts[stage] || 0;
        if (count >= 3) { return; }
        __montagProbeCounts[stage] = count + 1;
        console.log('MONTAG_OFFLINE_PROBE ' + stage);
    } catch (ignoredProbeError) {}
}
`;

export function instrumentForOfflineTesting(source) {
  if (typeof source !== 'string' || source.includes('__montagProbe')) throw new Error('Expected uninstrumented source text');
  let out = source;
  out = replaceExactlyOnce(out, markers.input, actual => {
    const eol = actual.includes('\r\n') ? '\r\n' : '\n';
    return helper.replaceAll('\n', eol) + actual + eol + "    __montagProbe('callback');";
  }, 'callback');
  out = replaceExactlyOnce(out, markers.decoded, actual => actual.slice(0, -2) + " __montagProbe('envelope'); }", 'envelope');
  out = replaceExactlyOnce(out, markers.parseError, actual => actual.replace('catch (error) {', "catch (error) { __montagProbe('parse-error');"), 'parse-error');
  out = replaceExactlyOnce(out, markers.dispatch, () => "try { if (envelope.operation === 'system.hello') { __montagProbe('hello'); } dispatch(complete, envelope); }", 'dispatch');
  out = replaceExactlyOnce(out, markers.dispatchError, actual => actual.replace('catch (failure) {', "catch (failure) { __montagProbe('dispatch-error');"), 'dispatch-error');
  out = replaceExactlyOnce(out, markers.send, actual => "__montagProbe('send-attempt'); " + actual + " __montagProbe('send-returned');", 'send');
  return out;
}

// Research prototype only: additionally discard all decoded operations other than hello.
// This narrows the SysEx dispatch path but does not make a full driver or host read-only.
export function instrumentHelloOnlyForOfflineTesting(source) {
  const out = instrumentForOfflineTesting(source);
  const expected = "try { if (envelope.operation === 'system.hello') { __montagProbe('hello'); } dispatch(complete, envelope); }";
  return replaceExactlyOnce(out, expected, () => "try { if (envelope.operation !== 'system.hello') { __montagProbe('non-hello-blocked'); return; } __montagProbe('hello'); dispatch(complete, envelope); }", 'hello-only');
}

// A second offline variant distinguishes outgoing event, response, error, and other frames.
// Per-kind budgets prevent startup state events from exhausting response/error markers.
// A send-returned marker still cannot prove delivery, and no live deployment is authorized.
export function classifySendMarkersForOfflineTesting(instrumented) {
  if (instrumented.includes('__montagSendCategory')) throw new Error('Already classified');
  const existing = "__montagProbe('send-attempt'); " + markers.send + " __montagProbe('send-returned');";
  const updated = "var __montagSendCategory = kind === KIND.event ? 'event' : kind === KIND.response ? 'response' : kind === KIND.nack ? 'error' : 'other'; " +
    "__montagProbe('send-' + __montagSendCategory + '-attempt'); " + markers.send + " __montagProbe('send-' + __montagSendCategory + '-returned');";
  return replaceExactlyOnce(instrumented, existing, () => updated, 'classified-send');
}
