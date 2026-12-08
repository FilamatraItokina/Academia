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

export function validateProductionEnv(env, expectedProjectId) {
  const errors = [];
  const warnings = [];

  if (env.NODE_ENV && env.NODE_ENV !== 'production') {
    errors.push('NODE_ENV doit valoir "production" (ou être fixé à production par Docker).');
  }
  if (env.OPEN_TEST_ACCESS === 'true') {
    errors.push('OPEN_TEST_ACCESS=true est interdit en production.');
  }
  if (env.LOCAL_SINGLE_PC_MODE === 'true') {
    errors.push('LOCAL_SINGLE_PC_MODE=true doit être désactivé en production.');
  }

  const bootstrapEmail = (env.BOOTSTRAP_ADMIN_EMAIL ?? '').trim();
  if (!bootstrapEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bootstrapEmail)) {
    errors.push('BOOTSTRAP_ADMIN_EMAIL doit contenir une adresse email valide.');
  } else if (bootstrapEmail.endsWith('votre-etablissement.fr')) {
    errors.push('BOOTSTRAP_ADMIN_EMAIL contient encore une valeur d’exemple.');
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
        errors.push(`CORS_ALLOWED_ORIGINS doit utiliser HTTPS en production (${origin}).`);
      } else if (origin.includes('votre-etablissement.fr')) {
        errors.push(`CORS_ALLOWED_ORIGINS contient encore le domaine d’exemple (${origin}).`);
      }
    }
  }

  for (const key of ['SQL_HOST', 'SQL_USER', 'SQL_DB_NAME']) {
    if (!env[key] || !env[key].trim()) {
      errors.push(`${key} est requis.`);
    }
  }

  const sqlPassword = env.SQL_PASSWORD ?? '';
  if (!sqlPassword || sqlPassword.length < 24 || sqlPassword.includes('REMPLACER')) {
    errors.push('SQL_PASSWORD doit contenir un secret aléatoire d’au moins 24 caractères.');
  }

  const serviceAccountRaw = (env.FIREBASE_SERVICE_ACCOUNT_JSON ?? '').trim();
  if (!serviceAccountRaw) {
    errors.push('FIREBASE_SERVICE_ACCOUNT_JSON est requis en production.');
  } else {
    try {
      const sa = JSON.parse(serviceAccountRaw);
      const saProjectId = sa.project_id ?? sa.projectId;
      if (!sa.private_key || !sa.client_email) {
        errors.push('FIREBASE_SERVICE_ACCOUNT_JSON semble incomplet (private_key ou client_email manquant).');
      }
      if (expectedProjectId && saProjectId !== expectedProjectId) {
        errors.push(
          `FIREBASE_SERVICE_ACCOUNT_JSON correspond au projet "${saProjectId}" au lieu de "${expectedProjectId}".`
        );
      }
    } catch {
      errors.push('FIREBASE_SERVICE_ACCOUNT_JSON n’est pas un JSON valide sur une seule ligne.');
    }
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

  const firebaseConfig = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'firebase-applet-config.json'), 'utf8')
  );

  const env = candidateEnvPath
    ? { ...parseEnvFile(candidateEnvPath) }
    : { ...process.env };

  const sourceLabel = candidateEnvPath
    ? path.relative(rootDir, candidateEnvPath)
    : 'process.env';

  console.log(`Vérification de pré-déploiement production (${sourceLabel})...`);
  const { errors, warnings } = validateProductionEnv(env, firebaseConfig.projectId);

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
