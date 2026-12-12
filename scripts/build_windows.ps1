$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

Write-Host "==> Vérification de l'environnement virtuel Python..." -ForegroundColor Cyan
if (-not (Test-Path ".venv")) {
    python -m venv .venv
}

.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-build.txt

Write-Host "==> Exécution des tests unitaires..." -ForegroundColor Cyan
.\.venv\Scripts\python.exe -m unittest discover -s tests_py -v

Write-Host "==> Packaging PyInstaller..." -ForegroundColor Cyan
.\.venv\Scripts\pyinstaller.exe --clean --noconfirm academia.spec

$iscc = Get-Command iscc.exe -ErrorAction SilentlyContinue
if (-not $iscc -and (Test-Path "C:\Program Files (x86)\Inno Setup 6\ISCC.exe")) {
    $iscc = @{ Source = "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" }
}

if ($iscc) {
    Write-Host "==> Création de l'installeur Windows (.exe) via Inno Setup..." -ForegroundColor Cyan
    & $iscc.Source "installer\windows.iss"
    Write-Host "==> Installeur généré dans dist\installers\" -ForegroundColor Green
} else {
    Write-Host "Inno Setup 6 introuvable : dossier exécutable prêt dans dist\Academia\Academia.exe" -ForegroundColor Yellow
}
