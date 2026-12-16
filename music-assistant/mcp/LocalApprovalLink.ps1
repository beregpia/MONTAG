# Тест IPC: только локальный именованный канал и один тестовый байт. Никаких действий в Cubase.
function Test-MontagLocalApprovalLink([string]$code) {
    $name = 'MONTAG-approval-test-' + $code
    $client = New-Object System.IO.Pipes.NamedPipeClientStream('.', $name, [System.IO.Pipes.PipeDirection]::InOut, [System.IO.Pipes.PipeOptions]::Asynchronous)
    try {
        try { $client.Connect(5000) } catch { return @{ status = 'not_connected'; clickAttempted = $false; detail = 'Тестовое окно недоступно или код неверен.' } }
        $bytes = New-Object byte[] 1
        $pending = $client.ReadAsync($bytes, 0, 1)
        if (-not $pending.Wait(50000)) { return @{ status = 'timed_out'; clickAttempted = $false } }
        if ($pending.Result -ne 1) { return @{ status = 'disconnected'; clickAttempted = $false } }
        if ($bytes[0] -eq 89) { return @{ status = 'test_confirmed'; clickAttempted = $false; detail = 'Получен только тестовый ответ, это не разрешение на действия в Cubase.' } }
        if ($bytes[0] -eq 78) { return @{ status = 'test_declined'; clickAttempted = $false } }
        return @{ status = 'invalid_reply'; clickAttempted = $false }
    } catch {
        return @{ status = 'link_error'; clickAttempted = $false; detail = 'Не удалось завершить локальную проверку.' }
    } finally { $client.Dispose() }
}
