# Read-only geometry probe. The Field argument is a user-supplied label, not proof of field identity.
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('name', 'count')]
    [string]$Field
)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class MontagFieldGeometryReadOnly {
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
    [DllImport("user32.dll")] public static extern int GetDlgCtrlID(IntPtr hwnd);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hwnd, StringBuilder text, int capacity);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int capacity);
}
'@
Write-Host 'READ ONLY: no clicks, keystrokes, field values or project changes.'
Write-Host ("Within 15 seconds, focus the {0} field in the already-open MIDI dialog." -f $Field)
Write-Host 'Do not type or press Enter or Add Track.'
for ($seconds = 15; $seconds -ge 1; $seconds--) {
    Write-Host ("Seconds left: {0}" -f $seconds)
    Start-Sleep -Seconds 1
}
try {
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $targetPid = [uint32]$processes[0].Id
    $dialog = [MontagFieldGeometryReadOnly]::GetForegroundWindow()
    [uint32]$ownerPid = 0
    $thread = [MontagFieldGeometryReadOnly]::GetWindowThreadProcessId($dialog, [ref]$ownerPid)
    if ($dialog -eq [IntPtr]::Zero -or $ownerPid -ne $targetPid) { throw 'Foreground window is not owned by Cubase15.' }
    $title = New-Object System.Text.StringBuilder 512
    [void][MontagFieldGeometryReadOnly]::GetWindowText($dialog, $title, $title.Capacity)
    if ($title.ToString() -cne [MontagFieldGeometryReadOnly]::RussianAddTrack) { throw 'Foreground window is not the expected Russian Add Track dialog.' }
    $info = New-Object MontagFieldGeometryReadOnly+GUIINFO
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (-not [MontagFieldGeometryReadOnly]::GetGUIThreadInfo($thread, [ref]$info)) { throw 'Could not inspect focus.' }
    if ($info.focus -eq [IntPtr]::Zero -or -not [MontagFieldGeometryReadOnly]::IsChild($dialog, $info.focus)) { throw 'Focus is not a child of the foreground dialog.' }
    if (-not [MontagFieldGeometryReadOnly]::IsWindowVisible($info.focus)) { throw 'The focused child is not visible.' }
    $class = New-Object System.Text.StringBuilder 256
    [void][MontagFieldGeometryReadOnly]::GetClassName($info.focus, $class, $class.Capacity)
    if ($class.ToString() -cne 'Edit') { throw ("Focused child is not Edit: {0}" -f $class) }
    $dialogRect = New-Object MontagFieldGeometryReadOnly+RECT
    $fieldRect = New-Object MontagFieldGeometryReadOnly+RECT
    if (-not [MontagFieldGeometryReadOnly]::GetWindowRect($dialog, [ref]$dialogRect)) { throw 'Could not read dialog rectangle.' }
    if (-not [MontagFieldGeometryReadOnly]::GetWindowRect($info.focus, [ref]$fieldRect)) { throw 'Could not read focused rectangle.' }
    if ([MontagFieldGeometryReadOnly]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed during inspection.' }
    $width = $dialogRect.Right - $dialogRect.Left
    $height = $dialogRect.Bottom - $dialogRect.Top
    if ($width -le 0 -or $height -le 0) { throw 'Invalid dialog size.' }
    $inside = $fieldRect.Left -ge $dialogRect.Left -and $fieldRect.Top -ge $dialogRect.Top -and `
        $fieldRect.Right -le $dialogRect.Right -and $fieldRect.Bottom -le $dialogRect.Bottom
    Write-Host ("User label (not independently verified): {0}" -f $Field)
    Write-Host ("Dialog size: {0} x {1}" -f $width, $height)
    Write-Host ("Focus class: {0}; control ID: {1}; rect inside dialog: {2}" -f $class, [MontagFieldGeometryReadOnly]::GetDlgCtrlID($info.focus), $inside)
    Write-Host ("Focused rect relative to dialog: {0},{1},{2},{3}" -f `
        ($fieldRect.Left - $dialogRect.Left), ($fieldRect.Top - $dialogRect.Top), `
        ($fieldRect.Right - $dialogRect.Left), ($fieldRect.Bottom - $dialogRect.Top))
    Write-Host ("Normalized rect: {0:F4},{1:F4},{2:F4},{3:F4}" -f `
        (($fieldRect.Left - $dialogRect.Left) / $width), (($fieldRect.Top - $dialogRect.Top) / $height), `
        (($fieldRect.Right - $dialogRect.Left) / $width), (($fieldRect.Bottom - $dialogRect.Top) / $height))
    Write-Host 'Inspection complete; field identity and project state were not verified.'
} catch {
    Write-Host ("Inspection stopped: {0}" -f $_.Exception.Message)
}
