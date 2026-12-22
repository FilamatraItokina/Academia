# Installation desktop d’Académia (AMD64 · Electron)

Académia est distribué comme application desktop **Electron.js** pour ordinateurs **AMD64 (`x64`)** (Windows et Linux). En mode distant, l’application se connecte directement au serveur central; le cache local peut aider à consulter des données hors ligne, mais ne met pas les écritures en file d’attente.

## Formats et architecture générés

| Plateforme | Architecture | Paquets générés |
| --- | --- | --- |
| Linux | `amd64` (`x64`) | `academia-<version>-linux-amd64.deb`, `academia-<version>-linux-amd64.AppImage` |
| Windows | `amd64` (`x64`) | `academia-<version>-win-amd64-setup.exe`, `academia-<version>-win-amd64-portable.exe` |

Tous les installateurs produits se trouvent dans le dossier `release/`.

## Génération automatique via GitHub Actions

Le workflow `.github/workflows/desktop.yml` compile les installateurs AMD64 nativement sur Linux et Windows. Le setup Windows est compilé avec Inno Setup 6, et non NSIS, afin d’éviter l’échec d’extraction de `WinShell.dll` dans le dossier temporaire Windows :

- **Lancement manuel** : ouvrez l’onglet *Actions* → *Desktop installers (AMD64)* → *Run workflow*, puis téléchargez les artefacts `.deb`, `.AppImage`, `.exe` et `SHA256SUMS.txt`.
- **Vérification d’intégrité** : contrôlez les empreintes avant installation (`sha256sum -c SHA256SUMS.txt` sous Linux ou `Get-FileHash` sous Windows).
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

# Windows amd64 (setup Inno Setup + portable; Inno Setup 6 doit être installé)
bun run electron:build:win
```

## Développement local

```bash
bun run electron:dev
```

## Choix du port et serveur maître

- **Port du serveur** : au démarrage de l’application installée, un écran dédié permet de choisir le port local (`0` pour automatique ou `1024–65535`, `3000` par défaut) et de vérifier sa disponibilité. Le port et l’adresse du serveur central restent modifiables à tout moment dans *Paramètres → Serveur & Port*.
- **Transport sécurisé** : le mode distant Electron privilégie `https://` et refuse les schémas non-HTTP/HTTPS ainsi que les URLs `http://` publiques. Sur un LAN privé isolé sans TLS, l’usage d’un `http://` privé est signalé explicitement (`insecureHttp`).
- **Source de données unique** : en mode client LAN, les postes Electron appellent directement l’API du serveur maître; ils ne créent pas de base SQLite locale séparée. Les modifications permises sont enregistrées sur le serveur central.
- **Actualisation** : les données des écrans actifs sont rechargées chaque minute au premier plan, puis au retour au premier plan ou à la reconnexion. L’onglet *Paramètres → Serveur maître* permet aussi de lancer un rafraîchissement immédiat.
- **Hors ligne** : certaines lectures peuvent provenir du cache local et être anciennes (les données personnelles sensibles comme élèves, tuteurs, présences, notes, bulletins et enseignants ne sont pas mises en cache en clair). Les modifications exigent une connexion au serveur; elles ne sont pas mises en file d’attente pour un envoi ultérieur.
