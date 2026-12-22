# Déploiement Academia — mono-établissement et réseau local

## Architecture

Une installation Academia correspond à un seul établissement et à un seul fichier SQLite local.

- **Serveur de l'établissement** : exécute Node.js + Express, sert l'interface React/Vite et détient le fichier SQLite (`SQLITE_DB_PATH`).
- **Postes clients** : exécutent l'application desktop **Electron** (AMD64 / x64) en mode distant (`mode: "lan"`) et appellent l'API du serveur.
- **Internet** : aucune dépendance obligatoire au cloud pour l'authentification ni pour les fonctions métier.
- **SQLite** : le fichier de base reste exclusivement sur le disque local du serveur (permissions `0700` sur le dossier et `0600` sur les fichiers `.db` / `-wal` / `-shm`). Ne le placez jamais sur un partage SMB/NFS et ne l'ouvrez jamais directement depuis les postes clients.

## 1. Préparer le serveur

Prérequis : Node.js conforme à `engines.node` dans `package.json` (`>=24.12.0 <25`), **Bun** (`bun.lock`) et un répertoire de données persistant.

```bash
bun install --frozen-lockfile
bun run build
```

### Secrets obligatoires en production

Générer deux secrets **strictement distincts** d'au moins 32 caractères (ex. `openssl rand -hex 32`) :

- `LOCAL_SESSION_SECRET` : signature HMAC-SHA256 des sessions locales.
- `REPORT_CARD_SIGNING_SECRET` : signature HMAC-SHA256 complète (256 bits) des bulletins et QR codes (aucune donnée personnelle dans le QR brut).
- Optionnel (rotation de clés bulletins) : `REPORT_CARD_SIGNING_KEY_ID` (défaut `v2-primary`) et `REPORT_CARD_PREVIOUS_SECRETS` (`keyId:secret,...`).

### Activer TLS natif (recommandé sur le réseau local)

En production, le serveur **refuse** d'écouter en HTTP non chiffré sur une interface non-boucle (`!= 127.0.0.1`). Configurer un certificat TLS local (TLS 1.2+) :

```bash
NODE_ENV=production
PORT=3000
ACADEMIA_BIND_HOST=0.0.0.0
ACADEMIA_TLS_CERT_PATH=/etc/academia/tls/server.crt
ACADEMIA_TLS_KEY_PATH=/etc/academia/tls/server.key
SQLITE_DB_PATH=/var/lib/academia/academia.db
CORS_ALLOWED_ORIGINS=https://192.168.1.10:3000
LOCAL_SESSION_SECRET=<secret-aleatoire-64-hex>
REPORT_CARD_SIGNING_SECRET=<autre-secret-aleatoire-64-hex>
```

> **Option de repli LAN isolé uniquement** : si TLS n'est pas encore déployé sur un réseau privé strictement isolé, vous pouvez définir temporairement `ACADEMIA_ALLOW_INSECURE_LAN_HTTP=true` avec une origine `http://` privée dans `CORS_ALLOWED_ORIGINS`. Ne l'utilisez jamais sur un réseau non maîtrisé ou exposé à Internet.

Vérifier la configuration avant le démarrage :

```bash
bun run preflight:prod
```

Créer le répertoire de données protégé :

```bash
sudo install -d -o academia -g academia -m 0700 /var/lib/academia
```

Démarrer le serveur :

```bash
bun run start
```

Autoriser le port choisi uniquement depuis le sous-réseau local via le pare-feu du serveur.

## 2. Première initialisation et politique de mots de passe

