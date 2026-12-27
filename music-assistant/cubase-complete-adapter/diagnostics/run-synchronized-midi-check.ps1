# Experimental Windows-only coordinated one-shot diagnostic. Explicit user permission is required.
# No track, plugin, send, or project mutation is requested. Reloading MIDI Remote is manual.
# Restore is guarded and best effort; abrupt PowerShell termination can bypass finally.
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$NodeExe,
    [Parameter(Mandatory = $true)][string]$ProbeStage,
    [Parameter(Mandatory = $true)][string]$Driver,
    [switch]$Authorized
)
$ErrorActionPreference = 'Stop'
if (-not $Authorized) { throw 'Explicit authorization is required.' }
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Windows is required.' }

$originalHash = '8909d96c973c262c01d8640eb835d7509fd3bc4db8312258302df4294abef1b8'
$probeHash = '465296ab4d0639e964df5240dbf5cf2e70cf025a9cc1f3cbfd97addc70c01b45'
$nodeHash = '77bdff912b1c569b3e693fe126f619337c3e9d73dafbc4d0bf1d4f1f6a145761'
$candidate = Join-Path $ProbeStage 'hello-only-NOT-INSTALLABLE.txt'
$backup = Join-Path $ProbeStage 'synchronized-original-before.backup'
$probeBackup = Join-Path $ProbeStage 'synchronized-probe-before-restore.backup'
$marker = Join-Path $ProbeStage 'synchronized-query-once.marker'
$result = Join-Path $ProbeStage 'synchronized-status-result.json'
$complete = Join-Path $ProbeStage 'synchronized-result-complete.marker'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$serverScript = Join-Path $PSScriptRoot 'midi-synchronized-monitor-server.mjs'
$serverProc = $null
$tmp = $null
$replacementAttempted = $false
$installed = $false
$pathsClear = $false
$failure = $null

