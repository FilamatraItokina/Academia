import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function parseEnvFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const parsed = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    parsed[key] = value;
  }
  return parsed;
}

export function validateProductionEnv(env) {
  const errors = [];
  const warnings = [];

  if (env.NODE_ENV && env.NODE_ENV !== 'production') {
    errors.push('NODE_ENV doit valoir "production" (ou être fixé à production par Docker).');
  }
  if (env.OPEN_TEST_ACCESS === 'true') {
    errors.push('OPEN_TEST_ACCESS=true est interdit en production.');
  }
  const corsOrigins = (env.CORS_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (corsOrigins.length === 0) {
    errors.push('CORS_ALLOWED_ORIGINS doit contenir au moins une origine HTTPS autorisée.');
  } else {
    for (const origin of corsOrigins) {
      if (origin === '*') {
        errors.push('CORS_ALLOWED_ORIGINS ne doit jamais contenir "*".');
      } else if (origin.endsWith('/')) {
        errors.push(`CORS_ALLOWED_ORIGINS ne doit pas contenir de slash final (${origin}).`);
      } else if (!origin.startsWith('https://')) {
        let isPrivateLanHttp = false;
        try {
          const parsed = new URL(origin);
          const host = parsed.hostname;
          isPrivateLanHttp =
            parsed.protocol === 'http:' &&
            (host === 'localhost' ||
              host === '127.0.0.1' ||
              /^10\./.test(host) ||
              /^192\.168\./.test(host) ||
              /^172\.(1[6-9]|2[0-9]|3[01])\./.test(host));
        } catch {
          isPrivateLanHttp = false;
        }
        if (isPrivateLanHttp && env.ACADEMIA_ALLOW_INSECURE_LAN_HTTP === 'true') {
          warnings.push(`Origine HTTP privée autorisée sur le LAN : ${origin}. Ne pas exposer ce serveur à Internet.`);
        } else {
          errors.push(`CORS_ALLOWED_ORIGINS doit utiliser HTTPS, ou une origine HTTP privée avec ACADEMIA_ALLOW_INSECURE_LAN_HTTP=true (${origin}).`);
        }
      } else if (origin.includes('votre-etablissement.fr')) {
        errors.push(`CORS_ALLOWED_ORIGINS contient encore le domaine d’exemple (${origin}).`);
      }
    }
  }

  const sqliteDbPath = (env.SQLITE_DB_PATH ?? '').trim();
  if (!sqliteDbPath) {
    errors.push('SQLITE_DB_PATH est requis en production (ex: /var/lib/academia/academia.db).');
  } else if (sqliteDbPath === ':memory:' || sqliteDbPath === 'file::memory:') {
    errors.push('SQLITE_DB_PATH ne peut pas utiliser une base en mémoire (:memory:) en production.');
  }

  const sessionSecret = (env.LOCAL_SESSION_SECRET ?? '').trim();
  if (sessionSecret && sessionSecret.length < 32) {
    errors.push('LOCAL_SESSION_SECRET doit contenir au moins 32 caractères.');
  }

  const signingSecret = (env.REPORT_CARD_SIGNING_SECRET ?? '').trim();
  if (signingSecret && signingSecret.length < 32) {
    errors.push('REPORT_CARD_SIGNING_SECRET doit contenir au moins 32 caractères.');
  }

  if (sessionSecret && signingSecret && sessionSecret === signingSecret) {
    errors.push('REPORT_CARD_SIGNING_SECRET doit être distinct de LOCAL_SESSION_SECRET.');
  }

  const tlsCert = (env.ACADEMIA_TLS_CERT_PATH ?? '').trim();
  const tlsKey = (env.ACADEMIA_TLS_KEY_PATH ?? '').trim();
  if ((tlsCert && !tlsKey) || (!tlsCert && tlsKey)) {
    errors.push('ACADEMIA_TLS_CERT_PATH et ACADEMIA_TLS_KEY_PATH doivent être définis ensemble.');
  } else if (tlsCert && tlsKey) {
    if (!fs.existsSync(tlsCert)) {
      errors.push(`Certificat TLS introuvable (${tlsCert}).`);
    }
    if (!fs.existsSync(tlsKey)) {
      errors.push(`Clé privée TLS introuvable (${tlsKey}).`);
    }
  }

  if ((env.TRUST_PROXY ?? '').trim().toLowerCase() === 'true') {
    warnings.push(
      'TRUST_PROXY=true fait confiance à tous les proxies : préférez un nombre de sauts (ex. 1) ou une adresse IP/sous-réseau précis.'
    );
  }

  if (env.APP_DOMAIN && env.APP_DOMAIN.includes('votre-etablissement.fr')) {
    errors.push('APP_DOMAIN contient encore le domaine d’exemple.');
  }

  if (!fs.existsSync(path.join(rootDir, 'dist', 'index.html'))) {
    warnings.push('Le dossier dist/ n’est pas encore compilé localement (normal si Docker build le génère).');
  }

  return { errors, warnings };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const targetArg = process.argv[2];
  const candidateEnvPath = targetArg
    ? path.resolve(process.cwd(), targetArg)
    : fs.existsSync(path.join(rootDir, '.env.prod'))
      ? path.join(rootDir, '.env.prod')
      : null;

  const env = candidateEnvPath
    ? { ...parseEnvFile(candidateEnvPath) }
    : { ...process.env };

  const sourceLabel = candidateEnvPath
    ? path.relative(rootDir, candidateEnvPath)
    : 'process.env';

  console.log(`Vérification de pré-déploiement production (${sourceLabel})...`);
  const { errors, warnings } = validateProductionEnv(env);

  for (const w of warnings) {
    console.warn(`- AVERTISSEMENT : ${w}`);
  }
  if (errors.length > 0) {
    console.error('\nÉchec de la vérification production :');
    for (const err of errors) {
      console.error(`- ERREUR : ${err}`);
    }
    process.exit(1);
  }

  console.log('Configuration production validée sans erreur.');
}
