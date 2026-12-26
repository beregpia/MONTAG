# EXPERIMENTAL: ONE left-click attempt in a manually prepared MIDI Add Track dialog.
# No keyboard input, Enter, submit or track creation is intentionally sent.
# Calibration is specific to one observed 910x833, 192-DPI layout. It cannot prove the track type,
# quantity, or that an intervening window/interaction will not redirect the click. Use a disposable project.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class MontagOneCountClick {
    public const string RussianAddTrack = "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0442\u0440\u0435\u043A";
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct GUIINFO {
        public int cbSize, flags;
        public IntPtr active, focus, capture, menuOwner, moveSize, caret;
        public RECT caretRect;
    }
    [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT {
        public int dx, dy; public uint mouseData, dwFlags, time; public UIntPtr dwExtraInfo;
    }
    [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mouse; }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION input; }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint thread, ref GUIINFO info);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsChild(IntPtr parent, IntPtr child);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT point);
    [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern IntPtr GetThreadDpiAwarenessContext();
    [DllImport("user32.dll")] public static extern int GetAwarenessFromDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr SendMessageTimeout(
        IntPtr hwnd, uint message, UIntPtr wParam, StringBuilder text, uint flags, uint timeout, out UIntPtr result);
    [DllImport("user32.dll", SetLastError=true)] private static extern uint SendInput(uint count, INPUT[] inputs, int size);
    public static uint SendOneLeftClick() {
        var down = new INPUT { type = 0, input = new INPUTUNION { mouse = new MOUSEINPUT { dwFlags = 0x0002 } } };
        var up = new INPUT { type = 0, input = new INPUTUNION { mouse = new MOUSEINPUT { dwFlags = 0x0004 } } };
        int size = Marshal.SizeOf(typeof(INPUT));
        uint sent = SendInput(2, new INPUT[] { down, up }, size);
        // If only the down event was accepted, attempt a release to avoid a stuck button. Never retry a click.
        if (sent == 1) SendInput(1, new INPUT[] { up }, size);
        return sent;
    }
}
'@
function Get-VerifiedFocus([IntPtr]$Dialog, [uint32]$TargetPid) {
    [uint32]$pidOfDialog = 0
    $thread = [MontagOneCountClick]::GetWindowThreadProcessId($Dialog, [ref]$pidOfDialog)
    if ($pidOfDialog -ne $TargetPid -or $thread -eq 0) { throw 'Dialog process changed.' }
    $info = New-Object MontagOneCountClick+GUIINFO
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (-not [MontagOneCountClick]::GetGUIThreadInfo($thread, [ref]$info)) { throw 'Could not read dialog focus.' }
    if ($info.focus -eq [IntPtr]::Zero -or -not [MontagOneCountClick]::IsChild($Dialog, $info.focus) -or `
        -not [MontagOneCountClick]::IsWindowVisible($info.focus)) { throw 'Focused child is missing or hidden.' }
    $class = New-Object System.Text.StringBuilder 256
    [void][MontagOneCountClick]::GetClassName($info.focus, $class, $class.Capacity)
    if ($class.ToString() -cne 'Edit') { throw 'Focused child is not Edit.' }
    return $info.focus
}
function Read-EditText([IntPtr]$Edit) {
    $text = New-Object System.Text.StringBuilder 512
    [UIntPtr]$result = [UIntPtr]::Zero
    $capacity = [UIntPtr]::new([uint32]512)
    $ok = [MontagOneCountClick]::SendMessageTimeout($Edit, 0x000D, $capacity, $text, 2, 1000, [ref]$result)
    if ($ok -eq [IntPtr]::Zero) { throw 'Text read failed or timed out.' }
    return $text.ToString()
}
function Rect-Matches([MontagOneCountClick+RECT]$Rect, [MontagOneCountClick+RECT]$DialogRect, [double[]]$Expected) {
    $width = $DialogRect.Right - $DialogRect.Left
    $height = $DialogRect.Bottom - $DialogRect.Top
    if ($width -le 0 -or $height -le 0) { return $false }
    $actual = @((($Rect.Left - $DialogRect.Left) / $width), (($Rect.Top - $DialogRect.Top) / $height),
        (($Rect.Right - $DialogRect.Left) / $width), (($Rect.Bottom - $DialogRect.Top) / $height))
    for ($i = 0; $i -lt 4; $i++) { if ([Math]::Abs($actual[$i] - $Expected[$i]) -gt 0.008) { return $false } }
    return $true
}
$clickAttempted = $false
try {
    $oldDpiContext = [MontagOneCountClick]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
    if ($oldDpiContext -eq [IntPtr]::Zero) { throw 'Could not set per-monitor DPI awareness on this probe thread.' }
    Write-Host 'ONE CLICK EXPERIMENT. No keys or Enter are sent.'
    Write-Host 'First confirm visually: MIDI dialog, empty Name, count 1. Then focus Name in Cubase.'
    Write-Host 'In 20 seconds, the pointer may move to the expected count field. Do not touch mouse or keyboard.'
    Write-Host 'After it moves, there is a 10-second abort window: switch away from Cubase to cancel the click.'
    for ($seconds = 20; $seconds -ge 1; $seconds--) {
        Write-Host ("Seconds left: {0}" -f $seconds)
        Start-Sleep -Seconds 1
    }
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $targetPid = [uint32]$processes[0].Id
    $startTime = $processes[0].StartTime.ToUniversalTime()
    $dialog = [MontagOneCountClick]::GetForegroundWindow()
    [uint32]$dialogPid = 0
    [void][MontagOneCountClick]::GetWindowThreadProcessId($dialog, [ref]$dialogPid)
    if ($dialog -eq [IntPtr]::Zero -or $dialogPid -ne $targetPid) { throw 'Foreground is not Cubase15.' }
    $title = New-Object System.Text.StringBuilder 512
    [void][MontagOneCountClick]::GetWindowText($dialog, $title, $title.Capacity)
    if ($title.ToString() -cne [MontagOneCountClick]::RussianAddTrack) { throw 'Unexpected dialog title.' }
    $awareness = [MontagOneCountClick]::GetAwarenessFromDpiAwarenessContext([MontagOneCountClick]::GetThreadDpiAwarenessContext())
    if ($awareness -ne 2 -or [MontagOneCountClick]::GetDpiForWindow($dialog) -ne 192) { throw 'Unexpected DPI awareness or DPI.' }
    $dialogRect = New-Object MontagOneCountClick+RECT
    if (-not [MontagOneCountClick]::GetWindowRect($dialog, [ref]$dialogRect)) { throw 'Could not read dialog rectangle.' }
    $width = $dialogRect.Right - $dialogRect.Left
    $height = $dialogRect.Bottom - $dialogRect.Top
    if ($width -ne 910 -or $height -ne 833) { throw 'Dialog dimensions do not match the observed layout.' }
    $name = Get-VerifiedFocus $dialog $targetPid
    $nameRect = New-Object MontagOneCountClick+RECT
    if (-not [MontagOneCountClick]::GetWindowRect($name, [ref]$nameRect)) { throw 'Could not read focused rectangle.' }
    if (-not (Rect-Matches $nameRect $dialogRect @((249 / 455), (265 / 417), (420 / 455), (282 / 417)))) { throw 'Focused edit does not match the observed name geometry.' }
    if ((Read-EditText $name) -cne '') { throw 'The focused edit is not empty.' }
    if (([int][MontagOneCountClick]::GetAsyncKeyState(1) -band 0x8000) -ne 0) { throw 'Left mouse button is already held.' }
    $point = New-Object MontagOneCountClick+POINT
    $point.X = [int][Math]::Round($dialogRect.Left + $width * (384.5 / 455))
    $point.Y = [int][Math]::Round($dialogRect.Top + $height * (333.5 / 417))
    $hit = [MontagOneCountClick]::WindowFromPoint($point)
    if ($hit -eq [IntPtr]::Zero -or [MontagOneCountClick]::GetAncestor($hit, 2) -ne $dialog) { throw 'Candidate point is not owned by the dialog.' }
    [uint32]$hitPid = 0
    [void][MontagOneCountClick]::GetWindowThreadProcessId($hit, [ref]$hitPid)
    if ($hitPid -ne $targetPid) { throw 'Candidate point is not owned by Cubase.' }
    if ([MontagOneCountClick]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed before pointer move.' }
    if (-not [MontagOneCountClick]::SetCursorPos($point.X, $point.Y)) { throw 'Could not move pointer.' }
    Write-Host 'Pointer moved. If it is not over the quantity field, switch away from Cubase NOW; click aborts in 10 seconds.'
    Start-Sleep -Seconds 10
    $cursor = New-Object MontagOneCountClick+POINT
    if (-not [MontagOneCountClick]::GetCursorPos([ref]$cursor)) { throw 'Could not read pointer position.' }
    if ($cursor.X -ne $point.X -or $cursor.Y -ne $point.Y) { throw 'Pointer moved during the abort window.' }
    if ([MontagOneCountClick]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed during the abort window.' }
    $current = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($current.Count -ne 1 -or [uint32]$current[0].Id -ne $targetPid -or $current[0].StartTime.ToUniversalTime() -ne $startTime) { throw 'Cubase process changed.' }
    $again = New-Object MontagOneCountClick+RECT
    if (-not [MontagOneCountClick]::GetWindowRect($dialog, [ref]$again)) { throw 'Dialog disappeared.' }
    if ($again.Left -ne $dialogRect.Left -or $again.Top -ne $dialogRect.Top -or $again.Right -ne $dialogRect.Right -or $again.Bottom -ne $dialogRect.Bottom) { throw 'Dialog moved or resized.' }
    if ((Get-VerifiedFocus $dialog $targetPid) -ne $name) { throw 'Focus changed during the abort window.' }
    if ((Read-EditText $name) -cne '') { throw 'Name field changed during the abort window.' }
    if ([MontagOneCountClick]::WindowFromPoint($point) -ne $hit -or [MontagOneCountClick]::GetAncestor($hit, 2) -ne $dialog) { throw 'Window at candidate point changed.' }
    if (([int][MontagOneCountClick]::GetAsyncKeyState(1) -band 0x8000) -ne 0) { throw 'Left mouse button is held.' }
    $awareness = [MontagOneCountClick]::GetAwarenessFromDpiAwarenessContext([MontagOneCountClick]::GetThreadDpiAwarenessContext())
    if ($awareness -ne 2 -or [MontagOneCountClick]::GetForegroundWindow() -ne $dialog) { throw 'DPI context or foreground changed before click.' }
    $clickAttempted = $true
    $sent = [MontagOneCountClick]::SendOneLeftClick()
    if ($sent -ne 2) { throw ("Input returned {0} events; effect is unknown." -f $sent) }
    Start-Sleep -Milliseconds 400
    if ([MontagOneCountClick]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed after click.' }
    $focused = Get-VerifiedFocus $dialog $targetPid
    $countRect = New-Object MontagOneCountClick+RECT
    if (-not [MontagOneCountClick]::GetWindowRect($focused, [ref]$countRect)) { throw 'Could not read focus rectangle after click.' }
    if (-not (Rect-Matches $countRect $dialogRect @((349 / 455), (325 / 417), (420 / 455), (342 / 417)))) { throw 'Focused edit does not match observed count geometry.' }
    if ((Read-EditText $focused) -cne '1') { throw 'Focused edit text was not exactly 1.' }
    Write-Host 'One left click was sent. Focus geometry matched the observed count field and its text was exactly 1.'
    Write-Host 'This does NOT verify the track type, general click safety, or track creation. No Enter was sent.'
} catch {
    if ($clickAttempted) { Write-Host 'A click was attempted; its effect is unknown. Inspect Cubase before doing anything else.' }
    else { Write-Host 'No click was attempted. The pointer may have moved; inspect Cubase.' }
    Write-Host ("Experiment stopped: {0}" -f $_.Exception.Message)
}
