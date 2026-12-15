# Только локальный MCP-пробник: процессы и названия MIDI-портов.
# Не открывает MIDI-порты, не отправляет сообщения и не изменяет Cubase.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$utf8 = New-Object System.Text.UTF8Encoding($false)
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), $utf8)
$writer = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), $utf8)
$writer.AutoFlush = $true

function Send-Json($value) {
    $writer.WriteLine(($value | ConvertTo-Json -Depth 20 -Compress))
}
function Result($id, $value) {
    Send-Json @{ jsonrpc = '2.0'; id = $id; result = $value }
}
function Error-Reply($id, [int]$code, [string]$message) {
    Send-Json @{ jsonrpc = '2.0'; id = $id; error = @{ code = $code; message = $message } }
}
function Tool-Text($id, $value, [bool]$isError = $false) {
    $text = $value | ConvertTo-Json -Depth 15 -Compress
    Result $id @{ content = @(@{ type = 'text'; text = $text }); isError = $isError }
}
function Get-CubaseStatus {
    $list = @(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue | ForEach-Object {
        $window = $false
        try { $window = $_.MainWindowHandle -ne [IntPtr]::Zero } catch { }
        @{ name = $_.ProcessName; pid = $_.Id; hasWindow = $window }
    })
    return @{
        running = ($list.Count -gt 0)
        processes = $list
        midiRemoteConnected = $false
        midiRemoteConnectionTested = $false
        trackListAvailable = $false
        message = 'Найденные процессы не подтверждают подключение к проекту Cubase. MIDI Remote пока не подключён.'
    }
}
function Get-MidiPorts {
    # Только список устройств WinMM. Функции открытия, отправки и приёма не вызываются.
    if (-not ('MontagMidiDevices' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct MontagMidiInCaps {
    public ushort manufacturer, product;
    public uint version;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string name;
    public uint support;
}
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct MontagMidiOutCaps {
    public ushort manufacturer, product;
    public uint version;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string name;
    public ushort technology, voices, notes, channelMask;
    public uint support;
}
public static class MontagMidiDevices {
    [DllImport("winmm.dll")] public static extern uint midiInGetNumDevs();
    [DllImport("winmm.dll")] public static extern uint midiOutGetNumDevs();
    [DllImport("winmm.dll", CharSet = CharSet.Unicode, ExactSpelling = true, EntryPoint = "midiInGetDevCapsW")]
    public static extern uint midiInGetDevCaps(UIntPtr id, out MontagMidiInCaps caps, uint size);
    [DllImport("winmm.dll", CharSet = CharSet.Unicode, ExactSpelling = true, EntryPoint = "midiOutGetDevCapsW")]
    public static extern uint midiOutGetDevCaps(UIntPtr id, out MontagMidiOutCaps caps, uint size);
}
'@
    }
    $inputs = @(); $outputs = @(); $errors = @()
    $inSize = [uint32][System.Runtime.InteropServices.Marshal]::SizeOf([type][MontagMidiInCaps])
    $outSize = [uint32][System.Runtime.InteropServices.Marshal]::SizeOf([type][MontagMidiOutCaps])
    $inCount = [MontagMidiDevices]::midiInGetNumDevs()
    $outCount = [MontagMidiDevices]::midiOutGetNumDevs()
    for ($i = 0; $i -lt $inCount; $i++) {
        $caps = New-Object MontagMidiInCaps
        $code = [MontagMidiDevices]::midiInGetDevCaps([UIntPtr]::new([uint64]$i), [ref]$caps, $inSize)
        if ($code -eq 0) { $inputs += [string]$caps.name } else { $errors += "MIDI IN $i : $code" }
    }
    for ($i = 0; $i -lt $outCount; $i++) {
        $caps = New-Object MontagMidiOutCaps
        $code = [MontagMidiDevices]::midiOutGetDevCaps([UIntPtr]::new([uint64]$i), [ref]$caps, $outSize)
        if ($code -eq 0) { $outputs += [string]$caps.name } else { $errors += "MIDI OUT $i : $code" }
    }
    return @{
        inputs = $inputs; outputs = $outputs; errors = $errors
        message = 'Это перечень устройств Windows, а не проверка связи с Cubase. Порты не открывались.'
    }
}
$tools = @(
    @{
        name = 'cubase_process_status'
        description = 'Проверить запущенные процессы Cubase и наличие окна. Не читает проект, не подключается к MIDI Remote и не изменяет Cubase.'
        inputSchema = @{ type = 'object'; properties = @{}; additionalProperties = $false }
    },
    @{
        name = 'midi_port_inventory'
        description = 'Перечислить имена MIDI-портов Windows без открытия портов. Это не проверка связи с Cubase.'
        inputSchema = @{ type = 'object'; properties = @{}; additionalProperties = $false }
    }
)
while ($null -ne ($line = $reader.ReadLine())) {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try { $request = $line | ConvertFrom-Json -ErrorAction Stop }
    catch { Error-Reply $null -32700 'Invalid JSON'; continue }
    if ($null -eq $request -or $request -is [array] -or $request.jsonrpc -ne '2.0' -or -not $request.method) {
        Error-Reply $null -32600 'Invalid Request'; continue
    }
    # Уведомления не получают ответа — это обязательно для корректного stdio MCP.
    if ($null -eq $request.PSObject.Properties['id']) { continue }
    $id = $request.id
    try {
        switch ([string]$request.method) {
            'initialize' {
                $supported = @('2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25')
                $requested = [string]$request.params.protocolVersion
                $protocol = if ($requested -in $supported) { $requested } else { '2025-06-18' }
                Result $id @{ protocolVersion = $protocol; capabilities = @{ tools = @{} }; serverInfo = @{ name = 'montag-cubase-diagnostics'; version = '0.1.0' }; instructions = 'Пробник только перечисляет процессы и MIDI-устройства. Он не подключается к проекту Cubase и не управляет им.' }
            }
            'ping' { Result $id @{} }
            'tools/list' { Result $id @{ tools = $tools } }
            'tools/call' {
                $params = $request.params
                if ($null -eq $params -or -not $params.name) { Error-Reply $id -32602 'Missing tool name'; break }
                if ($null -ne $params.arguments -and @($params.arguments.PSObject.Properties).Count -gt 0) {
                    Error-Reply $id -32602 'This tool accepts no arguments'; break
                }
                switch ([string]$params.name) {
                    'cubase_process_status' { Tool-Text $id (Get-CubaseStatus) }
                    'midi_port_inventory' { Tool-Text $id (Get-MidiPorts) }
                    default { Error-Reply $id -32602 'Unknown tool' }
                }
            }
            default { Error-Reply $id -32601 'Method not found' }
        }
    } catch {
        # Не отдаём клиенту пути файлов или конфиденциальные технические подробности.
        if ($request.method -eq 'tools/call') { Tool-Text $id @{ error = 'Не удалось выполнить локальную проверку Windows.'; details = 'Проверьте, что сервер запущен на Windows и порты доступны.' } $true }
        else { Error-Reply $id -32603 'Internal error' }
    }
}
$writer.Dispose()
$reader.Dispose()
