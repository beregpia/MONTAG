# Diagnostic only. No mouse, keyboard, UI activation, project changes or screenshot files.
# PrintWindow renders the foreground dialog into memory; the pixels are discarded after hashing.
# Matching observations do not establish uninterrupted identity, field meaning, MIDI type, or permission to act.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies 'System.Drawing' -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

public static class MontagBoundCaptureReadOnly {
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

    public static string CaptureHash(IntPtr hwnd, int width, int height) {
        // Restrict memory and reject impossible dimensions before making a bitmap.
        if (width <= 0 || height <= 0 || width > 4096 || height > 4096 || (long)width * height > 12000000)
            throw new ArgumentOutOfRangeException("width", "Capture dimensions exceed the diagnostic limit.");
        using (var image = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        using (var graphics = Graphics.FromImage(image)) {
            IntPtr hdc = graphics.GetHdc();
            try {
                if (!PrintWindow(hwnd, hdc, 2)) throw new InvalidOperationException("PrintWindow returned false.");
            } finally { graphics.ReleaseHdc(hdc); }
            using (var memory = new MemoryStream())
            using (var sha = SHA256.Create()) {
                image.Save(memory, ImageFormat.Png);
                byte[] digest = sha.ComputeHash(memory.ToArray());
                return BitConverter.ToString(digest).Replace("-", "").ToLowerInvariant();
            }
        }
    }
}
'@

function Read-Observation {
    if (-not [MontagBoundCaptureReadOnly]::AreDpiAwarenessContextsEqual(
        [MontagBoundCaptureReadOnly]::GetThreadDpiAwarenessContext(), [IntPtr]::new(-4))) {
        throw 'Probe thread is not per-monitor-v2 DPI aware.'
    }
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $process = $processes[0]
    $dialog = [MontagBoundCaptureReadOnly]::GetForegroundWindow()
    [uint32]$ownerPid = 0
    $thread = [MontagBoundCaptureReadOnly]::GetWindowThreadProcessId($dialog, [ref]$ownerPid)
    if ($dialog -eq [IntPtr]::Zero -or $thread -eq 0 -or $ownerPid -ne [uint32]$process.Id) {
        throw 'Foreground window is not owned by the Cubase15 process.'
    }
    if (-not [MontagBoundCaptureReadOnly]::IsWindowVisible($dialog)) { throw 'Foreground window is not visible.' }
    $title = New-Object System.Text.StringBuilder 512
    [void][MontagBoundCaptureReadOnly]::GetWindowText($dialog, $title, $title.Capacity)
    if ($title.ToString() -cne [MontagBoundCaptureReadOnly]::RussianAddTrack) {
        throw 'Foreground window is not the expected Russian Add Track title.'
    }
    $info = New-Object MontagBoundCaptureReadOnly+GUIINFO
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (-not [MontagBoundCaptureReadOnly]::GetGUIThreadInfo($thread, [ref]$info)) { throw 'Could not inspect focus.' }
    if ($info.focus -eq [IntPtr]::Zero -or -not [MontagBoundCaptureReadOnly]::IsChild($dialog, $info.focus) -or `
        -not [MontagBoundCaptureReadOnly]::IsWindowVisible($info.focus)) { throw 'Focus is not a visible child of the dialog.' }
    $class = New-Object System.Text.StringBuilder 256
    [void][MontagBoundCaptureReadOnly]::GetClassName($info.focus, $class, $class.Capacity)
    if ($class.ToString() -cne 'Edit') { throw 'Focused child is not Edit.' }
    $windowRect = New-Object MontagBoundCaptureReadOnly+RECT
    $focusRect = New-Object MontagBoundCaptureReadOnly+RECT
    if (-not [MontagBoundCaptureReadOnly]::GetWindowRect($dialog, [ref]$windowRect) -or `
        -not [MontagBoundCaptureReadOnly]::GetWindowRect($info.focus, [ref]$focusRect)) { throw 'Could not inspect rectangles.' }
    $width = $windowRect.Right - $windowRect.Left
    $height = $windowRect.Bottom - $windowRect.Top
    if ($width -le 0 -or $height -le 0 -or $width -gt 4096 -or $height -gt 4096 -or `
        ([long]$width * [long]$height) -gt 12000000) { throw 'Invalid or oversized window rectangle.' }
    if ($focusRect.Left -lt $windowRect.Left -or $focusRect.Top -lt $windowRect.Top -or `
        $focusRect.Right -gt $windowRect.Right -or $focusRect.Bottom -gt $windowRect.Bottom -or `
        $focusRect.Right -le $focusRect.Left -or $focusRect.Bottom -le $focusRect.Top) {
        throw 'Focused child rectangle is invalid or outside the dialog.'
    }
    $dpi = [MontagBoundCaptureReadOnly]::GetDpiForWindow($dialog)
    if ($dpi -eq 0) { throw 'Could not read window DPI.' }
    if ([MontagBoundCaptureReadOnly]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed during observation.' }
    return [PSCustomObject]@{
        ProcessId = [int]$process.Id; StartTicks = $process.StartTime.ToUniversalTime().Ticks
        WindowHandle = $dialog.ToInt64(); ThreadId = [uint32]$thread; FocusHandle = $info.focus.ToInt64()
        WindowRect = '{0},{1},{2},{3}' -f $windowRect.Left,$windowRect.Top,$windowRect.Right,$windowRect.Bottom
        FocusRect = '{0},{1},{2},{3}' -f $focusRect.Left,$focusRect.Top,$focusRect.Right,$focusRect.Bottom
        RelativeFocusRect = '{0},{1},{2},{3}' -f ($focusRect.Left - $windowRect.Left),($focusRect.Top - $windowRect.Top),($focusRect.Right - $windowRect.Left),($focusRect.Bottom - $windowRect.Top)
        Width = $width; Height = $height; Dpi = $dpi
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
    $previousDpi = [MontagBoundCaptureReadOnly]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
    if ($previousDpi -eq [IntPtr]::Zero) { throw 'Could not set DPI awareness on the probe thread.' }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $before = Read-Observation
    # PrintWindow is read-only with respect to project input; it can still fail, block, or render blank/stale pixels.
    $hash = [MontagBoundCaptureReadOnly]::CaptureHash([IntPtr]::new([long]$before.WindowHandle), $before.Width, $before.Height)
    $after = Read-Observation
    $clock.Stop()
    $keys = @('ProcessId','StartTicks','WindowHandle','ThreadId','FocusHandle','WindowRect','FocusRect','Width','Height','Dpi')
    $changed = @($keys | Where-Object { $before.$_ -cne $after.$_ })
    if ($changed.Count -gt 0) { throw ('Context changed across capture: ' + ($changed -join ', ')) }
    Write-Host ("Before/after facts match: True; elapsed milliseconds: {0}" -f $clock.ElapsedMilliseconds)
    Write-Host ("Window size: {0} x {1}; DPI: {2}" -f $before.Width,$before.Height,$before.Dpi)
    Write-Host ("Focused Edit relative rectangle: {0}" -f $before.RelativeFocusRect)
    Write-Host ("In-memory PNG SHA-256: {0}" -f $hash)
    Write-Host 'No pixels were saved or sent. PrintWindow success does NOT prove the pixels are current or meaningful.'
    Write-Host 'Field identity, track type, project identity and uninterrupted context were NOT verified. NO input authorized.'
} catch {
    Write-Host ("Inspection stopped: {0}" -f $_.Exception.Message)
    Write-Host 'No input was sent; no screenshot file was written. Do not use this result to authorize an action.'
} finally {
    if ($previousDpi -ne [IntPtr]::Zero) { [void][MontagBoundCaptureReadOnly]::SetThreadDpiAwarenessContext($previousDpi) }
}
