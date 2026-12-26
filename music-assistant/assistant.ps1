# MONTAG: локальный наблюдатель Cubase. Только чтение; без сетевых функций.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CubaseWindows {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[void][CubaseWindows]::SetProcessDPIAware()
[System.Windows.Forms.Application]::EnableVisualStyles()

$script:snapshot = $null
$script:pendingHandle = [IntPtr]::Zero
$script:countdown = 0
$script:report = ''

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Музыкальный помощник — Cubase (пробник)'
$form.Size = New-Object System.Drawing.Size(1000, 740)
$form.MinimumSize = New-Object System.Drawing.Size(760, 580)
$form.StartPosition = 'CenterScreen'
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)

$layout = New-Object System.Windows.Forms.TableLayoutPanel
$layout.Dock = 'Fill'
$layout.Padding = New-Object System.Windows.Forms.Padding(10)
$layout.ColumnCount = 1
$layout.RowCount = 6
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::Percent, 100))) | Out-Null
$layout.RowStyles.Add((New-Object System.Windows.Forms.RowStyle([System.Windows.Forms.SizeType]::AutoSize))) | Out-Null
$form.Controls.Add($layout)

$intro = New-Object System.Windows.Forms.Label
$intro.AutoSize = $true
$intro.MaximumSize = New-Object System.Drawing.Size(920, 0)
$intro.Text = 'Пробник читает доступные элементы и текст со снимка Cubase. Он не меняет проект, не слушает звук и не подключается к интернету. Откройте копию проекта в Cubase.'
$layout.Controls.Add($intro, 0, 0)

$bar = New-Object System.Windows.Forms.FlowLayoutPanel
$bar.Dock = 'Fill'; $bar.AutoSize = $true; $bar.WrapContents = $true
$layout.Controls.Add($bar, 0, 1)
$windows = New-Object System.Windows.Forms.ComboBox
$windows.DropDownStyle = 'DropDownList'; $windows.Width = 410
$bar.Controls.Add($windows)
function New-Button([string]$caption, [System.Windows.Forms.Control]$parent) {
    $b = New-Object System.Windows.Forms.Button
    $b.Text = $caption; $b.AutoSize = $true; $b.MinimumSize = New-Object System.Drawing.Size(0, 32)
    $parent.Controls.Add($b)
    return $b
}
$refresh = New-Button 'Найти Cubase' $bar
$inspect = New-Button 'Посмотреть элементы' $bar
$capture = New-Button 'Снимок окна' $bar

$hint = New-Object System.Windows.Forms.Label
$hint.AutoSize = $true
$hint.MaximumSize = New-Object System.Drawing.Size(920, 0)
$hint.Text = 'Снимок делается только по кнопке: после нажатия за 5 секунд переключитесь в Cubase. Всё, что перекрывает его окно, тоже может попасть на снимок.'
$layout.Controls.Add($hint, 0, 2)

$actions = New-Object System.Windows.Forms.FlowLayoutPanel
$actions.Dock = 'Fill'; $actions.AutoSize = $true; $actions.WrapContents = $true
$layout.Controls.Add($actions, 0, 3)
$saveReport = New-Button 'Сохранить отчёт…' $actions
$saveImage = New-Button 'Сохранить снимок…' $actions
$readText = New-Button 'Прочитать текст снимка' $actions
$clear = New-Button 'Очистить' $actions

$tabs = New-Object System.Windows.Forms.TabControl
$tabs.Dock = 'Fill'
$reportTab = New-Object System.Windows.Forms.TabPage; $reportTab.Text = 'Доступные элементы'
$imageTab = New-Object System.Windows.Forms.TabPage; $imageTab.Text = 'Снимок'
$tabs.TabPages.Add($reportTab); $tabs.TabPages.Add($imageTab)
$layout.Controls.Add($tabs, 0, 4)
$reportBox = New-Object System.Windows.Forms.TextBox
$reportBox.Multiline = $true; $reportBox.ReadOnly = $true; $reportBox.ScrollBars = 'Both'
$reportBox.WordWrap = $false; $reportBox.Dock = 'Fill'
$reportTab.Controls.Add($reportBox)
$imageBox = New-Object System.Windows.Forms.PictureBox
$imageBox.Dock = 'Fill'; $imageBox.SizeMode = 'Zoom'
$imageTab.Controls.Add($imageBox)
$status = New-Object System.Windows.Forms.Label
$status.AutoSize = $true; $status.MaximumSize = New-Object System.Drawing.Size(920, 0)
$status.Text = 'Откройте Cubase и нажмите «Найти Cubase».'
$layout.Controls.Add($status, 0, 5)

