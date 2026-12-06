#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
cd "$REPO_ROOT"

fail() {
  printf 'Erreur : %s\n' "$1" >&2
  exit 1
}

if ! command -v docker >/dev/null 2>&1; then
  fail "Docker est introuvable. Installe Docker Engine avec le plugin Compose (https://docs.docker.com/engine/install/) puis relance ce script."
fi
if ! docker compose version >/dev/null 2>&1; then
  fail "Le plugin Docker Compose est absent. Installe Docker Compose v2 puis relance ce script."
fi
if ! docker info >/dev/null 2>&1; then
  fail "Le moteur Docker ne répond pas. Démarre Docker et vérifie que ton utilisateur a le droit d’exécuter docker, puis relance ce script."
fi

if [[ ! -f .env ]]; then
  [[ -f compose.env.example ]] || fail "compose.env.example est introuvable. Lance ce script depuis une copie complète du dépôt Academia."
  cp compose.env.example .env
  chmod 600 .env
  printf 'Création du fichier local .env (ignoré par Git).\n'
fi

if ! grep -q '^BOOTSTRAP_ADMIN_EMAIL=' .env; then
  fail "BOOTSTRAP_ADMIN_EMAIL manque dans .env. Ajoute cette variable en copiant le modèle compose.env.example."
fi
if ! grep -q '^SQL_PASSWORD=' .env; then
  fail "SQL_PASSWORD manque dans .env. Ajoute cette variable en copiant le modèle compose.env.example."
fi

current_email="$(sed -n 's/^BOOTSTRAP_ADMIN_EMAIL=//p' .env | head -n 1)"
if [[ -n "$current_email" ]]; then
  read -r -p "Adresse Google autorisée pour le rôle Secrétaire [$current_email] : " entered_email
  bootstrap_email="${entered_email:-$current_email}"
else
  read -r -p "Adresse e-mail Google autorisée pour le rôle Secrétaire : " bootstrap_email
fi
[[ "$bootstrap_email" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || fail "Adresse e-mail invalide. Vérifie l’adresse Google qui sera utilisée pour te connecter."

sql_password="$(sed -n 's/^SQL_PASSWORD=//p' .env | head -n 1)"
if [[ -z "$sql_password" || "$sql_password" == REMPLACER_PAR_UN_SECRET_ALEATOIRE_LONG* ]]; then
  if command -v openssl >/dev/null 2>&1; then
    sql_password="$(openssl rand -hex 32)"
  elif [[ -r /dev/urandom ]] && command -v od >/dev/null 2>&1; then
    sql_password="$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')"
  else
    fail "Impossible de générer un mot de passe sûr : installe openssl ou od, ou définis SQL_PASSWORD manuellement dans .env."
  fi
  printf 'Un mot de passe SQL aléatoire a été généré dans .env.\n'
fi

# Réécrire atomiquement .env sans placer l’adresse ou le secret dans les arguments d’un outil.
env_tmp="$(mktemp "$REPO_ROOT/.env.tmp.XXXXXX")"
chmod 600 "$env_tmp"
trap 'rm -f "${env_tmp:-}"' EXIT
while IFS= read -r line || [[ -n "$line" ]]; do
  line="${line%$'\r'}"
  case "$line" in
    BOOTSTRAP_ADMIN_EMAIL=*) printf 'BOOTSTRAP_ADMIN_EMAIL=%s\n' "$bootstrap_email" ;;
    SQL_PASSWORD=*) printf 'SQL_PASSWORD=%s\n' "$sql_password" ;;
    *) printf '%s\n' "$line" ;;
  esac
done < .env > "$env_tmp"
mv -f "$env_tmp" .env
trap - EXIT
unset sql_password

printf '\nConstruction et démarrage d’Académia. La première construction peut prendre quelques minutes.\n'
docker compose --env-file .env -f compose.yaml up --build -d

printf 'Attente de la disponibilité de l’application'
ready=0
for _ in $(seq 1 60); do
  if docker compose --env-file .env -f compose.yaml exec -T app node -e "fetch('http://127.0.0.1:3000/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" >/dev/null 2>&1; then
    ready=1
    break
  fi
  printf '.'
  sleep 2
done
printf '\n'

if [[ "$ready" -ne 1 ]]; then
  printf 'L’application ne répond pas encore. Voici les derniers journaux :\n' >&2
  docker compose --env-file .env -f compose.yaml logs --tail=80 >&2 || true
  fail "Le démarrage a échoué ou prend trop de temps. Vérifie les journaux avec : docker compose --env-file .env -f compose.yaml logs"
fi

printf '\nAcadémia est prêt : http://localhost:3000\n'
printf 'Santé de l’API : http://localhost:3000/healthz\n'
if [[ -x "$SCRIPT_DIR/create-launchers-linux.sh" ]]; then
  if ! bash "$SCRIPT_DIR/create-launchers-linux.sh"; then
    printf 'Avertissement : les raccourcis du Bureau n’ont pas pu être créés. Tu peux relancer scripts/create-launchers-linux.sh.\n' >&2
  fi
fi
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open 'http://localhost:3000' >/dev/null 2>&1 &
fi
printf 'Pour arrêter sans supprimer les données : docker compose --env-file .env -f compose.yaml down\n'
printf 'Les données sont conservées dans le volume Docker academia_postgres.\n'
