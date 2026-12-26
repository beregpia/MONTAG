# Эксперимент: пользователь подготавливает диалог, OCR не является доказательством состояния.
# Вызов никогда не выбирает инструмент, вход, количество или имя и не двигает указатель.
function Initialize-MontagClick {
    Initialize-MontagScreenOcr
    if (-not ('MontagSingleClick' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class MontagSingleClick {
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx, dy; public uint mouseData, flags, time; public UIntPtr extraInfo; }
    [StructLayout(LayoutKind.Explicit)] public struct UNION { [FieldOffset(0)] public MOUSEINPUT mouse; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION data; }
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT pt);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT pt);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll", SetLastError=true)] static extern uint SendInput(uint count, INPUT[] inputs, int size);
    public static bool ModifiersDown() {
        foreach (int key in new int[] { 1, 2, 4, 16, 17, 18, 91, 92 }) if ((GetAsyncKeyState(key) & 0x8000) != 0) return true;
        return false;
    }
    // Не более одного нажатия; при частичной отправке пробуем только отпустить кнопку.
    public static int ClickIfStable(IntPtr foreground, uint pid, int x, int y) {
        POINT current;
        if (GetForegroundWindow() != foreground || !GetCursorPos(out current) || current.X != x || current.Y != y || ModifiersDown()) return -1;
        uint hitPid;
        IntPtr hit = WindowFromPoint(current);
        if (hit == IntPtr.Zero || GetWindowThreadProcessId(hit, out hitPid) == 0 || hitPid != pid) return -1;
        INPUT[] input = new INPUT[2];
        input[0].type = 0; input[0].data.mouse.flags = 2;
        input[1].type = 0; input[1].data.mouse.flags = 4;
        int sent = (int)SendInput(2, input, Marshal.SizeOf(typeof(INPUT)));
        if (sent == 1) {
            // Не оставляем кнопку мыши нажатой; второй down не отправляется.
            INPUT[] release = new INPUT[1]; release[0].type = 0; release[0].data.mouse.flags = 4;
            SendInput(1, release, Marshal.SizeOf(typeof(INPUT)));
        }
        return sent;
    }
}
'@
    }
}
# Отдельное явное согласие человека, не постоянное разрешение модели.
# Диалог сам закрывается через 45 секунд; Enter и Escape выбирают отказ.
function Confirm-MontagGuidedClick([bool]$testOnly) {
    $form = New-Object System.Windows.Forms.Form
    $form.Text = if ($testOnly) { 'MONTAG — проверка окна, без нажатий' } else { 'MONTAG — разрешить одно нажатие?' }
    $form.StartPosition = 'CenterScreen'
    $form.Size = New-Object System.Drawing.Size(660, 290)
    $form.MinimizeBox = $false; $form.MaximizeBox = $false
    $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::FixedDialog
    $form.TopMost = $true
    $form.Font = New-Object System.Drawing.Font('Segoe UI', 10)
    $label = New-Object System.Windows.Forms.Label
    $label.Text = if ($testOnly) {
        'Это проверка окна подтверждения. Cubase не управляется, дорожки не создаются и нажатия в Cubase не отправляются. Пожалуйста, нажмите «Нет». Окно закроется автоматически через 45 секунд.'
    } else {
        'Одна попытка изменит проект Cubase. Вы лично проверили новый пустой тестовый проект, открытый диалог инструментального трека, Nexus, MIDI «Не подключен», количество 1 и нужное имя? Если да, нажмите «Да, одна попытка», затем за 10 секунд наведите курсор на слова «Добавить трек», не нажимая. При сомнениях выберите «Нет». Окно закроется через 45 секунд.'
    }
    $label.SetBounds(15, 15, 615, 145)
    $yes = New-Object System.Windows.Forms.Button
    $yes.Text = 'Да, одна попытка'; $yes.SetBounds(310, 180, 150, 34)
    $yes.DialogResult = [System.Windows.Forms.DialogResult]::Yes
    $no = New-Object System.Windows.Forms.Button
    $no.Text = 'Нет'; $no.SetBounds(475, 180, 130, 34)
    $no.DialogResult = [System.Windows.Forms.DialogResult]::No
    $form.Controls.Add($label); $form.Controls.Add($yes); $form.Controls.Add($no)
    $form.AcceptButton = $no; $form.CancelButton = $no
    $timer = New-Object System.Windows.Forms.Timer
    $timer.Interval = 45000
    $state = @{ shown = $false; timedOut = $false }
    $shownHandler = { $state.shown = $true }.GetNewClosure()
    $timeoutHandler = { $state.timedOut = $true; $timer.Stop(); $form.DialogResult = [System.Windows.Forms.DialogResult]::Cancel; $form.Close() }.GetNewClosure()
    $form.Add_Shown($shownHandler)
    $timer.Add_Tick($timeoutHandler)
    $clock = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        $timer.Start()
        $result = $form.ShowDialog()
        return @{
            approved = ($result -eq [System.Windows.Forms.DialogResult]::Yes)
            shown = [bool]$state.shown; timedOut = [bool]$state.timedOut
            result = [string]$result; elapsedMilliseconds = $clock.ElapsedMilliseconds
            userInteractive = [System.Environment]::UserInteractive
        }
    } finally {
        $timer.Stop(); $timer.Dispose(); $form.Dispose()
    }
}
function Get-MontagRussianOcr([System.Drawing.Bitmap]$image) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
    $lang = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | Where-Object { $_.LanguageTag -match '^ru(-|$)' }) | Select-Object -First 1
    if ($null -eq $lang) { throw 'Нет русского OCR Windows.' }
    if ($image.Width -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension -or $image.Height -gt [Windows.Media.Ocr.OcrEngine]::MaxImageDimension) { throw 'Окно слишком большое для OCR.' }
    $memory = New-Object System.IO.MemoryStream
    $random = $null; $software = $null
    try {
        $image.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png); $memory.Position = 0
        $random = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
        $decoder = Invoke-MontagWinRtOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($random)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $software = Invoke-MontagWinRtOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
        if ($null -eq $engine) { throw 'Не удалось запустить OCR.' }
        return Invoke-MontagWinRtOperation ($engine.RecognizeAsync($software)) ([Windows.Media.Ocr.OcrResult])
    } finally {
        if ($null -ne $software) { $software.Dispose() }
        if ($null -ne $random) { $random.Dispose() }
        $memory.Dispose()
    }
}
function Get-MontagBitmapHash([System.Drawing.Bitmap]$bitmap) {
    $stream = New-Object System.IO.MemoryStream
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png); $stream.Position = 0
        return [Convert]::ToBase64String($sha.ComputeHash($stream))
    } finally { $sha.Dispose(); $stream.Dispose() }
}
function Get-MontagScreenCapture([System.Drawing.Rectangle]$rect) {
    $bitmap = New-Object System.Drawing.Bitmap($rect.Width, $rect.Height)
    try {
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        try { $graphics.CopyFromScreen($rect.Left, $rect.Top, 0, 0, $bitmap.Size) } finally { $graphics.Dispose() }
        return $bitmap
    } catch { $bitmap.Dispose(); throw }
}
function Test-MontagClickTarget([bool]$execute, [System.Diagnostics.Stopwatch]$overallClock = $null) {
    if ($null -ne $overallClock -and $overallClock.ElapsedMilliseconds -ge 38000) {
        return @{ status = 'stopped'; reason = 'Истекло время общей проверки.'; clickAttempted = $false }
    }
    Initialize-MontagClick
    $cubase = @(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue)
    if ($cubase.Count -ne 1 -or $cubase[0].ProcessName -notin @('Cubase 15','Cubase15','Cubase 16','Cubase16') -or $cubase[0].MainWindowHandle -eq [IntPtr]::Zero) {
        return @{ status = 'stopped'; reason = 'Нужно одно окно Cubase 15/16.'; clickAttempted = $false }
    }
    $handle = $cubase[0].MainWindowHandle; $pidAtStart = [uint32]$cubase[0].Id
    $deadline = [System.Diagnostics.Stopwatch]::StartNew()
    Start-Sleep -Seconds 10
    $after = @(Get-Process -Name 'Cubase*' -ErrorAction SilentlyContinue)
    if ($after.Count -ne 1 -or $after[0].Id -ne $pidAtStart -or $after[0].MainWindowHandle -ne $handle -or
        -not [MontagScreenWindows]::IsWindow($handle) -or [MontagScreenWindows]::IsIconic($handle) -or
        [MontagScreenWindows]::GetForegroundWindow() -ne $handle) {
        return @{ status = 'stopped'; reason = 'Окно Cubase не активно или изменилось.'; clickAttempted = $false }
    }
    $point = New-Object MontagSingleClick+POINT
    if (-not [MontagSingleClick]::GetCursorPos([ref]$point) -or [MontagSingleClick]::ModifiersDown()) {
        return @{ status = 'stopped'; reason = 'Указатель недоступен или нажаты клавиши/кнопки мыши.'; clickAttempted = $false }
    }
    $hit = [MontagSingleClick]::WindowFromPoint($point); [uint32]$hitPid = 0
    if ($hit -eq [IntPtr]::Zero -or [MontagSingleClick]::GetWindowThreadProcessId($hit, [ref]$hitPid) -eq 0 -or $hitPid -ne $pidAtStart) {
        return @{ status = 'stopped'; reason = 'Указатель не над окном процесса Cubase.'; clickAttempted = $false }
    }
    $rect = New-Object MontagScreenWindows+RECT
    if (-not [MontagScreenWindows]::GetWindowRect($handle, [ref]$rect)) { throw 'Нет границ окна.' }
    $width = $rect.Right - $rect.Left; $height = $rect.Bottom - $rect.Top
    if ($width -le 0 -or $height -le 0 -or $width -gt 10000 -or $height -gt 10000) { throw 'Недопустимый размер окна.' }
    $window = New-Object System.Drawing.Rectangle($rect.Left, $rect.Top, $width, $height)
    $screen = [System.Windows.Forms.Screen]::FromHandle($handle)
    $visible = [System.Drawing.Rectangle]::Intersect($window, $screen.Bounds)
    if ($visible.Width -le 0 -or $visible.Height -le 0) { throw 'Окно не видно.' }
    $image = Get-MontagScreenCapture $visible
    try {
        $hash = Get-MontagBitmapHash $image
        $ocr = Get-MontagRussianOcr $image
        $lines = @($ocr.Lines)
        $text = @($lines | ForEach-Object { $_.Text }) -join "`n"
        # Проверки слов — только грубый фильтр, не подтверждение значений полей.
        if ($text -notmatch '(?i)Nexus' -or $text -notmatch '(?i)Не подключен' -or $text -notmatch '(?i)Инструмент') {
            return @{ status = 'stopped'; reason = 'Не распознан ожидаемый текст диалога.'; clickAttempted = $false }
        }
        $buttons = @($lines | Where-Object { $_.Text.Trim() -ieq 'Добавить трек' -and @($_.Words).Count -ge 2 })
        $cancels = @($lines | Where-Object { $_.Text.Trim() -ieq 'Отмена' -and @($_.Words).Count -ge 1 })
        $matches = 0
        foreach ($line in $buttons) {
            $words = @($line.Words); $first = $words[0].BoundingRect; $last = $words[-1].BoundingRect
            $left = [double]$first.X; $top = [double]$first.Y
            $right = [double]($last.X + $last.Width); $bottom = [double]($first.Y + $first.Height)
            $relativeX = $point.X - $visible.Left; $relativeY = $point.Y - $visible.Top
            if ($relativeX -lt $left -or $relativeX -gt $right -or $relativeY -lt $top -or $relativeY -gt $bottom) { continue }
            foreach ($cancel in $cancels) {
                $cr = @($cancel.Words)[0].BoundingRect
                if ($cr.X -gt $right -and ($cr.X - $right) -lt 200 -and [Math]::Abs($cr.Y - $top) -lt [Math]::Max(12, $first.Height)) { $matches++ }
            }
        }
        if ($matches -ne 1) { return @{ status = 'stopped'; reason = 'Указатель не совпал с единственной распознанной кнопкой рядом с Отмена.'; clickAttempted = $false } }
        $currentRect = New-Object MontagScreenWindows+RECT
        if (-not [MontagScreenWindows]::GetWindowRect($handle, [ref]$currentRect) -or $currentRect.Left -ne $rect.Left -or $currentRect.Top -ne $rect.Top -or $currentRect.Right -ne $rect.Right -or $currentRect.Bottom -ne $rect.Bottom) {
            return @{ status = 'stopped'; reason = 'Окно переместилось или изменило размер.'; clickAttempted = $false }
        }
        $again = Get-MontagScreenCapture $visible
        try { $hash2 = Get-MontagBitmapHash $again } finally { $again.Dispose() }
        if ($hash -cne $hash2) { return @{ status = 'stopped'; reason = 'Экран изменился во время проверки.'; clickAttempted = $false } }
        if ($deadline.ElapsedMilliseconds -gt 20000) { return @{ status = 'stopped'; reason = 'Время проверки истекло.'; clickAttempted = $false } }
        if (-not $execute) { return @{ status = 'ready_for_confirmation'; clickAttempted = $false; message = 'Только предварительная проверка. Настройки и число дорожек пользователь проверяет сам.' } }
        if ($null -eq $overallClock -or $overallClock.ElapsedMilliseconds -ge 50000) { return @{ status = 'stopped'; reason = 'Истекло время общей проверки.'; clickAttempted = $false } }
        $sent = [MontagSingleClick]::ClickIfStable($handle, $pidAtStart, $point.X, $point.Y)
        if ($sent -eq -1) { return @{ status = 'stopped'; reason = 'Фокус, указатель или нажатые клавиши изменились.'; clickAttempted = $false } }
        if ($sent -ne 2) { return @{ status = 'uncertain'; clickAttempted = $true; injectedEvents = $sent; trackCreatedVerified = $false; message = 'Результат неопределён. Не повторяйте: проверьте Cubase вручную.' } }
        return @{ status = 'click_sent'; clickAttempted = $true; trackCreatedVerified = $false; message = 'Отправлен один клик; создание дорожки не подтверждено. Проверьте Cubase вручную и не повторяйте вслепую.' }
    } finally { $image.Dispose() }
}
