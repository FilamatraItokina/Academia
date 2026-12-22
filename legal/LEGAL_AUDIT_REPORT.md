# Rapport d’audit juridique d’Academia

**Branche auditée :** `legal/academia-legal-compliance`  
**Date de l’audit :** 22 décembre 2026  
**Auteur :** Manus AI  
**Statut :** analyse documentaire et technique, sans certification juridique.

Academia peut être documenté pour une commercialisation sous licence perpétuelle mono‑établissement, mais la conformité juridique finale n’est pas vérifiée. Les identités contractuelles, les durées de conservation, les formalités de protection des données, les clauses de responsabilité et les modalités de support doivent être complétées et validées par un professionnel du droit compétent à Madagascar.

## Périmètre technique vérifié

Le dépôt décrit une application Electron avec frontend React/Vite, serveur Node.js/Express et base SQLite locale. Une installation correspond à un seul établissement. Le serveur centralise les données sur le réseau local et aucune connexion cloud n’est obligatoire.

Le schéma SQLite contient des données d’élèves, responsables, enseignants, utilisateurs, inscriptions, notes, absences, bulletins, événements, journaux et sessions. Les élèves peuvent avoir une photo et des notes médicales. Les journaux contiennent l’acteur, l’action, l’entité, des détails JSON, l’adresse IP et la date. Les détails sensibles sont masqués par le service d’audit, mais le journal reste une donnée à gouverner.

L’application permet des exports d’élèves, des exports PDF/DOCX de bulletins, des sauvegardes SQLite et des restaurations. Les sauvegardes HTTP peuvent être chiffrées AES-256-GCM. Le script shell de restauration remplace la base après confirmation, mais ne réalise pas les mêmes validations SQLite ni le même snapshot que le chemin HTTP. La base active n’est pas chiffrée nativement au repos ; la documentation de déploiement recommande le chiffrement du volume.

Les rôles et permissions limitent notamment la lecture et l’écriture des notes médicales. Les sessions utilisent des tokens signés, des `jti` révocables et une expiration. Les bulletins utilisent des signatures HMAC versionnées et révocables. Le QR brut est conçu sans PII directe. Ces contrôles sont des mesures techniques observées, pas une preuve de conformité complète.

## Textes consultés et portée vérifiée

La loi n° 2014-038 sur la protection des données personnelles affirme le droit à la protection des données et organise les principes de traitement, les droits des personnes, une autorité indépendante, le délégué, les sanctions et les dispositions finales. Le texte consulté contient notamment les articles 23 sur l’accès, 27 sur l’information, 63 à 71 sur plusieurs infractions, et l’article 15 cité pour les mesures de sécurité. Les obligations exactes applicables au traitement scolaire, aux données médicales, aux mineurs, aux formalités et aux transferts doivent être confirmées sur le texte intégral et par un juriste. [1]

La fiche WIPO Lex identifie la loi n° 94-036 portant sur la propriété littéraire et artistique, promulguée le 18 septembre 1995, comme la version disponible de référence. Elle indique plusieurs textes d’application relatifs notamment à l’OMDA et à la perception des droits. Le logiciel, sa documentation et ses éléments originaux doivent être rattachés à une chaîne de titularité documentée. [2]

La loi n° 2014-024 sur les transactions électroniques s’applique aux informations sous forme de messages de données utilisées dans une activité commerciale. Ses articles 5 à 8 traitent notamment des informations sur l’identité, de l’écrit électronique, de la conservation et de l’expédition ou réception. Cette loi ne dispense pas de respecter les règles de protection du consommateur ou les règles contractuelles applicables. [3]

Le référentiel CNLEGIS affiche la loi n° 2014-024 comme « en vigueur », avec une référence au Journal officiel n° 3618 du 11 mai 2015. Cet état doit être revérifié au moment de la signature avec le référentiel officiel et le conseil local, en particulier pour les textes modificatifs ou d’application. [4]

La liste des textes applicables aux contrats, à la responsabilité civile, à la vente de logiciels, à la consommation, au travail et à la fiscalité n’a pas été établie de manière exhaustive dans cette mission. **À CONFIRMER PAR UN JURISTE.**

## Incidence sur Academia et répartition des rôles

| Domaine | État technique ou documentaire | Établissement | Éditeur |
|---|---|---|---|
| Finalités et légitimité des traitements | Partiellement vérifié | déterminer les finalités, informer, habiliter et conserver | fournir un outil cohérent et documenter ses accès éventuels |
| Données des mineurs et notes médicales | Partiellement vérifié | limiter les accès et traiter les demandes des représentants autorisés | maintenir les contrôles documentés, sans accéder inutilement aux données |
| Sécurité | Partiellement conforme techniquement | sécuriser serveur, réseau, comptes, volumes et fichiers | corriger les défauts du logiciel et documenter les limites |
| Droits d’accès, rectification, opposition | Non vérifié juridiquement | recevoir et traiter les demandes | fournir une assistance technique selon mandat |
| Conservation et suppression | Non vérifié | définir les durées par catégorie et gérer archives/sauvegardes | ne pas promettre une suppression que le produit ne réalise pas partout |
| Contrats et transactions électroniques | Partiellement documenté | signer, conserver et prouver les documents | fournir les conditions et traces nécessaires |
| Propriété intellectuelle | Partiellement documenté | respecter la licence et les notices | prouver ses droits et séparer les composants tiers |
| Licences open source | Inventaire initial réalisé | conserver les notices reçues | contrôler chaque release et les artefacts distribués |

