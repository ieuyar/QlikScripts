# Registers the Task Start Service as a Windows scheduled task that starts with
# the server and restarts on failure. Run once in an elevated PowerShell.
#   .\install-task.ps1 -Folder "C:\TaskStartService"
param(
    [string]$Folder = "C:\TaskStartService",
    [string]$Node = "C:\Program Files\Qlik\Sense\ServiceDispatcher\Node\node.exe",
    [string]$TaskName = "Qlik Task Start Service"
)

if (-not (Test-Path $Node)) { throw "node.exe not found at $Node. Pass -Node with the path to node.exe." }
if (-not (Test-Path "$Folder\task-start-service.js")) { throw "task-start-service.js not found in $Folder" }
if (-not (Test-Path "$Folder\config.json")) { throw "config.json not found in $Folder (copy config.example.json and edit it)" }

$action   = New-ScheduledTaskAction -Execute $Node -Argument "`"$Folder\task-start-service.js`"" -WorkingDirectory $Folder
$trigger  = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
            -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Host "Registered and started '$TaskName'. Log: see logFile in config.json"
