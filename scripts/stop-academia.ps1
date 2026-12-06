$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot '.env'))) {
    Write-Host 'Fichier .env absent. Academia semble ne pas être installé dans ce dossier.' -ForegroundColor Red
    Read-Host 'Appuie sur Entrée pour fermer cette fenêtre'
    exit 1
}
$null = & docker info 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Docker ne répond pas ou ton compte ne peut pas accéder au moteur. Vérifie docker info.' -ForegroundColor Red
    Read-Host 'Appuie sur Entrée pour fermer cette fenêtre'
    exit 1
}

& docker compose --env-file .env -f compose.yaml down
if ($LASTEXITCODE -ne 0) {
    Write-Host 'L’arrêt de Academia a échoué.' -ForegroundColor Red
    Read-Host 'Appuie sur Entrée pour fermer cette fenêtre'
    exit 1
}
Write-Host 'Academia est arrêté. Les données restent conservées dans le volume academia_postgres.' -ForegroundColor Green
Start-Sleep -Seconds 2
