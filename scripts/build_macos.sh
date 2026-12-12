#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Préparation de l'environnement virtuel macOS..."
if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi

.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt -r requirements-build.txt

echo "==> Exécution des tests unitaires..."
.venv/bin/python -m unittest discover -s tests_py -v

echo "==> Packaging PyInstaller (.app)..."
.venv/bin/pyinstaller --clean --noconfirm academia.spec

APP_PATH="dist/Academia.app"
if [ ! -d "$APP_PATH" ]; then
  echo "Erreur : $APP_PATH introuvable après build." >&2
  exit 1
fi

mkdir -p dist/installers
DMG_PATH="dist/installers/Academia_2.0.0_macOS.dmg"
rm -f "$DMG_PATH"

echo "==> Création de l'image disque .dmg..."
TMP_DMG_DIR="$(mktemp -d)"
cp -R "$APP_PATH" "$TMP_DMG_DIR/"
ln -s /Applications "$TMP_DMG_DIR/Applications"
hdiutil create -volname "Académia" -srcfolder "$TMP_DMG_DIR" -ov -format UDZO "$DMG_PATH"
rm -rf "$TMP_DMG_DIR"

echo "==> Installeur macOS prêt : $DMG_PATH"
