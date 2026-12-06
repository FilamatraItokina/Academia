$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

function Stop-WithMessage([string]$Message) {
    Write-Error $Message
    exit 1
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-WithMessage 'Docker est introuvable. Installe Docker Desktop (https://www.docker.com/products/docker-desktop/), puis relance ce script.'
}

$null = & docker compose version 2>&1
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Docker Compose v2 est absent. Mets à jour Docker Desktop, puis relance ce script.'
}
$null = & docker info 2>&1
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Le moteur Docker ne répond pas. Démarre Docker Desktop, attends que son moteur soit prêt, puis relance ce script.'
}

$EnvPath = Join-Path $RepoRoot '.env'
$TemplatePath = Join-Path $RepoRoot 'compose.env.example'
if (-not (Test-Path -LiteralPath $EnvPath)) {
    if (-not (Test-Path -LiteralPath $TemplatePath)) {
        Stop-WithMessage 'compose.env.example est introuvable. Lance ce script depuis une copie complète du dépôt Academia.'
    }
    Copy-Item -LiteralPath $TemplatePath -Destination $EnvPath
    Write-Host 'Création du fichier local .env (ignoré par Git).'
}

[string[]]$Lines = [System.IO.File]::ReadAllLines($EnvPath)
$EmailIndex = -1
$PasswordIndex = -1
for ($i = 0; $i -lt $Lines.Length; $i++) {
    if ($Lines[$i] -match '^BOOTSTRAP_ADMIN_EMAIL=') { $EmailIndex = $i }
    if ($Lines[$i] -match '^SQL_PASSWORD=') { $PasswordIndex = $i }
}
if ($EmailIndex -lt 0) { Stop-WithMessage 'BOOTSTRAP_ADMIN_EMAIL manque dans .env. Ajoute cette variable depuis compose.env.example.' }
if ($PasswordIndex -lt 0) { Stop-WithMessage 'SQL_PASSWORD manque dans .env. Ajoute cette variable depuis compose.env.example.' }

$CurrentEmail = $Lines[$EmailIndex].Substring('BOOTSTRAP_ADMIN_EMAIL='.Length)
if ([string]::IsNullOrWhiteSpace($CurrentEmail)) {
    $BootstrapEmail = Read-Host 'Adresse e-mail Google autorisée pour le rôle Secrétaire'
} else {
    $EnteredEmail = Read-Host "Adresse Google autorisée pour le rôle Secrétaire [$CurrentEmail]"
    if ([string]::IsNullOrWhiteSpace($EnteredEmail)) { $BootstrapEmail = $CurrentEmail } else { $BootstrapEmail = $EnteredEmail.Trim() }
}
if ($BootstrapEmail -notmatch '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$') {
    Stop-WithMessage 'Adresse e-mail invalide. Vérifie l’adresse Google qui sera utilisée pour te connecter.'
}
$Lines[$EmailIndex] = "BOOTSTRAP_ADMIN_EMAIL=$BootstrapEmail"

$CurrentPassword = $Lines[$PasswordIndex].Substring('SQL_PASSWORD='.Length)
if ([string]::IsNullOrWhiteSpace($CurrentPassword) -or $CurrentPassword.StartsWith('REMPLACER_PAR_UN_SECRET_ALEATOIRE_LONG')) {
    $Bytes = New-Object byte[] 32
    $Random = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Random.GetBytes($Bytes) } finally { $Random.Dispose() }
    $CurrentPassword = ([System.BitConverter]::ToString($Bytes)).Replace('-', '').ToLowerInvariant()
    Write-Host 'Un mot de passe SQL aléatoire a été généré dans .env.'
}
$Lines[$PasswordIndex] = "SQL_PASSWORD=$CurrentPassword"
$Utf8NoBom = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false
[System.IO.File]::WriteAllLines($EnvPath, $Lines, $Utf8NoBom)

Write-Host ''
Write-Host 'Construction et démarrage d’Académia. La première construction peut prendre quelques minutes.'
& docker compose --env-file .env -f compose.yaml up --build -d
if ($LASTEXITCODE -ne 0) { Stop-WithMessage 'La construction ou le démarrage Docker a échoué. Consulte les journaux avec : docker compose --env-file .env -f compose.yaml logs' }

Write-Host 'Attente de la disponibilité de l’application' -NoNewline
$Ready = $false
for ($Attempt = 0; $Attempt -lt 60; $Attempt++) {
    $null = & docker compose --env-file .env -f compose.yaml exec -T app node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" 2>&1
    if ($LASTEXITCODE -eq 0) { $Ready = $true; break }
    Write-Host '.' -NoNewline
    Start-Sleep -Seconds 2
}
Write-Host ''

if (-not $Ready) {
    Write-Host 'L’application ne répond pas encore. Voici les derniers journaux :' -ForegroundColor Yellow
    & docker compose --env-file .env -f compose.yaml logs --tail=80
    Stop-WithMessage 'Le démarrage a échoué ou prend trop de temps. Vérifie les journaux Docker.'
}

Write-Host ''
Write-Host 'Académia est prêt : http://localhost:3000' -ForegroundColor Green
Write-Host 'Santé de l’API : http://localhost:3000/healthz'
try {
    & (Join-Path $PSScriptRoot 'create-launchers-windows.ps1')
} catch {
    Write-Warning 'Les raccourcis du Bureau n’ont pas pu être créés. Tu peux relancer scripts\create-launchers-windows.ps1.'
}
Start-Process 'http://localhost:3000'
Write-Host 'Pour arrêter sans supprimer les données : docker compose --env-file .env -f compose.yaml down'
Write-Host 'Les données sont conservées dans le volume Docker academia_postgres.'
