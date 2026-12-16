import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const script = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/try-focus-midi-name.ps1', import.meta.url), 'utf8');
for (const term of [
  'SetThreadDpiAwarenessContext([IntPtr]::new(-4))', '$awareness -ne 2', 'GetDpiForWindow($dialog) -ne 192',
  '$width -ne 910 -or $height -ne 833', 'RussianAddTrack', 'Get-VerifiedFocus', 'IsChild',
  'GetForegroundWindow', 'GetWindowThreadProcessId', 'GetWindowRect', 'WindowFromPoint', 'GetAncestor',
  "(Read-EditText $initial) -cne '1'", "(Read-EditText $focused) -cne ''",
  '@((349 / 455), (325 / 417), (420 / 455), (342 / 417))',
  '@((249 / 455), (265 / 417), (420 / 455), (282 / 417))',
  '(334.5 / 455)', '(273.5 / 417)', 'GetAsyncKeyState(1)', 'Start-Sleep -Seconds 10',
  '$cursor.X -ne $point.X', '$current[0].StartTime.ToUniversalTime() -ne $startTime',
  '[MontagOneNameClick]::WindowFromPoint($point) -ne $hit', '$clickAttempted = $true',
  'if ($sent -ne 2)', 'No click was attempted', 'A click was attempted; its effect is unknown',
]) assert.ok(script.includes(term), `missing safety check: ${term}`);
for (const forbidden of ['SendKeys', 'keybd_event', 'PostMessage', 'WriteAllText', 'Remove-Item', 'Copy-Item', 'SetForegroundWindow']) {
  assert.ok(!script.includes(forbidden), `unexpected operation: ${forbidden}`);
}
assert.equal((script.match(/::SendOneLeftClick\(\)/g) || []).length, 1);
assert.equal((script.match(/SendInput\(2, new INPUT\[\]/g) || []).length, 1);
assert.ok(script.includes('if (sent == 1) SendInput(1, new INPUT[] { up }, size)'));
assert.ok(script.indexOf('SetCursorPos($point.X, $point.Y)') < script.indexOf('Start-Sleep -Seconds 10'));
assert.ok(script.indexOf('Start-Sleep -Seconds 10') < script.indexOf('$clickAttempted = $true'));
assert.ok(script.indexOf('$clickAttempted = $true') < script.indexOf('::SendOneLeftClick()'));
console.log('PASS: static checks only; this does not run the click or prove Windows safety.');
