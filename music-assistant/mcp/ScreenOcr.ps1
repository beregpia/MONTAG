# Изображение только в памяти; только чтение и поиск указанного текста.
function Initialize-MontagScreenOcr {
    Add-Type -AssemblyName System.Windows.Forms
    Add-Type -AssemblyName System.Drawing
    if (-not ('MontagScreenWindows' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MontagScreenWindows {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
    }
    [void][MontagScreenWindows]::SetProcessDPIAware()
}
function Invoke-MontagWinRtOperation($operation, [Type]$resultType) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
        $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    if ($null -eq $method) { throw 'Не найден механизм ожидания Windows Runtime.' }
    $task = $method.MakeGenericMethod($resultType).Invoke($null, @($operation))
    return $task.GetAwaiter().GetResult()
}
function Read-MontagSnapshotText([System.Drawing.Bitmap]$image) {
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
        $decoder = Invoke-MontagWinRtOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($randomStream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $softwareBitmap = Invoke-MontagWinRtOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $output = New-Object 'System.Collections.Generic.List[string]'
        foreach ($lang in $chosen) {
            $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
            if ($null -eq $engine) { continue }
            $result = Invoke-MontagWinRtOperation ($engine.RecognizeAsync($softwareBitmap)) ([Windows.Media.Ocr.OcrResult])
            foreach ($line in $result.Lines) { $output.Add($line.Text) }
        }
        if ($output.Count -eq 0) { throw 'Не удалось запустить установленный распознаватель Windows.' }
        return ($output -join "`r`n")
    } finally {
        if ($null -ne $softwareBitmap) { $softwareBitmap.Dispose() }
        if ($null -ne $randomStream) { $randomStream.Dispose() }
        $memory.Dispose()
    }
}

function Test-MontagVisibleText([string]$needle) {
    Initialize-MontagScreenOcr
    $cubase = @(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue)
    if ($cubase.Count -ne 1 -or $cubase[0].ProcessName -notin @('Cubase 15','Cubase15','Cubase 16','Cubase16') -or $cubase[0].MainWindowHandle -eq [IntPtr]::Zero) {
        return @{ status = 'cubase_not_ready'; message = 'Нужно ровно одно открытое окно Cubase 15 или 16.' }
    }
    $pidAtStart = $cubase[0].Id
    $handle = $cubase[0].MainWindowHandle
    Start-Sleep -Seconds 10
    $after = @(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue)
    if ($after.Count -ne 1 -or $after[0].Id -ne $pidAtStart -or $after[0].MainWindowHandle -ne $handle -or
        -not [MontagScreenWindows]::IsWindow($handle) -or [MontagScreenWindows]::IsIconic($handle) -or
        [MontagScreenWindows]::GetForegroundWindow() -ne $handle) {
        return @{ status = 'not_captured'; message = 'Активное окно не совпало с исходным окном Cubase. Снимок не сделан.' }
    }
    $rect = New-Object MontagScreenWindows+RECT
    if (-not [MontagScreenWindows]::GetWindowRect($handle, [ref]$rect)) { throw 'Не удалось прочитать границы окна.' }
    $width = $rect.Right - $rect.Left; $height = $rect.Bottom - $rect.Top
    if ($width -le 0 -or $height -le 0 -or $width -gt 10000 -or $height -gt 10000) { throw 'Недопустимый размер окна.' }
    $windowRect = New-Object System.Drawing.Rectangle($rect.Left, $rect.Top, $width, $height)
    $screen = [System.Windows.Forms.Screen]::FromHandle($handle)
    $visible = [System.Drawing.Rectangle]::Intersect($windowRect, $screen.Bounds)
    if ($visible.Width -le 0 -or $visible.Height -le 0) { throw 'Окно не видно.' }
    $bitmap = New-Object System.Drawing.Bitmap($visible.Width, $visible.Height)
    try {
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        try { $graphics.CopyFromScreen($visible.Left, $visible.Top, 0, 0, $bitmap.Size) } finally { $graphics.Dispose() }
        $text = Read-MontagSnapshotText $bitmap
        # OCR может заменить подчёркивание пробелом. Искомая фраза ограничена ASCII.
        $normalizedText = [regex]::Replace($text.ToUpperInvariant().Replace('_', ' '), '\s+', ' ')
        $normalizedNeedle = [regex]::Replace($needle.ToUpperInvariant().Replace('_', ' '), '\s+', ' ').Trim()
        $found = $normalizedText.Contains($normalizedNeedle)
        return @{
            status = 'completed'; visibleTextMatched = $found; trackListAvailable = $false
            message = 'Только совпадение текста OCR на видимой части экрана: не доказательство дорожки, количества, источника или состояния Cubase; OCR и перекрывающие окна могут ошибаться.'
        }
    } finally { $bitmap.Dispose() }
}
