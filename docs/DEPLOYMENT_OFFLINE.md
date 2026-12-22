# Déploiement Academia — mono-établissement et réseau local

## Architecture

Une installation Academia correspond à un seul établissement et à un seul fichier SQLite.

- **Serveur de l'école** : exécute Node.js + Express, sert l'interface React/Vite et détient le fichier SQLite.
- **Postes clients** : exécutent l'application Electron en mode distant et appellent l'API du serveur.
- **Internet** : n'est pas requis pour l'authentification ni pour les fonctions métier hébergées localement.
- **SQLite** : le fichier de base reste sur le disque local du serveur. Ne le placez pas sur un partage SMB/NFS et ne l'ouvrez jamais directement depuis les postes clients.

## 1. Préparer le serveur

Prérequis : Node.js conforme à la version définie dans `package.json`, npm et un répertoire de données persistant.

Depuis le dépôt :

```bash
npm ci
npm run build
```

Définir les variables d'environnement du service :

```bash
NODE_ENV=production
PORT=3000
SQLITE_DB_PATH=/var/lib/academia/academia.db
CORS_ALLOWED_ORIGINS=http://192.168.1.10:3000
ACADEMIA_ALLOW_INSECURE_LAN_HTTP=true
```

Remplacer l'adresse IP par celle du serveur et autoriser uniquement les origines réellement utilisées sur le réseau local. L'option HTTP privée est réservée à un LAN isolé ; pour un réseau non maîtrisé, configurer HTTPS et retirer cette option.

Créer le répertoire de données et donner les droits d'écriture au compte système qui exécute Academia :

```bash
sudo install -d -o academia -g academia -m 0750 /var/lib/academia
```

Démarrer le backend :

```bash
npm start
```

Le serveur écoute sur toutes les interfaces réseau par défaut. Autoriser le port choisi uniquement depuis le réseau local au moyen du pare-feu.

## 2. Première initialisation

Depuis un poste du réseau local, ouvrir l'adresse du serveur, par exemple :

```text
http://192.168.1.10:3000
```

Au premier démarrage, l'interface présente **l'inscription unique de l'établissement**. Elle crée :

- la fiche de l'établissement ;
- le premier compte ADMIN individuel ;
- les paramètres scolaires initiaux.

L'inscription est ensuite verrouillée. Il n'existe plus de connexion par mot de passe partagé de l'établissement. Chaque membre du personnel utilise son propre identifiant et son propre mot de passe.

Ne pas réinitialiser ou supprimer le fichier SQLite pour contourner ce verrouillage : cela supprimerait les données locales.

## 3. Configurer les clients Electron

Les postes clients ne doivent pas démarrer un backend SQLite indépendant. Configurer leur Electron en mode distant avec l'URL du serveur.

Le fichier de configuration Electron est stocké dans le répertoire utilisateur de l'application sous `config.json`. Son contenu minimal :

```json
{
  "mode": "lan",
  "port": 3000,
  "shareOnLan": false,
  "remoteUrl": "http://192.168.1.10:3000",
  "askPortOnStartup": false
}
```

Chemins usuels :
- Linux : `~/.config/academia/config.json`
- Windows : `%APPDATA%/academia/config.json`

Vérifier le nom exact du répertoire utilisateur selon le nom d'application Electron distribué.

Les clients vérifient le point de santé `/healthz`, puis affichent la même page d'inscription initiale ou de connexion individuelle servie par le serveur. Ils ne créent pas leur propre base de données en mode `lan`.

Une autre méthode consiste à fournir `ACADEMIA_SERVER_URL` dans l'environnement du processus Electron au premier lancement. La valeur est alors utilisée comme serveur distant par défaut.

## 4. Mise à jour et sauvegardes

Avant chaque mise à jour :
1. Arrêter proprement le service.
2. Copier le fichier SQLite et son répertoire de données vers un emplacement de sauvegarde protégé.
3. Déployer la nouvelle version.
4. Redémarrer et vérifier `/healthz`.
5. Vérifier les écrans principaux et les journaux du serveur.

Ne jamais copier uniquement le fichier principal pendant que SQLite est en mode WAL sans tenir compte des fichiers WAL/SHM. Effectuer la sauvegarde lorsque le service est arrêté ou utiliser une procédure SQLite cohérente.

Tester régulièrement la restauration sur une copie séparée.

## 5. Migration depuis l'ancienne architecture multi-écoles

Les anciennes versions stockaient les données métier dans `schools/school-<id>.db` et les fiches d'établissement dans la base de registre configurée par `SQLITE_DB_PATH`.

La nouvelle version détecte automatiquement une ancienne base unique et réutilise le fichier de données de l'école sélectionnée. Les métadonnées de l'établissement sont copiées dans la base active lors de la migration.

Si plusieurs fichiers `school-<id>.db` sont présents, Academia refuse de choisir arbitrairement. Après avoir sauvegardé toutes les bases et choisi celle à conserver, définir :

```bash
ACADEMIA_LEGACY_SCHOOL_ID=1
```

Remplacer `1` par l'identifiant de la base à conserver. Les autres bases ne sont pas supprimées. Les archiver séparément avant toute opération de nettoyage.

## 6. Sécurité du réseau local

- Utiliser un VLAN ou un réseau local réservé aux équipements de l'établissement.
- Ne pas exposer le port du serveur directement à Internet.
- Restreindre le pare-feu aux sous-réseaux nécessaires.
- Préférer HTTPS lorsque le réseau n'est pas entièrement maîtrisé.
- Créer un compte individuel pour chaque utilisateur et désactiver rapidement les comptes qui ne doivent plus accéder au système.
- Protéger les sauvegardes : elles contiennent des données personnelles et scolaires, notamment celles de mineurs.
