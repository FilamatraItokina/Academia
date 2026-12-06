#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

fail() {
  printf '%s\n' "$1" >&2
  if [[ -t 0 ]]; then
    read -r -p 'Appuie sur Entrée pour fermer cette fenêtre...' _ || true
  fi
  exit 1
}

if [[ ! -f .env ]]; then
  fail 'Fichier .env absent. Academia semble ne pas être installé dans ce dossier.'
fi
if ! docker info >/dev/null 2>&1; then
  fail 'Docker ne répond pas ou ton compte ne peut pas accéder au moteur. Vérifie docker info.'
fi

if ! docker compose --env-file .env -f compose.yaml down; then
  fail 'Impossible d’arrêter Academia. Consulte le message Docker ci-dessus.'
fi
printf 'Academia est arrêté. Les données restent conservées dans le volume academia_postgres.\n'