Au premier démarrage, ouvrir `https://192.168.1.10:3000` (ou l'adresse configurée). L'interface affiche **l'inscription unique de l'établissement** (transaction SQLite atomique `IMMEDIATE`) qui crée :

- la fiche de l'établissement ;
- les paramètres scolaires initiaux ;
- le premier compte individuel `ADMIN` ;
- l'entrée d'audit `SCHOOL_REGISTERED`.

L'inscription est ensuite définitivement verrouillée (`409` sur toute tentative ultérieure).

- **Politique de mots de passe** : minimum **10 caractères** (max 128), au moins une lettre et un chiffre, rejet des mots de passe courants ou à faible diversité / caractères répétés.
- **Protection anti-force brute** : verrouillage progressif persistant dans SQLite (`login_attempts`) à partir de 5 échecs (60 s, 120 s, 300 s, puis 900 s).
- **Sessions** : durée maximale de 12 h, révocation immédiate persistante dans SQLite (`revoked_session_jtis`) lors de la déconnexion ou d'un changement de mot de passe / rôle (`token_version`).

## 3. Récupération hors ligne d'un compte administrateur

En cas de perte du mot de passe `ADMIN`, un opérateur disposant d'un accès système local au serveur peut réinitialiser le compte sans supprimer la base :

```bash
NEW_ADMIN_PASSWORD='<nouveau-mot-de-passe-fort>' \
  node scripts/reset-admin-password.mjs /var/lib/academia/academia.db admin@votre-etablissement.fr
```

Le script applique la même politique de robustesse (`scrypt`), incrémente `token_version` (révocation de toutes les sessions existantes), purge `login_attempts` et enregistre l'action `ADMIN_PASSWORD_RECOVERED_CLI` dans `audit_logs`.

## 4. Configurer les clients Electron

Les postes clients en mode `lan` ne créent pas de base SQLite locale. Le fichier `config.json` du répertoire utilisateur Electron contient :

```json
{
  "mode": "lan",
  "port": 3000,
  "shareOnLan": false,
  "remoteUrl": "https://192.168.1.10:3000",
  "askPortOnStartup": false
}
```

Le client Electron refuse les schémas non-HTTP/HTTPS et les hôtes `http://` publics. Vous pouvez aussi définir `ACADEMIA_SERVER_URL` au premier lancement.

## 5. Sauvegardes, chiffrement et restauration contrôlée

### Chiffrement au repos (transparence)

La base SQLite active est **non chiffrée au repos** (`encryptionAtRest: false` dans `/api/v1/settings/runtime-info`). En complément des permissions OS (`0700`/`0600`) et de `PRAGMA secure_delete = ON`, activez impérativement le **chiffrement intégral du disque** du serveur (**BitLocker** sur Windows, **LUKS** sur Linux, **FileVault** sur macOS).

### Exports de sauvegarde (rôle `ADMIN` uniquement)

- **Export SQLite cohérent (`VACUUM INTO`)** : `GET /api/v1/settings/database-backup` (vérifie `PRAGMA integrity_check`, `PRAGMA foreign_key_check` et la présence des tables cœur avant envoi).
- **Export chiffré AES-256-GCM (recommandé hors serveur)** : `POST /api/v1/settings/database-backup/encrypted` avec une phrase secrète forte (`scrypt` + enveloppe authentifiée `ACABKP1\0`).

### Restauration contrôlée (`ADMIN` uniquement)

`POST /api/v1/settings/database-restore` exige l'en-tête explicite `X-Confirm-Restore: RESTORE_DATABASE` et accepte un fichier SQLite ou une enveloppe chiffrée `ACABKP1\0` (50 Mo max). Avant tout remplacement :

1. validation intégrale de la copie dans un répertoire temporaire privé (`0700`) ;
2. création automatique d'une sauvegarde de sécurité `pre-restore-*` (rotation des 10 dernières) ;
3. remplacement atomique avec retour arrière automatique en cas d'erreur.

Testez régulièrement la restauration sur une machine de test isolée.

## 6. Sécurité du réseau local

- Isoler le serveur et les postes dans un VLAN dédié à l'établissement.
- Ne jamais exposer le port du serveur directement sur Internet.
- Restreindre les droits `students:medical_read` / `students:medical_write` aux seuls profils autorisés (jamais inclus dans les archives).
- Vérifier l'intégrité des installateurs desktop téléchargés grâce au fichier `SHA256SUMS.txt` publié avec chaque Release GitHub.
