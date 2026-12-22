# Guide de collaboration Git & Architecture des branches — Académia

Ce dépôt est organisé par branches fonctionnelles afin que plusieurs développeurs puissent collaborer en parallèle sur GitHub à partir d'une base commune saine.

## Organisation des branches

| Branche | Périmètre fonctionnel |
| --- | --- |
| `main` | Branche principale de production intégrant l'ensemble des fonctionnalités validées |
| `develop` | Branche d'intégration continue pour les développements en cours |
| `feat/core-auth-rbac` | Socle technique, schéma SQLite, authentification locale individuelle, RBAC, utilisateurs, rôles, audit, paramètres & UI de base |
| `feat/academic-structure` | Années scolaires, trimestres, niveaux, séries, salles, classes & catalogue des matières |
| `feat/school-directory` | Annuaire élèves & inscriptions, enseignants, parents & tuteurs légaux |
| `feat/attendance-events` | Suivi des présences/absences en temps réel (SSE) & calendrier des événements scolaires |
| `feat/grades-report-cards` | Évaluations, saisie des notes, moyennes pondérées, bulletins scolaires & export PDF |
| `feat/dashboard-analytics` | Tableau de bord KPI & graphiques Recharts (effectifs, enseignants, présences, moyennes) |
| `feat/offline-pwa` | Mode hors ligne PWA, cache local isolé par utilisateur & installation applicative |
| `feat/demo-seed` | Script idempotent de génération de données de démonstration (`bun run seed`) |

## Publier toutes les branches sur GitHub

Après avoir créé un dépôt vide sur GitHub :

```bash
git remote add origin https://github.com/<organisation>/<repo>.git
git push -u origin --all
```

## Travailler sur une nouvelle fonctionnalité en équipe

1. Récupérer la dernière base commune :
   ```bash
   git checkout main
   git pull origin main
   ```
2. Créer une branche dédiée depuis `main` (ou `develop`) :
   ```bash
   git checkout -b feat/<module>-<nom>
   ```
3. Vérifier la compilation, le typage et les tests avant d'ouvrir une Pull Request :
   ```bash
   bun run lint
   bun run test
   bun run build
   ```
