import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as schema from './schema.ts';

type AppDatabase = LibSQLDatabase<typeof schema>;

interface SingleDatabaseContext {
  schoolId: number;
  dbPath: string;
  client: Client;
  db: AppDatabase;
  initPromise?: Promise<void>;
}

declare global {
  var _sqliteClient: Client | undefined;
  var _sqliteInitPromise: Promise<void> | undefined;
  var _drizzleDb: AppDatabase | undefined;
  var _singleDatabaseContext: SingleDatabaseContext | undefined;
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

/** Résout l'unique fichier SQLite de cette installation Academia. */
export function resolveSqliteDatabasePath(): string {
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

/** Compatibilité temporaire : il n'existe plus de chemin par établissement. */
export function resolveActiveDatabasePath(): string {
  return resolveSqliteDatabasePath();
}

export function getActiveDatabaseScopeKey(): string {
  return 'default';
}

/** L'installation étant mono-école, l'identifiant n'est plus un contexte de base. */
export function getActiveSchoolId(): number | null {
  return null;
}

/** Compatibilité des anciens appels : tous les identifiants pointent vers la base unique. */
export function resolveSchoolDatabasePath(schoolId: number): string {
  if (!Number.isInteger(Math.trunc(schoolId)) || Math.trunc(schoolId) <= 0) {
    throw new Error('Identifiant d’école invalide.');
  }
  return resolveSqliteDatabasePath();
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

async function runMigrations(): Promise<void> {
  await registrySqliteClient.execute('PRAGMA foreign_keys = ON');
  await registrySqliteClient.execute('PRAGMA journal_mode = WAL');
  await registrySqliteClient.execute('PRAGMA busy_timeout = 5000');
  await migrate(registryDb, { migrationsFolder: resolveMigrationsFolder() });
  await registrySqliteClient.execute('PRAGMA foreign_keys = ON');
  const violations = await registrySqliteClient.execute('PRAGMA foreign_key_check');
  if (violations.rows.length > 0) {
    throw new Error(`La base SQLite contient ${violations.rows.length} violation(s) de clé étrangère.`);
  }
}

export async function getOrInitSchoolDatabase(schoolId: number): Promise<SingleDatabaseContext> {
  if (!Number.isInteger(Math.trunc(schoolId)) || Math.trunc(schoolId) <= 0) {
    throw new Error('Identifiant d’école invalide.');
  }
  if (!global._singleDatabaseContext) {
    global._singleDatabaseContext = {
      schoolId: 1,
      dbPath: resolveSqliteDatabasePath(),
      client: createSqliteClient(),
      db: createDrizzleDb(),
    };
  }
  if (!global._singleDatabaseContext.initPromise) {
    global._singleDatabaseContext.initPromise = initializeSqliteDatabase();
  }
  await global._singleDatabaseContext.initPromise;
  return global._singleDatabaseContext;
}

/** Les anciens appels sont conservés, mais n'ouvrent plus de base séparée. */
export async function runWithSchoolDatabase<T>(
  _schoolId: number,
  fn: () => Promise<T> | T
): Promise<T> {
  await initializeSqliteDatabase();
  return await fn();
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
  global._singleDatabaseContext = undefined;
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
  global._singleDatabaseContext = undefined;
  return dbPath;
}

export async function reopenDatabaseAfterReplace(_schoolId: number | null): Promise<void> {
  await initializeSqliteDatabase();
}
