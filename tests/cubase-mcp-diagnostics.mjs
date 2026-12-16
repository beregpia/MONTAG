import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const path = new URL('../music-assistant/mcp/server.ps1', import.meta.url);
const bytes = readFileSync(path);
const src = bytes.subarray(3).toString('utf8');
const check = readFileSync(new URL('../music-assistant/mcp/check.ps1', import.meta.url));
const bat = readFileSync(new URL('../music-assistant/mcp/PROVERKA.bat', import.meta.url), 'utf8');

test('Windows PowerShell: UTF-8 BOM и CRLF', () => {
  for (const data of [bytes, check]) {
    assert.deepEqual([...data.subarray(0, 3)], [239, 187, 191]);
    assert.doesNotMatch(data.subarray(3).toString('utf8'), /(?<!\r)\n/);
  }
  assert.doesNotMatch(bat, /(?<!\r)\n/);
  assert.match(bat, /%~dp0check\.ps1/);
});

test('Два базовых запроса не используют MIDI-ввод/вывод или сеть', () => {
  assert.match(src, /Get-Process -Name 'Cubase\*'/);
  assert.match(src, /midiInGetNumDevs/);
  assert.match(src, /midiOutGetDevCaps/);
  assert.match(src, /midiRemoteConnected = \$null/);
  assert.match(src, /midiRemoteConnectionTested = \$false/);
  assert.match(src, /trackListAvailable = \$false/);
  assert.doesNotMatch(src, /\b(midiInOpen|midiOutOpen|midiOutShortMsg|midiOutLongMsg|SendKeys|Start-Process|Stop-Process|SetForegroundWindow|Set-ExecutionPolicy|Invoke-WebRequest|Invoke-RestMethod|WebClient|HttpClient|TcpClient)\b/i);
  assert.doesNotMatch(src, /MainWindowTitle|Get-Content|Set-Content|WriteAllText|WriteAllBytes/);
});

test('MCP требует согласие на активные пробы', () => {
  assert.match(src, /'initialize'/);
  assert.match(src, /'tools\/list'/);
  assert.match(src, /'tools\/call'/);
  assert.match(src, /'cubase_process_status'/);
  assert.match(src, /'midi_port_inventory'/);
  assert.match(src, /'midi_remote_probe'/);
  assert.match(src, /'vst_plugin_inventory'/);
  assert.match(src, /'cubase_visible_text_probe'/);
  assert.match(src, /READ_VISIBLE_CUBASE_SCREEN/);
  assert.match(src, /SCAN_STANDARD_VST_FOLDERS/);
  assert.match(src, /Explicit VST inventory confirmation required/);
  assert.match(src, /EMPTY_PROJECT_READY/);
  assert.match(src, /Explicit empty-project confirmation required/);
  assert.match(src, /Get-Process -Name 'Cubase\*' -ErrorAction SilentlyContinue/);
  assert.match(src, /\$cubase\.Count -ne 1/);
  assert.match(src, /'Cubase 15','Cubase15','Cubase 16','Cubase16'/);
  assert.match(src, /cubase_not_ready/);
  assert.match(src, /-32602 'Unknown tool'/);
  assert.match(src, /PSObject\.Properties\['id'\]/);
});

