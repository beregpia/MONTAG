# Selected mixer context diagnostic (offline-prepared)

The separately authorized `selected-send-parameters` run stopped at `SELECTION_UNAVAILABLE_OR_MISMATCH`, after the initial project and mixer reads and before the Send tree request. This error covers multiple validation conditions and does not prove that a different track was selected. Its one-shot reservation must not be removed or replayed.

`live-selected-context-diagnostic.mjs` is a different, separately authorized, bounded read-only experiment: project / mixer channels / project. It reports safe booleans for the failed check's individual conditions and, if well-formed, the selected title; it emits no raw IDs or epochs. A different-time observation cannot determine what the state was during the prior run. Matching project title and epoch do not uniquely identify the project; snapshots are non-atomic and the pipe peer is not authenticated. No tree, Send values, writes, track selection, or project mutation is requested. Broker startup, handshakes, internal read retries, and logs remain possible.

The Windows CLI uses an explicit authorization flag and a distinct create-new one-shot reservation and result in the existing stage. The completion marker follows a flushed, closed result. Do not run it without a separate consent or repeat it after a stop, timeout, interruption, or missing output. Passing or failing this diagnostic does not authorize a write or another live call.

`node tests/cubase-selected-context-diagnostic.mjs` uses fake responses and temporary local files only; it does not exercise Cubase, Windows, broker, MIDI, or the installed release. Other fake tests are listed in `selected-send-parameters-readonly-notes.md`.
