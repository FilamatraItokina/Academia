$ErrorActionPreference = 'Stop'

$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$package = Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$payloadDir = Join-Path $root 'release\win-unpacked'
$releaseDir = Join-Path $root 'release'
$issFile = Join-Path $root 'installer\windows\academia.iss'
$appExecutable = Join-Path $payloadDir 'academia.exe'

if (-not (Test-Path -LiteralPath $appExecutable -PathType Leaf)) {
  throw "Payload Electron incomplet : exécutable introuvable ($appExecutable)."
}
if (-not (Test-Path -LiteralPath $issFile -PathType Leaf)) {
  throw "Script Inno Setup introuvable ($issFile)."
}

$compilerCandidates = @(
  (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'),
  (Join-Path $env:ProgramFiles 'Inno Setup 6\ISCC.exe')
)
$compiler = $compilerCandidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $compiler) {
  $command = Get-Command 'ISCC.exe' -ErrorAction SilentlyContinue
  if ($command) {
    $compiler = $command.Source
  }
}
if (-not $compiler) {
  throw 'ISCC.exe introuvable. Installez Inno Setup 6 avant de générer le setup Windows.'
}

New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null
$arguments = @(
  "/DAppVersion=$($package.version)"
  "/DAppSourceDir=$payloadDir"
  "/O$releaseDir"
  $issFile
)
& $compiler @arguments
if ($LASTEXITCODE -ne 0) {
  throw "La compilation Inno Setup a échoué (code $LASTEXITCODE)."
}

$installer = Join-Path $releaseDir "academia-$($package.version)-win-amd64-setup.exe"
if (-not (Test-Path -LiteralPath $installer -PathType Leaf)) {
  throw "L’installateur attendu n’a pas été produit : $installer."
}
if ((Get-Item -LiteralPath $installer).Length -lt 1MB) {
  throw "L’installateur semble incomplet (taille inférieure à 1 Mo) : $installer."
}

Write-Host "Installateur Inno Setup x64 créé : $installer"
