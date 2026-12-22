# Licences des composants tiers

**État de l’inventaire :** dépendances résolues présentes dans `bun.lock` et `node_modules` lors de l’audit. Les versions peuvent évoluer ; régénérer l’inventaire après chaque mise à jour.

## Principes de redistribution

Academia combine du code propriétaire et des composants tiers. Les licences permissives identifiées autorisent généralement l’utilisation et la redistribution sous réserve de conserver les notices et textes de licence. Elles ne transfèrent pas les droits sur les marques et n’offrent pas toutes les mêmes garanties.

Aucun composant tiers ne doit être présenté comme appartenant à l’éditeur. Les obligations exactes doivent être vérifiées dans les fichiers `LICENSE`, `NOTICE` et les paquets effectivement inclus dans chaque artefact distribué.

## Dépendances directes principales

| Composant | Version déclarée | Licence à vérifier dans l’artefact | Usage |
|---|---:|---|---|
| Electron | ^45.8.2 | MIT et notices du projet Electron | application desktop |
| electron-builder | ^26.18.0 | MIT | empaquetage |
| React / React DOM | ^19.0.1 | MIT | interface |
| Express | ^4.21.2 | MIT | serveur HTTP |
| Drizzle ORM / Drizzle Kit | ^0.45.4 / ^0.31.11 | Apache-2.0 pour Drizzle ORM, composants associés à vérifier | accès SQLite et migrations |
| `@libsql/client` | ^0.18.0 | vérifier le fichier de licence de la version résolue | accès SQLite |
| Vite | ^8.3.0 | MIT | build frontend |
| TypeScript | ^7.0.2 | Apache-2.0 | compilation |
| Vitest | ^5.1.2 | MIT | tests |
| Zod | ^4.6.7 | MIT | validation |
| pdfkit | ^0.21.0 | MIT | PDF |
| qrcode | ^1.5.4 | MIT | QR |
| docx | ^9.16.2 | MIT | DOCX |
| Recharts | ^3.11.1 | MIT | graphiques |
| lucide-react | ^0.546.0 | ISC | icônes |
| Tailwind CSS et plugin Vite | ^4.3.3 | MIT | styles |
| dotenv | ^17.2.3 | BSD-2-Clause | configuration |

Les versions ci-dessus sont celles déclarées dans `package.json`. La licence finale doit être contrôlée à partir des paquets résolus, pas seulement de la déclaration semver.

## Dépendances transitives

`bun pm licenses --json` a identifié notamment des licences MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, BlueOak-1.0.0 et CC-BY-4.0. L’inventaire complet dépend de la plateforme et de l’arbre installé.

Les paquets imposés par les overrides de sécurité — `esbuild`, `glob`, `minimatch`, `plist`, `semver` et `tar` — ont été résolus avec des licences permissives observées dans l’installation auditée. Leurs notices restent à conserver dans les artefacts de distribution.

Electron embarque des composants Chromium, Node.js et des dépendances de distribution. Les notices produites par Electron et electron-builder doivent être incluses dans les packages publiés. SQLite est utilisé via les bibliothèques et clients déclarés ; le moteur ou binaire effectivement distribué doit être vérifié dans le build final.

## Obligations opérationnelles

Avant chaque release :

1. exécuter `bun pm licenses --json` sur l’arbre résolu ;
2. conserver les notices des dépendances dans l’artefact ou un emplacement accessible ;
3. vérifier les licences des paquets optionnels et binaires embarqués ;
4. repérer les licences copyleft ou à obligations spéciales avant redistribution ;
5. ne pas supprimer ou modifier les notices tierces ;
6. conserver la liste de versions utilisée pour la release.

Cet inventaire ne conclut pas que le code source complet est librement redistribuable. La licence commerciale d’Academia ne remplace aucune licence tierce.
