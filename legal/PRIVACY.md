# Politique de confidentialité d’Academia

**Version :** 1.0

Cette politique décrit le fonctionnement observé dans le logiciel. Elle doit être adaptée par l’établissement et validée par un juriste malgache avant diffusion.

## 1. Qui détermine les traitements

L’établissement qui installe Academia détermine les finalités de gestion scolaire, les catégories de personnes enregistrées, les habilitations et les durées de conservation. Il agit en principe comme responsable des traitements liés à son activité scolaire, sous réserve de la qualification juridique applicable.

L’éditeur fournit le logiciel et peut intervenir pour le support. Son rôle exact, son accès éventuel aux données et ses obligations contractuelles doivent être précisés dans le contrat : **À CONFIRMER PAR UN JURISTE**. Academia n’envoie pas obligatoirement les données vers un cloud externe.

## 2. Données effectivement gérées

| Catégorie | Exemples | Finalité | Accès prévu |
| --- | --- | --- | --- |
| Élèves | matricule, identité, naissance, nationalité, adresse, téléphone, e-mail, photo | inscription, suivi et communication | personnels habilités |
| Données potentiellement sensibles | notes médicales, absences et motifs | suivi scolaire et protection de l’élève | profils disposant des permissions médicales ou métier nécessaires |
| Responsables | identité, téléphones, e-mail, adresse, profession, lien avec l’élève | relation avec la famille et autorisations | personnels habilités |
| Personnel et enseignants | identité, coordonnées, spécialité, qualification, contrat, compte | gestion des utilisateurs et de l’enseignement | administrateurs et profils autorisés |
| Scolarité | classes, inscriptions, matières, évaluations, notes, bulletins, emplois du temps et événements | administration pédagogique | selon les rôles |
| Sécurité et audit | e-mail de l’acteur, action, entité, détails, adresse IP, dates, sessions révoquées | sécurité, traçabilité et diagnostic | administrateurs autorisés |
| Sauvegardes | copie SQLite et exports chiffrés | continuité et restauration | administrateurs et personnes détenant les fichiers |

Les QR de vérification des bulletins sont signés par HMAC et le code QR brut est conçu pour ne pas contenir directement de données personnelles. Le bulletin associé peut cependant contenir des données scolaires.

## 3. Collecte, base et destinataires

Les données sont saisies par l’établissement ou importées par ses utilisateurs. La base active est un fichier SQLite local sur le serveur de l’établissement. Les destinataires sont les personnels habilités, les responsables légalement autorisés et les personnes auxquelles l’établissement remet un document scolaire.

Les exports CSV, PDF, DOCX, les sauvegardes et les copies de sécurité peuvent contenir des données personnelles. L’établissement doit les protéger et ne pas les placer sur un partage ou un service non autorisé.

Aucun transfert international ou service externe obligatoire n’est décrit par le code vérifié. Tout support à distance, copie de sauvegarde externe ou hébergement par l’éditeur doit faire l’objet d’une information et d’un encadrement distincts.

## 4. Conservation et suppression

La durée doit être fixée par l’établissement pour chaque catégorie selon les obligations scolaires, comptables, probatoires et de sécurité : `[TABLEAU DE DURÉES À COMPLÉTER PAR L’ÉTABLISSEMENT]`.

Le logiciel permet l’archivage de certains dossiers, la suppression de plusieurs entités, les exports et la restauration. Une suppression technique peut être impossible ou inappropriée lorsque les données doivent être conservées pour une obligation légale, une preuve ou un historique scolaire. La règle applicable doit être confirmée par le responsable du traitement et un juriste.

Les journaux d’audit et les sauvegardes peuvent conserver une copie indirecte d’informations après la suppression du dossier actif. L’établissement doit définir leur durée et leur accès.

## 5. Droits des personnes

La loi malgache n° 2014-038 prévoit notamment l’information, l’accès, la rectification et l’opposition dans les conditions prévues par ses articles. Les demandes doivent être adressées à l’Institution Sainte Famille, représentée par son directeur indiqué, Fr.TOLOJANAHARY Zo Michel :

- **Contact données personnelles :** `sec_lasainte@lasalle.orgz`
- **Support technique fourni :** `mirindrafilamatra@gmail.com`

- **Délai et justificatifs :** `[À COMPLÉTER ET À CONFIRMER PAR UN JURISTE]`

Pour un mineur, l’établissement doit déterminer la personne habilitée à exercer les droits, traiter les demandes selon l’autorité parentale ou la représentation légale et documenter les cas particuliers. L’éditeur ne répond pas directement à une demande concernant les données d’un établissement sauf mandat ou contrat.

## 6. Sécurité observée

Academia applique des rôles et permissions côté serveur, une politique de mots de passe, des sessions révocables, des journaux d’audit avec masquage de secrets, des limites d’export, des signatures HMAC des bulletins, des sauvegardes chiffrées AES-256-GCM et des restaurations contrôlées.

La base SQLite active n’est pas chiffrée nativement au repos. Le déploiement recommande le chiffrement intégral du volume, des permissions strictes et un réseau local isolé. Le serveur ne doit pas être exposé directement à Internet.

Ces mesures réduisent les risques mais ne constituent pas une certification ni la preuve que toutes les obligations de la loi 2014-038 sont remplies.

## 7. Incidents

L’établissement doit limiter l’accès, préserver les éléments utiles, changer les secrets compromis, vérifier les sauvegardes et documenter l’incident. Il doit déterminer les notifications ou formalités éventuellement requises avec son conseil : **À CONFIRMER PAR UN JURISTE**.

Le support de l’éditeur doit recevoir uniquement les informations nécessaires au diagnostic. Les données de production ne doivent pas être transmises sans base, instruction et protection appropriées.

## 8. Formalités et validation

La loi 2014-038 prévoit des règles relatives aux formalités, à la Commission Malagasy de l’Informatique et des Libertés, aux données sensibles, à la sécurité et aux sanctions. L’établissement doit confirmer les déclarations, autorisations, désignations et obligations applicables à ses traitements.

**La présente politique n’est pas une validation juridique.** Elle doit être personnalisée, publiée par l’établissement et vérifiée par un professionnel du droit compétent à Madagascar.
