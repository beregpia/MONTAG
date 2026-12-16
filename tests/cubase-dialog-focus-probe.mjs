import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const path = new URL('../music-assistant/cubase-complete-adapter/diagnostics/inspect-midi-focus.ps1', import.meta.url);
const script = readFileSync(path, 'utf8');
for (const required of ['GetForegroundWindow', 'GetWindowThreadProcessId', '$foregroundPid -ne $targetPid',
  'GetGUIThreadInfo', 'AutomationElement]::FocusedElement', 'ValuePattern]::Pattern', 'IsReadOnly']) {
  assert.ok(script.includes(required), `missing guard or diagnostic ${required}`);
}
for (const forbidden of ['SendInput', 'SendKeys', 'SetForegroundWindow', 'SetValue(', 'mouse_event', 'keybd_event',
  'InvokePattern', 'PostMessage', 'WriteAllText', 'Remove-Item', 'Copy-Item']) {
  assert.ok(!script.includes(forbidden), `unexpected mutation primitive ${forbidden}`);
}
console.log('PASS: static guards for read-only MIDI dialog probe (not a Windows execution).');
