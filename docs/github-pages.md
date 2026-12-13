# Hébergement GitHub Pages

Le workflow `Deploy Academia to GitHub Pages` vérifie le typage et les tests, construit le frontend Vite avec le préfixe `/Academia/`, puis le publie après chaque push sur `main`. Les Pull Requests vers `main` exécutent les contrôles et le build, sans publication. Une publication manuelle est également disponible dans l’onglet **Actions**.

Après activation de Pages avec la source **GitHub Actions**, l’adresse du site est généralement `https://filamatraitokina.github.io/Academia/`.

## Limite fonctionnelle importante

GitHub Pages ne sert que des fichiers statiques. Il n’exécute pas `server.ts` / Express et n’héberge pas la base PostgreSQL. Le frontend peut donc être publié et chargé, mais les fonctionnalités qui appellent `/api/v1` (authentification côté application, gestion des élèves, notes, présences, etc.) ne seront pas opérationnelles tant que le serveur et la base ne sont pas hébergés séparément et que l’API n’est pas configurée pour le frontend. Firebase reste un service externe.

Pour une instance Academia entièrement fonctionnelle, déployer le serveur et la base sur un hébergeur adapté (par exemple Render ou un service équivalent), puis configurer le frontend pour appeler cette API.
