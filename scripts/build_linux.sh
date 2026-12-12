#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Préparation de l'environnement virtuel Linux..."
if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi

.venv/bin/python -m pip install --upgrade pip
.venv/bin/python -m pip install -r requirements.txt -r requirements-build.txt

echo "==> Exécution des tests unitaires..."
.venv/bin/python -m unittest discover -s tests_py -v

echo "==> Packaging PyInstaller..."
.venv/bin/pyinstaller --clean --noconfirm academia.spec

mkdir -p dist/installers
BUNDLE_DIR="dist/Academia"
PKG_DIR="dist/installers/academia-linux-2.0.0"
rm -rf "$PKG_DIR"
mkdir -p "$PKG_DIR"
cp -R "$BUNDLE_DIR" "$PKG_DIR/Academia"
cp assets/icons/icon.png "$PKG_DIR/academia.png"

cat > "$PKG_DIR/install.sh" << 'EOF'
#!/usr/bin/env bash
set -euo pipefail
TARGET_DIR="${HOME}/.local/opt/academia"
DESKTOP_DIR="${HOME}/.local/share/applications"
ICON_DIR="${HOME}/.local/share/icons/hicolor/128x128/apps"

mkdir -p "$TARGET_DIR" "$DESKTOP_DIR" "$ICON_DIR"
rm -rf "$TARGET_DIR"/*
cp -R "$(dirname "$0")/Academia/"* "$TARGET_DIR/"
cp "$(dirname "$0")/academia.png" "$ICON_DIR/academia.png"

cat > "$DESKTOP_DIR/academia.desktop" << DESK
[Desktop Entry]
Type=Application
Name=Académia — Gestion Scolaire
Comment=Logiciel de gestion scolaire hors ligne
Exec=${TARGET_DIR}/Academia
Icon=academia
Terminal=false
Categories=Education;Office;
DESK

chmod +x "${TARGET_DIR}/Academia" "${DESKTOP_DIR}/academia.desktop"
echo "Académia installé dans ${TARGET_DIR} et ajouté au menu d'applications."
echo "Note : sur Debian/Ubuntu, vérifiez que libwebkit2gtk-4.1-0 (ou python3-gi gir1.2-webkit2-4.1) est installé pour la fenêtre native, ou lancez avec --browser."
EOF
chmod +x "$PKG_DIR/install.sh"

tar -czf "dist/installers/Academia_2.0.0_Linux_x64.tar.gz" -C dist/installers "academia-linux-2.0.0"
echo "==> Archive Linux générée : dist/installers/Academia_2.0.0_Linux_x64.tar.gz"

if command -v appimagetool >/dev/null 2>&1; then
  echo "==> Génération AppImage via appimagetool..."
  APPDIR="dist/Academia.AppDir"
  rm -rf "$APPDIR"
  mkdir -p "$APPDIR/usr/bin"
  cp -R "$BUNDLE_DIR/"* "$APPDIR/usr/bin/"
  cp assets/icons/icon.png "$APPDIR/academia.png"
  cat > "$APPDIR/academia.desktop" << 'DESK'
[Desktop Entry]
Type=Application
Name=Académia
Exec=Academia
Icon=academia
Categories=Education;
DESK
  cat > "$APPDIR/AppRun" << 'RUN'
#!/usr/bin/env bash
HERE="$(dirname "$(readlink -f "$0")")"
exec "${HERE}/usr/bin/Academia" "$@"
RUN
  chmod +x "$APPDIR/AppRun"
  appimagetool "$APPDIR" "dist/installers/Academia_2.0.0_x86_64.AppImage"
fi
