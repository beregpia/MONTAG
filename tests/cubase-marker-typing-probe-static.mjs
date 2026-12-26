import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const script = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/try-type-midi-marker.ps1', import.meta.url), 'utf8');
for (const term of [
  'public const string Marker = "MCP_PROBE_42"', 'SetThreadDpiAwarenessContext([IntPtr]::new(-4))',
  '$awareness -ne 2', 'GetDpiForWindow($dialog) -ne 192', '$width -ne 910 -or $height -ne 833',
  'RussianAddTrack', 'Get-VerifiedName', 'IsChild', 'IsWindowVisible', 'IsWindowEnabled',
  'GetForegroundWindow', 'GetWindowThreadProcessId', 'GetWindowRect',
  '(Read-EditText $field) -cne', '@((249 / 455), (265 / 417), (420 / 455), (282 / 417))',
  'foreach ($key in @(16, 17, 18, 91, 92))', '$current[0].StartTime.ToUniversalTime() -ne $startTime',
  '$inputAttempted = $true', 'if ($sent -ne (2 * [MontagMarkerTyping]::Marker.Length))',
  'Typing was attempted; its effect is unknown', 'No typing was attempted',
  'wVk = 0, wScan = ch, dwFlags = up ? 0x0006u : 0x0004u',
]) assert.ok(script.includes(term), `missing guard: ${term}`);
for (const forbidden of ['SetCursorPos', 'mouse_event', 'keybd_event', 'SendKeys', 'PostMessage',
  'SetForegroundWindow', 'WriteAllText', 'Remove-Item', 'Copy-Item']) {
  assert.ok(!script.includes(forbidden), `unexpected operation: ${forbidden}`);
}
assert.equal((script.match(/::SendFixedMarker\(\)/g) || []).length, 1, 'marker must be attempted at most once');
assert.equal((script.match(/SendInput\(\(uint\)inputs.Count/g) || []).length, 1, 'one marker injection call');
assert.ok(script.includes('if (sent < inputs.Count && sent % 2 == 1)'));
assert.ok(script.includes('SendInput(1, new INPUT[] { UnicodeEvent(last, true) }, size)'));
assert.ok(script.indexOf('$inputAttempted = $true') < script.indexOf('::SendFixedMarker()'));
console.log('PASS: static checks only; this does not run typing or prove Windows safety.');
