# Rapport d’audit et de durcissement d’Academia

## Périmètre

Audit réalisé sur la branche `security/academia-complete-hardening`, créée depuis `e971b262` (`main`). L’architecture Electron, Node.js/Express/TypeScript, SQLite, mono-établissement et offline-first a été conservée.

## Corrections effectuées

| Fichier | Problème | Gravité | Correction | Vérification |
|---|---|---:|---|---|
| `src/server/app.ts` | Clé personnalisée du limiteur d’authentification utilisant l’IP IPv6 brute et l’e-mail en clair | Élevée | Normalisation via `ipKeyGenerator(..., 64)` et HMAC-SHA256 de l’e-mail avec `AUTH_RATE_LIMIT_SECRET`, ou le secret de session comme repli | Suite Vitest complète, sans avertissement `ERR_ERL_KEY_GEN_IPV6` |
| `src/server/modules/schools/school.routes.ts` | Clé persistante du lockout sensible aux variantes IPv6 et contenant l’e-mail en clair | Élevée | Même normalisation IPv6 et pseudonymisation HMAC | Tests d’authentification et de sécurité |
| `src/server/modules/auth/local-auth.ts` | `iat` futur ou incohérent non rejeté | Moyenne | Rejet de `iat` non entier, de `iat` futur de plus de 60 secondes et de `exp <= iat` | Nouveau test de régression dans `tests/security.test.ts` |
| `src/server/modules/settings/settings.routes.ts` | Le hash d’idempotence de la restauration était calculé avant le parsing du payload binaire | Élevée | `rawBackupParser` exécuté avant `requireAuth`, afin que le buffer soit disponible avant l’idempotence | Suite d’intégration et tests d’idempotence |
| `.github/workflows/ci.yml` | Absence de contrôle explicite de la frontière Electron/SQLite et référence limitée aux scripts | Moyenne | Contrôle d’absence de `package-lock.json` et `src-tauri`, contrôle des dépendances directes interdites, syntax-check de tous les scripts `.mjs` | Contrôle équivalent exécuté localement |
| `bun.lock` | `cross-spawn` vulnérable | Critique | Mise à jour `7.0.6` vers `7.1.1` avec Bun | `bun install --frozen-lockfile` réussi ; audit final sans critique |
| Dépôt | Restes Tauri et lock npm obsolète, non utilisés par Electron | Élevée | Suppression de `src-tauri`, `scripts/build-desktop-server.mjs` et `package-lock.json` | Contrôle d’architecture et build Electron réussi |

## Contrôles confirmés

Les audits ciblés n’ont pas identifié de défaut critique dans les éléments suivants :

- Hachage des mots de passe, révocation persistante, invalidation après changement de mot de passe ou de rôle.
- Contrôles RBAC côté backend et protection du dernier administrateur.
- Signature HMAC-SHA256 des bulletins, rotation et révocation des codes QR.
- Sauvegarde HTTP chiffrée AES-256-GCM, validation d’intégrité et snapshot de sécurité avant restauration.
- Atomicité du rate limiting SQLite et du middleware d’idempotence.
- Isolation Electron, `contextIsolation`, sandbox, `nodeIntegration: false`, validation IPC, navigation et permissions.
- Migrations SQLite, clés étrangères et intégrité de la base.

## Risques résiduels

L’audit Bun final ne signale plus aucune vulnérabilité. Des overrides Bun contrôlés imposent `esbuild@0.28.2`, `glob@15.0.9`, `minimatch@11.0.21`, `plist@5.0.1`, `semver@7.8.6` et `tar@8.0.2`. Lint, les tests, le bundle Electron et les installateurs Linux passent avec ces résolutions.

Les overrides sont nécessaires car plusieurs dépendances de build imposent encore des plages historiques. Leur compatibilité a été vérifiée par `bun install --frozen-lockfile`, `bun audit`, la suite Vitest, le build Electron et le packaging Linux.

Le script shell `scripts/restore-db.sh` reste moins complet que la restauration HTTP : il ne réalise pas encore les mêmes contrôles SQLite avant remplacement. La restauration HTTP est le chemin vérifié par les tests actuels et crée un snapshot de sécurité.

Le preload Electron est toujours exposé à une origine backend distante après un health check. Un mécanisme d’enrôlement ou d’épinglage de certificat du serveur LAN constitue une amélioration future recommandée.

## Évaluation de livraison

La branche est adaptée à une Pull Request de durcissement ciblée. Les fonctionnalités existantes restent couvertes par 121 tests passants. Le build Linux Electron produit un paquet `.deb` et une AppImage vérifiés par SHA-256. La livraison commerciale doit rester conditionnée à la résolution ou à l’acceptation formelle des 22 avis élevés et à la validation de la restauration shell.