function Refresh-Windows {
    $windows.Items.Clear()
    # Процесс Cubase 15 обычно называется Cubase15; привязка только к имени процесса,
    # а не к названию проекта. Никакие процессы не запускаются и не завершаются.
    $found = @(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero })
    foreach ($p in $found) {
        $item = [PSCustomObject]@{ Label = ("{0} — {1} (PID {2})" -f $p.ProcessName, $p.MainWindowTitle, $p.Id); Handle = $p.MainWindowHandle; Id = $p.Id }
        [void]$windows.Items.Add($item)
    }
    $windows.DisplayMember = 'Label'
    if ($windows.Items.Count -gt 0) { $windows.SelectedIndex = 0; $status.Text = 'Cubase найден. Выберите окно и действие.' }
    else { $status.Text = 'Окно Cubase не найдено. Откройте Cubase с проектом и нажмите «Найти Cubase» ещё раз.' }
}
function Get-SelectedHandle {
    if ($null -eq $windows.SelectedItem) { throw 'Сначала откройте Cubase и выберите его окно.' }
    $item = $windows.SelectedItem
    $process = Get-Process -Id $item.Id -ErrorAction SilentlyContinue
    if ($null -eq $process -or $process.ProcessName -notlike 'Cubase*' -or
        $process.MainWindowHandle -ne $item.Handle -or -not [CubaseWindows]::IsWindow($item.Handle)) {
        throw 'Окно Cubase изменилось или закрылось. Нажмите «Найти Cubase» заново.'
    }
    return [IntPtr]$item.Handle
}
function Show-Error([string]$message) {
    $status.Text = $message
    [void][System.Windows.Forms.MessageBox]::Show($form, $message, 'Музыкальный помощник', 'OK', 'Information')
}

