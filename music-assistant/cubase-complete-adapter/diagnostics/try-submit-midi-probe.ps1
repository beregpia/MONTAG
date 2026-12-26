# EXPERIMENTAL: one authorized attempt to submit the current MIDI Add Track dialog.
# This script sends up to two mouse clicks and one Enter attempt, which may create a track.
# The user must first confirm a disposable project, MIDI type, name MCP_PROBE_42 and quantity 1.
# Checks and calibration do not eliminate races or prove the track type. NEVER automatically retry.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class MontagSubmitMidiProbe {
    public const string RussianAddTrack = "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0442\u0440\u0435\u043A";
    public const string ExpectedName = "MCP_PROBE_42";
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
    [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT {
        public ushort wVk, wScan; public uint dwFlags, time; public UIntPtr dwExtraInfo;
    }
    [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION {
        [FieldOffset(0)] public MOUSEINPUT mouse;
        [FieldOffset(0)] public KEYBDINPUT keyboard;
    }
    [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION input; }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint thread, ref GUIINFO info);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr hwnd);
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
    public static uint ClickOnce() {
        var down = new INPUT { type = 0, input = new INPUTUNION { mouse = new MOUSEINPUT { dwFlags = 0x0002 } } };
        var up = new INPUT { type = 0, input = new INPUTUNION { mouse = new MOUSEINPUT { dwFlags = 0x0004 } } };
        int size = Marshal.SizeOf(typeof(INPUT));
        uint sent = SendInput(2, new INPUT[] { down, up }, size);
        if (sent == 1) SendInput(1, new INPUT[] { up }, size); // release only, never retry the click
        return sent;
    }
    public static uint SubmitEnterOnce() {
        var down = new INPUT { type = 1, input = new INPUTUNION { keyboard = new KEYBDINPUT { wVk = 0x0D, dwFlags = 0 } } };
        var up = new INPUT { type = 1, input = new INPUTUNION { keyboard = new KEYBDINPUT { wVk = 0x0D, dwFlags = 0x0002 } } };
        int size = Marshal.SizeOf(typeof(INPUT));
        uint sent = SendInput(2, new INPUT[] { down, up }, size);
        if (sent == 1) SendInput(1, new INPUT[] { up }, size); // release only; NEVER retry Enter
        return sent;
    }
}
'@
function Read-EditText([IntPtr]$Edit) {
    $text = New-Object System.Text.StringBuilder 512
    [UIntPtr]$result = [UIntPtr]::Zero
    $ok = [MontagSubmitMidiProbe]::SendMessageTimeout($Edit, 0x000D, [UIntPtr]::new([uint32]512), $text, 2, 1000, [ref]$result)
    if ($ok -eq [IntPtr]::Zero) { throw 'Text read failed or timed out.' }
    return $text.ToString()
}
function Assert-NoHeldInput {
    # Left mouse button, Enter, Shift, Ctrl, Alt, left Windows, right Windows.
    foreach ($key in @(1, 13, 16, 17, 18, 91, 92)) {
        if (([int][MontagSubmitMidiProbe]::GetAsyncKeyState($key) -band 0x8000) -ne 0) { throw 'A mouse button or modifier key is held.' }
    }
}
function Assert-Context {
    if ([MontagSubmitMidiProbe]::GetForegroundWindow() -ne $script:dialog) { throw 'Foreground changed.' }
    $current = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($current.Count -ne 1 -or [uint32]$current[0].Id -ne $script:targetPid -or `
        $current[0].StartTime.ToUniversalTime() -ne $script:processStart) { throw 'Cubase process changed.' }
    [uint32]$owner = 0
    [void][MontagSubmitMidiProbe]::GetWindowThreadProcessId($script:dialog, [ref]$owner)
    if ($owner -ne $script:targetPid -or -not [MontagSubmitMidiProbe]::IsWindowVisible($script:dialog) -or `
        -not [MontagSubmitMidiProbe]::IsWindowEnabled($script:dialog)) { throw 'Dialog disappeared or is disabled.' }
    $title = New-Object System.Text.StringBuilder 512
    [void][MontagSubmitMidiProbe]::GetWindowText($script:dialog, $title, $title.Capacity)
    if ($title.ToString() -cne [MontagSubmitMidiProbe]::RussianAddTrack) { throw 'Dialog title changed.' }
    $awareness = [MontagSubmitMidiProbe]::GetAwarenessFromDpiAwarenessContext([MontagSubmitMidiProbe]::GetThreadDpiAwarenessContext())
    if ($awareness -ne 2 -or [MontagSubmitMidiProbe]::GetDpiForWindow($script:dialog) -ne 192) { throw 'DPI context changed.' }
    $rect = New-Object MontagSubmitMidiProbe+RECT
    if (-not [MontagSubmitMidiProbe]::GetWindowRect($script:dialog, [ref]$rect)) { throw 'Could not inspect dialog rectangle.' }
    if ($rect.Left -ne $script:dialogRect.Left -or $rect.Top -ne $script:dialogRect.Top -or `
        $rect.Right -ne $script:dialogRect.Right -or $rect.Bottom -ne $script:dialogRect.Bottom) { throw 'Dialog moved or resized.' }
    Assert-NoHeldInput
}
function Assert-Focus([string]$Stage) {
    [uint32]$owner = 0
    $thread = [MontagSubmitMidiProbe]::GetWindowThreadProcessId($script:dialog, [ref]$owner)
    if ($owner -ne $script:targetPid -or $thread -eq 0) { throw 'Dialog process changed.' }
    $info = New-Object MontagSubmitMidiProbe+GUIINFO
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (-not [MontagSubmitMidiProbe]::GetGUIThreadInfo($thread, [ref]$info)) { throw 'Could not inspect focus.' }
    if ($info.focus -eq [IntPtr]::Zero -or -not [MontagSubmitMidiProbe]::IsChild($script:dialog, $info.focus) -or `
        -not [MontagSubmitMidiProbe]::IsWindowVisible($info.focus) -or -not [MontagSubmitMidiProbe]::IsWindowEnabled($info.focus)) { throw 'Focused child is missing, hidden or disabled.' }
    $class = New-Object System.Text.StringBuilder 256
    [void][MontagSubmitMidiProbe]::GetClassName($info.focus, $class, $class.Capacity)
    if ($class.ToString() -cne 'Edit') { throw 'Focused child is not Edit.' }
    $rect = New-Object MontagSubmitMidiProbe+RECT
    if (-not [MontagSubmitMidiProbe]::GetWindowRect($info.focus, [ref]$rect)) { throw 'Could not inspect focus rectangle.' }
    $width = $script:dialogRect.Right - $script:dialogRect.Left
    $height = $script:dialogRect.Bottom - $script:dialogRect.Top
    $actual = @((($rect.Left - $script:dialogRect.Left) / $width), (($rect.Top - $script:dialogRect.Top) / $height),
        (($rect.Right - $script:dialogRect.Left) / $width), (($rect.Bottom - $script:dialogRect.Top) / $height))
    if ($Stage -ceq 'name') {
        $expected = @((249 / 455), (265 / 417), (420 / 455), (282 / 417))
        $expectedText = [MontagSubmitMidiProbe]::ExpectedName
    } elseif ($Stage -ceq 'count') {
        $expected = @((349 / 455), (325 / 417), (420 / 455), (342 / 417))
        $expectedText = '1'
    } else { throw 'Unknown focus stage.' }
    for ($i = 0; $i -lt 4; $i++) {
        if ([Math]::Abs($actual[$i] - $expected[$i]) -gt 0.008) { throw ("Unexpected {0} geometry." -f $Stage) }
    }
    if ((Read-EditText $info.focus) -cne $expectedText) { throw ("Unexpected {0} field text." -f $Stage) }
    return $info.focus
}
function Move-AndClick([string]$From, [string]$To, [double]$RelativeX, [double]$RelativeY) {
    Assert-Context
    $oldFocus = Assert-Focus $From
    $point = New-Object MontagSubmitMidiProbe+POINT
    $point.X = [int][Math]::Round($script:dialogRect.Left + 910 * $RelativeX)
    $point.Y = [int][Math]::Round($script:dialogRect.Top + 833 * $RelativeY)
    $hit = [MontagSubmitMidiProbe]::WindowFromPoint($point)
    if ($hit -eq [IntPtr]::Zero -or [MontagSubmitMidiProbe]::GetAncestor($hit, 2) -ne $script:dialog) { throw 'Candidate point is not owned by the dialog.' }
    [uint32]$hitPid = 0
    [void][MontagSubmitMidiProbe]::GetWindowThreadProcessId($hit, [ref]$hitPid)
    if ($hitPid -ne $script:targetPid) { throw 'Candidate point is not owned by Cubase.' }
    Assert-Context
    if (-not [MontagSubmitMidiProbe]::SetCursorPos($point.X, $point.Y)) { throw 'Could not move pointer.' }
    Write-Host ("Pointer moved toward {0}. If incorrect, switch away from Cubase NOW and remain there." -f $To)
    Write-Host 'Waiting 10 seconds before a single click.'
    Start-Sleep -Seconds 10
    $cursor = New-Object MontagSubmitMidiProbe+POINT
    if (-not [MontagSubmitMidiProbe]::GetCursorPos([ref]$cursor)) { throw 'Could not inspect pointer.' }
    if ($cursor.X -ne $point.X -or $cursor.Y -ne $point.Y) { throw 'Pointer moved during abort window.' }
    Assert-Context
    if ((Assert-Focus $From) -ne $oldFocus) { throw 'Focus changed during abort window.' }
    if ([MontagSubmitMidiProbe]::WindowFromPoint($point) -ne $hit -or [MontagSubmitMidiProbe]::GetAncestor($hit, 2) -ne $script:dialog) { throw 'Window at candidate point changed.' }
    Assert-Context
    $script:clicksAttempted++
    $sent = [MontagSubmitMidiProbe]::ClickOnce()
    if ($sent -ne 2) { throw ("Mouse input returned {0} events; effect unknown." -f $sent) }
    Start-Sleep -Milliseconds 400
    Assert-Context
    [void](Assert-Focus $To)
}
$script:clicksAttempted = 0
$script:submissionAttempted = $false
try {
    $oldDpiContext = [MontagSubmitMidiProbe]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
    if ($oldDpiContext -eq [IntPtr]::Zero) { throw 'Could not set per-monitor DPI awareness on this probe thread.' }
    Write-Host 'AUTHORIZED EXPERIMENT: up to two clicks, then ONE Enter attempt. This can create a track.'
    Write-Host 'Before continuing, the user must visually confirm: disposable project, MIDI, MCP_PROBE_42, count 1.'
    Write-Host 'Within 20 seconds focus the Name field; then do not touch mouse or keyboard.'
    Write-Host 'Switch away from Cubase and remain there to abort before any next input.'
    for ($seconds = 20; $seconds -ge 1; $seconds--) {
        Write-Host ("Seconds left: {0}" -f $seconds)
        Start-Sleep -Seconds 1
    }
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $script:targetPid = [uint32]$processes[0].Id
    $script:processStart = $processes[0].StartTime.ToUniversalTime()
    $script:dialog = [MontagSubmitMidiProbe]::GetForegroundWindow()
    [uint32]$owner = 0
    [void][MontagSubmitMidiProbe]::GetWindowThreadProcessId($script:dialog, [ref]$owner)
    if ($script:dialog -eq [IntPtr]::Zero -or $owner -ne $script:targetPid) { throw 'Foreground is not Cubase15.' }
    $script:dialogRect = New-Object MontagSubmitMidiProbe+RECT
    if (-not [MontagSubmitMidiProbe]::GetWindowRect($script:dialog, [ref]$script:dialogRect)) { throw 'Could not read dialog rectangle.' }
    if (($script:dialogRect.Right - $script:dialogRect.Left) -ne 910 -or `
        ($script:dialogRect.Bottom - $script:dialogRect.Top) -ne 833) { throw 'Dialog dimensions do not match the observed layout.' }
    Assert-Context
    [void](Assert-Focus 'name')
    Move-AndClick 'name' 'count' (384.5 / 455) (333.5 / 417)
    # Re-check count as the input focus immediately before switching back to Name.
    Assert-Context
    [void](Assert-Focus 'count')
    Move-AndClick 'count' 'name' (334.5 / 455) (273.5 / 417)
    Assert-Context
    [void](Assert-Focus 'name')
    Write-Host 'Count was read as exactly 1 and the Name-like field was read as MCP_PROBE_42.'
    Write-Host 'ONE Enter attempt is scheduled in 10 seconds. To abort, switch away from Cubase and remain there.'
    Start-Sleep -Seconds 10
    Assert-Context
    [void](Assert-Focus 'name')
    Assert-Context
    $script:submissionAttempted = $true
    $sent = [MontagSubmitMidiProbe]::SubmitEnterOnce()
    Write-Host ("Enter input events accepted: {0} of 2." -f $sent)
    if ($sent -ne 2) { throw 'Enter input was partial or rejected; effect is unknown.' }
    Start-Sleep -Seconds 2
    $stillVisible = [MontagSubmitMidiProbe]::IsWindowVisible($script:dialog)
    Write-Host ("Original dialog handle still visible: {0}" -f $stillVisible)
    Write-Host 'Enter was attempted exactly once. Track creation and track type were NOT verified.'
    Write-Host 'DO NOT RETRY. Inspect the Cubase project and report the result.'
} catch {
    if ($script:submissionAttempted) {
        Write-Host 'Enter was attempted; the outcome is UNKNOWN. DO NOT RETRY. Inspect the Cubase project.'
    } else {
        Write-Host ("Enter was NOT attempted; {0} mouse click attempt(s) may have occurred." -f $script:clicksAttempted)
        Write-Host 'Inspect the dialog and project. Do not retry automatically.'
    }
    Write-Host ("Experiment stopped: {0}" -f $_.Exception.Message)
}
