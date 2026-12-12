#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage : $0 <fichier-sauvegarde.db.gz|fichier.db> [--yes]" >&2
  exit 1
fi

BACKUP_FILE="$1"
AUTO_YES="${2:-}"
SQLITE_DB_PATH="${SQLITE_DB_PATH:-data/academia.db}"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "Erreur : fichier de sauvegarde introuvable ($BACKUP_FILE)." >&2
  exit 1
fi

if [[ "$AUTO_YES" != "--yes" ]]; then
  echo "ATTENTION : cette opération va écraser la base SQLite actuelle ($SQLITE_DB_PATH) avec : $BACKUP_FILE"
  read -r -p "Tapez CONFIRMER pour poursuivre : " CONFIRMATION
  if [[ "$CONFIRMATION" != "CONFIRMER" ]]; then
    echo "Restauration annulée."
    exit 1
  fi
fi

mkdir -p "$(dirname "$SQLITE_DB_PATH")"
TMP_RESTORE="${SQLITE_DB_PATH}.restore.tmp"
cleanup() {
  rm -f "$TMP_RESTORE"
}
trap cleanup EXIT

if [[ "$BACKUP_FILE" == *.gz ]]; then
  gunzip -c "$BACKUP_FILE" > "$TMP_RESTORE"
else
  cp "$BACKUP_FILE" "$TMP_RESTORE"
fi

rm -f "${SQLITE_DB_PATH}-wal" "${SQLITE_DB_PATH}-shm"
mv "$TMP_RESTORE" "$SQLITE_DB_PATH"
chmod 600 "$SQLITE_DB_PATH"

echo "Restauration SQLite terminée sur $SQLITE_DB_PATH."
