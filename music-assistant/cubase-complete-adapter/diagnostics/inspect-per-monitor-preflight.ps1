# No Cubase input. Changes only this probe thread's DPI context and inspects coordinates.
# Does not move the pointer, click, send keys, change focus, or create a track.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class MontagClickPreflightReadOnly {
    public const string RussianAddTrack = "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0442\u0440\u0435\u043A";
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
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
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT point);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern IntPtr GetThreadDpiAwarenessContext();
    [DllImport("user32.dll")] public static extern int GetAwarenessFromDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
}
'@
# A fresh PowerShell process is required. This only changes the DPI context of this probe's thread.
$previousDpiContext = [MontagClickPreflightReadOnly]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
if ($previousDpiContext -eq [IntPtr]::Zero) {
    Write-Host 'Inspection stopped: unable to set per-monitor-v2 DPI awareness on the probe thread.'
    exit 1
}
Write-Host 'Probe thread requests per-monitor-v2 DPI awareness; Cubase settings are unchanged.'
Write-Host 'No pointer movement, mouse click, text, keys, or project changes.'
Write-Host 'Open the MIDI Add Track dialog, leave the count at 1, and focus the empty Name field.'
Write-Host 'Return focus to Cubase within 15 seconds. Do not press Add Track or Enter.'
for ($seconds = 15; $seconds -ge 1; $seconds--) {
    Write-Host ("Seconds left: {0}" -f $seconds)
    Start-Sleep -Seconds 1
}
try {
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $targetPid = [uint32]$processes[0].Id
    $dialog = [MontagClickPreflightReadOnly]::GetForegroundWindow()
    [uint32]$ownerPid = 0
    $thread = [MontagClickPreflightReadOnly]::GetWindowThreadProcessId($dialog, [ref]$ownerPid)
    if ($dialog -eq [IntPtr]::Zero -or $ownerPid -ne $targetPid) { throw 'Foreground window is not owned by Cubase15.' }
    $title = New-Object System.Text.StringBuilder 512
    [void][MontagClickPreflightReadOnly]::GetWindowText($dialog, $title, $title.Capacity)
    if ($title.ToString() -cne [MontagClickPreflightReadOnly]::RussianAddTrack) { throw 'Foreground window is not the expected Russian Add Track dialog.' }
    $info = New-Object MontagClickPreflightReadOnly+GUIINFO
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (-not [MontagClickPreflightReadOnly]::GetGUIThreadInfo($thread, [ref]$info)) { throw 'Could not inspect focus.' }
    if ($info.focus -eq [IntPtr]::Zero -or -not [MontagClickPreflightReadOnly]::IsChild($dialog, $info.focus)) { throw 'Focus is not a child of the dialog.' }
    if (-not [MontagClickPreflightReadOnly]::IsWindowVisible($info.focus)) { throw 'Focused child is not visible.' }
    $class = New-Object System.Text.StringBuilder 256
    [void][MontagClickPreflightReadOnly]::GetClassName($info.focus, $class, $class.Capacity)
    if ($class.ToString() -cne 'Edit') { throw 'Focused child is not Edit.' }
    $dialogRect = New-Object MontagClickPreflightReadOnly+RECT
    $focusRect = New-Object MontagClickPreflightReadOnly+RECT
    if (-not [MontagClickPreflightReadOnly]::GetWindowRect($dialog, [ref]$dialogRect)) { throw 'Could not inspect dialog rectangle.' }
    if (-not [MontagClickPreflightReadOnly]::GetWindowRect($info.focus, [ref]$focusRect)) { throw 'Could not inspect focus rectangle.' }
    $width = $dialogRect.Right - $dialogRect.Left
    $height = $dialogRect.Bottom - $dialogRect.Top
    if ($width -le 0 -or $height -le 0) { throw 'Invalid dialog dimensions.' }
    $relativeLeft = ($focusRect.Left - $dialogRect.Left) / $width
    $relativeTop = ($focusRect.Top - $dialogRect.Top) / $height
    $relativeRight = ($focusRect.Right - $dialogRect.Left) / $width
    $relativeBottom = ($focusRect.Bottom - $dialogRect.Top) / $height
    # These are merely the prior user's observations, not proof of a field's identity.
    $nameGeometryMatches = [Math]::Abs($relativeLeft - (249 / 455)) -le 0.01 -and `
        [Math]::Abs($relativeTop - (265 / 417)) -le 0.01 -and `
        [Math]::Abs($relativeRight - (420 / 455)) -le 0.01 -and `
        [Math]::Abs($relativeBottom - (282 / 417)) -le 0.01
    $point = New-Object MontagClickPreflightReadOnly+POINT
    $point.X = [int][Math]::Round($dialogRect.Left + $width * (384.5 / 455))
    $point.Y = [int][Math]::Round($dialogRect.Top + $height * (333.5 / 417))
    $hit = [MontagClickPreflightReadOnly]::WindowFromPoint($point)
    $root = if ($hit -ne [IntPtr]::Zero) { [MontagClickPreflightReadOnly]::GetAncestor($hit, 2) } else { [IntPtr]::Zero }
    [uint32]$hitPid = 0
    if ($hit -ne [IntPtr]::Zero) { [void][MontagClickPreflightReadOnly]::GetWindowThreadProcessId($hit, [ref]$hitPid) }
    $awareness = [MontagClickPreflightReadOnly]::GetAwarenessFromDpiAwarenessContext([MontagClickPreflightReadOnly]::GetThreadDpiAwarenessContext())
    if ($awareness -ne 2) { throw 'Probe thread is not per-monitor DPI aware; coordinates are not comparable.' }
    $windowDpi = [MontagClickPreflightReadOnly]::GetDpiForWindow($dialog)
    if ([MontagClickPreflightReadOnly]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed during inspection.' }
    Write-Host ("Dialog dimensions: {0} x {1}" -f $width, $height)
    Write-Host ("Thread DPI awareness (-1 invalid, 0 unaware, 1 system, 2 per-monitor): {0}" -f $awareness)
    Write-Host ("Dialog reported DPI: {0}" -f $windowDpi)
    Write-Host ("Focused Edit geometry matches the earlier name sample: {0}" -f $nameGeometryMatches)
    Write-Host ("Candidate point in this process coordinate space: {0},{1}" -f $point.X, $point.Y)
    Write-Host ("WindowFromPoint found a window: {0}" -f ($hit -ne [IntPtr]::Zero))
    Write-Host ("Hit belongs to Cubase: {0}; its root is the dialog: {1}" -f ($hitPid -eq $targetPid), ($root -eq $dialog))
    Write-Host 'No click was sent. The dialog type, count, field identity and coordinate safety were NOT verified.'
} catch {
    Write-Host ("Inspection stopped: {0}" -f $_.Exception.Message)
}
