# Запрос на ОДНУ попытку; канал доступен программам с правами текущего пользователя.
function Request-MontagOneClickApproval([string]$code) {
    $name = 'MONTAG-approval-track-' + $code
    $client = New-Object System.IO.Pipes.NamedPipeClientStream('.', $name, [System.IO.Pipes.PipeDirection]::InOut, [System.IO.Pipes.PipeOptions]::Asynchronous)
    try {
        try { $client.Connect(5000) } catch { return @{ approved = $false; reason = 'Окно разрешения недоступно или код неверен.' } }
        $bytes = New-Object byte[] 1
        $pending = $client.ReadAsync($bytes, 0, 1)
        if (-not $pending.Wait(20000)) { return @{ approved = $false; reason = 'Время ожидания разрешения истекло.' } }
        if ($pending.Result -ne 1 -or $bytes[0] -ne 65) { return @{ approved = $false; reason = 'Разрешение не получено.' } }
        return @{ approved = $true }
    } catch {
        return @{ approved = $false; reason = 'Ошибка связи с окном разрешения.' }
    } finally { $client.Dispose() }
}
