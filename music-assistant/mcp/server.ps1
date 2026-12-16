# Локальный MCP Cubase: диагностика и экспериментальный однократный клик с подтверждением.
# Сканирование VST и активный MIDI-тест доступны только по подтверждению.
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
        midiRemoteConnected = $null
        midiRemoteConnectionTested = $false
        trackListAvailable = $false
        message = 'Этот запрос проверяет процесс, но не проверяет MIDI Remote или доступ к проекту.'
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
$script:montagClickToken = $null
$script:montagClickExpires = [datetime]::MinValue
$script:usedTrackCodes = New-Object 'System.Collections.Generic.HashSet[string]'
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
    },
    @{
        name = 'vst_plugin_inventory'
        description = 'С явного разрешения перечислить имена кандидатов VST из стандартных папок Windows. Не загружает плагины, не сканирует произвольные пути и не определяет инструменты, совместимость, лицензии или качество звука. Имена могут попасть облачной модели.'
        inputSchema = @{ type = 'object'; properties = @{ confirm = @{ type = 'string'; enum = @('SCAN_STANDARD_VST_FOLDERS'); description = 'Только после явного согласия пользователя на локальное чтение имён и возможную передачу списка модели.' } }; required = @('confirm'); additionalProperties = $false }
    },
    @{
        name = 'cubase_visible_text_probe'
        description = 'Только с явного разрешения сделать снимок видимой части активного окна Cubase через 10 секунд и локально проверить указанную фразу OCR. Ответ — короткое совпадение, не список дорожек и не подтверждение действий. Снимок не сохраняется; перекрывающие окна тоже могут попасть в него.'
        inputSchema = @{ type = 'object'; properties = @{
            confirm = @{ type = 'string'; enum = @('READ_VISIBLE_CUBASE_SCREEN'); description = 'Только после явного согласия пользователя на локальное чтение видимого экрана.' }
            text = @{ type = 'string'; minLength = 3; maxLength = 64; description = 'Конкретная ASCII-фраза для проверки, буквы, цифры, пробелы, дефис и подчёркивание.' }
        }; required = @('confirm','text'); additionalProperties = $false }
    },
    @{
        name = 'cubase_confirm_add_track'
        description = 'ОПАСНО: local_guided может изменить пустой тестовый проект одним нажатием, только после предварительной проверки и отдельного явного разрешения в запущенном пользователем окне AUTHORIZE-ONE-TRACK. Пользователь сам проверяет Nexus, MIDI Не подключен, количество 1 и имя MONTAG_AUTO_NEXUS; OCR не доказывает настройки. Код одноразовый. Не повторять без осмотра проекта; создание автоматически не подтверждается. Другие локальные программы с правами пользователя могут вмешаться. Режимы guided и click отключены.'
        annotations = @{ readOnlyHint = $false; destructiveHint = $true; idempotentHint = $false; openWorldHint = $false }
        inputSchema = @{ type = 'object'; properties = @{
            mode = @{ type = 'string'; enum = @('prepare','click','guided','approval_window_test','local_guided') }
            confirm = @{ type = 'string'; enum = @('PREVIEW_TEST_TRACK_DIALOG','ONE_CLICK_TEST_TRACK','GUIDED_SINGLE_TEST_TRACK','TEST_APPROVAL_WINDOW_ONLY','LOCAL_SINGLE_NEXUS_TRACK') }
            code = @{ type = 'string'; minLength = 32; maxLength = 32; pattern = '^[0-9a-f]{32}$'; description = 'Одноразовый код из окна разрешения, запущенного пользователем; только для local_guided.' }
            token = @{ type = 'string'; maxLength = 32; description = 'Устаревший параметр; режим click отключён.' }
        }; required = @('mode','confirm'); additionalProperties = $false }
    },
    @{
        name = 'cubase_local_confirmation_link_test'
        description = 'С явного согласия проверить локальную связь с отдельно запущенным пользователем тестовым окном MONTAG. Окно только проверочное: не делает снимков, не отправляет кликов и не создаёт дорожек. Код действует для одного тестового окна; другие программы того же пользователя потенциально могут вмешаться.'
        inputSchema = @{ type = 'object'; properties = @{
            confirm = @{ type = 'string'; enum = @('TEST_LOCAL_CONFIRMATION_LINK') }
            code = @{ type = 'string'; minLength = 32; maxLength = 32; pattern = '^[0-9a-f]{32}$'; description = 'Код из открытого пользователем тестового окна.' }
        }; required = @('confirm','code'); additionalProperties = $false }
    },
    @{
        name = 'midi_remote_probe'
        description = 'С явного согласия пользователя проверить до двух тестовых MIDI-ответов скрипта MONTAG. Перед вызовом открыть пустой проект, выключить запись и мониторинг, исключить порты MONTAG из All MIDI Inputs. Пробник посылает только CC, не ноты и не команды Cubase.'
        inputSchema = @{ type = 'object'; properties = @{ confirm = @{ type = 'string'; enum = @('EMPTY_PROJECT_READY'); description = 'Только после явного подтверждения пользователем пустого проекта и безопасной настройки портов.' } }; required = @('confirm'); additionalProperties = $false }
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
                Result $id @{ protocolVersion = $protocol; capabilities = @{ tools = @{} }; serverInfo = @{ name = 'montag-cubase-diagnostics'; version = '0.1.0' }; instructions = 'Диагностика Cubase и экспериментальная однократная попытка нажатия только с отдельным согласием пользователя. Успешное создание дорожки не подтверждается автоматически.' }
            }
            'ping' { Result $id @{} }
            'tools/list' { Result $id @{ tools = $tools } }
            'tools/call' {
                $params = $request.params
                if ($null -eq $params -or -not $params.name) { Error-Reply $id -32602 'Missing tool name'; break }
                $toolArgs = $params.arguments
                switch ([string]$params.name) {
                    'cubase_process_status' {
                        if ($null -ne $toolArgs -and @($toolArgs.PSObject.Properties).Count -gt 0) { Error-Reply $id -32602 'This tool accepts no arguments'; break }
                        Tool-Text $id (Get-CubaseStatus)
                    }
                    'midi_port_inventory' {
                        if ($null -ne $toolArgs -and @($toolArgs.PSObject.Properties).Count -gt 0) { Error-Reply $id -32602 'This tool accepts no arguments'; break }
                        Tool-Text $id (Get-MidiPorts)
                    }
                    'vst_plugin_inventory' {
                        if ($null -eq $toolArgs -or @($toolArgs.PSObject.Properties).Count -ne 1 -or $toolArgs.confirm -cne 'SCAN_STANDARD_VST_FOLDERS') {
                            Error-Reply $id -32602 'Explicit VST inventory confirmation required'; break
                        }
                        if (-not ('MontagVstInventory' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'VstInventory.cs') }
                        Tool-Text $id ([MontagVstInventory]::Scan())
                    }
                    'cubase_visible_text_probe' {
                        if ($null -eq $toolArgs -or @($toolArgs.PSObject.Properties).Count -ne 2 -or
                            $toolArgs.confirm -cne 'READ_VISIBLE_CUBASE_SCREEN' -or $toolArgs.text -isnot [string] -or
                            $toolArgs.text -notmatch '^[A-Za-z0-9_ -]{3,64}$' -or $toolArgs.text -notmatch '[A-Za-z0-9]') {
                            Error-Reply $id -32602 'Explicit screen-read confirmation and valid text required'; break
                        }
                        . (Join-Path $PSScriptRoot 'ScreenOcr.ps1')
                        Tool-Text $id (Test-MontagVisibleText $toolArgs.text)
                    }
                    'cubase_confirm_add_track' {
                        if ($null -eq $toolArgs -or $toolArgs.mode -isnot [string] -or $toolArgs.confirm -isnot [string]) { Error-Reply $id -32602 'Invalid confirmation'; break }
                        $n = @($toolArgs.PSObject.Properties).Count
                        if ($toolArgs.mode -ceq 'prepare' -and $toolArgs.confirm -ceq 'PREVIEW_TEST_TRACK_DIALOG' -and $n -eq 2) {
                            $script:montagClickToken = $null
                            . (Join-Path $PSScriptRoot 'ScreenOcr.ps1')
                            . (Join-Path $PSScriptRoot 'AddTrackClick.ps1')
                            $preview = Test-MontagClickTarget $false
                            if ($preview.status -eq 'ready_for_confirmation') {
                                $preview.status = 'preview_complete_click_disabled'
                                $preview.message = 'Предварительная проверка завершена; клик временно отключён.'
                            }
                            Tool-Text $id $preview
                        } elseif ($toolArgs.mode -ceq 'approval_window_test' -and $toolArgs.confirm -ceq 'TEST_APPROVAL_WINDOW_ONLY' -and $n -eq 2) {
                            # Без захвата экрана, OCR, токена, курсора и отправки событий Cubase.
                            $script:montagClickToken = $null
                            . (Join-Path $PSScriptRoot 'ScreenOcr.ps1')
                            . (Join-Path $PSScriptRoot 'AddTrackClick.ps1')
                            Initialize-MontagScreenOcr
                            $dialogTest = Confirm-MontagGuidedClick $true
                            Tool-Text $id @{ status = 'dialog_test_complete'; clickAttempted = $false; confirmation = $dialogTest }
                        } elseif ($toolArgs.mode -ceq 'local_guided' -and $toolArgs.confirm -ceq 'LOCAL_SINGLE_NEXUS_TRACK' -and $n -eq 3 -and $toolArgs.code -is [string] -and $toolArgs.code -cmatch '^[0-9a-f]{32}$') {
                            if ($script:usedTrackCodes.Count -ge 128 -or -not $script:usedTrackCodes.Add($toolArgs.code)) {
                                Tool-Text $id @{ status = 'stopped'; clickAttempted = $false; reason = 'Код уже использован или лимит попыток исчерпан.' }; break
                            }
                            $overallClock = [System.Diagnostics.Stopwatch]::StartNew()
                            . (Join-Path $PSScriptRoot 'ScreenOcr.ps1')
                            . (Join-Path $PSScriptRoot 'AddTrackClick.ps1')
                            . (Join-Path $PSScriptRoot 'TrackApprovalLink.ps1')
                            $preview = Test-MontagClickTarget $false
                            if ($preview.status -ne 'ready_for_confirmation') { Tool-Text $id $preview; break }
                            if ($overallClock.ElapsedMilliseconds -ge 20000) { Tool-Text $id @{ status = 'stopped'; clickAttempted = $false; reason = 'Время предварительной проверки истекло.' }; break }
                            $consent = Request-MontagOneClickApproval $toolArgs.code
                            if ($consent.approved -ne $true) { Tool-Text $id @{ status = 'stopped'; clickAttempted = $false; reason = $consent.reason }; break }
                            Tool-Text $id (Test-MontagClickTarget $true $overallClock)
                        } elseif ($toolArgs.mode -ceq 'guided' -or $toolArgs.mode -ceq 'click') {
                            $script:montagClickToken = $null
                            Tool-Text $id @{ status = 'disabled'; clickAttempted = $false; reason = 'Нажатие временно отключено до проверки видимого окна разрешения.' }
                        } else { Error-Reply $id -32602 'Invalid mode or explicit confirmation'; break }
                    }
                    'cubase_local_confirmation_link_test' {
                        if ($null -eq $toolArgs -or @($toolArgs.PSObject.Properties).Count -ne 2 -or
                            $toolArgs.confirm -cne 'TEST_LOCAL_CONFIRMATION_LINK' -or $toolArgs.code -isnot [string] -or
                            $toolArgs.code -cnotmatch '^[0-9a-f]{32}$') {
                            Error-Reply $id -32602 'Explicit local link test confirmation and valid code required'; break
                        }
                        . (Join-Path $PSScriptRoot 'LocalApprovalLink.ps1')
                        Tool-Text $id (Test-MontagLocalApprovalLink $toolArgs.code)
                    }
                    'midi_remote_probe' {
                        if ($null -eq $toolArgs -or @($toolArgs.PSObject.Properties).Count -ne 1 -or $toolArgs.confirm -ne 'EMPTY_PROJECT_READY') {
                            Error-Reply $id -32602 'Explicit empty-project confirmation required'; break
                        }
                        # Не пробуем MIDI, когда открыто несколько процессов Cubase или версия не определена.
                        $cubase = @(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue)
                        if ($cubase.Count -ne 1 -or $cubase[0].ProcessName -notin @('Cubase 15','Cubase15','Cubase 16','Cubase16') -or $cubase[0].MainWindowHandle -eq [IntPtr]::Zero) {
                            Tool-Text $id @{ status = 'cubase_not_ready'; repliesMatched = $false; detail = 'Нужно ровно одно открытое окно Cubase 15 или 16; закройте остальные процессы Cubase.' }; break
                        }
                        if (-not ('MontagMidiLink' -as [type])) { Add-Type -Path (Join-Path $PSScriptRoot 'MidiLink.cs') }
                        Tool-Text $id ([MontagMidiLink]::Probe())
                    }
                    default { Error-Reply $id -32602 'Unknown tool' }
                }
            }
            default { Error-Reply $id -32601 'Method not found' }
        }
    } catch {
        # Не отдаём клиенту пути файлов или конфиденциальные технические подробности.
        if ($request.method -eq 'tools/call' -and $request.params.name -eq 'cubase_confirm_add_track' -and $request.params.arguments.mode -ceq 'approval_window_test') { Tool-Text $id @{ status = 'diagnostic_error'; clickAttempted = $false; error = 'Окно проверки не удалось открыть.' } $true }
        elseif ($request.method -eq 'tools/call' -and $request.params.name -eq 'cubase_confirm_add_track') { $script:montagClickToken = $null; Tool-Text $id @{ status = 'uncertain'; trackCreatedVerified = $false; error = 'Попытка прервана или ответ потерян. Если был запрошен режим нажатия, не повторяйте: проверьте Cubase вручную.' } $true }
        elseif ($request.method -eq 'tools/call' -and $request.params.name -eq 'cubase_visible_text_probe') { Tool-Text $id @{ error = 'Не удалось сделать снимок или выполнить OCR Windows.'; details = 'Проверьте открытое окно Cubase и доступность распознавания текста Windows.' } $true }
        elseif ($request.method -eq 'tools/call') { Tool-Text $id @{ error = 'Не удалось выполнить локальную проверку Windows.'; details = 'Проверьте, что сервер запущен на Windows и порты доступны.' } $true }
        else { Error-Reply $id -32603 'Internal error' }
    }
}
$writer.Dispose()
$reader.Dispose()
