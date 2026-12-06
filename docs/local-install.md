# Installation locale d’Académia sur un seul PC

Cette installation lance l’interface, l’API et PostgreSQL dans Docker sur le même ordinateur. Le port de l’application est publié uniquement sur `127.0.0.1` : elle n’est pas accessible depuis les autres postes du réseau. La base n’a aucun port publié sur l’hôte. La connexion Firebase reste un service externe et nécessite Internet.

> Réservé à une démo temporaire, sans données réelles d’élèves. Le disque du PC reste le lieu de stockage des données; un disque en panne ou une suppression du volume peut les perdre.

## Prérequis

- **Windows :** Docker Desktop démarré, configuré avec le moteur Linux/WSL 2 et Docker Compose v2.
- **Linux :** Docker Engine démarré et le plugin Docker Compose v2; l’utilisateur courant doit pouvoir exécuter `docker`.
- Accès Internet lors de la connexion Google/Firebase.
- Un projet Firebase correspondant au fichier `firebase-applet-config.json` du dépôt, avec Firebase Authentication et le fournisseur Google activés. Vérifier que `localhost` figure dans les domaines autorisés Firebase.

Le mode local n’exige pas de clé privée Firebase Admin : le serveur vérifie les Firebase ID tokens avec le projet Firebase configuré. Ne collez pas de clé privée dans le dépôt ou dans le chat.

## Installation rapide (recommandée)

Installe Docker selon le système (le script ne modifie pas l’installation du moteur Docker) et démarre-le. Depuis la racine du dépôt, lance la commande correspondant à ton système :

**Windows PowerShell** (le contournement de stratégie ne vaut que pour cette commande) :
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-local.ps1
```

**Linux :**
```bash
bash ./scripts/install-local.sh
```

L’installateur vérifie Docker et Compose, crée `.env` à partir du modèle s’il n’existe pas, te demande l’adresse Google autorisée pour le compte Secrétaire, génère un mot de passe SQL aléatoire si le modèle est encore utilisé, puis construit et démarre l’application. Il attend la réponse de l’API avant d’indiquer que l’installation est prête. Ouvre <http://localhost:3000> sur ce PC. La première construction peut prendre quelques minutes.

L’installation crée aussi les raccourcis **Académia** (démarrer et ouvrir le navigateur) et **Arrêter Académia** (arrêt sans suppression des données). Sous Linux, ils sont placés dans le menu Applications et sur le Bureau si celui-ci est détecté. Sous Windows, ils apparaissent sur le Bureau et dans le menu Démarrer.

Si Academia a déjà été installé avant cette mise à jour, crée les raccourcis sans reconstruire les conteneurs :

**Linux**
```bash
bash ./scripts/create-launchers-linux.sh
```

**Windows PowerShell**
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\create-launchers-windows.ps1
```

Si Docker n’est pas installé ou démarré, le script s’arrête avec l’instruction correspondante; il ne demande pas de privilèges administrateur et n’installe rien en arrière-plan.

## Installation manuelle (alternative)

1. Depuis la racine du dépôt, créer le fichier local ignoré par Git :

   **Windows PowerShell**
   ```powershell
   Copy-Item compose.env.example .env
   ```

   **Linux**
   ```bash
   cp compose.env.example .env
   ```

2. Dans `.env`, vérifier l’adresse `BOOTSTRAP_ADMIN_EMAIL` (elle détermine le compte Google autorisé à créer le premier compte) et remplacer `SQL_PASSWORD` par un secret aléatoire d’au moins 32 caractères. Générer un secret dans un terminal :

   **Linux**
   ```bash
   openssl rand -hex 32
   ```

   **Windows PowerShell**
   ```powershell
   $bytes = New-Object byte[] 32; $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($bytes); $rng.Dispose(); [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
   ```

   Ne pas partager ce mot de passe ni le commettre dans Git.

3. Construire et démarrer les conteneurs :
   ```bash
   docker compose -f compose.yaml up --build -d
   ```

4. Vérifier l’état puis ouvrir l’application sur le même PC :
   ```bash
   docker compose -f compose.yaml ps
   ```
   Navigateur : <http://localhost:3000>

   Santé API/base : <http://localhost:3000/healthz>

5. Connecter le compte Google vérifié dont l’adresse correspond à `BOOTSTRAP_ADMIN_EMAIL`. Sur une base/volume neuf, ce premier compte reçoit uniquement le rôle **Secrétaire** et toutes les permissions disponibles. `OPEN_TEST_ACCESS` reste désactivé; les autres comptes ne sont pas automatiquement activés. Ne réutilisez pas la base Render pour cette installation locale si l’objectif est un compte unique avec un seul rôle.

Les migrations SQL s’exécutent automatiquement au démarrage. Le rôle et les permissions de base sont créés au premier échange d’authentification.

## Données et sauvegardes

Les données SQL résident dans le volume Docker nommé `academia_postgres`. Arrêter ou redémarrer l’application sans supprimer ce volume :

```bash
docker compose -f compose.yaml down
docker compose -f compose.yaml up -d
```

Faire une sauvegarde régulière du volume, et conserver le fichier sur un support protégé :

```bash
docker compose -f compose.yaml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > academia-backup.sql
```

Le fichier `.sql` peut contenir des données sensibles : ne pas l’envoyer publiquement. Pour une démo, ne saisir aucune donnée réelle.

**Attention :** cette commande supprime irréversiblement la base locale et toutes les données du volume :

```bash
docker compose -f compose.yaml down -v
```

Ne l’utiliser que pour réinitialiser une démo jetable dont les données peuvent être perdues.

## Limites de sécurité et fonctionnement

- Seul le processus du PC (et les utilisateurs autorisés sur ce même PC) peut ouvrir `http://localhost:3000`; il ne s’agit pas d’un mode multi-poste.
- Dans le conteneur, le serveur écoute l’interface Docker afin que le transfert de port fonctionne; le Compose publié lie le port hôte à `127.0.0.1`. Ne relier aucun conteneur non fiable au réseau Docker `academia_private` et ne pas remplacer ce bind par `0.0.0.0`.
- Firebase/Google et la vérification des sessions requièrent Internet. Ce n’est donc pas une application de connexion entièrement hors ligne.
- Le compte Secrétaire reçoit aussi les permissions de gestion des utilisateurs et des rôles. Le protéger comme un compte administrateur : verrouillage d’écran, accès Windows/Linux protégé, et aucune session partagée.
- `LOCAL_SINGLE_PC_MODE=true` resynchronise les permissions du rôle Secrétaire avec l’ensemble complet lors de la première authentification suivant chaque redémarrage du backend. Garder ce mode pour toute la durée de vie de cette base; ne pas réutiliser son volume dans un déploiement standard sans rétablir explicitement les permissions minimales attendues.
- Une sauvegarde locale ne protège pas contre la panne, le vol ou la perte du PC; pour une utilisation réelle, définir d’abord une stratégie de sauvegarde sûre et ne pas se fier à cette configuration de démonstration.
- `compose.yaml` ne publie pas PostgreSQL et lie le port web à l’interface locale uniquement. Ne pas modifier ce bind en `0.0.0.0` si l’objectif reste un seul PC.

## Mise à jour du code

Après récupération du nouveau code :

```bash
git pull
docker compose -f compose.yaml up --build -d
```

La mise à jour conserve le volume PostgreSQL. Elle ne doit pas être utilisée avec une base qui contient des données que l’on ne peut pas perdre sans avoir d’abord effectué et vérifié une sauvegarde.
