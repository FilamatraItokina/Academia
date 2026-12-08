#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yaml}"
ENV_FILE="${ENV_FILE:-.env.prod}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Erreur : fichier d'environnement introuvable ($ENV_FILE)." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%SZ)"
TARGET_FILE="${BACKUP_DIR}/academia-${TIMESTAMP}.sql.gz"
TMP_FILE="${TARGET_FILE}.tmp"

cleanup() {
  rm -f "$TMP_FILE"
}
trap cleanup EXIT

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
  sh -c 'pg_dump --clean --if-exists --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  | gzip -9 > "$TMP_FILE"

if [[ ! -s "$TMP_FILE" ]]; then
  echo "Erreur : la sauvegarde générée est vide." >&2
  exit 1
fi

mv "$TMP_FILE" "$TARGET_FILE"
chmod 600 "$TARGET_FILE"

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'academia-*.sql.gz' -mtime +"$RETENTION_DAYS" -delete

echo "Sauvegarde créée avec succès : $TARGET_FILE"
