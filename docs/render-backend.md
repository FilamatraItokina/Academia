# Démonstrateur Academia sur Render

Cette configuration est prévue uniquement pour un démonstrateur temporaire sans vraies données d’élèves. Elle ne constitue pas un déploiement de production. Les ressources gratuites Render s’endorment après 15 minutes d’inactivité (réveil à froid), et la base Postgres gratuite expire après 30 jours, sans sauvegardes automatiques. Ne saisissez aucune donnée réelle d’élève, de parent ou d’établissement.

## Architecture

Le frontend reste publié sur GitHub Pages (`https://filamatraitokina.github.io/Academia/`). Le backend Express et Postgres sont hébergés séparément sur Render. Le frontend lit `VITE_API_BASE_URL` au moment de la compilation; l’API utilise `CORS_ALLOWED_ORIGINS` avec une liste exacte d’origines. Les réponses d’API sont `private, no-store`; le service worker ne met plus en cache les données API.

## Configuration du backend Render

Créer une base PostgreSQL et un service Web Node dans l’espace Render choisi, tous deux sur l’offre **Free**. Le dépôt épingle Node `24.22.1` dans `.node-version`, compatible avec les dépendances Firebase. Pour le service, utiliser la racine du dépôt, le runtime Node, le build `npm ci --include=dev && npm run build`, le démarrage `npm start` et le health check `/healthz`. Ne pas créer d’offre payante ni de service de production.

Configurer dans l’environnement du Web Service:

| Variable | Valeur |
| --- | --- |
| `NODE_ENV` | `production` |
| `CORS_ALLOWED_ORIGINS` | `https://filamatraitokina.github.io` |
| `OPEN_TEST_ACCESS` | `false` |
| `BOOTSTRAP_ADMIN_EMAIL` | adresse Gmail exacte, en minuscules, destinée à l’admin initial |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | JSON complet du compte de service Firebase Admin; saisir comme secret Render, jamais dans Git ou un message |
| `SQL_HOST` | hostname interne de la base Render |
| `SQL_PORT` | port de la base Render, habituellement `5432` |
| `SQL_USER` | utilisateur fourni par Render |
| `SQL_PASSWORD` | mot de passe fourni par Render, marqué secret |
| `SQL_DB_NAME` | nom de la base fourni par Render |
| `SQL_SSL` | `true` |
| `SQL_SSL_REJECT_UNAUTHORIZED` | `false` pour l’URL interne Render, car son certificat TLS est auto-signé; TLS reste activé et le trafic reste chiffré sur le réseau privé |

Les migrations Drizzle versionnées s’appliquent automatiquement au démarrage du service. Ne lancez pas le script `seed` en production : aucun jeu de données de démonstration n’est nécessaire pour le démarrage. Render recommande l’URL interne pour les services dans la même région; son TLS interne utilise un certificat auto-signé. Le réglage ci-dessus maintient le chiffrement mais ne valide pas la chaîne de ce certificat. L’URL externe permet la validation des certificats Render, mais passe par Internet public.

Dans Firebase Authentication, autoriser l’origine `https://filamatraitokina.github.io` et vérifier que le fournisseur d’authentification utilisé par l’application est activé. Le compte d’administration doit être vérifié dans Firebase. Le service account JSON ne doit jamais apparaître dans le frontend, les logs, une issue ou GitHub.

## Configuration du frontend

Le workflow GitHub Pages utilise `VITE_API_BASE_URL` si une variable Actions de dépôt est définie. Sinon, il utilise par défaut l’URL actuelle `https://academia-demo-api.onrender.com`. Cette URL est publique, pas un secret. Si le hostname Render change, définir la variable dans Settings → Secrets and variables → Actions → Variables, ou mettre à jour la valeur de secours du workflow, puis relancer le workflow Pages.

L’API n’autorise que l’origine GitHub Pages configurée; ne pas utiliser `*` et ne pas activer les credentials CORS. Les requêtes transmettent des jetons Firebase Bearer et le backend les valide côté serveur.

## Vérifications de mise en ligne

1. `https://<service>.onrender.com/healthz` doit retourner `200` et `{"status":"ok","database":"ok"}` après le premier démarrage et l’application des migrations.
2. Depuis l’application GitHub Pages, vérifier dans l’onglet Network que les requêtes vont vers le hostname Render, que le preflight OPTIONS autorisé répond `204`, et que les données reviennent après connexion avec un compte Firebase vérifié.
3. Une origine web non autorisée ne doit recevoir aucun en-tête `Access-Control-Allow-Origin`.
4. Sans `FIREBASE_SERVICE_ACCOUNT_JSON`, le service de production doit échouer au démarrage plutôt que servir une API d’authentification non configurée.

## Dépannage et durée limitée

Une réponse lente au premier accès est normale après la mise en veille du service gratuit. Une base gratuite Render n’est pas un stockage pérenne : elle expire au bout de 30 jours, n’offre pas de sauvegarde automatique et son contenu doit être considéré comme jetable. L’offre gratuite ne convient pas à des données réelles ni à un usage de production.
