import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const script = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/inspect-focused-field-geometry.ps1', import.meta.url), 'utf8');
for (const required of ["[ValidateSet('name', 'count')]", 'GetForegroundWindow', '$ownerPid -ne $targetPid',
  'RussianAddTrack', 'GetGUIThreadInfo', 'IsChild', 'GetWindowRect', 'Normalized rect',
  'not independently verified', 'field identity and project state were not verified']) {
  assert.ok(script.includes(required), `missing guard or diagnostic ${required}`);
}
for (const forbidden of ['SendInput', 'SendKeys', 'SendMessage', 'SetForegroundWindow', 'SetValue(', 'mouse_event',
  'keybd_event', 'PostMessage', 'WriteAllText', 'Remove-Item', 'Copy-Item']) {
  assert.ok(!script.includes(forbidden), `unexpected mutation primitive ${forbidden}`);
}
console.log('PASS: static checks of read-only field geometry probe (not a Windows execution).');
