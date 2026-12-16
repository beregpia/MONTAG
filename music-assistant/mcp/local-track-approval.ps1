# Разрешение не создаёт дорожку напрямую; MCP может отправить одно нажатие после проверок.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$code = [guid]::NewGuid().ToString('N')
$name = 'MONTAG-approval-track-' + $code
$identity = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$security = New-Object System.IO.Pipes.PipeSecurity
$security.SetAccessRuleProtection($true, $false)
$rule = New-Object System.IO.Pipes.PipeAccessRule($identity.User, [System.IO.Pipes.PipeAccessRights]::FullControl, [System.Security.AccessControl.AccessControlType]::Allow)
$security.AddAccessRule($rule)
# Случайный адрес и ACL текущего пользователя; это не защита от программ с теми же правами.
$pipe = [System.IO.Pipes.NamedPipeServerStream]::new($name, [System.IO.Pipes.PipeDirection]::InOut, 1, [System.IO.Pipes.PipeTransmissionMode]::Byte, [System.IO.Pipes.PipeOptions]::Asynchronous, 1024, 1024, $security)
$pending = $pipe.WaitForConnectionAsync()
$clock = [System.Diagnostics.Stopwatch]::StartNew()
$script:connectedAt = -1
$script:finished = $false
$form = New-Object System.Windows.Forms.Form
$form.Text = 'MONTAG — разрешение на ОДНУ попытку в Cubase'
$form.StartPosition = 'CenterScreen'
$form.Size = New-Object System.Drawing.Size(760, 350)
$form.MinimumSize = New-Object System.Drawing.Size(760, 350)
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$label = New-Object System.Windows.Forms.Label
$label.SetBounds(18, 15, 700, 85)
$label.Text = 'ВНИМАНИЕ: разрешение позволит MCP один раз нажать «Добавить трек» и изменить проект Cubase. Только пустой тестовый проект. Убедитесь: Nexus, MIDI «Не подключен», количество 1, имя MONTAG_AUTO_NEXUS. Скопируйте код в LM Studio, оставьте это окно открытым.'
$form.Controls.Add($label)
$codeBox = New-Object System.Windows.Forms.TextBox
$codeBox.SetBounds(18, 104, 680, 30); $codeBox.ReadOnly = $true; $codeBox.Text = $code
$form.Controls.Add($codeBox)
$status = New-Object System.Windows.Forms.Label
$status.SetBounds(18, 145, 700, 65); $status.Text = 'Ожидаю запрос до пяти минут. До запроса разрешить нажатие невозможно.'
$form.Controls.Add($status)
$yes = New-Object System.Windows.Forms.Button
$yes.SetBounds(280, 235, 205, 36); $yes.Text = 'Разрешить 1 нажатие'; $yes.Enabled = $false
$form.Controls.Add($yes)
$no = New-Object System.Windows.Forms.Button
$no.SetBounds(500, 235, 170, 36); $no.Text = 'Отмена'; $no.Enabled = $true
$form.Controls.Add($no)
$form.CancelButton = $no; $form.AcceptButton = $no
function Finish-TrackApproval([byte]$reply) {
    if ($script:finished) { return }
    $script:finished = $true
    $delivered = $false
    try { if ($pipe.IsConnected) { $pipe.WriteByte($reply); $pipe.Flush(); $delivered = $true } } catch { }
    try { $pipe.Dispose() } catch { }
    $yes.Enabled = $false; $no.Enabled = $false
    if ($reply -eq 65 -and $delivered) {
        $status.Text = 'Ответ отправлен. Сразу вернитесь в Cubase и наведите курсор на слова «Добавить трек», не нажимая. Не повторяйте попытку вслепую.'
    } elseif ($reply -eq 65) {
        $status.Text = 'Связь потеряна. Результат неизвестен: проверьте Cubase вручную, не повторяйте попытку вслепую.'
    } else {
        $status.Text = 'Разрешение не дано. Закройте это окно и вернитесь в LM Studio.'
    }
}
$yes.Add_Click({ Finish-TrackApproval 65 })
$no.Add_Click({ Finish-TrackApproval 82 })
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({
    if ($script:finished) { return }
    try {
        if ($script:connectedAt -lt 0 -and $pending.IsCompleted) {
            $pending.GetAwaiter().GetResult()
            $script:connectedAt = $clock.ElapsedMilliseconds
            $status.Text = 'Получен запрос на ОДНУ попытку нажатия. У вас 20 секунд на решение. Проверьте настройки; при сомнениях нажмите «Отмена».'
            $yes.Enabled = $true
            $form.Activate()
        }
        if (($script:connectedAt -lt 0 -and $clock.ElapsedMilliseconds -ge 300000) -or
            ($script:connectedAt -ge 0 -and $clock.ElapsedMilliseconds - $script:connectedAt -ge 20000)) {
            Finish-TrackApproval 82
            $status.Text = 'Время разрешения истекло, разрешение не дано. Закройте окно.'
        }
    } catch {
        Finish-TrackApproval 82
        $status.Text = 'Ошибка связи. Если вы уже нажали разрешение, проверьте Cubase и не повторяйте попытку вслепую.'
    }
})
$form.Add_FormClosed({ $timer.Stop(); $timer.Dispose(); if (-not $script:finished) { Finish-TrackApproval 82 }; $identity.Dispose() })
$timer.Start()
[void]$form.ShowDialog()
