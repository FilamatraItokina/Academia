# Guide de mise en production — Académia

Ce guide décrit la procédure complète pour déployer **Académia** en production avec chiffrement HTTPS, authentification stricte, base PostgreSQL persistante et sauvegardes automatisées.

---

## 1. Prérequis avant mise en ligne

1. **Nom de domaine et DNS** : créez un enregistrement `A` (et `AAAA` si IPv6) pointant votre domaine (ex. `academia.votre-etablissement.fr`) vers l’adresse IP publique du serveur.
2. **Ports réseau** : autorisez uniquement les ports `80/tcp`, `443/tcp` et `443/udp` (HTTPS/HTTP3) vers le serveur. **Ne publiez jamais** le port PostgreSQL (`5432`) ni le port Node interne (`3000`) directement sur Internet.
3. **Configuration Firebase Authentication** :
   - Dans **Firebase Console → Authentication → Settings → Authorized domains**, ajoutez votre domaine de production (`academia.votre-etablissement.fr`).
   - Vérifiez que le fournisseur **Google** est activé.
   - Dans **Paramètres du projet → Comptes de service**, générez une clé privée JSON Firebase Admin. Convertissez ce JSON sur **une seule ligne** pour la variable `FIREBASE_SERVICE_ACCOUNT_JSON` (ne le commettez jamais dans Git).
4. **Serveur cible** : machine Linux (VPS, serveur établissement ou cloud) avec Docker Engine + Docker Compose v2 installés (`docker compose version`).

---

## 2. Déploiement recommandé (Docker + PostgreSQL + HTTPS automatique Caddy)

L’architecture fournie dans `compose.prod.yaml` isole PostgreSQL et l’application Node/Express sur un réseau privé Docker (`academia_prod_private`) et expose uniquement le proxy HTTPS Caddy sur les ports `80` et `443` avec certificats Let’s Encrypt automatiques.

### Étape 1 — Préparer le fichier d’environnement production

Sur le serveur, à la racine du dépôt :

```bash
cp compose.prod.env.example .env.prod
chmod 600 .env.prod
```

Générez un mot de passe SQL robuste :

```bash
openssl rand -hex 32
```

Éditez `.env.prod` et renseignez :
- `APP_DOMAIN` (ex. `academia.votre-etablissement.fr`)
- `CORS_ALLOWED_ORIGINS` (ex. `https://academia.votre-etablissement.fr`, sans slash final)
- `BOOTSTRAP_ADMIN_EMAIL` (adresse Google exacte en minuscules de l’administrateur initial)
- `FIREBASE_SERVICE_ACCOUNT_JSON` (JSON sur une seule ligne)
- `SQL_PASSWORD` (secret aléatoire généré ci-dessus)

### Étape 2 — Valider la configuration avant lancement

Exécutez le contrôle automatique :

```bash
npm run preflight:prod -- .env.prod
```

Ce contrôle vérifie notamment que :
- `OPEN_TEST_ACCESS` et `LOCAL_SINGLE_PC_MODE` ne sont pas activés ;
- `CORS_ALLOWED_ORIGINS` n’utilise que `https://` (jamais `*`) ;
- `FIREBASE_SERVICE_ACCOUNT_JSON` est valide et correspond au projet de `firebase-applet-config.json` ;
- `SQL_PASSWORD` est suffisamment long.

### Étape 3 — Construire et démarrer les services

```bash
docker compose --env-file .env.prod -f compose.prod.yaml up --build -d
```

Au démarrage, le conteneur `app` :
1. attend que PostgreSQL soit sain ;
2. applique automatiquement les migrations SQL Drizzle (`drizzle/`) ;
3. initialise les rôles RBAC, les permissions et les paramètres par défaut de l’établissement ;
4. sert le frontend compilé et l’API sur le réseau privé pour Caddy.

---

## 3. Alternative : Reverse Proxy Nginx existant ou PaaS managé

- **Avec un serveur Nginx déjà en place** : utilisez `deploy/nginx.conf.example` comme base. Veillez à conserver `proxy_buffering off;` sur `/api/v1/attendance/stream` afin que les notifications temps réel (SSE) fonctionnent sans délai.
- **Sur un hébergeur managé (Render Pro, Railway, Fly.io)** :
  - Utilisez le `Dockerfile` du dépôt (ou `bun install --frozen-lockfile && bun run build` puis `npm start`).
  - Configurez `NODE_ENV=production`, `OPEN_TEST_ACCESS=false`, `LOCAL_SINGLE_PC_MODE=false`, `SQL_SSL=true`, `BOOTSTRAP_ADMIN_EMAIL`, `CORS_ALLOWED_ORIGINS` et le secret `FIREBASE_SERVICE_ACCOUNT_JSON`.
  - Si vous hébergez sur un PaaS avec PostgreSQL managé, activez les sauvegardes automatiques quotidiennes (Point-in-Time Recovery).

---

## 4. Vérifications post-déploiement (Checklist Go-Live)

1. **État des conteneurs** :
   ```bash
   docker compose --env-file .env.prod -f compose.prod.yaml ps
   ```
   Tous les services (`postgres`, `app`, `caddy`) doivent être `Up` et `healthy`.
2. **Endpoint de santé HTTPS** :
   ```bash
   curl -fsS https://academia.votre-etablissement.fr/healthz
   ```
   Réponse attendue : `{"status":"ok","database":"ok"}`.
3. **Premier compte Administrateur** :
   - Ouvrez `https://academia.votre-etablissement.fr` dans un navigateur.
   - Vérifiez que l’écran affiche bien *« Authentification sécurisée · Accès contrôlé »* (et non le mode test ouvert).
   - Connectez-vous avec l’adresse configurée dans `BOOTSTRAP_ADMIN_EMAIL` : ce compte reçoit automatiquement le rôle **ADMIN** actif.
   - Créez ou activez ensuite les comptes de l’équipe (Direction, Secrétariat, Enseignants, Vie scolaire) depuis le menu **Utilisateurs & Rôles**.
4. **Configuration établissement** :
   - Dans **Paramètres**, renseignez le nom réel de l’établissement, l’année scolaire active et les trimestres/semestres.
   - **Ne lancez jamais** `npm run seed` sur la base de production : ce script est réservé aux démonstrations.

---

## 5. Sauvegardes, restauration et maintenance

### Sauvegarde manuelle et planifiée

Rendez les scripts exécutables une première fois :

```bash
chmod +x scripts/backup-db.sh scripts/restore-db.sh
./scripts/backup-db.sh
```

Les sauvegardes compressées sont stockées dans `backups/academia-YYYYMMDD-HHMMSSZ.sql.gz` (droits `600`, rétention locale de 30 jours par défaut).

Pour automatiser une sauvegarde quotidienne à 02h00 via `cron` (`crontab -e`) :

```cron
0 2 * * * cd /chemin/vers/Academia && ./scripts/backup-db.sh >> /var/log/academia-backup.log 2>&1
```

> **Important :** Copiez régulièrement le dossier `backups/` vers un stockage externe chiffré (NAS, bucket objet S3 chiffré ou serveur distant) pour vous protéger contre une panne matérielle du serveur.

### Tester une restauration

```bash
./scripts/restore-db.sh backups/academia-20261208-020000Z.sql.gz
```

### Mettre à jour l’application sans perte de données

```bash
./scripts/backup-db.sh
git pull origin main
npm run preflight:prod -- .env.prod
docker compose --env-file .env.prod -f compose.prod.yaml up --build -d
```

Le volume `academia_prod_postgres` est conservé entre les redéploiements et les nouvelles migrations éventuelles s’appliquent automatiquement.