## Documents créés

- [`LICENSE.md`](LICENSE.md) : licence commerciale perpétuelle, mono‑établissement, avec fourniture du code source sans transfert automatique de propriété.
- [`PRIVACY.md`](PRIVACY.md) : données réellement gérées, rôles, sécurité, droits et limites.
- [`TERMS_OF_SERVICE.md`](TERMS_OF_SERVICE.md) : responsabilités d’utilisation et d’administration locale.
- [`LEGAL_NOTICE.md`](LEGAL_NOTICE.md) : mentions légales à compléter.
- [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) : inventaire des dépendances principales et obligations de release.
- [`LEGAL_INFORMATION_REQUIRED.md`](LEGAL_INFORMATION_REQUIRED.md) : informations nécessaires avant signature.

## Risques identifiés

1. **Titularité et parties inconnues.** Le nom juridique, l’adresse, l’immatriculation, les informations fiscales et le responsable de publication ne sont pas établis.
2. **Protection des données incomplètement opérationnalisée.** Les droits et les durées de conservation sont documentés comme responsabilités de l’établissement, mais aucune preuve de procédure complète n’est présente dans le dépôt.
3. **Données sensibles et mineurs.** Les notes médicales existent et sont protégées par permission. La base légale, l’information, la durée et les formalités restent à confirmer.
4. **Sauvegardes et suppression.** Les sauvegardes et journaux peuvent conserver des copies après une suppression du dossier actif. Les durées doivent être définies.
5. **Base active non chiffrée.** Les protections reposent sur les permissions système et le chiffrement du volume recommandé.
6. **Restauration shell.** `scripts/restore-db.sh` est moins contrôlé que la restauration HTTP et doit être utilisé par une personne autorisée après vérification indépendante.
7. **Licences tierces.** L’inventaire Bun doit être régénéré pour chaque release et les notices Electron, Chromium, Node.js, SQLite et des paquets transitifs doivent accompagner la distribution lorsque nécessaire.
8. **Clauses commerciales incomplètes.** Prix, utilisateurs, support, garanties, plafonds et litiges sont des placeholders.

## Intégration et modifications techniques

Cette branche ajoute la documentation dans `legal/`. Aucun changement d’architecture, de base de données, d’acceptation obligatoire ou de collecte supplémentaire n’a été effectué.

Aucune intégration UI n’a été ajoutée dans cette étape. Le dépôt comporte déjà une page de paramètres, mais l’ajout de liens vers des documents empaquetés nécessiterait une décision de distribution et un test Electron. Les documents restent consultables dans le dépôt et peuvent être reliés à l’interface dans une évolution séparée. Il serait incohérent de faire accepter des conditions non finalisées ou de bloquer l’application avant validation juridique.

## Vérifications réalisées

- branche dédiée créée depuis `main` sans fusion ;
- inspection du schéma SQLite, des routes de suppression et export, des journaux, des sauvegardes, d’Electron et du déploiement offline ;
- inventaire des dépendances directes dans `package.json` et licences résolues avec `bun pm licenses --json` ;
- vérification des liens internes entre documents ;
- présence de placeholders explicites pour les informations inconnues ;
- absence de promesse de chiffrement natif de la base active ;
- absence de modification des licences tierces.

Les tests techniques existants doivent être exécutés avant la PR. Les documents Markdown n’ajoutent pas de chemin de code et ne nécessitent pas de migration.

## État final par domaine

| Domaine | État |
|---|---|
| Architecture et description produit | Conforme à l’observation du dépôt |
| Licence commerciale et modèle perpétuel | Partiellement conforme, validation contractuelle requise |
| Mentions légales | Non vérifié, informations manquantes |
| Protection des données | Partiellement conforme techniquement, obligations juridiques non vérifiées |
| Mineurs et données médicales | Non vérifié juridiquement |
| Transactions électroniques | Partiellement documenté, clauses à valider |
| Propriété intellectuelle | Partiellement documenté, chaîne de droits à établir |
| Licences tierces | Inventaire initial, contrôle par release requis |
| Conformité juridique globale | Non vérifiée |

## Points à faire valider avant commercialisation

Un juriste malgache doit confirmer le texte applicable et ses modifications, la qualification des rôles, les bases et formalités des traitements, la gestion des mineurs et des données médicales, les durées de conservation, les clauses de licence, la fourniture du code source, les garanties, la responsabilité, la fiscalité, le droit de la consommation et le règlement des litiges.

La documentation ne doit pas être signée ni présentée comme une certification avant cette validation.

## References

[1]: https://www.artec.mg/wp-content/uploads/2024/10/loi_2014-038.pdf "Loi n° 2014-038 sur la protection des données à caractère personnel"
[2]: https://www.wipo.int/wipolex/fr/legislation/details/5320 "Loi n° 94-036 portant sur la propriété littéraire et artistique — WIPO Lex"
[3]: https://pic.commerce.mg/sites/default/files/inline-files/Loi-n%C2%B02014-024_transactions%20electroniques.pdf "Loi n° 2014-024 sur les transactions électroniques"
[4]: https://cnlegis.gov.mg/page_find_direct_mots/1437 "CNLEGIS — état de la loi n° 2014-024"
