# Rapport des tests et artefacts

Branche : `security/academia-complete-hardening`
Commit de départ : `e971b262`
Date d’exécution : 22 décembre 2026

| Test | Résultat | Preuve |
|---|---|---|
| Installation Bun | PASS | `bun install` terminé sans erreur |
| Installation Bun frozen | PASS | `bun install --frozen-lockfile` : `Checked 809 installs across 926 packages` |
| Audit Bun | PASS | `No vulnerabilities found (checked 807 packages)` |
| TypeScript | PASS | `bun run lint` / `tsc --noEmit` |
| Vitest | PASS | 22 fichiers, 121 tests passés |
| Migrations SQLite | PASS | `Migrations SQLite vérifiées avec succès (37 tables, intégrité OK, FK OK)` |
| Syntaxe scripts | PASS | `node --check` sur Electron et tous les `scripts/*.mjs` |
| Preflight production | PASS | `Configuration production validée sans erreur.` |
| Build frontend | PASS | Vite produit `dist/` et le service worker PWA |
| Build backend/Electron | PASS | `dist-electron/server.mjs` produit, bundle de 800,6 kB |
| Build Linux Electron | PASS | `.deb` de 137 048 964 octets et AppImage de 184 748 711 octets |
| Vérification artefacts Linux | PASS | SHA-256 calculés pour les deux installateurs |
| Contrôle architecture | PASS | Aucun `package-lock.json`, aucun `src-tauri`, aucune dépendance directe Tauri/Firebase/PostgreSQL |

## Empreintes des artefacts Linux

```text
8ee2a5d6b8b06016f76c0ed60432710958bf35aa94a1fe9d6319615294ca483f  academia-1.0.0-linux-amd64.deb
8646f673122531914b5bc8f05e697cc61b621414f05808e1cc9c7e554877c4a3  academia-1.0.0-linux-amd64.AppImage
```

## Observations de test

Deux tests déclenchent volontairement des erreurs SQLite simulées et les affichent sur stderr. Ils passent et vérifient le rollback transactionnel ainsi que l’échec fermé de la persistance idempotente.

Le build frontend émet un avertissement de taille de chunk supérieur à 500 kB. Il ne bloque pas le build et ne modifie pas le comportement fonctionnel.

Le build Linux a été vérifié dans le sandbox. Le build Windows n’a pas été exécuté, car l’environnement courant est Linux.
