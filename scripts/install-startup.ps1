#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
$project = Split-Path $PSScriptRoot -Parent
$runner = Join-Path $PSScriptRoot 'keep-running.ps1'
if (-not (Test-Path -LiteralPath (Join-Path $project 'data/runtime/node.exe'))) {
    throw 'The local Node runtime is missing from data/runtime/node.exe.'
}
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $runner + '"') -WorkingDirectory $project
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName 'By Air Requests' -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Keep the local air delivery request board running, including before sign-in.' -Force | Out-Null
Start-ScheduledTask -TaskName 'By Air Requests'
Write-Host 'Installed By Air Requests to run at startup, including before sign-in.'
