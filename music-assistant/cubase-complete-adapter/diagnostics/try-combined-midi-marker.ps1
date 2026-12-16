# EXPERIMENTAL desktop input: at most two click attempts and one fixed marker typing attempt.
# Runs three separately hash-checked local test scripts once, in order. No Enter or intentional track creation.
# This does not independently verify MIDI type, project state, or eliminate focus/coordinate races.
$ErrorActionPreference = 'Stop'
$probeDir = 'F:\CubaseMCP-build-test'
$childPowerShell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$stages = @(
    [PSCustomObject]@{
        Label = '1: focus quantity';
        Path = (Join-Path $probeDir 'try-focus-count-1e4ea44.ps1');
        Hash = '92b76fb7284ddea8a84f86de14bbec89867160dfb62f8fd16e92edfb07a56296';
        Evidence = 'One left click was sent. Focus geometry matched the observed count field and its text was exactly 1.'
    },
    [PSCustomObject]@{
        Label = '2: focus name';
        Path = (Join-Path $probeDir 'try-focus-name-8fdf88d.ps1');
        Hash = '6cb7612c58c48b6417149de853c876eabfcdf051dae3afa51c6a618cbba8d0d3';
        Evidence = 'One left click was sent. Focus geometry matched the observed Name field and its text was empty.'
    },
    [PSCustomObject]@{
        Label = '3: type fixed marker';
        Path = (Join-Path $probeDir 'try-type-marker-914f15d.ps1');
        Hash = '07046747cfbcac1821cfa1467446e0058b47a89d8918e932aedb1d2f6353bf2b';
        Evidence = 'Fixed marker sent once and read back exactly from the focused Name-like field.'
    }
)
function Assert-ProbeHash($stage) {
    if (-not (Test-Path -LiteralPath $stage.Path -PathType Leaf)) { throw ("Missing probe: {0}" -f $stage.Label) }
    $actual = (Get-FileHash -LiteralPath $stage.Path -Algorithm SHA256 -ErrorAction Stop).Hash
    if ($actual -ne $stage.Hash) { throw ("Probe hash mismatch: {0}" -f $stage.Label) }
}
try {
    if (-not (Test-Path -LiteralPath $childPowerShell -PathType Leaf)) { throw 'Windows PowerShell executable not found.' }
    foreach ($stage in $stages) { Assert-ProbeHash $stage }
    Write-Host 'EXPERIMENT: two possible clicks and one fixed marker. No Enter or intentional track creation.'
    Write-Host 'Use only in a disposable project with a manually confirmed MIDI dialog, empty Name, and count 1.'
    Write-Host 'Focus the Name field during stage 1 countdown, then do not touch mouse or keyboard.'
    Write-Host 'Each click stage includes its own 10-second abort window after the pointer moves.'
    Write-Host 'To abort, switch away from Cubase and remain there. Inspect the result; do not retry blindly.'
    foreach ($stage in $stages) {
        Assert-ProbeHash $stage
        Write-Host ("=== {0} ===" -f $stage.Label)
        $lines = New-Object 'System.Collections.Generic.List[string]'
        & $childPowerShell -NoProfile -ExecutionPolicy Bypass -File $stage.Path 2>&1 | ForEach-Object {
            $line = [string]$_
            $lines.Add($line)
            Write-Host $line
        }
        $childExitCode = $LASTEXITCODE
        $matches = @($lines | Where-Object { $_ -ceq $stage.Evidence })
        $failures = @($lines | Where-Object { $_ -match 'Experiment stopped:|effect is unknown|No click was attempted|No typing was attempted' })
        if ($childExitCode -ne 0 -or $matches.Count -ne 1 -or $failures.Count -ne 0) {
            throw ("Stage did not provide expected success evidence: {0}; subsequent stages were not started." -f $stage.Label)
        }
        Write-Host ("Stage evidence received: {0}" -f $stage.Label)
    }
    Write-Host 'All three stage evidence messages were received. No Enter was sent by these probes.'
    Write-Host 'This does not verify track type, general input safety, project state, or track creation.'
} catch {
    Write-Host ("Combined experiment stopped: {0}" -f $_.Exception.Message)
    Write-Host 'Inspect Cubase. A previous input may have been applied. Do not retry automatically.'
}
