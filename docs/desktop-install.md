# Installation desktop d’Académia (Electron + SQLite)

Académia est distribué comme application desktop **Electron.js** autonome avec une base de données **SQLite** embarquée. L’utilisateur final n’a besoin d’installer ni Node.js, ni Rust, ni Docker, ni PostgreSQL.

## Formats et architectures générés

| Plateforme | Architecture | Paquets générés |
| --- | --- | --- |
| Linux | `amd64` (`x64`) | `.deb`, `.AppImage` |
| Linux | `arm64` | `.deb`, `.AppImage` |
| Windows | `amd64` (`x64`) | `.exe` (installateur NSIS + portable) |
| Windows | `arm64` | `.exe` (installateur NSIS + portable) |
| macOS | `arm64` | `.dmg`, `.zip` |

Les fichiers produits se trouvent dans le dossier `release/` et incluent l’architecture dans leur nom (`x64` ou `arm64`).

## Génération automatique via GitHub Actions

Le workflow `.github/workflows/desktop.yml` compile automatiquement chaque cible sur un runner natif (afin d’embarquer le bon binaire natif SQLite `@libsql/client` pour `amd64` et `arm64`) :

- **Lancement manuel** : ouvrez l’onglet *Actions* → *Desktop installers* → *Run workflow*, puis téléchargez les artefacts produits.
- **Publication automatique (Release GitHub)** : poussez un tag de version :

```bash
git tag v1.0.0
git push origin v1.0.0
```

Une Release GitHub unique est créée automatiquement avec tous les paquets `.deb`, `.AppImage`, `.exe`, `.dmg` et `.zip`.

## Génération locale

Installez les dépendances avec Bun (ou npm) puis lancez la commande correspondant à votre machine :

```bash
bun install --frozen-lockfile

# Linux
bun run electron:build:linux:x64
bun run electron:build:linux:arm64

# Windows
bun run electron:build:win:x64
bun run electron:build:win:arm64

# macOS Apple Silicon
bun run electron:build:mac:arm64
```

> Les binaires SQLite natifs (`@libsql/client`) dépendent du système et de l’architecture de compilation. Utilisez la machine correspondante ou le workflow GitHub Actions pour produire les paquets multi-architectures.

## Développement local

```bash
npm run electron:dev
```

## Données et signature

- La base SQLite locale (`academia.db`) est stockée dans le dossier de données utilisateur de l’application et créée automatiquement au premier lancement.
- Les paquets fonctionnent sans certificat de signature, mais Windows et macOS peuvent afficher un avertissement lors de la première ouverture tant qu’aucun certificat de signature n’est configuré dans les secrets GitHub Actions.
