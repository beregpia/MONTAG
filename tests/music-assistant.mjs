import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const bytes = readFileSync(new URL('../music-assistant/assistant.ps1', import.meta.url));
const script = bytes.subarray(3).toString('utf8');
const bat = readFileSync(new URL('../music-assistant/START.bat', import.meta.url), 'utf8');

test('Windows PowerShell 5.1 получает UTF-8 BOM, пакетный файл — CRLF', () => {
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.ok(!/(?<!\r)\n/.test(script));
  assert.ok(!/(?<!\r)\n/.test(bat));
  assert.match(bat, /-NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0assistant\.ps1"/);
  assert.doesNotMatch(bat, /Set-ExecutionPolicy/i);
});

test('наблюдение ограничено окном Cubase и является только чтением', () => {
  assert.match(script, /Get-Process -Name 'Cubase\*'/);
  assert.match(script, /ProcessName -notlike 'Cubase\*'/);
  assert.match(script, /TreeWalker\]::ControlViewWalker/);
  assert.match(script, /\$count -lt 200/);
  assert.doesNotMatch(script, /\b(?:InvokePattern|SetValue|SendKeys|mouse_event|keybd_event|SetForegroundWindow|Start-Process|Stop-Process)\b/i);
  assert.doesNotMatch(script, /\b(?:Invoke-WebRequest|Invoke-RestMethod|WebClient|HttpClient|TcpClient|curl|wget)\b/i);
});

test('снимок по команде ограничен окном Cubase и требует активного окна', () => {
  assert.match(script, /\$capture\.Add_Click\(\{/);
  assert.match(script, /\$script:countdown = 5/);
  assert.match(script, /GetForegroundWindow\(\) -ne \$handle/);
  assert.match(script, /Rectangle\]::Intersect\(\$windowRect, \$screen\.Bounds\)/);
  assert.match(script, /CopyFromScreen\(\$visible\.Left, \$visible\.Top/);
  assert.equal((script.match(/CopyFromScreen\(/g) || []).length, 1);
});

test('запись файлов только после явного выбора в диалоге', () => {
  assert.equal((script.match(/\.ShowDialog\(\$form\)/g) || []).length, 2);
  assert.match(script, /ShowDialog\(\$form\) -eq \[System\.Windows\.Forms\.DialogResult\]::OK\)\s*\{\s*\[System\.IO\.File\]::WriteAllText/s);
  assert.match(script, /ShowDialog\(\$form\) -eq \[System\.Windows\.Forms\.DialogResult\]::OK\)\s*\{\s*\$script:snapshot\.Save/s);
  assert.match(script, /\$clear\.Add_Click/);
  assert.match(script, /\$script:snapshot\.Dispose\(\)/);
});

test('OCR работает только по нажатию и с находящимся в памяти снимком', () => {
  assert.match(script, /\$readText\.Add_Click\(\{/);
  assert.match(script, /if \(\$null -eq \$script:snapshot\) \{ Show-Error/);
  assert.match(script, /Read-SnapshotText \$script:snapshot/);
  assert.match(script, /\[Windows\.Media\.Ocr\.OcrEngine\]::AvailableRecognizerLanguages/);
  assert.match(script, /foreach \(\$prefix in @\('ru', 'en'\)\)/);
  assert.match(script, /New-Object System\.IO\.MemoryStream/);
  assert.match(script, /AsRandomAccessStream\(\$memory\)/);
  assert.match(script, /RecognizeAsync\(\$softwareBitmap\)/);
  assert.match(script, /не список всех дорожек и не ноты MIDI/);
  assert.doesNotMatch(script, /GetTempFileName|GetTempPath|DownloadFile|Invoke-WebRequest/i);
});
