# Offline Windows OCR diagnostic. Creates only synthetic images in memory.
# Does not inspect windows, capture the desktop, connect to Cubase, install languages, or send input.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]

function Invoke-SyntheticWinRt($operation, [Type]$resultType) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
        $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    if ($null -eq $method) { throw 'Windows Runtime task bridge is unavailable.' }
    $task = $method.MakeGenericMethod($resultType).Invoke($null, @($operation))
    if (-not $task.Wait(5000)) { throw 'OCR timed out; the underlying operation may still be running.' }
    return $task.GetAwaiter().GetResult()
}

function New-SyntheticImage([string]$label, [int]$scale) {
    if (($label -cne 'MIDI' -and $label -cne 'MDI') -or ($scale -ne 1 -and $scale -ne 2)) { throw 'Invalid synthetic fixture.' }
    $bitmap = [System.Drawing.Bitmap]::new(456 * $scale, 135 * $scale)
    $graphics = $null; $font = $null; $brush = $null; $memory = $null
    try {
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        $graphics.Clear([System.Drawing.Color]::FromArgb(34, 36, 38))
        $brush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(220, 220, 220))
        $font = [System.Drawing.Font]::new('Segoe UI', [single](24 * $scale), [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
        # A partial decorative circle approximates the manually observed crop; this is not a Cubase screenshot.
        $graphics.FillEllipse($brush, [single](-58 * $scale), [single](13 * $scale), [single](90 * $scale), [single](90 * $scale))
        $graphics.DrawString($label, $font, $brush, [single](68 * $scale), [single](45 * $scale))
        $memory = New-Object System.IO.MemoryStream
        $bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
        return ,$memory.ToArray()
    } finally {
        if ($null -ne $memory) { $memory.Dispose() }
        if ($null -ne $font) { $font.Dispose() }
        if ($null -ne $brush) { $brush.Dispose() }
        if ($null -ne $graphics) { $graphics.Dispose() }
        $bitmap.Dispose()
    }
}

function Read-SyntheticImage([byte[]]$bytes, $language) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
    if ($null -eq $engine) { throw 'Could not create an OCR engine for an installed language.' }
    $memory = New-Object System.IO.MemoryStream
    $random = $null; $software = $null
    try {
        $memory.Write($bytes, 0, $bytes.Length)
        $memory.Position = 0
        $random = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
        $decoder = Invoke-SyntheticWinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($random)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $software = Invoke-SyntheticWinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $result = Invoke-SyntheticWinRt ($engine.RecognizeAsync($software)) ([Windows.Media.Ocr.OcrResult])
        $words = @($result.Lines | ForEach-Object { $_.Words } | ForEach-Object { [string]$_.Text })
        $exact = @($words | Where-Object { $_ -ceq 'MIDI' }).Count
        # Only synthesized text can appear here. Limit and sanitize text even for OCR hallucinations.
        $safeWords = @($words | Select-Object -First 10 | ForEach-Object {
            $word = $_ -replace '[^\p{L}\p{N}_-]', '?'
            if ($word.Length -gt 32) { $word = $word.Substring(0, 32) }
            $word
        })
        return [PSCustomObject]@{ ExactMidiCount = $exact; Words = ([string]::Join('|', [string[]]$safeWords)) }
    } finally {
        if ($null -ne $software) { $software.Dispose() }
        if ($null -ne $random) { $random.Dispose() }
        $memory.Dispose()
    }
}

Write-Host 'SYNTHETIC TEST ONLY. No Cubase, screen capture, input, downloads, or saved images.'
try {
    $languages = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
    foreach ($prefix in @('ru', 'en')) {
        $language = @($languages | Where-Object { $_.LanguageTag -match ('^' + $prefix + '(-|$)') } | Select-Object -First 1)
        if ($language.Count -eq 0) {
            Write-Host ("Language {0}: not installed; not installed automatically." -f $prefix)
            continue
        }
        Write-Host ("OCR language: {0}" -f $language[0].LanguageTag)
        foreach ($label in @('MIDI', 'MDI')) {
            foreach ($scale in @(1, 2)) {
                $bytes = New-SyntheticImage $label $scale
                $result = Read-SyntheticImage $bytes $language[0]
                Write-Host ("Fixture={0}; scale={1}; exact MIDI count={2}; OCR words={3}" -f $label,$scale,$result.ExactMidiCount,$result.Words)
            }
        }
    }
    Write-Host 'Synthetic fixtures do not verify the Cubase screenshot, dialog type, or safety. NO input authorized.'
} catch {
    Write-Host ("Synthetic test stopped: {0}" -f $_.Exception.Message)
    Write-Host 'No Cubase input or screenshot was used. An OCR operation may still be finishing.'
}
