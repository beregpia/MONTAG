import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Source checks only. This is not PowerShell execution, .NET compilation, Windows safety, or a Cubase test.
const script = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/inspect-bound-capture.ps1', import.meta.url), 'utf8');
for (const required of [
  "Get-Process -Name 'Cubase15'", '$processes.Count -ne 1', 'StartTime.ToUniversalTime().Ticks',
  'GetForegroundWindow', 'GetWindowThreadProcessId', 'IsWindowVisible', 'GetGUIThreadInfo',
  'IsChild', "-cne 'Edit'", 'RussianAddTrack', 'GetWindowRect', 'AreDpiAwarenessContextsEqual',
  'SetThreadDpiAwarenessContext([IntPtr]::new(-4))', 'GetDpiForWindow', '(long)width * height > 12000000',
  'new MemoryStream()', 'image.Save(memory, ImageFormat.Png)', 'PrintWindow(hwnd, hdc, 2)',
  '$keys = @(', '$before.$_ -cne $after.$_', 'Context changed across capture',
  'Field identity, track type, project identity and uninterrupted context were NOT verified', 'NO input authorized',
]) assert.ok(script.includes(required), `missing ${required}`);
for (const forbidden of [
  'SendInput', 'SendKeys', 'SendMessage', 'PostMessage', 'SetForegroundWindow', 'SetCursorPos',
  'mouse_event', 'keybd_event', 'WriteAllBytes', 'WriteAllText', 'Remove-Item', 'Copy-Item',
  'Invoke-WebRequest', 'DownloadFile', 'FileStream', 'SaveFileDialog', 'Clipboard',
]) assert.ok(!script.includes(forbidden), `unexpected operation ${forbidden}`);
const before = script.indexOf('$before = Read-Observation');
const capture = script.indexOf('$hash = [MontagBoundCaptureReadOnly]::CaptureHash');
const after = script.indexOf('$after = Read-Observation');
assert.ok(before >= 0 && before < capture && capture < after, 'capture must be between the two observations');
assert.equal((script.match(/::CaptureHash\(/g) ?? []).length, 1, 'only one capture call');
console.log('PASS: static checks only; PowerShell, Windows, PrintWindow and Cubase were NOT executed.');
