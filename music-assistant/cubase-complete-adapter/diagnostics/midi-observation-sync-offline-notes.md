# Synchronized MIDI observation: offline prototype

The previous manual paired experiment returned a status result but the monitor screenshot showed `stopped` / `time_limit`. The screenshot and returned status do not establish whether the request happened inside the browser's observation window. Zero counts must not be interpreted as proof of no traffic.

## Design and current status

**Not live-validated.** The synchronized prototype has only run against fake MIDI input, a fake browser DOM, a loopback HTTP server, and a fake status runner. It has not been tested with Windows, a real browser, Cubase, loopMIDI or a real broker. Its existence or tests do not authorize live use.

`midi-observation-sync-offline.mjs` coordinates a one-use request: when the user presses the request button, it checks that the injected monitor reports `ready` and less than 60 seconds elapsed. It then invokes the supplied one-shot adapter, waits 250 ms for events, checks the monitor again and computes a counter delta only if both boundary snapshots are valid. It asks the monitor to close afterward, and does not allow a second call in the same page. An exception after invoking the adapter is an unknown outcome, not permission to retry.

`midi-synchronized-monitor-server.mjs` serves the static local page on an ephemeral `127.0.0.1` port only after an explicit CLI flag. Starting it does not open a MIDI port or start a broker. The browser opens an input only on a separate click, and sends the request only on another click. The POST route checks the loopback Host, same-origin header and a per-server random token, accepts no body, and uses a persistent create-new marker plus in-memory guard before calling the fixed, existing diagnostics/status adapter once. This is protection against accidental repeat and ordinary cross-origin requests, **not authentication against other local processes**. If creation of the result file fails or the process is interrupted, the marker may remain without a request or a complete result; do not delete it and retry automatically.

The server cancels after 40 seconds or browser disconnect, records an unknown outcome on failure, and its real adapter checks the deadline before launching the gate and before the tool call. If the request was already forwarded, cancellation cannot undo it or guarantee that the broker stops; no retry is authorized. Browser fetch times out after 45 seconds. Synchronous filesystem delays, browser throttling, process crashes and cancellation races can still affect behavior. Output goes into the staging directory and contains only the existing diagnostics summary, not raw MIDI data; errors may leave a missing or incomplete file.

The synchronized server does **not** install, replace, reload or restore the Cubase driver. `run-synchronized-midi-check.ps1` is a separate experimental Windows orchestrator that checks pinned hashes, runs mock tests, creates a backup using `File.Replace`, and attempts hash-guarded restoration in `finally`. It requires an explicit flag and manual reloads, and does not retry a query. It waits for a completion marker written only after the status result is flushed and closed; a missing marker is an unknown outcome. On the first real launch the orchestrator installed the diagnostic driver and reported `RESTORE_OK`, but the user reported they had not opened the observer or pressed the query button; there was no completed result. It is not known whether or why input was consumed early. A new unique restoration confirmation is intended to prevent an isolated or buffered Enter from ending observation. This change has only static checks here and has not been exercised in Windows. A new installation or live query requires separate user permission; do not automatically repeat.

**End-to-end browser, Cubase, loopMIDI, and broker operation remains untested.** The user reported PowerShell 5.1 successfully parsed an earlier locked version and rehearsed a transformed version on synthetic files for normal restore, an exception and an unexpected file change. Those tests replaced the server and mock-test section and do not prove that live launch, monitoring, or cleanup works. `test-synchronized-wrapper-synthetic.ps1` allows re-running this limited rehearsal against the pinned current source and simulates two empty inputs. `start-confirmation-one-shot.ps1` is an experimental, user-specific launcher for a separately authorized attempt: it checks hashes, parses the scripts, runs the synthetic rehearsal, copies the pinned candidate to a fresh stage and reserves a persistent create-new marker before running the orchestrator. It has only static tests here, not a Windows execution; the marker intentionally remains after failures and is not authorization to retry. Abrupt PowerShell termination can bypass `finally`; file replacement can fail or race another writer. Unexpected hashes stop recovery rather than overwrite changes. Always retain the original backup and report unconfirmed recovery.

The existing passive monitor risks and limitations in `midi-passive-monitor-notes.md` continue to apply, including broader browser SysEx permission and possible contention with other MIDI clients. A ready status at both boundaries does not prove continuous observation, no message loss, delivery to Cubase, or sender identity. A hello-like header does not validate CRC or payload. Never interpret a zero delta as conclusive.

## Offline checks

```sh
node tests/cubase-midi-observation-sync-offline.mjs
node tests/cubase-midi-synchronized-ui-offline.mjs
node tests/cubase-midi-synchronized-server-offline.mjs
node tests/cubase-midi-synchronized-integration-offline.mjs
node tests/cubase-midi-synchronized-powershell-static.mjs
node tests/cubase-midi-synthetic-wrapper-static.mjs
node tests/cubase-midi-confirmation-bootstrap-static.mjs
node tests/cubase-midi-passive-monitor-offline.mjs
node tests/cubase-midi-passive-real-encoder-offline.mjs
node tests/cubase-midi-passive-ui-offline.mjs
node tests/cubase-midi-passive-server-offline.mjs
```

HTTP tests open a loopback socket inside the test process; the MIDI device, browser DOM and status runner are fakes. Explicit separate user approval is required before starting a real local server, granting SysEx permission, opening a real port, issuing a status query, or replacing/reloading a driver.
