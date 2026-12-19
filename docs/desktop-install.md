# Installation desktop d’Académia (AMD64 · Electron)

Académia est distribué comme application desktop **Electron.js** pour ordinateurs **AMD64 (`x64`)** (Windows et Linux), synchronisée avec le serveur web central et utilisable hors ligne.

## Formats et architecture générés

| Plateforme | Architecture | Paquets générés |
| --- | --- | --- |
| Linux | `amd64` (`x64`) | `academia-<version>-linux-amd64.deb`, `academia-<version>-linux-amd64.AppImage` |
| Windows | `amd64` (`x64`) | `academia-<version>-win-amd64-setup.exe`, `academia-<version>-win-amd64-portable.exe` |

Tous les installateurs produits se trouvent dans le dossier `release/`.

## Génération automatique via GitHub Actions

Le workflow `.github/workflows/desktop.yml` compile les installateurs AMD64 nativement sur Linux et Windows :

- **Lancement manuel** : ouvrez l’onglet *Actions* → *Desktop installers (AMD64)* → *Run workflow*, puis téléchargez les artefacts `.deb`, `.AppImage` et `.exe`.
- **Publication automatique (Release GitHub)** : poussez un tag de version :

```bash
git tag v1.0.0
git push origin v1.0.0
```

## Génération locale (AMD64 uniquement)

Installez les dépendances avec Bun puis lancez la commande correspondant à votre système :

```bash
bun install --frozen-lockfile

# Linux amd64 (.deb + .AppImage)
bun run electron:build:linux

# Windows amd64 (.exe installateur + portable)
bun run electron:build:win
```

## Développement local

```bash
npm run electron:dev
```

## Choix du port, multi-écoles et synchronisation

- **Port du serveur** : au démarrage de l’application installée, un écran dédié permet de choisir le port local (`0` pour automatique ou `1024–65535`, `3000` par défaut) et de vérifier sa disponibilité. Le port et l’adresse du serveur central restent modifiables à tout moment dans *Paramètres → Serveur & Port*.
- **Inscription multi-écoles** : au premier lancement (web ou bureau), inscrivez votre établissement depuis l’onglet *Inscrire une école*. Pour y revenir ensuite, saisissez le **nom exact de l’école** et son **mot de passe**.
- **Synchronisation & hors ligne** : chaque école dispose de son propre espace isolé sur le serveur central. Sans Internet, la lecture s’appuie sur le cache local persistant et les modifications sont mises en file d’attente puis envoyées automatiquement au retour de la connexion.
