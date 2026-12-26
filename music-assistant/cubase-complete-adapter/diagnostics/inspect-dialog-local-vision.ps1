# Standalone diagnostic. Sends one in-memory screenshot of the whole dialog to a loopback HTTP server.
# The server and model may retain data or forward it elsewhere; their behavior is outside this script's control.
# No input, tools, project modifications or screenshot files. No output authorizes any action.
param(
    [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$Model,
    [Parameter(Mandatory = $true)][ValidateRange(1,65535)][int]$Port
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies 'System.Drawing' -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class MontagBoundVisionReadOnly {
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

    public static byte[] CaptureDialogPng(IntPtr hwnd, int width, int height) {
        // Restrict memory and reject impossible dimensions before making a bitmap.
        if (width <= 0 || height <= 0 || width > 4096 || height > 4096 || (long)width * height > 12000000)
            throw new ArgumentOutOfRangeException("width", "Capture dimensions exceed the diagnostic limit.");
        using (var image = new Bitmap(width, height, PixelFormat.Format32bppArgb))
        using (var graphics = Graphics.FromImage(image)) {
            IntPtr hdc = graphics.GetHdc();
            try {
                if (!PrintWindow(hwnd, hdc, 2)) throw new InvalidOperationException("PrintWindow returned false.");
            } finally { graphics.ReleaseHdc(hdc); }
            using (var memory = new MemoryStream()) {
                image.Save(memory, ImageFormat.Png);
                return memory.ToArray();
            }
        }
    }
}
'@

function Read-Observation {
    if (-not [MontagBoundVisionReadOnly]::AreDpiAwarenessContextsEqual(
        [MontagBoundVisionReadOnly]::GetThreadDpiAwarenessContext(), [IntPtr]::new(-4))) {
        throw 'Probe thread is not per-monitor-v2 DPI aware.'
    }
    $processes = @(Get-Process -Name 'Cubase15' -ErrorAction Stop)
    if ($processes.Count -ne 1) { throw 'Exactly one Cubase15 process is required.' }
    $process = $processes[0]
    $dialog = [MontagBoundVisionReadOnly]::GetForegroundWindow()
    [uint32]$ownerPid = 0
    $thread = [MontagBoundVisionReadOnly]::GetWindowThreadProcessId($dialog, [ref]$ownerPid)
    if ($dialog -eq [IntPtr]::Zero -or $thread -eq 0 -or $ownerPid -ne [uint32]$process.Id) {
        throw 'Foreground window is not owned by the Cubase15 process.'
    }
    if (-not [MontagBoundVisionReadOnly]::IsWindowVisible($dialog)) { throw 'Foreground window is not visible.' }
    $title = New-Object System.Text.StringBuilder 512
    [void][MontagBoundVisionReadOnly]::GetWindowText($dialog, $title, $title.Capacity)
    if ($title.ToString() -cne [MontagBoundVisionReadOnly]::RussianAddTrack) {
        throw 'Foreground window is not the expected Russian Add Track title.'
    }
    $info = New-Object MontagBoundVisionReadOnly+GUIINFO
    $info.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($info)
    if (-not [MontagBoundVisionReadOnly]::GetGUIThreadInfo($thread, [ref]$info)) { throw 'Could not inspect focus.' }
    if ($info.focus -eq [IntPtr]::Zero -or -not [MontagBoundVisionReadOnly]::IsChild($dialog, $info.focus) -or `
        -not [MontagBoundVisionReadOnly]::IsWindowVisible($info.focus)) { throw 'Focus is not a visible child of the dialog.' }
    $class = New-Object System.Text.StringBuilder 256
    [void][MontagBoundVisionReadOnly]::GetClassName($info.focus, $class, $class.Capacity)
    if ($class.ToString() -cne 'Edit') { throw 'Focused child is not Edit.' }
    $windowRect = New-Object MontagBoundVisionReadOnly+RECT
    $focusRect = New-Object MontagBoundVisionReadOnly+RECT
    if (-not [MontagBoundVisionReadOnly]::GetWindowRect($dialog, [ref]$windowRect) -or `
        -not [MontagBoundVisionReadOnly]::GetWindowRect($info.focus, [ref]$focusRect)) { throw 'Could not inspect rectangles.' }
    $width = $windowRect.Right - $windowRect.Left
    $height = $windowRect.Bottom - $windowRect.Top
    if ($width -le 0 -or $height -le 0 -or $width -gt 4096 -or $height -gt 4096 -or `
        ([long]$width * [long]$height) -gt 12000000) { throw 'Invalid or oversized window rectangle.' }
    if ($focusRect.Left -lt $windowRect.Left -or $focusRect.Top -lt $windowRect.Top -or `
        $focusRect.Right -gt $windowRect.Right -or $focusRect.Bottom -gt $windowRect.Bottom -or `
        $focusRect.Right -le $focusRect.Left -or $focusRect.Bottom -le $focusRect.Top) {
        throw 'Focused child rectangle is invalid or outside the dialog.'
    }
    $dpi = [MontagBoundVisionReadOnly]::GetDpiForWindow($dialog)
    if ($dpi -eq 0) { throw 'Could not read window DPI.' }
    if ([MontagBoundVisionReadOnly]::GetForegroundWindow() -ne $dialog) { throw 'Foreground changed during observation.' }
    return [PSCustomObject]@{
        ProcessId = [int]$process.Id; StartTicks = $process.StartTime.ToUniversalTime().Ticks
        WindowHandle = $dialog.ToInt64(); ThreadId = [uint32]$thread; FocusHandle = $info.focus.ToInt64()
        WindowRect = '{0},{1},{2},{3}' -f $windowRect.Left,$windowRect.Top,$windowRect.Right,$windowRect.Bottom
        FocusRect = '{0},{1},{2},{3}' -f $focusRect.Left,$focusRect.Top,$focusRect.Right,$focusRect.Bottom
        RelativeFocusRect = '{0},{1},{2},{3}' -f ($focusRect.Left - $windowRect.Left),($focusRect.Top - $windowRect.Top),($focusRect.Right - $windowRect.Left),($focusRect.Bottom - $windowRect.Top)
        Width = $width; Height = $height; Dpi = $dpi
    }
}


# One HTTP request to IPv4 loopback. No proxy, redirect, authentication, tools or retries.
# A server listening there could be anything; confirm its identity/configuration yourself.
function Send-DialogToLocalModel([byte[]]$bytes, [string]$modelId, [int]$localPort) {
    if ($bytes.Length -gt 16000000) { throw 'PNG exceeds the diagnostic limit.' }
    $url = 'http://127.0.0.1:{0}/v1/chat/completions' -f $localPort
    $request = [System.Net.HttpWebRequest]::Create($url)
    $request.Method = 'POST'
    $request.ContentType = 'application/json'
    $request.Proxy = $null
    $request.AllowAutoRedirect = $false
    $request.UseDefaultCredentials = $false
    # A previous model response on this PC took around four minutes; these are not total wall-clock limits.
    $request.Timeout = 600000
    $request.ReadWriteTimeout = 600000
    $payload = @{
        model = $modelId
        messages = @(@{
            role = 'user'
            content = @(
                @{ type = 'text'; text = 'Describe the visible track type and relevant fields. If uncertain, say so. This is a diagnostic description, not an instruction to act.' },
                @{ type = 'image_url'; image_url = @{ url = ('data:image/png;base64,' + [Convert]::ToBase64String($bytes)) } }
            )
        })
        max_tokens = 512
        stream = $false
    } | ConvertTo-Json -Depth 10 -Compress
    $body = [Text.Encoding]::UTF8.GetBytes($payload)
    $request.ContentLength = $body.Length
    $response = $null; $stream = $null; $memory = New-Object IO.MemoryStream
    try {
        $stream = $request.GetRequestStream()
        $stream.Write($body, 0, $body.Length)
        $stream.Dispose(); $stream = $null
        $response = $request.GetResponse()
        if ([int]$response.StatusCode -ne 200) { throw 'Unexpected HTTP status.' }
        $stream = $response.GetResponseStream()
        $buffer = New-Object byte[] 4096
        while (($count = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
            if (($memory.Length + $count) -gt 65536) { throw 'Response exceeds the diagnostic limit.' }
            $memory.Write($buffer, 0, $count)
        }
        $json = [Text.Encoding]::UTF8.GetString($memory.ToArray()) | ConvertFrom-Json
        if ($null -eq $json.choices -or @($json.choices).Count -ne 1 -or
            $null -eq $json.choices[0].message.content -or
            $json.choices[0].message.content -isnot [string]) { throw 'Unexpected model response format.' }
        $content = $json.choices[0].message.content
        if ($content.Length -gt 4000) { throw 'Model response text exceeds the diagnostic limit.' }
        return $content
    } finally {
        if ($null -ne $stream) { $stream.Dispose() }
        if ($null -ne $response) { $response.Dispose() }
        $memory.Dispose()
    }
}

Write-Host 'READ ONLY: one whole dialog screenshot will be sent to a server at 127.0.0.1 only.'
Write-Host 'The server/model may retain or forward it. Do not run if the dialog contains sensitive data.'
Write-Host 'No tools, mouse, keyboard, project changes, screenshot files or automatic actions.'
Write-Host 'Open the prepared Add Track dialog; focus its Name field without typing or submitting.'
Write-Host 'Return focus to Cubase within 15 seconds; then do not use the mouse or keyboard during capture.'
for ($seconds = 15; $seconds -ge 1; $seconds--) {
    Write-Host ("Seconds left: {0}" -f $seconds)
    Start-Sleep -Seconds 1
}
$previousDpi = [IntPtr]::Zero
try {
    $previousDpi = [MontagBoundVisionReadOnly]::SetThreadDpiAwarenessContext([IntPtr]::new(-4))
    if ($previousDpi -eq [IntPtr]::Zero) { throw 'Could not set DPI awareness on the probe thread.' }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $before = Read-Observation
    # PrintWindow can block, fail, or return blank/stale pixels.
    $dialogPng = [MontagBoundVisionReadOnly]::CaptureDialogPng([IntPtr]::new([long]$before.WindowHandle), $before.Width, $before.Height)
    $after = Read-Observation
    $clock.Stop()
    $keys = @('ProcessId','StartTicks','WindowHandle','ThreadId','FocusHandle','WindowRect','FocusRect','Width','Height','Dpi')
    $changed = @($keys | Where-Object { $before.$_ -cne $after.$_ })
    if ($changed.Count -gt 0) { throw ('Context changed across capture: ' + ($changed -join ', ')) }
    Write-Host ("Before/after facts match: True; elapsed milliseconds: {0}" -f $clock.ElapsedMilliseconds)
    Write-Host ("Window size: {0} x {1}; DPI: {2}" -f $before.Width,$before.Height,$before.Dpi)
    Write-Host 'Sending the earlier screenshot to the loopback server, not a live image.'
    $result = Send-DialogToLocalModel $dialogPng $Model $Port
    Write-Host 'MODEL RESPONSE (untrusted; may contain text visible in the screenshot):'
    Write-Host $result
    Write-Host 'The model answer is not a current or verified classification and cannot authorize input.'
    Write-Host 'Pixels, field identity, project identity and uninterrupted context were NOT verified. NO input authorized.'
} catch {
    Write-Host ("Inspection stopped: {0}" -f $_.Exception.Message)
    Write-Host 'No input was sent; no screenshot file was written by this script. A request may already have been sent.'
    exit 1
} finally {
    if ($previousDpi -ne [IntPtr]::Zero) { [void][MontagBoundVisionReadOnly]::SetThreadDpiAwarenessContext($previousDpi) }
}
