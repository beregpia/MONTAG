import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Source checks only: not execution on Windows, WinRT, or evidence about Cubase screenshots.
const script = readFileSync(new URL('../music-assistant/cubase-complete-adapter/diagnostics/test-synthetic-header-ocr.ps1', import.meta.url), 'utf8');
for (const required of [
  "@('MIDI', 'MDI')", '@(1, 2)', "@('ru', 'en')", 'AvailableRecognizerLanguages', 'TryCreateFromLanguage',
  'New-Object System.IO.MemoryStream', '$bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)',
  'AsRandomAccessStream($memory)', '$task.Wait(5000)', "$_ -ceq 'MIDI'", 'not installed automatically',
  'Synthetic fixtures do not verify the Cubase screenshot, dialog type, or safety. NO input authorized.',
]) assert.ok(script.includes(required), `missing ${required}`);
for (const forbidden of [
  'PrintWindow', 'GetForegroundWindow', 'GetWindowText', 'GetWindowRect', 'Get-Process', 'SendInput', 'SendKeys',
  'SendMessage', 'PostMessage', 'SetCursorPos', 'SetForegroundWindow', 'mouse_event', 'keybd_event',
  'WriteAllBytes', 'WriteAllText', 'Remove-Item', 'Copy-Item', 'Invoke-WebRequest', 'DownloadFile',
  'FileStream', 'SaveFileDialog', 'Clipboard', 'Start-Process',
]) assert.ok(!script.includes(forbidden), `unexpected operation ${forbidden}`);
console.log('PASS: static source checks only; Windows OCR and PowerShell were NOT executed.');
