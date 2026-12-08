#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage : $0 <fichier-sauvegarde.sql.gz|fichier.sql> [--yes]" >&2
  exit 1
fi

BACKUP_FILE="$1"
AUTO_YES="${2:-}"
COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yaml}"
ENV_FILE="${ENV_FILE:-.env.prod}"

if [[ ! -f "$BACKUP_FILE" ]]; then
  echo "Erreur : fichier de sauvegarde introuvable ($BACKUP_FILE)." >&2
  exit 1
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Erreur : fichier d'environnement introuvable ($ENV_FILE)." >&2
  exit 1
fi

if [[ "$AUTO_YES" != "--yes" ]]; then
  echo "ATTENTION : cette opération va écraser la base PostgreSQL actuelle avec : $BACKUP_FILE"
  read -r -p "Tapez CONFIRMER pour poursuivre : " CONFIRMATION
  if [[ "$CONFIRMATION" != "CONFIRMER" ]]; then
    echo "Restauration annulée."
    exit 1
  fi
fi

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" stop app

if [[ "$BACKUP_FILE" == *.gz ]]; then
  gunzip -c "$BACKUP_FILE" | docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
    sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
else
  cat "$BACKUP_FILE" | docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" exec -T postgres \
    sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
fi

docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" start app

echo "Restauration terminée et application redémarrée."
