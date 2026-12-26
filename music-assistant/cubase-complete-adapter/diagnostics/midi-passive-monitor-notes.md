# Passive MIDI monitor: offline prototype and limitations

Status: **prototype; tested only with fake Web MIDI and fake DOM, plus a loopback HTTP test. No actual Windows, Cubase, loopMIDI, or Web MIDI browser test has run. No live deployment or MIDI request is authorized by this document.**

## Design

An optional Node server serves a fixed HTML page and two fixed modules from an ephemeral port bound to the user's own `127.0.0.1`. It does not access MIDI, project files, other servers, or accept uploads. HTTP requests are restricted to fixed GET paths and a matching loopback Host header. CSP disallows network connections from the page. The server stops accepting connections after about five minutes; other local processes may still be able to access a loopback service while it runs.

Nothing accesses Web MIDI on page load. One explicit button click requests `navigator.requestMIDIAccess({sysex: true})`. The browser permission is broader than this page's selected input and may persist; it can expose MIDI data and possibly affect other MIDI devices depending on browser and system implementation. The code accesses no MIDI output and sends no MIDI. It enumerates inputs locally, requires exactly one connected input named `CubaseMCP To Cubase`, then explicitly opens it. Opening a second listener can fail, occupy a client slot, disrupt existing clients, or otherwise affect routing; multiclient support has been reported for loopMIDI, but behavior of this system is not established. Stop if anything unexpected occurs.

The page counts complete messages with the known `F0 7D 43 42` prefix, incomplete SysEx, other complete SysEx, other messages, and malformed events. An additional `hello_like_header` counter is a subset of prefix-matching messages: it inspects the 7-bit-packed fixed header for v2 request kind, zero session, hello opcode, one chunk and a matching wire length. It does **not** read the payload, verify the CRC, identify the sender, or prove it is a valid hello. It does not display, deliberately save, or transmit raw MIDI content, names of other ports, nonces, titles or project data. Counting does not establish that Cubase received any message. A count of zero does not prove that no traffic existed; browser permissions, open errors, dropped messages, filtering, timing, buffer behavior, and background throttling are possible. Correlation with a separately authorized query does not authenticate its source.

The monitor stops on explicit click, disconnect, pagehide/abort, or a requested two-minute browser timer. Background browser throttling/suspension can delay timers; close the tab explicitly after use. Closing the port can fail, which is reported as `close_failed`. The server stopping does not close a browser's MIDI port. Browser/OS cleanup after an abrupt process exit is not verified. No project modification is intended, but neither Web MIDI permission nor opening a port is side-effect-free.

## Offline checks

From the repository root:

```sh
node tests/cubase-midi-passive-monitor-offline.mjs
node tests/cubase-midi-passive-real-encoder-offline.mjs
node tests/cubase-midi-passive-ui-offline.mjs
node tests/cubase-midi-passive-server-offline.mjs
```

The encoder check extracts the checked-in driver's JavaScript protocol implementation into an isolated mock VM. It is not a test of the broker's C# encoder. The last test opens and closes an ephemeral loopback server in its own process, with no MIDI device. These mocks cannot establish real Windows/loopMIDI/browser behavior or safe coexistence with Cubase.

## Any future live use

Before any live action, obtain explicit user authorization for starting the loopback server, browser SysEx permission, temporarily opening the input port, and separately for any broker start/handshake or status query. Coordinate a single request only after the monitor reports ready; do not infer authorization from this prototype. Do not install drivers, reassign ports, reload Cubase scripts, or alter the project. Explain how to close the tab/server and revoke any persistent browser permission afterward. If the port cannot open, do not automatically retry or change settings. A browser may not support or may deny Web MIDI/SysEx entirely.

References: loopMIDI's author discusses multiclient support at https://www.tobias-erichsen.de/software-update-imminent-2.html (historical claim, not proof for the user's configuration). Microsoft warns that calling multimedia functions inside a WinMM input callback can deadlock: https://learn.microsoft.com/en-us/previous-versions/ms711612(v=vs.85). This prototype uses Web MIDI rather than implementing WinMM callbacks; existing broker behavior is outside its scope.
