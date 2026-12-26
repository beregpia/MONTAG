import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const script = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/inspect-per-monitor-preflight.ps1', import.meta.url), 'utf8');
for (const required of ['SetThreadDpiAwarenessContext([IntPtr]::new(-4))', '$previousDpiContext -eq [IntPtr]::Zero',
  '$awareness -ne 2', 'GetForegroundWindow', '$ownerPid -ne $targetPid', 'RussianAddTrack', 'GetGUIThreadInfo',
  'IsChild', 'GetWindowRect', 'WindowFromPoint', 'GetAncestor', 'No click was sent', 'NOT verified']) {
  assert.ok(script.includes(required), `missing ${required}`);
}
for (const forbidden of ['SendInput', 'SendKeys', 'SendMessage', 'SetForegroundWindow', 'SetCursorPos',
  'mouse_event', 'keybd_event', 'PostMessage', 'WriteAllText', 'Remove-Item', 'Copy-Item']) {
  assert.ok(!script.includes(forbidden), `unexpected mutation primitive ${forbidden}`);
}
console.log('PASS: static checks of per-monitor preflight (not a Windows execution).');
