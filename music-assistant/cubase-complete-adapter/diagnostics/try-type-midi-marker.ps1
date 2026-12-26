# EXPERIMENTAL: types only a fixed marker into an already-focused, verified-looking Name field.
# This sends keyboard input to the desktop. It does not intentionally submit the dialog or create tracks.
# Window/focus checks cannot eliminate races. Use only with user consent in a disposable project.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class MontagMarkerTyping {
    public const string RussianAddTrack = "\u0414\u043E\u0431\u0430\u0432\u0438\u0442\u044C \u0442\u0440\u0435\u043A";
    public const string Marker = "MCP_PROBE_42";
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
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
    [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern IntPtr GetThreadDpiAwarenessContext();
    [DllImport("user32.dll")] public static extern int GetAwarenessFromDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)] public static extern IntPtr SendMessageTimeout(
        IntPtr hwnd, uint message, UIntPtr wParam, StringBuilder text, uint flags, uint timeout, out UIntPtr result);
    [DllImport("user32.dll", SetLastError=true)] private static extern uint SendInput(uint count, INPUT[] inputs, int size);
    private static INPUT UnicodeEvent(char ch, bool up) {
        return new INPUT { type = 1, input = new INPUTUNION { keyboard = new KEYBDINPUT {
            wVk = 0, wScan = ch, dwFlags = up ? 0x0006u : 0x0004u
        } } };
    }
    public static uint SendFixedMarker() {
        var inputs = new List<INPUT>();
        foreach (char ch in Marker) {
            if (!((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9') || ch == '_'))
                throw new InvalidOperationException("The fixed marker contains unsupported characters.");
            inputs.Add(UnicodeEvent(ch, false));
            inputs.Add(UnicodeEvent(ch, true));
        }
        int size = Marshal.SizeOf(typeof(INPUT));
        uint sent = SendInput((uint)inputs.Count, inputs.ToArray(), size);
        // If a partial call inserted a key-down without its key-up, attempt a release; never retry the marker.
        if (sent < inputs.Count && sent % 2 == 1) {
            char last = Marker[(int)(sent / 2)];
            SendInput(1, new INPUT[] { UnicodeEvent(last, true) }, size);
        }
        return sent;
    }
}
'@
function Get-VerifiedName([IntPtr]$Dialog, [uint32]$TargetPid, [MontagMarkerTyping+RECT]$DialogRect) {
    [uint32]$owner = 0
    $thread = [MontagMarkerTyping]::GetWindowThreadProcessId($Dialog, [ref]$owner)
    if ($owner -ne $TargetPid -or $thread -eq 0) { throw 'Dialog process changed.' }
    $info = New-Object MontagMarkerTyping+GUIINFO
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (-not [MontagMarkerTyping]::GetGUIThreadInfo($thread, [ref]$info)) { throw 'Could not read focus.' }
    if ($info.focus -eq [IntPtr]::Zero -or -not [MontagMarkerTyping]::IsChild($Dialog, $info.focus) -or `
        -not [MontagMarkerTyping]::IsWindowVisible($info.focus) -or -not [MontagMarkerTyping]::IsWindowEnabled($info.focus)) {
        throw 'Focused child is missing, hidden or disabled.'
    }
    $class = New-Object System.Text.StringBuilder 256
    [void][MontagMarkerTyping]::GetClassName($info.focus, $class, $class.Capacity)
    if ($class.ToString() -cne 'Edit') { throw 'Focused child is not Edit.' }
    $r = New-Object MontagMarkerTyping+RECT
    if (-not [MontagMarkerTyping]::GetWindowRect($info.focus, [ref]$r)) { throw 'Could not read focus rectangle.' }
    $width = $DialogRect.Right - $DialogRect.Left
    $height = $DialogRect.Bottom - $DialogRect.Top
    if ($width -ne 910 -or $height -ne 833) { throw 'Dialog dimensions differ from the observed layout.' }
    $actual = @((($r.Left - $DialogRect.Left) / $width), (($r.Top - $DialogRect.Top) / $height),
        (($r.Right - $DialogRect.Left) / $width), (($r.Bottom - $DialogRect.Top) / $height))
    $expected = @((249 / 455), (265 / 417), (420 / 455), (282 / 417))
    for ($i = 0; $i -lt 4; $i++) {
        if ([Math]::Abs($actual[$i] - $expected[$i]) -gt 0.008) { throw 'Focus differs from the observed Name geometry.' }
    }
    return $info.focus
}
function Read-EditText([IntPtr]$Edit) {
    $text = New-Object System.Text.StringBuilder 512
    [UIntPtr]$result = [UIntPtr]::Zero
    $capacity = [UIntPtr]::new([uint32]512)
    $ok = [MontagMarkerTyping]::SendMessageTimeout($Edit, 0x000D, $capacity, $text, 2, 1000, [ref]$result)
    if ($ok -eq [IntPtr]::Zero) { throw 'Text read failed or timed out.' }
    return $text.ToString()
}
function Assert-NoModifiers {
    # Shift, Ctrl, Alt, left Windows, right Windows. This cannot eliminate input races.
    foreach ($key in @(16, 17, 18, 91, 92)) {
        if (([int][MontagMarkerTyping]::GetAsyncKeyState($key) -band 0x8000) -ne 0) { throw 'A modifier key is held.' }
    }
}
$inputAttempted = $false
try {
    $oldDpiContext = [MontagMarkerTyping]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
    if ($oldDpiContext -eq [IntPtr]::Zero) { throw 'Could not set per-monitor DPI awareness on this probe thread.' }
    Write-Host 'EXPERIMENT: sends only MCP_PROBE_42, not Enter or any mouse input.'
    Write-Host 'First confirm MIDI, empty Name, count 1. Focus Name within 20 seconds.'
    Write-Host 'To abort, switch away from Cubase and remain there until the test stops.'
    for ($seconds = 20; $seconds -ge 1; $seconds--) {
        Write-Host ("Seconds left: {0}" -f $seconds)
        Start-Sleep -Seconds 1
    }
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $targetPid = [uint32]$processes[0].Id
    $startTime = $processes[0].StartTime.ToUniversalTime()
    $dialog = [MontagMarkerTyping]::GetForegroundWindow()
    [uint32]$owner = 0
    [void][MontagMarkerTyping]::GetWindowThreadProcessId($dialog, [ref]$owner)
    if ($dialog -eq [IntPtr]::Zero -or $owner -ne $targetPid) { throw 'Foreground is not Cubase15.' }
    $title = New-Object System.Text.StringBuilder 512
    [void][MontagMarkerTyping]::GetWindowText($dialog, $title, $title.Capacity)
    if ($title.ToString() -cne [MontagMarkerTyping]::RussianAddTrack) { throw 'Unexpected dialog title.' }
    $awareness = [MontagMarkerTyping]::GetAwarenessFromDpiAwarenessContext([MontagMarkerTyping]::GetThreadDpiAwarenessContext())
    if ($awareness -ne 2 -or [MontagMarkerTyping]::GetDpiForWindow($dialog) -ne 192) { throw 'Unexpected DPI awareness or DPI.' }
    $dialogRect = New-Object MontagMarkerTyping+RECT
    if (-not [MontagMarkerTyping]::GetWindowRect($dialog, [ref]$dialogRect)) { throw 'Could not inspect dialog.' }
    $field = Get-VerifiedName $dialog $targetPid $dialogRect
    if ((Read-EditText $field) -cne '') { throw 'Focused Name-like field is not empty.' }
    Assert-NoModifiers
    Start-Sleep -Milliseconds 350
    if ([MontagMarkerTyping]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed before typing.' }
    $current = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($current.Count -ne 1 -or [uint32]$current[0].Id -ne $targetPid -or $current[0].StartTime.ToUniversalTime() -ne $startTime) { throw 'Cubase process changed.' }
    $again = New-Object MontagMarkerTyping+RECT
    if (-not [MontagMarkerTyping]::GetWindowRect($dialog, [ref]$again)) { throw 'Dialog disappeared.' }
    if ($again.Left -ne $dialogRect.Left -or $again.Top -ne $dialogRect.Top -or $again.Right -ne $dialogRect.Right -or $again.Bottom -ne $dialogRect.Bottom) { throw 'Dialog moved or resized.' }
    if ((Get-VerifiedName $dialog $targetPid $dialogRect) -ne $field) { throw 'Focus changed before typing.' }
    if ((Read-EditText $field) -cne '') { throw 'Focused field changed before typing.' }
    Assert-NoModifiers
    $awareness = [MontagMarkerTyping]::GetAwarenessFromDpiAwarenessContext([MontagMarkerTyping]::GetThreadDpiAwarenessContext())
    if ($awareness -ne 2 -or [MontagMarkerTyping]::GetDpiForWindow($dialog) -ne 192 -or `
        [MontagMarkerTyping]::GetForegroundWindow() -ne $dialog) { throw 'DPI context or foreground changed before typing.' }
    $inputAttempted = $true
    $sent = [MontagMarkerTyping]::SendFixedMarker()
    if ($sent -ne (2 * [MontagMarkerTyping]::Marker.Length)) { throw ("Input returned {0} events; effect is unknown." -f $sent) }
    Start-Sleep -Milliseconds 400
    if ([MontagMarkerTyping]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed after typing.' }
    if ((Get-VerifiedName $dialog $targetPid $dialogRect) -ne $field) { throw 'Focus changed after typing.' }
    if ((Read-EditText $field) -cne [MontagMarkerTyping]::Marker) { throw 'The focused field did not echo the exact marker.' }
    Write-Host 'Fixed marker sent once and read back exactly from the focused Name-like field.'
    Write-Host 'No Enter or mouse input was sent. This does not verify the track type or create a track.'
} catch {
    if ($inputAttempted) { Write-Host 'Typing was attempted; its effect is unknown. Inspect Cubase before doing anything else.' }
    else { Write-Host 'No typing was attempted. Inspect Cubase.' }
    Write-Host ("Experiment stopped: {0}" -f $_.Exception.Message)
}
