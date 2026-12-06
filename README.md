# Académia

Application de gestion scolaire avec une configuration locale de démonstration, conçue pour un seul PC et un compte au rôle **Secrétaire**.

> Utiliser uniquement des données fictives pour les démonstrations. Cette configuration conserve la base de données sur le disque de l’ordinateur et ne remplace pas une installation de production avec sauvegardes fiables.

## Installation rapide

1. Installer et démarrer Docker :
   - **Windows** : [Docker Desktop](https://www.docker.com/products/docker-desktop/) avec le moteur Linux/WSL 2.
   - **Linux** : [Docker Engine et le plugin Compose](https://docs.docker.com/engine/install/) pour votre distribution.
2. Télécharger ou cloner ce dépôt et ouvrir un terminal à sa racine.
3. Lancer l’installateur correspondant :

   **Linux**
   ```bash
   bash ./scripts/install-local.sh
   ```

   **Windows PowerShell**
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\install-local.ps1
   ```

L’installateur vérifie que Docker est disponible, prépare le fichier local `.env`, demande l’adresse Google autorisée pour le compte Secrétaire, génère un mot de passe SQL aléatoire si nécessaire, construit les conteneurs et attend que l’application soit prête. Il ne modifie pas l’installation de Docker et ne requiert pas de saisir une clé de service Firebase.

À la fin, il crée une icône **Académia** pour démarrer l’application et une icône **Arrêter Académia** pour l’arrêter sans effacer les données. Sous Linux, elles apparaissent dans le menu Applications et, si le bureau le permet, sur le Bureau. Sous Windows, elles apparaissent sur le Bureau et dans le menu Démarrer.

Ouvrir ensuite <http://localhost:3000> sur le même PC et se connecter avec le compte Google dont l’adresse a été indiquée. Firebase Authentication nécessite une connexion Internet.

## Gestion et documentation

Le guide complet, notamment l’arrêt/redémarrage, la sauvegarde locale, les mises à jour et les limites de sécurité, se trouve dans [`docs/local-install.md`](docs/local-install.md).

Si Academia était déjà installé avant l’ajout des icônes, lance une seule fois `bash ./scripts/create-launchers-linux.sh` sous Linux, ou `powershell -ExecutionPolicy Bypass -File .\scripts\create-launchers-windows.ps1` sous Windows.

Pour arrêter l’application sans effacer sa base locale :

```bash
docker compose --env-file .env -f compose.yaml down
```

Pour la relancer :

```bash
docker compose --env-file .env -f compose.yaml up -d
```
