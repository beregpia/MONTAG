# One explicitly authorized synchronized diagnostic cycle. No automatic retry.
[CmdletBinding()]
param([switch]$Authorized)
$ErrorActionPreference = 'Stop'
if (-not $Authorized) { throw 'Explicit authorization required.' }
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Windows required.' }

$runner = Join-Path $PSScriptRoot 'run-synchronized-midi-check.ps1'
$test = Join-Path $PSScriptRoot 'test-synchronized-wrapper-synthetic.ps1'
$runnerHash = '6e67e8794c0808a04cea102accb31ecf772933efd36d697ebae3c99e61304e05'
$testHash = '6b2cb7839d1403cd8200f5cf4999034de91d4660893900342610747c1502863b'
$nodeHash = '77bdff912b1c569b3e693fe126f619337c3e9d73dafbc4d0bf1d4f1f6a145761'
$probeHash = '465296ab4d0639e964df5240dbf5cf2e70cf025a9cc1f3cbfd97addc70c01b45'
$driverHash = '8909d96c973c262c01d8640eb835d7509fd3bc4db8312258302df4294abef1b8'
$oldStage = Join-Path $env:TEMP 'montag-probe-offline-90iKpe'
$oldProbe = Join-Path $oldStage 'hello-only-NOT-INSTALLABLE.txt'
$driver = Join-Path $env:USERPROFILE 'Documents\Steinberg\Cubase\MIDI Remote\Driver Scripts\Local\CBMCP\CompleteBridge\CBMCP_CompleteBridge.js'
$once = Join-Path $oldStage 'synchronized-confirmation-one-shot.once'

try {
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $runner).Hash -ne $runnerHash -or
        (Get-FileHash -Algorithm SHA256 -LiteralPath $test).Hash -ne $testHash) { throw 'Source hash mismatch.' }
    foreach ($file in @($runner, $test)) {
        $tokens = $null; $errors = $null
        [void][System.Management.Automation.Language.Parser]::ParseFile($file, [ref]$tokens, [ref]$errors)
        if ($errors.Count -ne 0) { throw 'PowerShell parser rejected a file.' }
    }
    if ((Get-Item -LiteralPath $oldStage -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Old stage is a reparse point.' }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $oldProbe).Hash -ne $probeHash) { throw 'Original probe hash mismatch.' }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $driver).Hash -ne $driverHash) { throw 'Driver is not the expected original.' }
    if (Test-Path -LiteralPath $once) { throw 'One-shot reservation already exists; do not retry.' }

    $node = $null
    foreach ($folder in @(Get-ChildItem -LiteralPath $env:TEMP -Directory -Filter 'montag-live-*' -ErrorAction SilentlyContinue)) {
        $possible = Join-Path $folder.FullName 'node.exe'
        try {
            if ((Test-Path -LiteralPath $possible -PathType Leaf) -and
                (Get-FileHash -Algorithm SHA256 -LiteralPath $possible).Hash -eq $nodeHash) { $node = $possible; break }
        } catch { }
    }
    $stage = Join-Path $env:TEMP ('montag-confirmation-stage-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $stage | Out-Null
    Copy-Item -LiteralPath $oldProbe -Destination (Join-Path $stage 'hello-only-NOT-INSTALLABLE.txt')
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $stage 'hello-only-NOT-INSTALLABLE.txt')).Hash -ne $probeHash) { throw 'Copied probe hash mismatch.' }
    if (-not $node) {
        $node = Join-Path $stage 'node.exe'
        Invoke-WebRequest -UseBasicParsing -Uri 'https://nodejs.org/dist/v22.15.0/win-x64/node.exe' -OutFile $node
    }
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $node).Hash -ne $nodeHash) { throw 'Node hash mismatch.' }

    Write-Host 'OFFLINE_REHEARSAL: synthetic files only; no Cubase, MIDI or server.'
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $test
    if ($LASTEXITCODE -ne 0) { throw 'Synthetic rehearsal failed; no live run started.' }

    # Reserve once before starting the real orchestrator; retained even if the outcome is unknown.
    $lock = [IO.File]::Open($once, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try {
        $bytes = [Text.Encoding]::ASCII.GetBytes("One authorized run reserved. Do not repeat.`r`n")
        $lock.Write($bytes, 0, $bytes.Length); $lock.Flush($true)
    } finally { $lock.Dispose() }
    Write-Host ('ONE_SHOT_RESERVED: ' + $once)
    Write-Host ('NEW_STAGE: ' + $stage)
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $runner -NodeExe $node -ProbeStage $stage -Driver $driver -Authorized
    Write-Host 'RUN_ENDED: report all output; do not retry.'
} catch {
    Write-Warning ('STOP: ' + $_.Exception.Message + ' Do not retry; report the output.')
    exit 1
}
