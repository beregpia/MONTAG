import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const path = new URL('../music-assistant/cubase-complete-adapter/diagnostics/try-submit-midi-probe.ps1', import.meta.url);
const script = readFileSync(path, 'utf8');
for (const term of [
  'ExpectedName = "MCP_PROBE_42"', 'SetThreadDpiAwarenessContext([IntPtr]::new(-4))',
  '$awareness -ne 2', 'GetDpiForWindow($script:dialog) -ne 192',
  '($script:dialogRect.Right - $script:dialogRect.Left) -ne 910',
  '($script:dialogRect.Bottom - $script:dialogRect.Top) -ne 833',
  'RussianAddTrack', 'IsChild', 'IsWindowVisible', 'IsWindowEnabled',
  'GetForegroundWindow', 'GetWindowThreadProcessId', 'GetWindowRect', 'WindowFromPoint', 'GetAncestor',
  '$current[0].StartTime.ToUniversalTime() -ne $script:processStart',
  '@((249 / 455), (265 / 417), (420 / 455), (282 / 417))',
  '@((349 / 455), (325 / 417), (420 / 455), (342 / 417))',
  "if ($Stage -ceq 'name')", "} elseif ($Stage -ceq 'count')", "$expectedText = '1'",
  '(Read-EditText $info.focus) -cne $expectedText',
  'foreach ($key in @(1, 13, 16, 17, 18, 91, 92))',
  '$cursor.X -ne $point.X', 'WindowFromPoint($point) -ne $hit',
  'wVk = 0x0D, dwFlags = 0', 'wVk = 0x0D, dwFlags = 0x0002',
  '$script:submissionAttempted = $true', 'Enter was attempted; the outcome is UNKNOWN. DO NOT RETRY.',
  'Enter was NOT attempted;', 'Track creation and track type were NOT verified.',
]) assert.ok(script.includes(term), `missing guard or state report: ${term}`);
for (const forbidden of ['SendKeys', 'keybd_event', 'PostMessage', 'SetForegroundWindow', 'WriteAllText',
  'Remove-Item', 'Copy-Item', 'SendFixedMarker', 'UnicodeEvent']) {
  assert.ok(!script.includes(forbidden), `unexpected operation: ${forbidden}`);
}
assert.equal((script.match(/::SubmitEnterOnce\(\)/g) || []).length, 1, 'only one submission call');
assert.equal((script.match(/::ClickOnce\(\)/g) || []).length, 1, 'one call site, reused for two checked focus switches');
assert.equal((script.match(/Move-AndClick 'name' 'count'/g) || []).length, 1);
assert.equal((script.match(/Move-AndClick 'count' 'name'/g) || []).length, 1);
const countSwitch = script.indexOf("Move-AndClick 'name' 'count'");
const countRead = script.indexOf("[void](Assert-Focus 'count')", countSwitch);
const nameSwitch = script.indexOf("Move-AndClick 'count' 'name'");
const submit = script.indexOf('::SubmitEnterOnce()');
assert.ok(countSwitch < countRead && countRead < nameSwitch && nameSwitch < submit);
assert.ok(script.indexOf('$script:submissionAttempted = $true') < submit);
assert.ok(script.indexOf('ONE Enter attempt is scheduled in 10 seconds') < submit);
assert.ok(script.includes('if (sent == 1) SendInput(1, new INPUT[] { up }, size); // release only; NEVER retry Enter'));
console.log('PASS: static guards/order checks only; this does NOT execute or prove Windows safety.');