test('живой MCP-протокол и вызовы в Windows', { skip: process.platform !== 'win32', timeout: 40000 }, async () => {
  const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(path)], { stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let err = '';
  child.stderr.on('data', chunk => { err += chunk; });
  lines.on('line', line => {
    const message = JSON.parse(line);
    const resolve = pending.get(message.id);
    if (resolve) { pending.delete(message.id); resolve(message); }
  });
  const rpc = (id, method, params = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`MCP response timeout, stderr: ${err}`)), 25000);
    pending.set(id, value => { clearTimeout(timer); resolve(value); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  try {
    const init = await rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.serverInfo.name, 'montag-cubase-diagnostics');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const list = await rpc(2, 'tools/list');
    assert.deepEqual(list.result.tools.map(t => t.name).sort(), ['cubase_confirm_add_track', 'cubase_process_status', 'cubase_visible_text_probe', 'midi_port_inventory', 'midi_remote_probe', 'vst_plugin_inventory']);
    for (const [id, name] of [[3, 'cubase_process_status'], [4, 'midi_port_inventory']]) {
      const response = await rpc(id, 'tools/call', { name, arguments: {} });
      assert.equal(response.result.isError, false);
      const content = JSON.parse(response.result.content[0].text);
      if (name === 'cubase_process_status') assert.equal(content.midiRemoteConnectionTested, false);
      else { assert.ok(Array.isArray(content.inputs)); assert.ok(Array.isArray(content.outputs)); }
    }
    const refused = await rpc(5, 'tools/call', { name: 'midi_remote_probe', arguments: {} });
    assert.equal(refused.error.code, -32602);
    const vstRefused = await rpc(7, 'tools/call', { name: 'vst_plugin_inventory', arguments: {} });
    assert.equal(vstRefused.error.code, -32602);
    const screenRefused = await rpc(8, 'tools/call', { name: 'cubase_visible_text_probe', arguments: { text: 'MONTAG_TEST_NEXUS' } });
    assert.equal(screenRefused.error.code, -32602);
    const windowTestRefused = await rpc(11, 'tools/call', { name: 'cubase_confirm_add_track', arguments: { mode: 'approval_window_test' } });
    assert.equal(windowTestRefused.error.code, -32602);
    const guidedRefused = await rpc(10, 'tools/call', { name: 'cubase_confirm_add_track', arguments: { mode: 'guided' } });
    assert.equal(guidedRefused.error.code, -32602);
    const clickRefused = await rpc(9, 'tools/call', { name: 'cubase_confirm_add_track', arguments: { mode: 'click', confirm: 'ONE_CLICK_TEST_TRACK', token: 'bad' } });
    assert.equal(JSON.parse(clickRefused.result.content[0].text).clickAttempted, false);
    const bad = await rpc(6, 'tools/call', { name: 'unknown', arguments: {} });
    assert.equal(bad.error.code, -32602);
  } finally { lines.close(); child.kill(); }
});


test('Cubase MIDI Remote скрипт отвечает только диагностическими CC без действий в проекте', () => {
  const code = readFileSync(new URL('../music-assistant/mcp/remote/MONTAG_Probe.js', import.meta.url), 'utf8');
  const sent = [];
  const config = {};
  const value = {};
  const binding = {
    setInputPort(p) { config.inputPort = p; return this; },
    setIsConsuming(x) { config.consuming = x; return this; },
    bindToControlChange(channel, cc) { config.channel = channel; config.cc = cc; return this; },
  };
  value.mMidiBinding = binding;
  const input = {}, output = { sendMidi: (device, data) => sent.push({ device, data: Array.from(data) }) };
  const pair = {
    expectInputNameEquals(n) { config.inputName = n; },
    expectOutputNameEquals(n) { config.outputName = n; },
  };
  const driver = {
    mPorts: { makeMidiInput: () => input, makeMidiOutput: () => output },
    makeDetectionUnit: () => ({ detectPortPair: () => pair }),
    mSurface: { makeCustomValueVariable: () => value },
    mMapping: { makePage: n => { config.page = n; } },
  };
  const sandbox = { require: name => { assert.equal(name, 'midiremote_api_v1'); return { makeDeviceDriver: () => driver }; } };
  vm.runInNewContext(code, sandbox);
  assert.equal(config.inputName, 'MONTAG To Cubase');
  assert.equal(config.outputName, 'MONTAG From Cubase');
  assert.equal(config.inputPort, input);
  assert.deepEqual([config.channel, config.cc, config.consuming], [15, 119, true]);
  value.mOnProcessValueChange('device', 0);
  value.mOnProcessValueChange('device', 47 / 127);
  value.mOnProcessValueChange('device', 100 / 127);
  assert.deepEqual(sent.map(x => x.data), [[0xbf, 118, 47], [0xbf, 118, 100]]);
  assert.doesNotMatch(code, /mHostAccess|makeValueBinding|makeCommandBinding|makeActionBinding/);
});

