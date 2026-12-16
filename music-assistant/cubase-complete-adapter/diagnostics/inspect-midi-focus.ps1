# Read-only structural diagnostic. Does not submit text, keys, or clicks to Cubase.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class MontagMidiDialogReadOnly {
    public delegate bool EnumProc(IntPtr hwnd, IntPtr data);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct GUIINFO {
        public int cbSize, flags;
        public IntPtr active, focus, capture, menuOwner, moveSize, caret;
        public RECT caretRect;
    }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint id, ref GUIINFO info);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hwnd, out RECT rect);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc callback, IntPtr data);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr hwnd, EnumProc callback, IntPtr data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder result, int count);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder result, int count);
    [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
    public static string Class(IntPtr hwnd) {
        if (hwnd == IntPtr.Zero) return "";
        var s = new StringBuilder(256); GetClassName(hwnd, s, s.Capacity); return s.ToString();
    }
    public static string Title(IntPtr hwnd) {
        var s = new StringBuilder(512); GetWindowText(hwnd, s, s.Capacity); return s.ToString();
    }
    public static IntPtr[] VisibleWindows(uint pid) {
        var found = new List<IntPtr>();
        EnumWindows((h, d) => { uint owner; GetWindowThreadProcessId(h, out owner);
            if (owner == pid && IsWindowVisible(h)) found.Add(h); return true; }, IntPtr.Zero);
        return found.ToArray();
    }
    public static IntPtr[] VisibleChildren(IntPtr parent) {
        var found = new List<IntPtr>();
        EnumChildWindows(parent, (h, d) => { if (IsWindowVisible(h)) found.Add(h); return true; }, IntPtr.Zero);
        return found.ToArray();
    }
}
'@
Write-Host 'Read-only diagnostic: no keystrokes, mouse input or project changes.'
Write-Host 'Open the already prepared MIDI Add Track dialog and select the empty Name field.'
Write-Host 'Do not type or press Add Track. Return focus to Cubase within 15 seconds.'
for ($seconds = 15; $seconds -ge 1; $seconds--) {
    Write-Host ("Seconds left: {0}" -f $seconds)
    Start-Sleep -Seconds 1
}
try {
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $targetPid = [uint32]$processes[0].Id
    $foreground = [MontagMidiDialogReadOnly]::GetForegroundWindow()
    [uint32]$foregroundPid = 0
    [void][MontagMidiDialogReadOnly]::GetWindowThreadProcessId($foreground, [ref]$foregroundPid)
    if ($foreground -eq [IntPtr]::Zero -or $foregroundPid -ne $targetPid) {
        throw 'Foreground window is not owned by Cubase15. Nothing was inspected.'
    }
    Write-Host '=== VISIBLE CUBASE WINDOWS (titles may contain project names) ==='
    foreach ($window in [MontagMidiDialogReadOnly]::VisibleWindows($targetPid)) {
        [uint32]$owner = 0
        $thread = [MontagMidiDialogReadOnly]::GetWindowThreadProcessId($window, [ref]$owner)
        $info = New-Object MontagMidiDialogReadOnly+GUIINFO
        $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
        $hasInfo = [MontagMidiDialogReadOnly]::GetGUIThreadInfo($thread, [ref]$info)
        $rect = New-Object MontagMidiDialogReadOnly+RECT
        $hasRect = [MontagMidiDialogReadOnly]::GetWindowRect($window, [ref]$rect)
        $children = @([MontagMidiDialogReadOnly]::VisibleChildren($window))
        Write-Host ('window title={0} class={1} foreground={2} children={3}' -f `
            [MontagMidiDialogReadOnly]::Title($window), [MontagMidiDialogReadOnly]::Class($window), ($window -eq $foreground), $children.Count)
        if ($hasRect) { Write-Host ('  rect={0},{1},{2},{3}' -f $rect.Left, $rect.Top, $rect.Right, $rect.Bottom) }
        if ($hasInfo) {
            Write-Host ('  focus_class={0} focus_is_window={1} caret_present={2} caret_rect={3},{4},{5},{6}' -f `
                [MontagMidiDialogReadOnly]::Class($info.focus), ($info.focus -eq $window), ($info.caret -ne [IntPtr]::Zero), `
                $info.caretRect.Left, $info.caretRect.Top, $info.caretRect.Right, $info.caretRect.Bottom)
        }
        foreach ($child in @($children | Select-Object -First 40)) {
            Write-Host ('  child class={0} id={1} focused={2}' -f [MontagMidiDialogReadOnly]::Class($child), `
                [MontagMidiDialogReadOnly]::GetDlgCtrlID($child), ($hasInfo -and $child -eq $info.focus))
        }
    }
    Write-Host '=== UI AUTOMATION FOCUS (name may contain personal text) ==='
    $focused = [System.Windows.Automation.AutomationElement]::FocusedElement
    if ($null -eq $focused) { Write-Host 'UIA focus unavailable.' }
    elseif ($focused.Current.ProcessId -ne [int]$targetPid) { Write-Host 'UIA focus is not owned by Cubase; details omitted.' }
    else {
        $current = $focused.Current
        $pattern = $null
        $hasValue = $focused.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pattern)
        Write-Host ('name={0} type={1} class={2} id={3}' -f $current.Name, $current.ControlType.ProgrammaticName, $current.ClassName, $current.AutomationId)
        Write-Host ('keyboard_focus={0} enabled={1} offscreen={2} value_pattern={3}' -f $current.HasKeyboardFocus, $current.IsEnabled, $current.IsOffscreen, $hasValue)
        if ($hasValue) { Write-Host ('value_read_only={0}' -f $pattern.Current.IsReadOnly) }
        Write-Host ('rect={0}' -f $current.BoundingRectangle)
    }
    Write-Host 'Inspection complete. No field values were read.'
} catch {
    Write-Host ('Inspection stopped: {0}' -f $_.Exception.Message)
}
