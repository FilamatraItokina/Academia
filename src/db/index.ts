import { createClient, type Client, type InValue } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as schema from './schema.ts';

type AppDatabase = LibSQLDatabase<typeof schema>;

declare global {
  var _sqliteClient: Client | undefined;
  var _sqliteInitPromise: Promise<void> | undefined;
  var _drizzleDb: AppDatabase | undefined;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

function resolveMigrationsFolder(): string {
  const candidates = [
    ...(process.env.ACADEMIA_MIGRATIONS_DIR?.trim()
      ? [path.resolve(process.env.ACADEMIA_MIGRATIONS_DIR.trim())]
      : []),
    path.resolve(projectRoot, 'drizzle'),
    path.resolve(process.cwd(), 'drizzle'),
  ];
  const migrationsFolder = candidates.find((dir) =>
    fs.existsSync(path.join(dir, 'meta', '_journal.json'))
  );
  if (!migrationsFolder) {
    throw new Error(`Dossier de migrations SQLite introuvable (${candidates.join(', ')}).`);
  }
  return migrationsFolder;
}

/** Chemin configuré par l'administrateur, avant détection d'une ancienne base école. */
export function resolveConfiguredSqliteDatabasePath(): string {
  const raw =
    process.env.SQLITE_DB_PATH?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    path.join(projectRoot, 'data', 'academia.db');

  if (raw === ':memory:' || raw === 'file::memory:') return ':memory:';
  if (raw.startsWith('file://')) return fileURLToPath(raw);
  if (raw.startsWith('file:')) {
    const stripped = raw.slice('file:'.length);
    return path.isAbsolute(stripped) ? stripped : path.resolve(projectRoot, stripped);
  }
  return path.isAbsolute(raw) ? raw : path.resolve(projectRoot, raw);
}

/**
 * Détecte l'ancienne base par établissement afin de ne pas rendre invisibles
 * les données créées par les versions multi-écoles. Si plusieurs bases existent,
 * l'administrateur doit choisir explicitement avec ACADEMIA_LEGACY_SCHOOL_ID.
 */
export function resolveSqliteDatabasePath(): string {
  const configuredPath = resolveConfiguredSqliteDatabasePath();
  if (configuredPath === ':memory:') return configuredPath;

  const legacyDirectory = path.join(path.dirname(configuredPath), 'schools');
  if (!fs.existsSync(legacyDirectory)) return configuredPath;

  const legacyIds = fs.readdirSync(legacyDirectory)
    .map((name) => /^school-(\d+)\.db$/.exec(name)?.[1])
    .filter((value): value is string => Boolean(value))
    .map(Number)
    .sort((a, b) => a - b);

  if (legacyIds.length === 0) return configuredPath;

  const configuredId = process.env.ACADEMIA_LEGACY_SCHOOL_ID?.trim();
  if (configuredId) {
    const id = Number(configuredId);
    if (!Number.isInteger(id) || !legacyIds.includes(id)) {
      throw new Error(`ACADEMIA_LEGACY_SCHOOL_ID invalide. Bases disponibles : ${legacyIds.join(', ')}.`);
    }
    return path.join(legacyDirectory, `school-${id}.db`);
  }

  if (legacyIds.length > 1) {
    throw new Error(
      `Plusieurs anciennes bases d'établissement ont été détectées (${legacyIds.join(', ')}). ` +
      'Définissez ACADEMIA_LEGACY_SCHOOL_ID après avoir choisi l’établissement à conserver.'
    );
  }

  return path.join(legacyDirectory, `school-${legacyIds[0]}.db`);
}

/** Compatibilité temporaire : il n'existe plus de chemin par établissement. */
export function resolveActiveDatabasePath(): string {
  return resolveSqliteDatabasePath();
}

export function getActiveDatabaseScopeKey(): string {
  return 'default';
}

export function resolveSqliteConnectionUrl(targetPath?: string): string {
  const dbPath = targetPath ?? resolveSqliteDatabasePath();
  if (dbPath === ':memory:') return ':memory:';
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  return pathToFileURL(dbPath).href;
}

export const createSqliteClient = (): Client => {
  if (!global._sqliteClient) {
    global._sqliteClient = createClient({ url: resolveSqliteConnectionUrl() });
  }
  return global._sqliteClient;
};

function createDrizzleDb(): AppDatabase {
  if (!global._drizzleDb) {
    global._drizzleDb = drizzle(createSqliteClient(), { schema });
  }
  return global._drizzleDb;
}

// Proxies dynamiques : les opérations de restauration peuvent remplacer proprement
// la connexion après fermeture du fichier SQLite.
export const registrySqliteClient: Client = new Proxy({} as Client, {
  get(_target, property) {
    const client = createSqliteClient();
    const value = Reflect.get(client, property, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
export const registryDb: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, property) {
    const database = createDrizzleDb();
    const value = Reflect.get(database, property, database);
    return typeof value === 'function' ? value.bind(database) : value;
  },
});
// Exports conservés pour éviter une rupture d'API interne pendant la migration du code métier.
export const sqliteClient: Client = registrySqliteClient;
export const db: AppDatabase = registryDb;

async function migrateLegacySchoolMetadata(): Promise<void> {
  const configuredPath = resolveConfiguredSqliteDatabasePath();
  const activePath = resolveSqliteDatabasePath();
  if (configuredPath === ':memory:' || configuredPath === activePath || !fs.existsSync(configuredPath)) {
    return;
  }

  const activeSchoolIdMatch = /school-(\d+)\.db$/.exec(activePath);
  const selectedSchoolId = Number(activeSchoolIdMatch?.[1] ?? 1);
  const legacyRegistry = createClient({ url: resolveSqliteConnectionUrl(configuredPath) });
  try {
    const tableCheck = await legacyRegistry.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schools' LIMIT 1"
    );
    if (tableCheck.rows.length === 0) return;

    const rows = await legacyRegistry.execute({
      sql: 'SELECT * FROM schools WHERE id = ? LIMIT 1',
      args: [selectedSchoolId],
    });
    if (rows.rows.length === 0) return;

    const existing = await registrySqliteClient.execute('SELECT id FROM schools LIMIT 1');
    if (existing.rows.length > 0) return;

    const school = rows.rows[0] as Record<string, unknown>;
    const toInValue = (value: unknown): InValue => {
      if (
        value === null ||
        value === undefined
      ) {
        return null;
      }
      if (
        typeof value === 'string' ||
        typeof value === 'number' ||
        typeof value === 'bigint' ||
        value instanceof ArrayBuffer ||
        value instanceof Uint8Array
      ) {
        return value;
      }
      if (typeof value === 'boolean') {
        return value ? 1 : 0;
      }
      return String(value);
    };
    await registrySqliteClient.execute({
      sql: `INSERT INTO schools (
        id, name, normalized_name, password_hash, app_name, app_icon_url,
        school_type, academic_system, grading_scale, currency, address, phone,
        email, is_active, created_at, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        toInValue(school.name),
        toInValue(school.normalized_name),
        toInValue(school.password_hash),
        toInValue(school.app_name),
        toInValue(school.app_icon_url),
        toInValue(school.school_type),
        toInValue(school.academic_system),
        toInValue(school.grading_scale),
        toInValue(school.currency),
        toInValue(school.address),
        toInValue(school.phone),
        toInValue(school.email),
        toInValue(school.is_active),
        toInValue(school.created_at),
        toInValue(school.updated_at),
      ],
    });
  } finally {
    legacyRegistry.close();
  }
}

export function enforceSqliteFilePermissions(targetPath?: string): void {
  const dbPath = targetPath ?? resolveSqliteDatabasePath();
  if (dbPath === ':memory:') return;
  try {
    const dataDir = path.dirname(dbPath);
    if (fs.existsSync(dataDir)) {
      fs.chmodSync(dataDir, 0o700);
    }
    for (const candidate of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
      if (fs.existsSync(candidate)) {
        fs.chmodSync(candidate, 0o600);
      }
    }
  } catch {
    // Best effort: Windows filesystems or read-only mounts ignore POSIX chmod.
  }
}

async function runMigrations(): Promise<void> {
  await registrySqliteClient.execute('PRAGMA foreign_keys = ON');
  await registrySqliteClient.execute('PRAGMA journal_mode = WAL');
  await registrySqliteClient.execute('PRAGMA busy_timeout = 5000');
  await registrySqliteClient.execute('PRAGMA secure_delete = ON');
  await migrate(registryDb, { migrationsFolder: resolveMigrationsFolder() });
  await migrateLegacySchoolMetadata();
  await registrySqliteClient.execute('PRAGMA foreign_keys = ON');
  const violations = await registrySqliteClient.execute('PRAGMA foreign_key_check');
  if (violations.rows.length > 0) {
    throw new Error(`La base SQLite contient ${violations.rows.length} violation(s) de clé étrangère.`);
  }
  enforceSqliteFilePermissions();
}

export async function initializeSqliteDatabase(): Promise<void> {
  if (!global._sqliteInitPromise) {
    global._sqliteInitPromise = runMigrations().catch((error) => {
      global._sqliteInitPromise = undefined;
      throw error;
    });
  }
  return global._sqliteInitPromise;
}

export async function checkDatabaseHealth(): Promise<void> {
  await registrySqliteClient.execute('SELECT 1');
}

export async function closeDatabase(): Promise<void> {
  if (global._sqliteClient) {
    global._sqliteClient.close();
    global._sqliteClient = undefined;
  }
  global._sqliteInitPromise = undefined;
  global._drizzleDb = undefined;
}

/** Ferme l'unique connexion avant remplacement atomique du fichier SQLite. */
export async function resetActiveDatabaseConnection(): Promise<string> {
  const dbPath = resolveSqliteDatabasePath();
  if (global._sqliteClient) {
    global._sqliteClient.close();
    global._sqliteClient = undefined;
  }
  global._sqliteInitPromise = undefined;
  global._drizzleDb = undefined;
  return dbPath;
}
