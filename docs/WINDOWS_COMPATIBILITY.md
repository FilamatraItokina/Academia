# Compatibilité Windows — Academia Desktop (Electron)

Ce document décrit de façon transparente et vérifiable la matrice de compatibilité Windows de l’application desktop **Academia** (Electron `45.8.2`, Node.js `>=24.12.0 <25`, SQLite / `@libsql/client`, architecture mono-établissement hors ligne).

---

## 1. Matrice de compatibilité

| Système d’exploitation | Statut | Détails techniques |
| --- | --- | --- |
| **Windows 11 (x64)** | **Pris en charge** | Cible principale de `electron-builder --win --x64` (installateur NSIS + portable). Sandbox Electron, `contextIsolation`, `nodeIntegration: false`, TLS/HTTPS local et polices système intégralement supportés. |
| **Windows 10 (x64, versions maintenues 22H2+)** | **Pris en charge** | Totalement compatible avec Electron 45 / Chromium moderne et Node.js 24. |
| **Windows 7 (x64 / x86)** | **Non pris en charge** | **Incompatible avec Electron 45 / Node.js 24 / Chromium moderne.** Chromium a retiré le support de Windows 7/8/8.1 dès Electron 23 (dernière branche compatible : **Electron 22**, en fin de vie et dépourvue de correctifs de sécurité Chromium/Node.js). |

---

## 2. Position sécurité (aucun affaiblissement)

Academia **ne rétrograde pas** vers Electron 22 et **ne désactive jamais** les mécanismes de sécurité (TLS, sandboxing Chromium, `contextIsolation`, CSP, validation stricte des secrets) pour tenter de fonctionner sur Windows 7.

Les raisons :
- Windows 7 ne reçoit plus de mises à jour de sécurité de Microsoft (ESU terminé).
- Electron 22 / Chromium 108 cumule des vulnérabilités critiques non corrigées.
- Un logiciel de gestion scolaire traitant des données d’élèves mineurs ne doit pas être exécuté sur un moteur de rendu vulnérable.

### Alternative recommandée pour un parc ancien (Windows 7)
1. **Mise à niveau** des postes vers Windows 10/11 ou une distribution Linux légère prise en charge (Debian/Ubuntu/Mint x64) où le binaire desktop Academia (`AppImage` / `.deb`) fonctionne nativement.
2. **Accès client web LAN** : le serveur Academia tourne sur un poste récent (Windows 10/11 ou Linux) et les postes clients accèdent à l’interface via le réseau local. **Attention** : même dans ce scénario, un navigateur non maintenu sous Windows 7 reste fortement déconseillé pour des raisons de sécurité.

---

## 3. Ce qui a été vérifié vs ce qui reste à tester manuellement

### Vérifié dans l’environnement de build (Linux)
- Compilation complète du frontend Vite et du bundle Electron (`bun run build:desktop`).
- Compatibilité SQLite mono-fichier et migrations versionnées (`node scripts/verify-migrations.mjs`).
- Absence de vulnérabilités connues dans l’arbre de dépendances (`bun audit`).
- Exécution de la suite automatisée Vitest (sécurité IPC Electron, auth locale, HMAC, sauvegardes chiffrées, fonctionnalités métier).

### Limites de l’environnement (à vérifier sur matériel Windows réel)
- L’installateur Windows (`scripts/build-windows-installer.ps1` + NSIS) et le packaging `.exe` signé n’ont **pas** été exécutés sur une machine Windows 10/11 réelle dans cet environnement Linux.
- À vérifier avant déploiement en établissement :
  1. Installation/désinstallation silencieuse et normale sur **Windows 11 x64** et **Windows 10 x64 22H2**.
  2. Ouverture du pare-feu Windows Defender sur le port LAN configuré (mode serveur local).
  3. Impression PDF native (bulletins 2 / A4, export CSV de délibération) et rendu des polices hors ligne.
  4. Emplacement et permissions NTFS du répertoire `userData` contenant `academia.db` et les fichiers de secrets.
