# Diagnostic only. No mouse, keyboard, UI activation, project changes or screenshot files.
# PrintWindow and Windows OCR run in memory. No screenshot or recognized field text is saved or printed.
# Matching observations do not establish uninterrupted identity, field meaning, MIDI type, or permission to act.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies 'System.Drawing' -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class MontagBoundHeaderOcrReadOnly {
    public const string RussianAddTrack = "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0442\u0440\u0435\u043A";
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct GUIINFO {
        public int cbSize, flags;
        public IntPtr active, focus, capture, menuOwner, moveSize, caret;
        public RECT caretRect;
    }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint thread, ref GUIINFO info);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool IsChild(IntPtr parent, IntPtr child);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern IntPtr GetThreadDpiAwarenessContext();
    [DllImport("user32.dll")] public static extern bool AreDpiAwarenessContextsEqual(IntPtr a, IntPtr b);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] private static extern bool PrintWindow(IntPtr hwnd, IntPtr hdc, uint flags);

    public static byte[] CaptureHeaderPng(IntPtr hwnd, int width, int height) {
        // Restrict memory and reject impossible dimensions before making a bitmap.
        if (width <= 0 || height <= 0 || width > 4096 || height > 4096 || (long)width * height > 12000000)
            throw new ArgumentOutOfRangeException("width", "Capture dimensions exceed the diagnostic limit.");
        using (var image = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        using (var graphics = Graphics.FromImage(image)) {
            IntPtr hdc = graphics.GetHdc();
            try {
                if (!PrintWindow(hwnd, hdc, 2)) throw new InvalidOperationException("PrintWindow returned false.");
            } finally { graphics.ReleaseHdc(hdc); }
            // Experimental crop based on two manual screenshots; not a type or field verifier.
            int left = (int)Math.Floor(width * 0.15), top = (int)Math.Floor(height * 0.12);
            int right = (int)Math.Ceiling(width * 0.65), bottom = (int)Math.Ceiling(height * 0.28);
            using (var header = image.Clone(new Rectangle(left, top, right - left, bottom - top), PixelFormat.Format32bppArgb))
            using (var memory = new MemoryStream()) {
                header.Save(memory, ImageFormat.Png);
                return memory.ToArray();
            }
        }
    }
}
'@

