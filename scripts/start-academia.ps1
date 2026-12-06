$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

function Stop-Launcher([string]$Message) {
    Write-Host "Impossible de lancer Academia : $Message" -ForegroundColor Red
    Read-Host 'Appuie sur Entrée pour fermer cette fenêtre'
    exit 1
}

if (-not (Test-Path -LiteralPath (Join-Path $RepoRoot '.env'))) {
    Stop-Launcher 'le fichier .env est absent. Lance d’abord scripts\install-local.ps1.'
}
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-Launcher 'Docker est introuvable.'
}
$null = & docker info 2>&1
if ($LASTEXITCODE -ne 0) {
    Stop-Launcher 'Docker ne répond pas ou ton compte ne peut pas accéder au moteur. Vérifie `docker info`.'
}
$null = & docker compose version 2>&1
if ($LASTEXITCODE -ne 0) { Stop-Launcher 'Docker Compose v2 est introuvable.' }

Write-Host 'Démarrage des conteneurs Academia…'
& docker compose --env-file .env -f compose.yaml up --no-build -d
if ($LASTEXITCODE -ne 0) { Stop-Launcher 'les conteneurs ne démarrent pas. Vérifie les images installées et Docker Compose.' }

Write-Host 'Attente de la disponibilité' -NoNewline
$Ready = $false
for ($Attempt = 0; $Attempt -lt 60; $Attempt++) {
    $null = & docker compose --env-file .env -f compose.yaml exec -T app node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" 2>&1
    if ($LASTEXITCODE -eq 0) { $Ready = $true; break }
    Write-Host '.' -NoNewline
    Start-Sleep -Seconds 2
}
Write-Host ''
if (-not $Ready) {
    & docker compose --env-file .env -f compose.yaml logs --tail=60
    Stop-Launcher 'Academia ne répond pas. Consulte les journaux affichés ci-dessus.'
}

Write-Host 'Academia est prêt : http://localhost:3000' -ForegroundColor Green
Start-Process 'http://localhost:3000'
