$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$scriptPath = Join-Path $PSScriptRoot 'server.ps1'
if (-not (Test-Path -LiteralPath $scriptPath)) { Write-Host 'Не найден server.ps1 рядом с PROVERKA.bat.'; exit 1 }
$exe = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $exe
$psi.Arguments = '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $scriptPath + '"'
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
$psi.StandardOutputEncoding = New-Object System.Text.UTF8Encoding($false)
$process = New-Object System.Diagnostics.Process
$process.StartInfo = $psi
$started = $false
try {
    if (-not $process.Start()) { throw 'Не удалось запустить MCP-пробник.' }
    $started = $true
    function Call-Probe([object]$request) {
        $line = $request | ConvertTo-Json -Depth 10 -Compress
        $process.StandardInput.WriteLine($line)
        $process.StandardInput.Flush()
        $read = $process.StandardOutput.ReadLineAsync()
        if (-not $read.Wait(30000)) { throw 'Время ожидания пробника истекло (30 секунд).' }
        if ([string]::IsNullOrEmpty($read.Result)) { throw 'Пробник завершился без ответа.' }
        $reply = $read.Result | ConvertFrom-Json -ErrorAction Stop
        if ($null -ne $reply.error) { throw ('Ошибка MCP: ' + $reply.error.message) }
        if ($reply.id -ne $request.id) { throw 'Ответ пришёл с неверным номером запроса.' }
        return $reply.result
    }
    $init = Call-Probe @{ jsonrpc = '2.0'; id = 1; method = 'initialize'; params = @{ protocolVersion = '2025-06-18'; capabilities = @{}; clientInfo = @{name = 'montag-selftest'; version = '0.1'} } }
    if ($init.serverInfo.name -ne 'montag-cubase-diagnostics') { throw 'Это не ожидаемый MCP-пробник.' }
    $process.StandardInput.WriteLine('{"jsonrpc":"2.0","method":"notifications/initialized"}')
    $process.StandardInput.Flush()
    $list = Call-Probe @{ jsonrpc = '2.0'; id = 2; method = 'tools/list'; params = @{} }
    $names = @($list.tools | ForEach-Object { $_.name })
    if ($names.Count -ne 7 -or $names -notcontains 'cubase_local_confirmation_link_test' -or $names -notcontains 'cubase_confirm_add_track' -or $names -notcontains 'cubase_visible_text_probe' -or $names -notcontains 'cubase_process_status' -or $names -notcontains 'midi_port_inventory' -or $names -notcontains 'midi_remote_probe' -or $names -notcontains 'vst_plugin_inventory') { throw 'Список инструментов не совпадает с ожидаемым.' }
    $status = Call-Probe @{ jsonrpc = '2.0'; id = 3; method = 'tools/call'; params = @{ name = 'cubase_process_status'; arguments = @{} } }
    if ($status.isError -or $status.content.Count -ne 1) { throw 'Проверка Cubase завершилась ошибкой.' }
    $state = $status.content[0].text | ConvertFrom-Json -ErrorAction Stop
    if ($state.midiRemoteConnectionTested -ne $false) { throw 'Неверный статус проверки MIDI Remote.' }
    $ports = Call-Probe @{ jsonrpc = '2.0'; id = 4; method = 'tools/call'; params = @{ name = 'midi_port_inventory'; arguments = @{} } }
    if ($ports.isError -or $ports.content.Count -ne 1) { throw 'Не удалось прочитать список MIDI-портов Windows.' }
    $portState = $ports.content[0].text | ConvertFrom-Json -ErrorAction Stop
    Add-Type -Path (Join-Path $PSScriptRoot 'VstInventory.cs')
    Write-Host 'Модуль списка VST скомпилирован; сканирование не запускалось.'
    Write-Host 'MCP-пробник работает: протокол и два инструмента чтения ответили.'
    if ($state.running) {
        Write-Host 'Обнаружены процессы Cubase:'
        foreach ($p in $state.processes) { Write-Host ('  ' + $p.name + ', окно: ' + $p.hasWindow) }
    } else { Write-Host 'Открытый процесс Cubase не найден. Можно открыть Cubase и повторить.' }
    Write-Host ('MIDI-входов: ' + @($portState.inputs).Count + '; MIDI-выходов: ' + @($portState.outputs).Count)
    Write-Host 'Это пока не связь с проектом и не проверка MIDI Remote.'
    if (@($portState.errors).Count -gt 0) { Write-Host ('Ошибок чтения сведений о портах: ' + @($portState.errors).Count) }
    exit 0
} catch {
    Write-Host ('Ошибка проверки: ' + $_.Exception.Message)
    exit 1
} finally {
    if ($started) { try { if (-not $process.HasExited) { $process.Kill() } } catch { } }
    $process.Dispose()
}
