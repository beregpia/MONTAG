# Только проверка локальной связи. Дорожки и окна Cubase не изменяются.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$code = [guid]::NewGuid().ToString('N')
$name = 'MONTAG-approval-test-' + $code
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
$form.Text = 'MONTAG — локальная проверка, без нажатий в Cubase'
$form.StartPosition = 'CenterScreen'
$form.Size = New-Object System.Drawing.Size(720, 310)
$form.MinimumSize = New-Object System.Drawing.Size(720, 310)
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$label = New-Object System.Windows.Forms.Label
$label.SetBounds(18, 15, 660, 65)
$label.Text = 'Это только проверка связи. Cubase не изменяется. Скопируйте код в LM Studio и оставьте это окно открытым.'
$form.Controls.Add($label)
$codeBox = New-Object System.Windows.Forms.TextBox
$codeBox.SetBounds(18, 84, 630, 30); $codeBox.ReadOnly = $true; $codeBox.Text = $code
$form.Controls.Add($codeBox)
$status = New-Object System.Windows.Forms.Label
$status.SetBounds(18, 125, 660, 50); $status.Text = 'Ожидаю проверочный запрос до пяти минут.'
$form.Controls.Add($status)
$yes = New-Object System.Windows.Forms.Button
$yes.SetBounds(285, 188, 185, 36); $yes.Text = 'Подтвердить проверку'; $yes.Enabled = $false
$form.Controls.Add($yes)
$no = New-Object System.Windows.Forms.Button
$no.SetBounds(485, 188, 165, 36); $no.Text = 'Отмена'; $no.Enabled = $true
$form.Controls.Add($no)
$form.CancelButton = $no
function Finish-LinkTest([byte]$reply) {
    if ($script:finished) { return }
    $script:finished = $true
    try { if ($pipe.IsConnected) { $pipe.WriteByte($reply); $pipe.Flush() } } catch { }
    try { $pipe.Dispose() } catch { }
    $yes.Enabled = $false; $no.Enabled = $false
    $status.Text = 'Проверка завершена. Закройте это окно и вернитесь в LM Studio.'
}
$yes.Add_Click({ Finish-LinkTest 89 })
$no.Add_Click({ Finish-LinkTest 78 })
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.Add_Tick({
    if ($script:finished) { return }
    try {
        if ($script:connectedAt -lt 0 -and $pending.IsCompleted) {
            $pending.GetAwaiter().GetResult()
            $script:connectedAt = $clock.ElapsedMilliseconds
            $status.Text = 'Получен ТЕСТОВЫЙ запрос. Никакого управления Cubase: нажмите «Подтвердить проверку» или «Отмена».'
            $yes.Enabled = $true
            $form.Activate()
        }
        if (($script:connectedAt -lt 0 -and $clock.ElapsedMilliseconds -ge 300000) -or
            ($script:connectedAt -ge 0 -and $clock.ElapsedMilliseconds - $script:connectedAt -ge 45000)) {
            Finish-LinkTest 78
            $status.Text = 'Время теста истекло; Cubase не изменён. Закройте окно.'
        }
    } catch {
        Finish-LinkTest 78
        $status.Text = 'Ошибка локальной связи. Cubase не изменён. Закройте окно.'
    }
})
$form.Add_FormClosed({ $timer.Stop(); $timer.Dispose(); if (-not $script:finished) { Finish-LinkTest 78 }; $identity.Dispose() })
$timer.Start()
[void]$form.ShowDialog()
