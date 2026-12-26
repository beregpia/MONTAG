# MIDI Remote SysEx: offline diagnostic review

Status: **offline investigation only; not an installable diagnostic and not authorization for a live test.**

The Node test `tests/cubase-midi-handler-offline-diagnostic.mjs` extracts the existing `midiInput.mOnSysex` callback from the checked-in generator and executes that callback in an isolated VM with mocked decode, assembly, dispatch, send-failure and console functions. It does not use MIDI, the broker, Cubase, the installed script, or the project. Run from the repository root:

```sh
node tests/cubase-midi-handler-offline-diagnostic.mjs
```

The mock tests verify the callback's branching, not actual MIDI delivery, actual protocol encoding/decoding, Cubase API behavior, logging visibility, the installed version, or end-to-end interoperability. The runtime dependencies are deliberately stubbed. In particular a simulated successful response is not a real send.

## Observed code behavior

* A callback can return silently while waiting for more chunks.
* A decode or envelope error attempts a protocol error reply; it logs to the console only if sending that error itself throws.
* A dispatch error likewise attempts an error reply and only logs if that attempt throws. A successful send call is not proof that the peer received the reply.
* Therefore an empty Cubase console cannot establish that the callback was never invoked or that processing succeeded.

## Read-only check of the on-disk driver

`midi-driver-offline-check.mjs <driver-path>` reads one local file, requires the previously observed driver SHA-256, and validates the transformation and JavaScript syntax in memory. It does not run the JavaScript, write a driver, send MIDI, connect to Cubase, prove the loaded version, or authorize a live test. A pinned hash or anchor mismatch fails closed. The Node tests use synthetic input; actual installed bytes have not been checked here. It supports LF and CRLF anchors. Its helper has no CLI and cannot deploy anything.

## Prototype instrumentation, not ready for installation

`midi-handler-instrumentation-offline.mjs` provides an in-memory source transform. It uses bounded markers for callback entry, envelope acceptance, hello dispatch, parse/dispatch failure, and send attempt/return; it does not log payloads, nonces, project data or exception text. A second variant suppresses decoded non-hello requests. This narrows one dispatch path, but the generated file still contains the rest of the driver and other host callbacks; it is not a guarantee of read-only behavior. It does not instrument activation/deactivation. A fixed per-stage cap of three can be exhausted by earlier traffic, so a missing marker cannot establish that the callback was not called.

`midi-probe-offline-prepare.mjs <driver-path>` verifies the pinned hash, constructs both variants, runs baseline and instrumented drivers against the repository's mock host contract and exercises hello-only blocking. It writes temporary copies only in a fresh system temp directory outside the driver's directory, removes the test copies, and retains a hello-only prototype as a `.txt` file for offline review. It does not replace the driver, reload scripts, start broker or access MIDI. In-memory execution in a Node VM is a mock test, not a security sandbox; the input is pinned and the harness must also come from a verified trusted archive. A synthetic-driver test covers staging, rejection and source preservation; the user's actual file has not yet passed these mock tests. The `.txt` prototype is not authorized or ready for installation.

`node tests/cubase-midi-instrumentation-offline.mjs` exercises source-anchor rejection, marker emission, callback branches, send/console failures and the cap with mocks. `node tests/cubase-midi-instrumentation-contract-offline.mjs` reconstructs a driver from repository generator fragments with a synthetic command and executes the existing contract harness against baseline and instrumented versions. Both pass 190 checks on a mocked host. This is not a test of the installed build, Windows MIDI, Cubase API, logging visibility, real routing or timing. The transformer can modify the full driver's behavior and cannot be deployed without additional review, authentication checks, exact source testing and a recovery procedure.

A later console snapshot showed three pairs of the original generic `send-attempt`/`send-returned` markers. Those markers alone do not establish that a handshake was received or answered: the same `sendEnvelope` is called for unsolicited state events and both generic markers have a three-message cap. Nor does a `sendMidi` return establish delivery. The diagnostic query's result and its correlation with these messages are unavailable.

An offline-only `classifySendMarkersForOfflineTesting` variant now gives event, response, error and other sends independent bounded markers, so startup events cannot use the response marker budget. Mock tests exercise the category budgets and the driver contract, including the hello-only variant. The offline staging tool now produces and tests this classified variant. This enhancement has not been staged on or tested against the user's machine and has no approval for live use. Missing markers still cannot prove non-receipt: logs can be filtered, exhausted, lost, or refer to another activation. A response marker still does not establish receipt by the broker.

A live design must distinguish a `sendMidi` return from delivery, account for logging being filtered or unavailable, be tested against the exact installed source and real protocol, and preserve the original callback behavior and error handling.

No marker is conclusive on its own: a missing marker could mean no event, wrong loaded script, filtered/unavailable log, or instrumentation failure. A marker at entry does not prove decoding, reply delivery or project identity. Logging can change timing and create side effects. An instrumented version of the full driver would retain its other mutation-capable operations and must not be described as read-only merely because its markers are diagnostic.

Before any proposed live work, prepare and test a reversible deployment and recovery plan, source and artifact hashes, safeguards against duplicate port/device use, and an exact single-test procedure. Explicit separate user approval is required for any file replacement, script reload, broker start, MIDI transmission, or live query. Do not execute or install this offline test in Cubase.
