# Диагностика доступных элементов открытого окна Cubase, без кликов и изменения проекта.
# Окно должно принадлежать единственному процессу Cubase и быть активным после отсчёта.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MontagDialogForeground {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
}
'@

Write-Host 'Проверка окна Cubase: только чтение доступных названий элементов.'
Write-Host 'Ничего не нажимается и проект не изменяется.'
Write-Host 'Откройте в Cubase пустой тестовый проект и диалог добавления инструментального трека.'
Write-Host 'За 10 секунд переключитесь в Cubase, оставив диалог открытым.'
Write-Host 'Не выбирайте MIDI-порты MONTAG как вход дорожки.'
for ($remaining = 10; $remaining -ge 1; $remaining--) {
    Write-Host ("Осталось секунд: {0}" -f $remaining)
    Start-Sleep -Seconds 1
}

try {
    $cubase = @(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue)
    if ($cubase.Count -ne 1 -or $cubase[0].ProcessName -notin @('Cubase 15','Cubase15','Cubase 16','Cubase16')) {
        throw 'Нужен ровно один запущенный процесс Cubase 15 или 16.'
    }
    $foreground = [MontagDialogForeground]::GetForegroundWindow()
    [uint32]$foregroundPid = 0
    if ($foreground -eq [IntPtr]::Zero) { throw 'Активное окно не найдено.' }
    [void][MontagDialogForeground]::GetWindowThreadProcessId($foreground, [ref]$foregroundPid)
    if ($foregroundPid -ne [uint32]$cubase[0].Id) {
        throw 'Активное окно не принадлежит Cubase. Ничего не прочитано.'
    }
    $root = [System.Windows.Automation.AutomationElement]::FromHandle($foreground)
    if ($null -eq $root) { throw 'Windows не предоставила дерево элементов активного окна.' }
    $views = @(
        [PSCustomObject]@{ Name = 'CONTROL VIEW'; Walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker },
        [PSCustomObject]@{ Name = 'RAW VIEW'; Walker = [System.Windows.Automation.TreeWalker]::RawViewWalker }
    )
    foreach ($view in $views) {
        $walker = $view.Walker
        $queue = New-Object 'System.Collections.Generic.Queue[object]'
        $queue.Enqueue([PSCustomObject]@{ Element = $root; Depth = 0 })
        $clock = [System.Diagnostics.Stopwatch]::StartNew()
        $count = 0
        $errors = 0
        Write-Host ''
        Write-Host ('--- НАЧАЛО СПИСКА: ' + $view.Name + ' ---')
        while ($queue.Count -gt 0 -and $count -lt 60 -and $clock.ElapsedMilliseconds -lt 5000) {
            $item = $queue.Dequeue()
            try {
                $element = $item.Element
                $current = $element.Current
                $name = [string]$current.Name
                $automationId = [string]$current.AutomationId
                $controlType = [string]$current.ControlType.ProgrammaticName
                $name = $name.Replace("`r", ' ').Replace("`n", ' ')
                $automationId = $automationId.Replace("`r", ' ').Replace("`n", ' ')
                if ($name.Length -gt 100) { $name = $name.Substring(0, 100) + '...' }
                if ($automationId.Length -gt 100) { $automationId = $automationId.Substring(0, 100) + '...' }
                $invoke = $false; $value = $false; $selection = $false; $pattern = $null
                try { $invoke = $element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern) } catch { }
                $pattern = $null
                try { $value = $element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern) } catch { }
                $pattern = $null
                try { $selection = $element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern) } catch { }
                Write-Host ("{0} | {1} | name={2} | id={3} | invoke={4} value={5} select={6}" -f $item.Depth, $controlType, $name, $automationId, $invoke, $value, $selection)
                $count++
                if ($item.Depth -lt 5) {
                    $child = $walker.GetFirstChild($element)
                    $siblings = 0
                    while ($null -ne $child -and ($queue.Count + $count) -lt 60 -and $siblings -lt 60 -and $clock.ElapsedMilliseconds -lt 5000) {
                        $queue.Enqueue([PSCustomObject]@{ Element = $child; Depth = $item.Depth + 1 })
                        $child = $walker.GetNextSibling($child)
                        $siblings++
                    }
                }
            } catch { $errors++ }
        }
        Write-Host ('--- КОНЕЦ СПИСКА: ' + $view.Name + ' ---')
        Write-Host ("Элементов: {0}; ошибок чтения: {1}; осталось в очереди: {2}." -f $count, $errors, $queue.Count)
    }
    Write-Host 'Значения полей, звук и проект не читаются; список может быть неполным.'
    Write-Host 'Перед отправкой отчёта скройте личные названия, если они попали в имена элементов.'
} catch {
    Write-Host ('Проверка не выполнена: ' + $_.Exception.Message)
}
