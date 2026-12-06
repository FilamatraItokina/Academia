#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
ICON_PATH="$REPO_ROOT/public/icon.svg"
APPLICATIONS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$APPLICATIONS_DIR"

quote_exec_arg() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  value="${value//\$/\\\$}"
  value="${value//\`/\\\`}"
  value="${value//%/%%}"
  printf '"%s"' "$value"
}

write_launcher() {
  local destination="$1"
  local name="$2"
  local comment="$3"
  local target="$4"
  cat > "$destination" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=$name
Comment=$comment
Exec=$(quote_exec_arg /bin/bash) $(quote_exec_arg "$target")
Icon=$ICON_PATH
Terminal=true
Categories=Office;Education;
StartupNotify=true
EOF
  chmod 755 "$destination"
}

APP_MENU_LAUNCHER="$APPLICATIONS_DIR/academia-local.desktop"
APP_MENU_STOP="$APPLICATIONS_DIR/academia-local-stop.desktop"
write_launcher "$APP_MENU_LAUNCHER" 'Académia' 'Démarrer et ouvrir Académia dans le navigateur' "$SCRIPT_DIR/start-academia.sh"
write_launcher "$APP_MENU_STOP" 'Arrêter Académia' 'Arrêter Académia sans effacer les données' "$SCRIPT_DIR/stop-academia.sh"

DESKTOP_DIR=''
if command -v xdg-user-dir >/dev/null 2>&1; then
  DESKTOP_DIR="$(xdg-user-dir DESKTOP 2>/dev/null || true)"
fi
if [[ -z "$DESKTOP_DIR" || "$DESKTOP_DIR" == "$HOME" ]]; then
  for candidate in "$HOME/Desktop" "$HOME/Bureau"; do
    if [[ -d "$candidate" ]]; then DESKTOP_DIR="$candidate"; break; fi
  done
fi
if [[ -n "$DESKTOP_DIR" ]]; then
  mkdir -p "$DESKTOP_DIR"
  cp "$APP_MENU_LAUNCHER" "$DESKTOP_DIR/Académia.desktop"
  cp "$APP_MENU_STOP" "$DESKTOP_DIR/Arrêter Académia.desktop"
  chmod 755 "$DESKTOP_DIR/Académia.desktop" "$DESKTOP_DIR/Arrêter Académia.desktop"
  if command -v gio >/dev/null 2>&1; then
    gio set "$DESKTOP_DIR/Académia.desktop" metadata::trusted true 2>/dev/null || true
    gio set "$DESKTOP_DIR/Arrêter Académia.desktop" metadata::trusted true 2>/dev/null || true
  fi
  printf 'Raccourcis ajoutés au menu Applications et au Bureau : %s\n' "$DESKTOP_DIR"
else
  printf 'Raccourcis ajoutés au menu Applications (%s). Aucun dossier Bureau n’a été trouvé.\n' "$APPLICATIONS_DIR"
fi