function Read-Observation {
    if (-not [MontagBoundHeaderOcrReadOnly]::AreDpiAwarenessContextsEqual(
        [MontagBoundHeaderOcrReadOnly]::GetThreadDpiAwarenessContext(), [IntPtr]::new(-4))) {
        throw 'Probe thread is not per-monitor-v2 DPI aware.'
    }
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $process = $processes[0]
    $dialog = [MontagBoundHeaderOcrReadOnly]::GetForegroundWindow()
    [uint32]$ownerPid = 0
    $thread = [MontagBoundHeaderOcrReadOnly]::GetWindowThreadProcessId($dialog, [ref]$ownerPid)
    if ($dialog -eq [IntPtr]::Zero -or $thread -eq 0 -or $ownerPid -ne [uint32]$process.Id) {
        throw 'Foreground window is not owned by the Cubase15 process.'
    }
    if (-not [MontagBoundHeaderOcrReadOnly]::IsWindowVisible($dialog)) { throw 'Foreground window is not visible.' }
    $title = New-Object System.Text.StringBuilder 512
    [void][MontagBoundHeaderOcrReadOnly]::GetWindowText($dialog, $title, $title.Capacity)
    if ($title.ToString() -cne [MontagBoundHeaderOcrReadOnly]::RussianAddTrack) {
        throw 'Foreground window is not the expected Russian Add Track title.'
    }
    $info = New-Object MontagBoundHeaderOcrReadOnly+GUIINFO
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (-not [MontagBoundHeaderOcrReadOnly]::GetGUIThreadInfo($thread, [ref]$info)) { throw 'Could not inspect focus.' }
    if ($info.focus -eq [IntPtr]::Zero -or -not [MontagBoundHeaderOcrReadOnly]::IsChild($dialog, $info.focus) -or `
        -not [MontagBoundHeaderOcrReadOnly]::IsWindowVisible($info.focus)) { throw 'Focus is not a visible child of the dialog.' }
    $class = New-Object System.Text.StringBuilder 256
    [void][MontagBoundHeaderOcrReadOnly]::GetClassName($info.focus, $class, $class.Capacity)
    if ($class.ToString() -cne 'Edit') { throw 'Focused child is not Edit.' }
    $windowRect = New-Object MontagBoundHeaderOcrReadOnly+RECT
    $focusRect = New-Object MontagBoundHeaderOcrReadOnly+RECT
    if (-not [MontagBoundHeaderOcrReadOnly]::GetWindowRect($dialog, [ref]$windowRect) -or `
        -not [MontagBoundHeaderOcrReadOnly]::GetWindowRect($info.focus, [ref]$focusRect)) { throw 'Could not inspect rectangles.' }
    $width = $windowRect.Right - $windowRect.Left
    $height = $windowRect.Bottom - $windowRect.Top
    if ($width -le 0 -or $height -le 0 -or $width -gt 4096 -or $height -gt 4096 -or `
        ([long]$width * [long]$height) -gt 12000000) { throw 'Invalid or oversized window rectangle.' }
    if ($focusRect.Left -lt $windowRect.Left -or $focusRect.Top -lt $windowRect.Top -or `
        $focusRect.Right -gt $windowRect.Right -or $focusRect.Bottom -gt $windowRect.Bottom -or `
        $focusRect.Right -le $focusRect.Left -or $focusRect.Bottom -le $focusRect.Top) {
        throw 'Focused child rectangle is invalid or outside the dialog.'
    }
    $dpi = [MontagBoundHeaderOcrReadOnly]::GetDpiForWindow($dialog)
    if ($dpi -eq 0) { throw 'Could not read window DPI.' }
    if ([MontagBoundHeaderOcrReadOnly]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed during observation.' }
    return [PSCustomObject]@{
        ProcessId = [int]$process.Id; StartTicks = $process.StartTime.ToUniversalTime().Ticks
        WindowHandle = $dialog.ToInt64(); ThreadId = [uint32]$thread; FocusHandle = $info.focus.ToInt64()
        WindowRect = '{0},{1},{2},{3}' -f $windowRect.Left,$windowRect.Top,$windowRect.Right,$windowRect.Bottom
        FocusRect = '{0},{1},{2},{3}' -f $focusRect.Left,$focusRect.Top,$focusRect.Right,$focusRect.Bottom
        RelativeFocusRect = '{0},{1},{2},{3}' -f ($focusRect.Left - $windowRect.Left),($focusRect.Top - $windowRect.Top),($focusRect.Right - $windowRect.Left),($focusRect.Bottom - $windowRect.Top)
        Width = $width; Height = $height; Dpi = $dpi
    }
}


# Windows OCR is a diagnostic only. It reads the cropped header bytes in memory, outputs only a count,
# and does not validate the origin of the image, the track type, or the field identity.
function Invoke-ReadOnlyWinRtOperation($operation, [Type]$resultType) {
    $method = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and
        $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    if ($null -eq $method) { throw 'Windows Runtime task bridge is unavailable.' }
    $task = $method.MakeGenericMethod($resultType).Invoke($null, @($operation))
    if (-not $task.Wait(5000)) { throw 'Windows OCR operation timed out; the underlying operation may still be running.' }
    return $task.GetAwaiter().GetResult()
}
function Read-HeaderCandidate([byte[]]$bytes) {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if ($null -eq $engine) { throw 'Windows OCR is unavailable for the user profile languages.' }
    $memory = New-Object System.IO.MemoryStream
    $random = $null; $software = $null
    try {
        $memory.Write($bytes, 0, $bytes.Length)
        $memory.Position = 0
        $random = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
        $decoder = Invoke-ReadOnlyWinRtOperation ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($random)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $software = Invoke-ReadOnlyWinRtOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $result = Invoke-ReadOnlyWinRtOperation ($engine.RecognizeAsync($software)) ([Windows.Media.Ocr.OcrResult])
        $matches = @($result.Lines | ForEach-Object { $_.Words } | Where-Object { $_.Text -ceq 'MIDI' })
        return [PSCustomObject]@{ ExactMidiCount = $matches.Count; Language = $engine.RecognizerLanguage.LanguageTag }
    } finally {
        if ($null -ne $software) { $software.Dispose() }
        if ($null -ne $random) { $random.Dispose() }
        $memory.Dispose()
    }
}

Write-Host 'READ ONLY: no mouse, keyboard, focus changes, project changes, or screenshot files.'
Write-Host 'Open the already prepared Add Track dialog; focus its Name field without typing or submitting.'
Write-Host 'Return focus to Cubase within 15 seconds; then do not use the mouse or keyboard during capture.'
for ($seconds = 15; $seconds -ge 1; $seconds--) {
    Write-Host ("Seconds left: {0}" -f $seconds)
    Start-Sleep -Seconds 1
}
$previousDpi = [IntPtr]::Zero
try {
    $previousDpi = [MontagBoundHeaderOcrReadOnly]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
    if ($previousDpi -eq [IntPtr]::Zero) { throw 'Could not set DPI awareness on the probe thread.' }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $before = Read-Observation
    # PrintWindow is read-only with respect to project input; it can still fail, block, or render blank/stale pixels.
    $headerPng = [MontagBoundHeaderOcrReadOnly]::CaptureHeaderPng([IntPtr]::new([long]$before.WindowHandle), $before.Width, $before.Height)
    $after = Read-Observation
    $clock.Stop()
    $keys = @('ProcessId','StartTicks','WindowHandle','ThreadId','FocusHandle','WindowRect','FocusRect','Width','Height','Dpi')
    $changed = @($keys | Where-Object { $before.$_ -cne $after.$_ })
    if ($changed.Count -gt 0) { throw ('Context changed across capture: ' + ($changed -join ', ')) }
    Write-Host ("Before/after facts match: True; elapsed milliseconds: {0}" -f $clock.ElapsedMilliseconds)
    Write-Host ("Window size: {0} x {1}; DPI: {2}" -f $before.Width,$before.Height,$before.Dpi)
    Write-Host ("Focused Edit relative rectangle: {0}" -f $before.RelativeFocusRect)
    $ocr = Read-HeaderCandidate $headerPng
    Write-Host ("Cropped-header exact MIDI word count: {0}; OCR language: {1}" -f $ocr.ExactMidiCount,$ocr.Language)
    Write-Host 'OCR is from the earlier in-memory capture; it is not a current or verified dialog classification.'
    Write-Host 'No pixels or OCR text were saved or sent. PrintWindow success does NOT prove current or meaningful pixels.'
    Write-Host 'Field identity, track type, project identity and uninterrupted context were NOT verified. NO input authorized.'
} catch {
    Write-Host ("Inspection stopped: {0}" -f $_.Exception.Message)
    Write-Host 'No input was sent; no screenshot file was written. Do not use this result to authorize an action.'
} finally {
    if ($previousDpi -ne [IntPtr]::Zero) { [void][MontagBoundHeaderOcrReadOnly]::SetThreadDpiAwarenessContext($previousDpi) }
}
