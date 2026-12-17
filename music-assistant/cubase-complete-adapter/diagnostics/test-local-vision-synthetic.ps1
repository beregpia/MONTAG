# Synthetic-only local vision diagnostic. No Cubase access or screen capture.
# Sends an artificial in-memory image to the selected loopback server; server behavior is outside this script's control.
param(
    [Parameter(Mandatory = $true)][ValidateNotNullOrEmpty()][string]$Model,
    [Parameter(Mandatory = $true)][ValidateRange(1,65535)][int]$Port
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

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


Write-Host 'SYNTHETIC ONLY: no Cubase, screen capture, input, screenshot files, or MCP tools.'
Write-Host 'One artificial image will be sent to a server at 127.0.0.1, which may retain or forward it.'
$image = $null; $graphics = $null; $font = $null; $titleFont = $null; $memory = $null
try {
    $image = [System.Drawing.Bitmap]::new(640, 280)
    $graphics = [System.Drawing.Graphics]::FromImage($image)
    $font = [System.Drawing.Font]::new('Arial', [single]20)
    $titleFont = [System.Drawing.Font]::new('Arial', [single]26, [System.Drawing.FontStyle]::Bold)
    $graphics.Clear([System.Drawing.Color]::FromArgb(35, 37, 39))
    $graphics.DrawString('SYNTHETIC TEST - Add Track', $titleFont, [System.Drawing.Brushes]::White, [single]20, [single]15)
    $graphics.DrawString('Track type: MIDI', $font, [System.Drawing.Brushes]::White, [single]20, [single]75)
    $graphics.DrawString('Name: example', $font, [System.Drawing.Brushes]::White, [single]20, [single]125)
    $graphics.DrawString('Count: 1', $font, [System.Drawing.Brushes]::White, [single]20, [single]175)
    $memory = New-Object System.IO.MemoryStream
    $image.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
    $png = $memory.ToArray()
    $result = Send-DialogToLocalModel $png $Model $Port
    Write-Host 'MODEL RESPONSE (untrusted):'
    Write-Host $result
    Write-Host 'Synthetic image only: this did not inspect or verify a Cubase window. NO input authorized.'
} catch {
    Write-Host ("Test stopped: {0}" -f $_.Exception.Message)
    Write-Host 'The local server may already have received the synthetic image.'
    exit 1
} finally {
    if ($null -ne $memory) { $memory.Dispose() }
    if ($null -ne $titleFont) { $titleFont.Dispose() }
    if ($null -ne $font) { $font.Dispose() }
    if ($null -ne $graphics) { $graphics.Dispose() }
    if ($null -ne $image) { $image.Dispose() }
}