$refresh.Add_Click({ Refresh-Windows })
$inspect.Add_Click({
    try {
        $handle = Get-SelectedHandle
        $status.Text = 'Читаю доступные элементы окна…'
        $form.Refresh()
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
        if ($null -eq $root) { throw 'Windows не предоставила элементы этого окна.' }
        $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
        $queue = New-Object 'System.Collections.Generic.Queue[object]'
        $queue.Enqueue([PSCustomObject]@{ Element = $root; Depth = 0 })
        $lines = New-Object 'System.Collections.Generic.List[string]'
        $lines.Add('Элементы, доступные через Windows UI Automation (не полный состав проекта):')
        $lines.Add('Лимит: 200 элементов, глубина 4. Данные могут быть неполными.')
        $count = 0
        while ($queue.Count -gt 0 -and $count -lt 200) {
            $entry = $queue.Dequeue(); $element = $entry.Element; $depth = $entry.Depth
            try {
                $current = $element.Current
                $name = [string]$current.Name
                if ($name.Length -gt 200) { $name = $name.Substring(0, 200) + '…' }
                $name = $name.Replace("`r", ' ').Replace("`n", ' ')
                $kind = [string]$current.LocalizedControlType
                if ([string]::IsNullOrWhiteSpace($kind)) { $kind = 'элемент' }
                $lines.Add(('  ' * $depth) + $kind + $(if ($name) { ': ' + $name } else { ' (без названия)' }))
                $count++
                if ($depth -lt 4) {
                    $child = $walker.GetFirstChild($element)
                    $siblings = 0
                    while ($null -ne $child -and $siblings -lt 200 -and ($queue.Count + $count) -lt 200) {
                        $queue.Enqueue([PSCustomObject]@{ Element = $child; Depth = $depth + 1 })
                        $child = $walker.GetNextSibling($child); $siblings++
                    }
                }
            } catch { $lines.Add(('  ' * $depth) + '(элемент недоступен)') }
        }
        $lines.Add('')
        $lines.Add('Это не MIDI, не содержимое .cpr и не анализ звука. Cubase может не отдавать названия дорожек через Windows.')
        $script:report = $lines -join "`r`n"
        $reportBox.Text = $script:report
        $tabs.SelectedTab = $reportTab
        $status.Text = "Готово: прочитано элементов — $count. Отчёт пока только в памяти."
    } catch { Show-Error ("Не удалось прочитать окно: " + $_.Exception.Message) }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 1000
$capture.Add_Click({
    try {
        $script:pendingHandle = Get-SelectedHandle
        if ([CubaseWindows]::IsIconic($script:pendingHandle)) { throw 'Разверните окно Cubase перед снимком.' }
        $script:countdown = 5
        $capture.Enabled = $false
        $status.Text = 'За 5 секунд переключитесь в Cubase. Снимок не сохранится на диск автоматически.'
        $timer.Start()
    } catch { Show-Error $_.Exception.Message }
})
$timer.Add_Tick({
    $script:countdown--
    $status.Text = "Переключитесь в Cubase. Снимок через $($script:countdown) с…"
    if ($script:countdown -gt 0) { return }
    $timer.Stop(); $capture.Enabled = $true
    try {
        $handle = Get-SelectedHandle
        if ($handle -ne $script:pendingHandle -or [CubaseWindows]::IsIconic($handle) -or [CubaseWindows]::GetForegroundWindow() -ne $handle) {
            throw 'Снимок отменён: выбранное окно Cubase не было на переднем плане. Повторите и переключитесь в Cubase.'
        }
        $rect = New-Object CubaseWindows+RECT
        if (-not [CubaseWindows]::GetWindowRect($handle, [ref]$rect)) { throw 'Не удалось определить границы окна Cubase.' }
        $width = $rect.Right - $rect.Left; $height = $rect.Bottom - $rect.Top
        if ($width -le 0 -or $height -le 0 -or $width -gt 10000 -or $height -gt 10000) { throw 'Недопустимый размер окна.' }
        $windowRect = New-Object System.Drawing.Rectangle($rect.Left, $rect.Top, $width, $height)
        $screen = [System.Windows.Forms.Screen]::FromHandle($handle)
        # Развёрнутые окна Windows иногда выступают за край экрана на несколько пикселей.
        $visible = [System.Drawing.Rectangle]::Intersect($windowRect, $screen.Bounds)
        if ($visible.Width -le 0 -or $visible.Height -le 0) { throw 'Окно Cubase не видно на экране.' }
        $bitmap = New-Object System.Drawing.Bitmap($visible.Width, $visible.Height)
        try {
            $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
            try { $graphics.CopyFromScreen($visible.Left, $visible.Top, 0, 0, $bitmap.Size) } finally { $graphics.Dispose() }
        } catch { $bitmap.Dispose(); throw }
        $old = $script:snapshot
        $script:snapshot = $bitmap; $imageBox.Image = $bitmap
        if ($null -ne $old) { $old.Dispose() }
        $tabs.SelectedTab = $imageTab
        $status.Text = 'Снимок готов и хранится только в памяти. Проверьте, нет ли на нём личной информации.'
        $form.Activate()
    } catch { Show-Error ("Снимок не сделан: " + $_.Exception.Message) }
})
# OCR использует только встроенный в Windows распознаватель. PNG находится в памяти,
# даже временный файл на диске не создаётся. Это не зрительная модель и не чтение MIDI.
function Invoke-WinRtOperation($operation, [Type]$resultType) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
        $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    if ($null -eq $method) { throw 'Не найден механизм ожидания Windows Runtime.' }
    $task = $method.MakeGenericMethod($resultType).Invoke($null, @($operation))
    return $task.GetAwaiter().GetResult()
}
function Read-SnapshotText([System.Drawing.Bitmap]$image) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
    $languages = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
    # Интерфейс может быть русским, а имена дорожек — английскими.
    $chosen = @()
    foreach ($prefix in @('ru', 'en')) {
        $lang = $languages | Where-Object { $_.LanguageTag -match ('^' + $prefix + '(-|$)') } | Select-Object -First 1
        if ($null -ne $lang) { $chosen += $lang }
    }
    if ($chosen.Count -eq 0) {
        throw 'В Windows не найдены установленные языки распознавания русского или английского текста. Помощник ничего не устанавливает автоматически.'
    }
    if ($image.Width -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension -or $image.Height -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension) {
        throw 'Снимок слишком большой для распознавателя Windows.'
    }
    $memory = New-Object System.IO.MemoryStream
    $randomStream = $null
    $softwareBitmap = $null
    try {
        $image.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
        $memory.Position = 0
        $randomStream = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
        $decoder = Invoke-WinRtOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($randomStream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $softwareBitmap = Invoke-WinRtOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $output = New-Object 'System.Collections.Generic.List[string]'
        foreach ($lang in $chosen) {
            $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
            if ($null -eq $engine) { continue }
            $result = Invoke-WinRtOperation ($engine.RecognizeAsync($softwareBitmap)) ([Windows.Media.Ocr.OcrResult])
            $output.Add(('Язык распознавания: ' + $lang.LanguageTag))
            if ([string]::IsNullOrWhiteSpace($result.Text)) { $output.Add('(текст не распознан)') }
            else { foreach ($line in $result.Lines) { $output.Add($line.Text) } }
            $output.Add('')
        }
        if ($output.Count -eq 0) { throw 'Не удалось запустить установленный распознаватель Windows.' }
        return ($output -join "`r`n")
    } finally {
        if ($null -ne $softwareBitmap) { $softwareBitmap.Dispose() }
        if ($null -ne $randomStream) { $randomStream.Dispose() }
        $memory.Dispose()
    }
}
$readText.Add_Click({
    if ($null -eq $script:snapshot) { Show-Error 'Сначала нажмите «Снимок окна» и переключитесь в Cubase.'; return }
    try {
        $status.Text = 'Распознаю видимый текст локально средствами Windows…'
        $form.Refresh()
        $text = Read-SnapshotText $script:snapshot
        $script:report = "ТЕКСТ СО СНИМКА (только видимая часть экрана; возможны ошибки):`r`n`r`n" + $text
        $reportBox.Text = $script:report
        $tabs.SelectedTab = $reportTab
        $status.Text = 'Готово. Это надписи на изображении, не список всех дорожек и не ноты MIDI.'
    } catch {
        Show-Error ("Не удалось распознать снимок: " + $_.Exception.Message)
    }
})
function Get-SaveDialog([string]$filter, [string]$filename) {
    $dialog = New-Object System.Windows.Forms.SaveFileDialog
    $dialog.Filter = $filter; $dialog.FileName = $filename
    if (Test-Path -LiteralPath 'F:\') { $dialog.InitialDirectory = 'F:\' }
    return $dialog
}
$saveReport.Add_Click({
    if (-not $script:report) { Show-Error 'Сначала прочитайте элементы или текст снимка.'; return }
    $dialog = Get-SaveDialog 'Текстовый файл (*.txt)|*.txt' 'cubase-отчёт.txt'
    try {
        if ($dialog.ShowDialog($form) -eq [System.Windows.Forms.DialogResult]::OK) {
            [System.IO.File]::WriteAllText($dialog.FileName, $script:report, (New-Object System.Text.UTF8Encoding($true)))
            $status.Text = 'Отчёт сохранён. Он может содержать название проекта и дорожек.'
        }
    } catch { Show-Error ("Не удалось сохранить отчёт: " + $_.Exception.Message) } finally { $dialog.Dispose() }
})
$saveImage.Add_Click({
    if ($null -eq $script:snapshot) { Show-Error 'Сначала нажмите «Снимок окна».'; return }
    $dialog = Get-SaveDialog 'Изображение PNG (*.png)|*.png' 'cubase-снимок.png'
    try {
        if ($dialog.ShowDialog($form) -eq [System.Windows.Forms.DialogResult]::OK) {
            $script:snapshot.Save($dialog.FileName, [System.Drawing.Imaging.ImageFormat]::Png)
            $status.Text = 'Снимок сохранён. Перед передачей проверьте личные данные.'
        }
    } catch { Show-Error ("Не удалось сохранить снимок: " + $_.Exception.Message) } finally { $dialog.Dispose() }
})
$clear.Add_Click({
    $script:report = ''; $reportBox.Clear(); $imageBox.Image = $null
    if ($null -ne $script:snapshot) { $script:snapshot.Dispose(); $script:snapshot = $null }
    $status.Text = 'Отчёт и снимок удалены из памяти. Сохранённые вручную файлы не удалялись.'
})
$form.Add_FormClosed({
    $timer.Stop(); $timer.Dispose()
    if ($null -ne $script:snapshot) { $imageBox.Image = $null; $script:snapshot.Dispose(); $script:snapshot = $null }
})
Refresh-Windows
[void]$form.ShowDialog()
$form.Dispose()
