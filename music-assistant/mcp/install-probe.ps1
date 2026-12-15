$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
    if (@(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue).Count -gt 0) {
        throw 'Сначала закройте Cubase. Проект сохраните и выберите пустой тестовый проект при следующем запуске.'
    }
    $source = Join-Path $PSScriptRoot 'remote\MONTAG_Probe.js'
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw 'Не найден remote\MONTAG_Probe.js рядом с установщиком.' }
    $documents = [Environment]::GetFolderPath('MyDocuments')
    if (-not $documents -or -not (Test-Path -LiteralPath $documents -PathType Container)) { throw 'Папка документов Windows недоступна.' }
    $dir = Join-Path $documents 'Steinberg\Cubase\MIDI Remote\Driver Scripts\Local\MONTAG\Probe'
    $target = Join-Path $dir 'MONTAG_Probe.js'
    Write-Host 'Будет создан только диагностический скрипт MIDI Remote Cubase:'
    Write-Host $target
    Write-Host 'Он не содержит команд управления проектом. Существующие файлы не перезаписываются.'
    $answer = Read-Host 'Чтобы продолжить, введите YES (для отмены нажмите Enter)'
    if ($answer -cne 'YES') { Write-Host 'Установка отменена.'; exit 0 }
    if (Test-Path -LiteralPath $target) {
        $a = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
        $b = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
        if ($a -eq $b) { Write-Host 'Такой же пробник уже установлен; ничего не менялось.'; exit 0 }
        throw 'Файл уже существует и отличается. Чтобы не потерять его, установка отменена.'
    }
    [void][System.IO.Directory]::CreateDirectory($dir)
    $bytes = [System.IO.File]::ReadAllBytes($source)
    $stream = [System.IO.File]::Open($target, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
    try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
    Write-Host 'Готово. Скрипт скопирован. Запустите Cubase с пустым тестовым проектом.'
} catch { Write-Host ('Установка остановлена: ' + $_.Exception.Message); exit 1 }