try {
    foreach ($p in @($NodeExe, $ProbeStage, $Driver)) {
        if ($p -notmatch '^[A-Za-z]:\\') { throw 'Only absolute local drive paths are allowed.' }
    }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $NodeExe).Hash -ne $nodeHash) { throw 'Node hash mismatch.' }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $Driver).Hash -ne $originalHash) { throw 'Original driver hash mismatch.' }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $candidate).Hash -ne $probeHash) { throw 'Probe hash mismatch.' }
    if ([IO.Path]::GetPathRoot($Driver) -ne [IO.Path]::GetPathRoot($backup)) { throw 'Driver and backup are on different volumes.' }
    foreach ($p in @($backup, $probeBackup, $marker, $result, $complete)) {
        if (Test-Path -LiteralPath $p) { throw 'A backup, result, or one-shot marker already exists. Do not retry.' }
    }
    $pathsClear = $true
    foreach ($p in @($ProbeStage, $Driver, $candidate)) {
        if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'A selected path is a reparse point.' }
    }

    Push-Location $root
    try {
        foreach ($test in @(
            'tests/cubase-midi-observation-sync-offline.mjs',
            'tests/cubase-midi-synchronized-ui-offline.mjs',
            'tests/cubase-midi-synchronized-server-offline.mjs',
            'tests/cubase-midi-synchronized-integration-offline.mjs',
            'tests/cubase-midi-passive-monitor-offline.mjs',
            'tests/cubase-midi-passive-real-encoder-offline.mjs',
            'tests/cubase-midi-passive-ui-offline.mjs',
            'tests/cubase-midi-passive-server-offline.mjs',
            'tests/cubase-live-mcp-broker-diagnostics.mjs'
        )) {
            & $NodeExe $test
            if ($LASTEXITCODE -ne 0) { throw "Mock test failed: $test" }
        }
    }
    finally { Pop-Location }

    $work = Join-Path $env:TEMP ('montag-synchronized-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $work | Out-Null
    $serverOut = Join-Path $work 'server-out.txt'
    $serverErr = Join-Path $work 'server-error.txt'
    $arguments = '"' + $serverScript + '" --authorized-synchronized-one-shot "' + $ProbeStage + '"'
    $serverProc = Start-Process -FilePath $NodeExe -ArgumentList $arguments -WindowStyle Hidden -PassThru -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr
    $readyPattern = '^Local only: http://127\.0\.0\.1:[0-9]+/$'
    if ('Local only: http://127.0.0.1:12345/' -notmatch $readyPattern -or
        'Local only: http://127X0X0X1:12345/' -match $readyPattern) { throw 'Local server readiness check failed.' }
    $line = ''
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 250
        if (Test-Path -LiteralPath $serverOut) {
            $line = Get-Content -LiteralPath $serverOut -Raw -ErrorAction SilentlyContinue
            if ($line -and $line.Trim() -match $readyPattern) { break }
        }
        if ($serverProc.HasExited) { break }
    }
    if (-not $line -or $line.Trim() -notmatch $readyPattern) { throw 'Local server failed to start; no MIDI query was initiated.' }

    # Recheck immediately before touching the driver; no overwrite if a guard changes.
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $Driver).Hash -ne $originalHash) { throw 'Original driver changed before installation.' }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $candidate).Hash -ne $probeHash) { throw 'Probe changed before installation.' }
    if (Test-Path -LiteralPath $backup) { throw 'Backup path appeared before installation.' }
    $tmp = Join-Path (Split-Path -Parent $Driver) ('.montag-sync-' + [guid]::NewGuid().ToString('N') + '.tmp')
    $bytes = [IO.File]::ReadAllBytes($candidate)
    $stream = [IO.File]::Open($tmp, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $stream.Write($bytes, 0, $bytes.Length); $stream.Flush($true) }
    finally { $stream.Dispose() }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash -ne $probeHash) { throw 'Temporary file hash mismatch.' }
    $replacementAttempted = $true
    [IO.File]::Replace($tmp, $Driver, $backup)
    $installed = $true
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $Driver).Hash -ne $probeHash -or
        (Get-FileHash -Algorithm SHA256 -LiteralPath $backup).Hash -ne $originalHash) { throw 'Installation verification failed.' }

    Write-Host 'INSTALL_OK: diagnostic file installed; original backup verified.'
    Write-Host $line.Trim()
    Write-Host 'Reload MIDI Remote once and close its manager.'
    Write-Host 'Open the local URL in Edge or Chrome; click Open monitor and allow SysEx.'
    Write-Host 'When ready, click the ONE query button within 60 seconds; wait for the page result.'
    Write-Host 'Copy the complete page result for reporting, then close the browser tab.'
    Write-Host 'If anything fails, do not retry; close the tab and return here to restore.'
    # A unique confirmation prevents buffered newlines from silently ending the live observation.
    $restoreCode = 'RESTORE-' + [guid]::NewGuid().ToString('N').Substring(0, 6).ToUpperInvariant()
    do {
        $answer = Read-Host ("Type $restoreCode to restore after closing the tab")
        if ($null -eq $answer) { throw 'Console input closed; restoring.' }
        if ($answer -ne $restoreCode) { Write-Host 'RESTORE_CONFIRMATION_REQUIRED: type the displayed code, not just Enter.' }
    } while ($answer -ne $restoreCode)
}
catch {
    $failure = $_.Exception.Message
    Write-Warning ('STOP: ' + $failure + ' Do not repeat the query.')
}
finally {
    # A reserved query can still be in flight. Wait briefly for its saved result before restoration.
    if ($pathsClear -and (Test-Path -LiteralPath $marker)) {
        for ($i = 0; $i -lt 50; $i++) {
            if (Test-Path -LiteralPath $complete) { break }
            if ($serverProc -and $serverProc.HasExited) { break }
            Start-Sleep -Seconds 1
        }
        if (-not (Test-Path -LiteralPath $complete)) {
            Write-Warning 'Query result is missing or incomplete; outcome is unknown. Do not retry.'
        }
    }
    if ($serverProc) {
        try { if (-not $serverProc.HasExited) { $serverProc.Kill(); [void]$serverProc.WaitForExit(5000) } }
        catch { Write-Warning 'Local server shutdown not confirmed.' }
    }
    if ($installed -and -not (Test-Path -LiteralPath $complete)) {
        Write-Warning 'No completed result. Query outcome may be unknown. Do not retry.'
    }
    try {
        if ($replacementAttempted) {
            $current = (Get-FileHash -Algorithm SHA256 -LiteralPath $Driver).Hash
            if ($current -eq $originalHash) {
                Write-Host 'RESTORE_OK: original file is already on disk.'
            }
            else {
                if ($current -ne $probeHash) { throw 'Current driver hash unexpectedly changed.' }
                if ((Get-FileHash -Algorithm SHA256 -LiteralPath $backup).Hash -ne $originalHash) { throw 'Original backup hash mismatch.' }
                if (Test-Path -LiteralPath $probeBackup) { throw 'Probe backup path already exists.' }
                $tmp = Join-Path (Split-Path -Parent $Driver) ('.montag-restore-' + [guid]::NewGuid().ToString('N') + '.tmp')
                $bytes = [IO.File]::ReadAllBytes($backup)
                $stream = [IO.File]::Open($tmp, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
                try { $stream.Write($bytes, 0, $bytes.Length); $stream.Flush($true) }
                finally { $stream.Dispose() }
                if ((Get-FileHash -Algorithm SHA256 -LiteralPath $tmp).Hash -ne $originalHash) { throw 'Restore temporary file hash mismatch.' }
                [IO.File]::Replace($tmp, $Driver, $probeBackup)
                if ((Get-FileHash -Algorithm SHA256 -LiteralPath $Driver).Hash -ne $originalHash -or
                    (Get-FileHash -Algorithm SHA256 -LiteralPath $probeBackup).Hash -ne $probeHash) { throw 'Restore verification failed.' }
                Write-Host 'RESTORE_OK: original file restored and verified.'
            }
            if ($installed) { Write-Host 'Capture the Cubase console BEFORE reloading. Then reload MIDI Remote once.' }
        }
        else { Write-Host 'ORIGINAL_UNCHANGED: no replacement was attempted.' }
    }
    catch {
        Write-Warning ('RESTORE_NOT_CONFIRMED: ' + $_.Exception.Message + ' Do not reload; report this output.')
        if (Test-Path -LiteralPath $Driver) { Write-Host ('Driver hash: ' + (Get-FileHash -Algorithm SHA256 -LiteralPath $Driver).Hash) }
        if (Test-Path -LiteralPath $backup) { Write-Host ('Backup hash: ' + (Get-FileHash -Algorithm SHA256 -LiteralPath $backup).Hash) }
    }
    finally {
        if ($tmp -and (Test-Path -LiteralPath $tmp)) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
    }
    if ($pathsClear -and (Test-Path -LiteralPath $complete) -and (Test-Path -LiteralPath $result)) {
        Write-Host ('Saved status result: ' + $result)
        Get-Content -LiteralPath $result
    }
    if ($failure) { Write-Warning 'The run stopped; no automatic retry is permitted.' }
}
