$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DesktopPath = [Environment]::GetFolderPath('Desktop')
$ProgramsPath = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Academia'
$IconPath = Join-Path $RepoRoot 'public\academia.ico'
$PowerShellPath = (Get-Process -Id $PID).Path

if (-not (Test-Path -LiteralPath $DesktopPath)) {
    throw "Impossible de trouver le Bureau Windows : $DesktopPath"
}
if (-not (Test-Path -LiteralPath $IconPath)) {
    throw "Icône Academia introuvable : $IconPath"
}
$null = New-Item -ItemType Directory -Force -Path $ProgramsPath
$WshShell = New-Object -ComObject WScript.Shell

function New-AcademiaShortcut([string]$ShortcutPath, [string]$ScriptPath, [string]$Description) {
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = $PowerShellPath
    $Shortcut.Arguments = '-NoProfile -ExecutionPolicy Bypass -File "' + $ScriptPath + '"'
    $Shortcut.WorkingDirectory = $RepoRoot
    $Shortcut.Description = $Description
    $Shortcut.IconLocation = "$IconPath,0"
    $Shortcut.Save()
}

$StartScript = Join-Path $PSScriptRoot 'start-academia.ps1'
$StopScript = Join-Path $PSScriptRoot 'stop-academia.ps1'
$ShortcutTargets = @(
    @{ Name = 'Academia.lnk'; Script = $StartScript; Description = 'Démarrer Academia et ouvrir l’application' },
    @{ Name = 'Arrêter Academia.lnk'; Script = $StopScript; Description = 'Arrêter Academia sans effacer les données' }
)
foreach ($Target in $ShortcutTargets) {
    New-AcademiaShortcut (Join-Path $DesktopPath $Target.Name) $Target.Script $Target.Description
    New-AcademiaShortcut (Join-Path $ProgramsPath $Target.Name) $Target.Script $Target.Description
}

Write-Host "Raccourcis Academia créés sur le Bureau et dans le menu Démarrer : $DesktopPath" -ForegroundColor Green
