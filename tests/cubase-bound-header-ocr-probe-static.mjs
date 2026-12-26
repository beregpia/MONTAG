import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Source checks only. This does not run PowerShell, WinRT OCR, or Windows/Cubase.
const script = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/inspect-bound-header-ocr.ps1', import.meta.url), 'utf8');
for (const required of [
  "Get-Process -Name 'Cubase15'", '$processes.Count -ne 1', 'StartTime.ToUniversalTime().Ticks',
  'GetForegroundWindow', 'GetWindowThreadProcessId', 'GetGUIThreadInfo', 'IsChild', "-cne 'Edit'",
  'AreDpiAwarenessContextsEqual', 'SetThreadDpiAwarenessContext([IntPtr]::new(-4))', 'GetDpiForWindow',
  '(long)width * height > 12000000', 'PrintWindow(hwnd, hdc, 2)', 'new MemoryStream()',
  'width * 0.15', 'height * 0.12', 'width * 0.65', 'height * 0.28', 'header.Save(memory, ImageFormat.Png)',
  'TryCreateFromUserProfileLanguages', 'AsRandomAccessStream($memory)', '$task.Wait(5000)', "$_.Text -ceq 'MIDI'",
  '$before.$_ -cne $after.$_', 'Context changed across capture', 'not a current or verified dialog classification',
  'Field identity, track type, project identity and uninterrupted context were NOT verified', 'NO input authorized',
]) assert.ok(script.includes(required), `missing ${required}`);
for (const forbidden of [
  'SendInput', 'SendKeys', 'SendMessage', 'PostMessage', 'SetForegroundWindow', 'SetCursorPos',
  'mouse_event', 'keybd_event', 'WriteAllBytes', 'WriteAllText', 'Remove-Item', 'Copy-Item',
  'Invoke-WebRequest', 'DownloadFile', 'FileStream', 'SaveFileDialog', 'Clipboard',
]) assert.ok(!script.includes(forbidden), `unexpected operation ${forbidden}`);
const before = script.indexOf('$before = Read-Observation');
const capture = script.indexOf('$headerPng = [MontagBoundHeaderOcrReadOnly]::CaptureHeaderPng');
const after = script.indexOf('$after = Read-Observation');
const compare = script.indexOf("if ($changed.Count -gt 0)", after);
const ocr = script.indexOf('$ocr = Read-HeaderCandidate $headerPng');
assert.ok(before >= 0 && before < capture && capture < after && after < compare && compare < ocr);
assert.equal((script.match(/::CaptureHeaderPng\(/g) ?? []).length, 1);
const baseline = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/inspect-bound-capture.ps1', import.meta.url), 'utf8');
const observation = text => text.slice(text.indexOf('function Read-Observation {'), text.indexOf("\nWrite-Host 'READ ONLY:"));
// The OCR variant has extra OCR helper functions after the observation, so compare that section only.
const ocrObservation = script.slice(script.indexOf('function Read-Observation {'), script.indexOf('\n# Windows OCR is a diagnostic'));
assert.equal(ocrObservation.replaceAll('MontagBoundHeaderOcrReadOnly', 'MontagBoundCaptureReadOnly').trim(), observation(baseline).trim());
console.log('PASS: static checks only; PowerShell, WinRT OCR, Windows and Cubase were NOT executed.');
