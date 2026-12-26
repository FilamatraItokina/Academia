# Délibération

Onglet **Évaluations & Notes › Délibération**, indépendant de tout examen.

## Source des résultats
Les moyennes et rangs proviennent du moteur des bulletins (`computeCohortTermResults`) :
MG = Σ((note/20) × coefficient de l’évaluation) / Σ coefficients. Le rang est celui de la cohorte (niveau + série).

## Procédure
1. Générer les bulletins de la classe et de la période.
2. Générer les propositions. Seuil par défaut 10/20, réglable par classe et période. Moyenne ≥ seuil : ADMIS ; sinon REDOUBLE ; absente : A_DELIBERER.
3. Ajuster au besoin (justification obligatoire ; auteur, date et ancienne valeur journalisés). La régénération conserve les décisions manuelles.
4. Valider après le récapitulatif. La validation porte sur toute la classe, dans une seule transaction, et recopie les décisions dans les bulletins en brouillon.
5. Valider ensuite les bulletins.

La validation est refusée si un élève n’a pas de moyenne ou de décision, si une moyenne a changé, si un bulletin manque ou est périmé, ou si un bulletin déjà validé porte une autre décision.

## Réouverture
Motif obligatoire (10 caractères minimum). Les bulletins en brouillon repassent à A_DELIBERER. Les bulletins validés ne sont pas modifiés : pour changer leur décision, les rouvrir (l’ancien code de vérification est révoqué), revalider la délibération, puis revalider les bulletins.
Une année clôturée est en lecture seule.

## Permissions
| Permission | Action | Rôles par défaut |
|---|---|---|
| deliberation:read | Consulter, exporter | Administrateur, Directeur |
| deliberation:generate | Générer les propositions | Administrateur, Directeur |
| deliberation:decide | Modifier une décision | Administrateur, Directeur |
| deliberation:validate | Valider | Administrateur, Directeur |
| deliberation:reopen | Rouvrir | Administrateur, Directeur |

Le périmètre de classes/niveaux de l’utilisateur est contrôlé côté serveur. L’accès à la page exige aussi `grades:read`. L’application ne gère pas de périmètre par année scolaire.

## API
`/api/v1/deliberations` : `GET /`, `POST /generate`, `PATCH /decisions`, `POST /validate`, `POST /reopen`, `GET /export.csv`.
`PATCH /report-cards/:id/decision` et `/exams/*` sont supprimées.

## Migration 0014 (SQLite)
Ajoute `deliberations` et `deliberation_decisions`. Retire les permissions `exams:read` et `exams:manage`. Les tables `exam_*` et leurs données sont conservées, sans interface ni API.
