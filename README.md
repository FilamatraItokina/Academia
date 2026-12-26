# Académia

Application de gestion scolaire **mono-établissement**, **100 % hors ligne**, conçue pour un déploiement sur réseau local (LAN) avec serveur central **Node.js / Express / TypeScript**, base **SQLite** locale et application desktop **Electron** (AMD64 / x64).

## Architecture

- **Desktop** : Electron uniquement (`x64` Windows & Linux).
- **Backend** : Node.js + Express + TypeScript (`server.ts`).
- **Base de données** : SQLite local via `@libsql/client` et Drizzle ORM (`drizzle/`).
- **Mono-établissement** : une installation = un établissement = un fichier SQLite.
- **Authentification** : inscription initiale unique atomique (établissement + premier `ADMIN`), puis connexions individuelles du personnel (`scrypt`, sessions HMAC 12 h avec révocation persistante dans SQLite).
- **Hors ligne** : aucune dépendance à Firebase, PostgreSQL, Tauri ou un service cloud obligatoire.

## Démarrage rapide (développement)

Prérequis : Node.js `>=24.12.0 <25` et **Bun** (`bun.lock`).

```bash
bun install --frozen-lockfile
cp .env.example .env
bun run dev
```

## Vérifications et compilation

```bash
bun run lint            # Vérification TypeScript (tsc --noEmit)
bun run test            # Suite de tests Vitest
bun run build           # Build frontend Vite
bun run build:desktop   # Build frontend + bundle backend Electron
bun run preflight:prod  # Validation des variables d'environnement de production
```

## Sécurité principale

- **Bulletins & QR codes** : signature HMAC-SHA256 complète (256 bits) versionnée (V2, compatibilité V1), secret dédié distinct de `LOCAL_SESSION_SECRET`, rotation de clés, révocation persistante, QR brut sans donnée personnelle (PII) et page publique minimale.
- **Mots de passe & sessions** : minimum 10 caractères avec lettre, chiffre, diversité minimale et liste noire de mots de passe faibles ; verrouillage progressif anti-force brute et révocation de session (`jti` + `token_version`) persistés dans SQLite.
- **Idempotence & atomicité** : clé d'idempotence atomique persistée dans SQLite avec empreinte SHA-256 du corps ; inscription initiale de l'établissement dans une transaction SQLite `IMMEDIATE`.
- **RBAC strict** : vérification des permissions par route, y compris séparation des données médicales (`students:medical_read` / `students:medical_write`, absentes des archives) et exigence cumulée `classes:read` + `students:read`.
- **TLS & LAN** : TLS 1.2+ natif (`ACADEMIA_TLS_CERT_PATH` / `ACADEMIA_TLS_KEY_PATH`) requis en production sur interface non-boucle (sauf `ACADEMIA_ALLOW_INSECURE_LAN_HTTP=true` sur LAN privé isolé).
- **Sauvegardes & restauration** : export SQLite cohérent (`VACUUM INTO`), export chiffré **AES-256-GCM** (`ACABKP1\0`), et restauration contrôlée avec validation d'intégrité, sauvegarde automatique `pre-restore-*` (rotation 10) et retour arrière.
- **Chiffrement au repos** : le fichier SQLite actif n'est **pas** chiffré au repos (`encryptionAtRest: false`). Activez BitLocker, LUKS ou FileVault sur le serveur.
- **Electron / IPC** : validation stricte de l'émetteur IPC, liste blanche d'extensions, blocage des schémas non-HTTP/HTTPS et des URLs `http://` publiques, fichiers locaux en `0700`/`0600`, et vérifications d'intégrité `SHA256SUMS.txt` dans les Releases GitHub.

## Documentation

- [Déploiement hors ligne, TLS, sauvegardes et récupération CLI](docs/DEPLOYMENT_OFFLINE.md)
- [Installation desktop Electron (AMD64)](docs/desktop-install.md)
- [Guide de contribution](CONTRIBUTING.md)
- [Synthèse d'audit](walkthrough.md)

## Délibération

La délibération se trouve dans « Évaluations & Notes » et remplace le module Examens & PV. Procédures, permissions, API et migration : [docs/DELIBERATION.md](docs/DELIBERATION.md).
