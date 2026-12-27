# Offline-only fixture rehearsal for the experimental wrapper. No Cubase, MIDI, HTTP, Node, or real driver.
# The transformed copy is only used with freshly-created synthetic files under a new temp directory.
$ErrorActionPreference = 'Stop'
$expectedSourceHash = '6e67e8794c0808a04cea102accb31ecf772933efd36d697ebae3c99e61304e05'
$source = Join-Path $PSScriptRoot 'run-synchronized-midi-check.ps1'
if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) { throw 'Windows required.' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $source).Hash -ne $expectedSourceHash) { throw 'Draft source hash mismatch.' }

function Replace-Once([string]$Text, [string]$Old, [string]$New) {
    $first = $Text.IndexOf($Old, [StringComparison]::Ordinal)
    if ($first -lt 0 -or $Text.IndexOf($Old, $first + $Old.Length, [StringComparison]::Ordinal) -ge 0) {
        throw 'Expected unique test transformation not found.'
    }
    return $Text.Substring(0, $first) + $New + $Text.Substring($first + $Old.Length)
}
$draft = [IO.File]::ReadAllText($source)
$start = $draft.IndexOf('    Push-Location $root', [StringComparison]::Ordinal)
$end = $draft.IndexOf('    # Recheck immediately before touching the driver;', [StringComparison]::Ordinal)
if ($start -lt 0 -or $end -le $start) { throw 'Expected test/server section not found.' }
$section = $draft.Substring($start, $end - $start)
if (([regex]::Matches($section, 'Start-Process')).Count -ne 1 -or -not $section.Contains('& $NodeExe $test')) { throw 'Unexpected server/test section.' }
$draft = $draft.Substring(0, $start) + "    `$line = 'offline fixture, no server'`r`n" + $draft.Substring($end)
if (-not $draft.Contains('if (-not $Authorized)')) { throw 'Expected authorization guard missing.' }
if ($draft -match 'Start-Process|&\s*\$NodeExe|Invoke-WebRequest|Invoke-RestMethod') { throw 'Unexpected process or network invocation.' }

$root = Join-Path $env:TEMP ('montag-synthetic-wrapper-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $root | Out-Null
try {
    foreach ($scenario in @('normal', 'exception', 'external-change')) {
        $dir = Join-Path $root $scenario
        $stage = Join-Path $dir 'stage'
        New-Item -ItemType Directory -Path $stage -Force | Out-Null
        $driver = Join-Path $dir 'synthetic-driver.txt'
        $node = Join-Path $dir 'not-an-executable.txt'
        $candidate = Join-Path $stage 'hello-only-NOT-INSTALLABLE.txt'
        [IO.File]::WriteAllText($driver, 'synthetic original')
        [IO.File]::WriteAllText($candidate, 'synthetic diagnostic')
        [IO.File]::WriteAllText($node, 'not executable')
        $originalHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $driver).Hash
        $probeHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $candidate).Hash
        $nodeHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $node).Hash
        $copy = Replace-Once $draft '8909d96c973c262c01d8640eb835d7509fd3bc4db8312258302df4294abef1b8' $originalHash
        $copy = Replace-Once $copy '465296ab4d0639e964df5240dbf5cf2e70cf025a9cc1f3cbfd97addc70c01b45' $probeHash
        $copy = Replace-Once $copy '77bdff912b1c569b3e693fe126f619337c3e9d73dafbc4d0bf1d4f1f6a145761' $nodeHash
        $prompt = '$answer = Read-Host ("Type $restoreCode to restore after closing the tab")'
        $action = switch ($scenario) {
            'normal' { '$script:offlineReads = 1 + $script:offlineReads; if ($script:offlineReads -lt 3) { $answer = '''' } else { $answer = $restoreCode }' }
            'exception' { 'throw ''SYNTHETIC_EXCEPTION_AFTER_INSTALL''' }
            'external-change' { '[IO.File]::WriteAllText($Driver, ''synthetic external change''); $answer = $restoreCode' }
        }
        $copy = Replace-Once $copy $prompt $action
        $fixtureScript = Join-Path $dir 'synthetic-copy.ps1'
        [IO.File]::WriteAllText($fixtureScript, $copy, [Text.Encoding]::ASCII)
        Write-Host ('SYNTHETIC_SCENARIO: ' + $scenario)
        # Suppress the draft's real-run instructions: these are synthetic files and no reload is wanted.
        $captured = @(& $fixtureScript -NodeExe $node -ProbeStage $stage -Driver $driver -Authorized *>&1)
        $messages = ($captured | Out-String)
        if ($messages -notmatch 'INSTALL_OK') { throw 'Synthetic installation was not verified.' }
        if ($scenario -eq 'normal' -and ([regex]::Matches($messages, 'RESTORE_CONFIRMATION_REQUIRED')).Count -ne 2) { throw 'Synthetic confirmation did not reject two empty inputs.' }
        if ($scenario -eq 'external-change' -and $messages -notmatch 'RESTORE_NOT_CONFIRMED') { throw 'Expected synthetic restore warning missing.' }
        if ($scenario -ne 'external-change' -and $messages -notmatch 'RESTORE_OK') { throw 'Expected synthetic restore confirmation missing.' }
        $backup = Join-Path $stage 'synchronized-original-before.backup'
        $probeBackup = Join-Path $stage 'synchronized-probe-before-restore.backup'
        if (-not (Test-Path -LiteralPath $backup) -or (Get-FileHash -Algorithm SHA256 -LiteralPath $backup).Hash -ne $originalHash) { throw 'Synthetic original backup was not retained.' }
        if ($scenario -eq 'external-change') {
            if ([IO.File]::ReadAllText($driver) -ne 'synthetic external change' -or (Test-Path -LiteralPath $probeBackup)) { throw 'Guard overwrote an unexpected synthetic change.' }
        } else {
            if ((Get-FileHash -Algorithm SHA256 -LiteralPath $driver).Hash -ne $originalHash -or -not (Test-Path -LiteralPath $probeBackup) -or (Get-FileHash -Algorithm SHA256 -LiteralPath $probeBackup).Hash -ne $probeHash) { throw 'Synthetic restore was not verified.' }
        }
        Write-Host ('SYNTHETIC_PASS: ' + $scenario)
    }
    Write-Host 'SYNTHETIC_WRAPPER_TEST_OK: no real driver, MIDI, server, or Node was used.'
    Write-Host ('Synthetic files retained at: ' + $root)
}
catch {
    Write-Host ('SYNTHETIC_WRAPPER_TEST_FAILED: ' + $_.Exception.Message)
    Write-Host ('Synthetic files retained at: ' + $root)
    throw
}
