import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const script = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/try-focus-midi-count.ps1', import.meta.url), 'utf8');
const required = [
  'SetThreadDpiAwarenessContext([IntPtr]::new(-4))', '$awareness -ne 2', 'GetDpiForWindow($dialog) -ne 192',
  '$width -ne 910 -or $height -ne 833', 'RussianAddTrack', 'Get-VerifiedFocus', 'IsChild',
  'GetForegroundWindow', 'GetWindowThreadProcessId', 'GetWindowRect', 'WindowFromPoint', 'GetAncestor',
  '(Read-EditText $name) -cne', 'GetAsyncKeyState(1)', 'Start-Sleep -Seconds 10',
  '$cursor.X -ne $point.X', '$current[0].StartTime.ToUniversalTime() -ne $startTime',
  '[MontagOneCountClick]::WindowFromPoint($point) -ne $hit',
  '$clickAttempted = $true', 'if ($sent -ne 2)', '(Read-EditText $focused) -cne',
  'No click was attempted', 'A click was attempted; its effect is unknown',
];
for (const term of required) assert.ok(script.includes(term), `missing safety check: ${term}`);
for (const forbidden of ['SendKeys', 'keybd_event', 'PostMessage', 'WriteAllText', 'Remove-Item', 'Copy-Item', 'SetForegroundWindow']) {
  assert.ok(!script.includes(forbidden), `unexpected operation: ${forbidden}`);
}
assert.equal((script.match(/::SendOneLeftClick\(\)/g) || []).length, 1, 'click must be attempted at most once');
assert.equal((script.match(/SendInput\(2, new INPUT\[\]/g) || []).length, 1, 'one two-event mouse input');
assert.ok(script.includes('if (sent == 1) SendInput(1, new INPUT[] { up }, size)'), 'release after partial input');
assert.ok(script.indexOf('SetCursorPos($point.X, $point.Y)') < script.indexOf('Start-Sleep -Seconds 10'));
assert.ok(script.indexOf('Start-Sleep -Seconds 10') < script.indexOf('$clickAttempted = $true'));
assert.ok(script.indexOf('$clickAttempted = $true') < script.indexOf('::SendOneLeftClick()'));
console.log('PASS: static checks only; this does not run the click or prove Windows safety.');
