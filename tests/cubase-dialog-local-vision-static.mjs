import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Text checks only; no PowerShell, HTTP, LM Studio, Windows or Cubase execution.
const dir = '../music-assistant/cubase-complete-adapter/diagnostics/';
const script = readFileSync(new URL(dir + 'inspect-dialog-local-vision.ps1', import.meta.url), 'utf8');
const baseline = readFileSync(new URL(dir + 'inspect-bound-header-ocr.ps1', import.meta.url), 'utf8');
const section = s => s.slice(s.indexOf('function Read-Observation {'), s.indexOf('\n# One HTTP request'));
const expected = baseline.slice(baseline.indexOf('function Read-Observation {'), baseline.indexOf('\n# Windows OCR is a diagnostic'));
assert.equal(section(script).replaceAll('MontagBoundVisionReadOnly', 'MontagBoundHeaderOcrReadOnly').trim(), expected.trim());
for (const part of [
  '[ValidateRange(1,65535)]', 'http://127.0.0.1:{0}/v1/chat/completions',
  '$request.Proxy = $null', '$request.AllowAutoRedirect = $false', '$request.UseDefaultCredentials = $false',
  '$request.Timeout = 600000', '$request.ReadWriteTimeout = 600000', 'image.Save(memory, ImageFormat.Png)',
  'data:image/png;base64,', '$bytes.Length -gt 16000000', '$memory.Length + $count) -gt 65536',
  'PrintWindow(hwnd, hdc, 2)', '$before.$_ -cne $after.$_', 'NO input authorized',
]) assert.ok(script.includes(part), `missing ${part}`);
for (const part of [
  'SendInput', 'SendKeys', 'SendMessage', 'PostMessage', 'SetForegroundWindow', 'SetCursorPos',
  'mouse_event', 'keybd_event', 'WriteAllBytes', 'WriteAllText', 'Remove-Item', 'Copy-Item',
  'Invoke-WebRequest', 'DownloadFile', 'FileStream', 'Clipboard', 'Authorization',
]) assert.ok(!script.includes(part), `unexpected ${part}`);
assert.equal((script.match(/::CaptureDialogPng\(/g) ?? []).length, 1);
assert.equal((script.match(/\$request\.GetResponse\(\)/g) ?? []).length, 1);
const before = script.indexOf('$before = Read-Observation');
const capture = script.indexOf('$dialogPng = [MontagBoundVisionReadOnly]::CaptureDialogPng');
const after = script.indexOf('$after = Read-Observation');
const compare = script.indexOf('if ($changed.Count -gt 0)', after);
const send = script.indexOf('$result = Send-DialogToLocalModel');
assert.ok(before < capture && capture < after && after < compare && compare < send && before >= 0);
const synthetic = readFileSync(new URL(dir + 'test-local-vision-synthetic.ps1', import.meta.url), 'utf8');
const sender = s => s.slice(s.indexOf('# One HTTP request'), s.indexOf("\nWrite-Host '")).trim();
assert.equal(sender(synthetic), sender(script), 'Synthetic and capture diagnostics must use identical HTTP sender');
for (const part of ["'Track type: MIDI'", "'Count: 1'", "'Name: example'", '$image.Save($memory', 'NO input authorized'])
  assert.ok(synthetic.includes(part), `missing synthetic: ${part}`);
for (const part of ['PrintWindow', 'Get-Process', 'SendInput', 'SendKeys', 'SetForegroundWindow', 'WriteAllBytes', 'FileStream', 'GetForegroundWindow'])
  assert.ok(!synthetic.includes(part), `synthetic must not include ${part}`);
assert.equal((synthetic.match(/\$result = Send-DialogToLocalModel/g) ?? []).length, 1);
console.log('PASS: source checks only; PowerShell, HTTP, LM Studio, Windows and Cubase were NOT executed.');
