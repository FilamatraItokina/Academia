#!/usr/bin/env bash
set -euo pipefail

SQLITE_DB_PATH="${SQLITE_DB_PATH:-data/academia.db}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"

if [[ ! -f "$SQLITE_DB_PATH" ]]; then
  echo "Erreur : base SQLite introuvable ($SQLITE_DB_PATH)." >&2
  exit 1
fi

mkdir -p "$BACKUP_DIR"
TIMESTAMP="$(date -u +%Y%m%d-%H%M%SZ)"
TARGET_FILE="${BACKUP_DIR}/academia-${TIMESTAMP}.db.gz"
TMP_DB="${BACKUP_DIR}/.academia-${TIMESTAMP}.db.tmp"

cleanup() {
  rm -f "$TMP_DB" "${TARGET_FILE}.tmp"
}
trap cleanup EXIT

if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "$SQLITE_DB_PATH" ".backup '$TMP_DB'"
else
  node -e '
    import("@libsql/client").then(async ({ createClient }) => {
      const client = createClient({ url: "file:" + process.argv[1] });
      await client.execute({ sql: "VACUUM INTO ?", args: [process.argv[2]] });
      client.close();
    });
  ' "$SQLITE_DB_PATH" "$TMP_DB"
fi

gzip -9 -c "$TMP_DB" > "${TARGET_FILE}.tmp"
if [[ ! -s "${TARGET_FILE}.tmp" ]]; then
  echo "Erreur : la sauvegarde générée est vide." >&2
  exit 1
fi

mv "${TARGET_FILE}.tmp" "$TARGET_FILE"
chmod 600 "$TARGET_FILE"

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'academia-*.db.gz' -mtime +"$RETENTION_DAYS" -delete

echo "Sauvegarde SQLite créée avec succès : $TARGET_FILE"
