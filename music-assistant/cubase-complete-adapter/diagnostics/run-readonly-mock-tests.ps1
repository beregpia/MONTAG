# Offline-only tests. Runs the bundled fake stdio server, never Cubase or a real MCP server.
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '../../..'
Push-Location $root
try {
    $node = Get-Command node -CommandType Application -ErrorAction Stop
    $v = & $node.Source --version
    if ($LASTEXITCODE -ne 0 -or $v -notmatch '^v(\d+)\.') { throw 'Cannot determine Node.js version.' }
    if ([int]$Matches[1] -lt 18) { throw 'Node.js 18 or newer is required. Nothing was installed.' }
    Write-Host "Node: $v"
    foreach ($test in @('tests/cubase-readonly-mcp-gate.mjs', 'tests/cubase-readonly-mcp-gate-failures.mjs', 'tests/cubase-fx-dialog-ocr-offline.mjs', 'tests/cubase-live-readonly-project-check.mjs', 'tests/cubase-live-broker-midi-diagnostics.mjs', 'tests/cubase-live-mcp-broker-diagnostics.mjs')) {
        & $node.Source $test
        if ($LASTEXITCODE -ne 0) { throw "Test failed: $test" }
    }
    Write-Host 'PASS: mock-only tests. No Cubase, real MCP server, MIDI, network or GUI input.'
} finally { Pop-Location }
