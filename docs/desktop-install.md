# Installation desktop d’Académia

Académia peut être distribué comme application desktop Tauri pour Windows, macOS et Linux. Le paquet contient l’interface, le serveur local et le runtime Node.js requis : l’utilisateur final n’a donc pas besoin d’installer Node.js, Docker ou PostgreSQL.

## Générer un paquet local

Depuis la racine du projet :

```bash
npm ci
npm run tauri:build
```

Le paquet généré se trouve dans `src-tauri/target/release/bundle/`. Le build télécharge automatiquement le runtime Node.js adapté à la cible et l’intègre dans `resources/server`.

Pour choisir une version précise du runtime :

```bash
ACADEMIA_NODE_VERSION=22.23.4 npm run tauri:build
```

Sous PowerShell :

```powershell
$env:ACADEMIA_NODE_VERSION = "22.23.4"
npm run tauri:build
```

## Formats produits

- Windows : installateur `.msi` et exécutable `.exe` selon la configuration Tauri.
- macOS : image disque `.dmg`.
- Linux : paquet `.deb` et/ou AppImage selon la cible et les outils installés.

Un paquet doit être généré pour chaque système et architecture. Un installateur Windows ne fonctionne pas sur macOS ou Linux.

## Génération automatique

Le workflow `.github/workflows/desktop.yml` construit automatiquement les installateurs Windows x64, Linux x64, macOS Intel et macOS Apple Silicon lorsqu’il est lancé manuellement. Il publie également les fichiers dans une Release GitHub lorsqu’un tag au format `v1.0.0` est poussé.

Exemple :

```bash
git tag v1.0.0
git push origin v1.0.0
```

## Authentification et données

L’application desktop utilise une base SQLite locale dans le dossier de données de l’application. L’authentification Google/Firebase nécessite une connexion Internet. Une sauvegarde régulière des données est recommandée avant toute mise à jour ou désinstallation.

## Signature des installateurs

Les paquets fonctionnent sans signature, mais Windows et macOS peuvent afficher un avertissement de sécurité. Avant une distribution publique, il faudra ajouter les certificats de signature Windows et macOS dans les secrets GitHub Actions, puis configurer la signature Tauri.
