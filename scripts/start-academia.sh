#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"
COMPOSE=(docker compose --env-file .env -f compose.yaml)

fail() {
  printf 'Impossible de lancer Academia : %s\n' "$1" >&2
  if [[ -t 0 ]]; then read -r -p 'Appuie sur Entrée pour fermer cette fenêtre… '; fi
  exit 1
}

[[ -f .env ]] || fail "fichier .env absent. Lance d’abord scripts/install-local.sh."
command -v docker >/dev/null 2>&1 || fail 'Docker est introuvable.'
docker info >/dev/null 2>&1 || fail 'Docker ne répond pas ou ton compte ne peut pas accéder au moteur. Vérifie `docker info` dans un terminal.'
docker compose version >/dev/null 2>&1 || fail 'Docker Compose v2 est introuvable.'

printf 'Démarrage des conteneurs Academia…\n'
"${COMPOSE[@]}" up --no-build -d || fail 'les conteneurs ne démarrent pas. Vérifie les images installées et Docker Compose.'

printf 'Attente de la disponibilité…'
ready=0
for _ in $(seq 1 60); do
  if "${COMPOSE[@]}" exec -T app node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" >/dev/null 2>&1; then
    ready=1
    break
  fi
  printf '.'
  sleep 2
done
printf '\n'

if [[ "$ready" -ne 1 ]]; then
  "${COMPOSE[@]}" logs --tail=60 || true
  fail 'Academia ne répond pas. Consulte les journaux affichés ci-dessus.'
fi

URL='http://localhost:3000'
printf 'Academia est prêt : %s\n' "$URL"
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$URL" >/dev/null 2>&1 &
else
  printf 'Ouvre cette adresse dans ton navigateur : %s\n' "$URL"
fi