test('C# MIDI-проба жёстко ограничена портами и двумя диагностическими CC', () => {
  const file = readFileSync(new URL('../music-assistant/mcp/MidiLink.cs', import.meta.url));
  assert.deepEqual([...file.subarray(0, 3)], [239, 187, 191]);
  const cs = file.toString('utf8');
  assert.match(cs, /InputPort = "MONTAG From Cubase"/);
  assert.match(cs, /OutputPort = "MONTAG To Cubase"/);
  assert.match(cs, /Status = 0xBF, RequestCc = 119, ReplyCc = 118/);
  assert.match(cs, /Pack\(RequestCc, 0\)/);
  assert.match(cs, /Pack\(RequestCc, \(uint\)first\)/);
  assert.match(cs, /if \(gotFirst\) \{[\s\S]*Pack\(RequestCc, \(uint\)second\)/);
  assert.match(cs, /expectedRepliesMatched = matched/);
  assert.match(cs, /probeRepliesReceived =/);
  assert.match(cs, /midiOutShortMsg\(outHandle, Pack\(RequestCc/);
  assert.doesNotMatch(cs, /midiOutLongMsg|Process\.Start|HttpClient|WebClient/);
  assert.match(cs, /firstReceived\.WaitOne\(1800\)/);
  assert.match(cs, /complete\.WaitOne\(1800\)/);
  assert.match(cs, /midiInClose\(inHandle\)/);
  assert.match(cs, /midiOutClose\(outHandle\)/);
});

test('Установщик пробника требует закрыть Cubase и не перезаписывает файл', () => {
  const data = readFileSync(new URL('../music-assistant/mcp/install-probe.ps1', import.meta.url));
  assert.deepEqual([...data.subarray(0, 3)], [239, 187, 191]);
  const s = data.subarray(3).toString('utf8');
  assert.doesNotMatch(s, /(?<!\r)\n/);
  assert.match(s, /Get-Process -Name 'Cubase\*'/);
  assert.match(s, /\$answer -cne 'YES'/);
  assert.match(s, /Get-FileHash/);
  assert.match(s, /FileMode\]::CreateNew/);
  assert.doesNotMatch(s, /Remove-Item|Set-Content|Invoke-WebRequest|Invoke-RestMethod|Start-Process/i);
});


test('VST inventory не загружает плагины и не ищет в произвольных путях', () => {
  const file = readFileSync(new URL('../music-assistant/mcp/VstInventory.cs', import.meta.url));
  assert.deepEqual([...file.subarray(0, 3)], [239, 187, 191]);
  const cs = file.toString('utf8');
  assert.match(cs, /CommonProgramFiles/);
  assert.match(cs, /FileAttributes.ReparsePoint/);
  assert.match(cs, /found.Count >= 400/);
  assert.match(cs, /clock.ElapsedMilliseconds >= 12000/);
  assert.match(cs, /Path.GetFileNameWithoutExtension/);
  assert.doesNotMatch(cs, /Assembly\.Load|LoadLibrary|Process\.Start|File\.Write|File\.Delete|Directory\.Delete|HttpClient|WebClient/);
  assert.match(check.toString('utf8'), /VstInventory\.cs/);
});

test('Пробник диалога проверяет только активное окно Cubase и не управляет им', () => {
  const file = readFileSync(new URL('../music-assistant/mcp/inspect-add-track-dialog.ps1', import.meta.url));
  const batFile = readFileSync(new URL('../music-assistant/mcp/INSPECT-DIALOG.bat', import.meta.url), 'utf8');
  assert.deepEqual([...file.subarray(0, 3)], [239, 187, 191]);
  const script = file.subarray(3).toString('utf8');
  assert.doesNotMatch(script, /(?<!\r)\n/);
  assert.doesNotMatch(batFile, /(?<!\r)\n/);
  assert.match(batFile, /%~dp0inspect-add-track-dialog\.ps1/);
  assert.match(script, /GetForegroundWindow\(\)/);
  assert.match(script, /GetWindowThreadProcessId\(\$foreground/);
  assert.match(script, /\$foregroundPid -ne \[uint32\]\$cubase\[0\]\.Id/);
  assert.match(script, /\$cubase\.Count -ne 1/);
  assert.match(script, /\$count -lt 60/);
  assert.match(script, /\$clock\.ElapsedMilliseconds -lt 5000/);
  assert.match(script, /ControlViewWalker/);
  assert.match(script, /RawViewWalker/);
  assert.match(script, /foreach \(\$view in \$views\)/);
  assert.match(script, /TryGetCurrentPattern/);
  assert.doesNotMatch(script, /\.Invoke\s*\(|\.SetValue\s*\(|SendKeys|SetForegroundWindow|SendInput|mouse_event|keybd_event|Invoke-WebRequest|Invoke-RestMethod|HttpClient|WebClient|Set-Content|Out-File|WriteAllText/i);
  assert.doesNotMatch(script, /ValuePattern\]::Current|\.Current\.Value/);
});


test('Экранная OCR-проба ограничена согласием, активным окном и не сохраняет снимок', () => {
  const file = readFileSync(new URL('../music-assistant/mcp/ScreenOcr.ps1', import.meta.url));
  assert.deepEqual([...file.subarray(0, 3)], [239, 187, 191]);
  const script = file.subarray(3).toString('utf8');
  assert.doesNotMatch(script, /(?<!\r)\n/);
  assert.match(src, /confirm -cne 'READ_VISIBLE_CUBASE_SCREEN'/);
  assert.match(src, /Explicit screen-read confirmation and valid text required/);
  assert.match(script, /Start-Sleep -Seconds 10/);
  assert.match(script, /GetForegroundWindow\(\) -ne \$handle/);
  assert.match(script, /CopyFromScreen/);
  assert.match(script, /System\.IO\.MemoryStream/);
  assert.match(script, /trackListAvailable = \$false/);
  assert.doesNotMatch(script, /SendKeys|SendInput|SetForegroundWindow|mouse_event|keybd_event|Invoke-WebRequest|Invoke-RestMethod|HttpClient|WebClient|Set-Content|Out-File|WriteAllText/i);
});


test('Клик ограничен двухфазной проверкой, подтверждением Windows и одним mouse-down', () => {
  const bytes = readFileSync(new URL('../music-assistant/mcp/AddTrackClick.ps1', import.meta.url));
  assert.deepEqual([...bytes.subarray(0,3)], [239,187,191]);
  const script = bytes.subarray(3).toString('utf8');
  assert.doesNotMatch(script, /(?<!\r)\n/);
  assert.match(src, /PREVIEW_TEST_TRACK_DIALOG/);
  assert.match(src, /ONE_CLICK_TEST_TRACK/);
  assert.match(src, /GUIDED_SINGLE_TEST_TRACK/);
  assert.match(src, /TEST_APPROVAL_WINDOW_ONLY/);
  const windowTest = src.split("$toolArgs.mode -ceq 'approval_window_test'")[1].split("$toolArgs.mode -ceq 'guided'")[0];
  assert.match(windowTest, /Confirm-MontagGuidedClick \$true/);
  assert.doesNotMatch(windowTest, /Test-MontagClickTarget|ClickIfStable|Get-MontagScreenCapture/);
  assert.match(windowTest, /clickAttempted = \$false/);
  assert.match(script, /elapsedMilliseconds = \$clock.ElapsedMilliseconds/);
  assert.match(script, /shown = \[bool\]\$state.shown/);
  assert.match(script, /timedOut = \[bool\]\$state.timedOut/);
  const guided = src.split("$toolArgs.mode -ceq 'guided'")[1].split("$toolArgs.mode -ceq 'click'")[0];
  assert.ok(guided.indexOf('Test-MontagClickTarget $false') < guided.indexOf('Confirm-MontagGuidedClick'));
  assert.ok(guided.indexOf('Confirm-MontagGuidedClick $false') < guided.indexOf('Test-MontagClickTarget $true'));
  assert.match(guided, /consent.approved -ne \$true/);
  assert.match(guided, /preview.status -ne 'ready_for_confirmation'/);
  assert.match(script, /timer.Interval = 45000/);
  assert.match(script, /form.AcceptButton = \$no/);
  assert.match(script, /form.CancelButton = \$no/);
  assert.match(src, /montagClickToken = \$null/);
  assert.match(src, /MessageBoxDefaultButton\]::Button2/);
  assert.match(src, /Test-MontagClickTarget \$false/);
  assert.match(src, /Test-MontagClickTarget \$true/);
  assert.match(script, /GetForegroundWindow\(\) != foreground/);
  assert.match(script, /WindowFromPoint/);
  assert.match(script, /hash -cne \$hash2/);
  assert.match(script, /deadline\.ElapsedMilliseconds -gt 20000/);
  assert.match(script, /\$matches -ne 1/);
  assert.match(script, /if \(-not \$execute\) \{ return/);
  assert.equal((script.match(/input\[0\]\.data\.mouse\.flags = 2/g) || []).length, 1);
  assert.match(script, /release\[0\]\.data\.mouse\.flags = 4/);
  assert.match(script, /trackCreatedVerified = \$false/);
  assert.doesNotMatch(script, /SetCursorPos|SendKeys|mouse_event|Invoke-WebRequest|HttpClient|WriteAllText/i);
});
