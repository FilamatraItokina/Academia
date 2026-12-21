import { createClient, type Client } from '@libsql/client';
import { AsyncLocalStorage } from 'node:async_hooks';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as schema from './schema.ts';

type AppDatabase = LibSQLDatabase<typeof schema>;

interface SchoolDatabaseContext {
  schoolId: number;
  dbPath: string;
  client: Client;
  db: AppDatabase;
  initPromise?: Promise<void>;
}

declare global {
  var _sqliteClient: Client | undefined;
  var _sqliteInitPromise: Promise<void> | undefined;
  var _schoolDbMap: Map<number, SchoolDatabaseContext> | undefined;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');
const schoolStorage = new AsyncLocalStorage<SchoolDatabaseContext>();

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
    throw new Error(
      `Dossier de migrations SQLite introuvable (${candidates.join(', ')}).`
    );
  }
  return migrationsFolder;
}

export function resolveSqliteDatabasePath(): string {
  const raw =
    process.env.SQLITE_DB_PATH?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    path.join(projectRoot, 'data', 'academia.db');

  if (raw === ':memory:' || raw === 'file::memory:') {
    return ':memory:';
  }

  if (raw.startsWith('file://')) {
    return fileURLToPath(raw);
  }
  if (raw.startsWith('file:')) {
    const stripped = raw.slice('file:'.length);
    return path.isAbsolute(stripped) ? stripped : path.resolve(projectRoot, stripped);
  }

  return path.isAbsolute(raw) ? raw : path.resolve(projectRoot, raw);
}

export function resolveActiveDatabasePath(): string {
  const active = schoolStorage.getStore();
  if (active) {
    return active.dbPath;
  }
  return resolveSqliteDatabasePath();
}

export function getActiveDatabaseScopeKey(): string {
  const active = schoolStorage.getStore();
  return active ? `school:${active.schoolId}` : 'default';
}

export function getActiveSchoolId(): number | null {
  return schoolStorage.getStore()?.schoolId ?? null;
}

export function resolveSchoolDatabasePath(schoolId: number): string {
  const basePath = resolveSqliteDatabasePath();
  if (basePath === ':memory:') {
    return ':memory:';
  }
  const safeId = Math.trunc(schoolId);
  if (!Number.isInteger(safeId) || safeId <= 0) {
    throw new Error('Identifiant d’école invalide.');
  }
  return path.join(path.dirname(basePath), 'schools', `school-${safeId}.db`);
}

export function resolveSqliteConnectionUrl(targetPath?: string): string {
  const dbPath = targetPath ?? resolveSqliteDatabasePath();
  if (dbPath === ':memory:') {
    return ':memory:';
  }
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  return pathToFileURL(dbPath).href;
}

export const createSqliteClient = (): Client => {
  if (!global._sqliteClient) {
    const url = resolveSqliteConnectionUrl();
    global._sqliteClient = createClient({ url });
  }
  return global._sqliteClient;
};

export const registrySqliteClient: Client = createSqliteClient();
export const registryDb: AppDatabase = drizzle(registrySqliteClient, { schema });

function getSchoolDbMap(): Map<number, SchoolDatabaseContext> {
  if (!global._schoolDbMap) {
    global._schoolDbMap = new Map();
  }
  return global._schoolDbMap;
}

async function runMigrationsOnClient(client: Client, targetDb: AppDatabase): Promise<void> {
  await client.execute('PRAGMA foreign_keys = ON');
  await client.execute('PRAGMA journal_mode = WAL');
  await client.execute('PRAGMA busy_timeout = 5000');

  const migrationsFolder = resolveMigrationsFolder();
  await migrate(targetDb, { migrationsFolder });
  await client.execute('PRAGMA foreign_keys = ON');
}

export async function getOrInitSchoolDatabase(schoolId: number): Promise<SchoolDatabaseContext> {
  const safeId = Math.trunc(schoolId);
  if (!Number.isInteger(safeId) || safeId <= 0) {
    throw new Error('Identifiant d’école invalide.');
  }
  const map = getSchoolDbMap();
  let ctx = map.get(safeId);
  if (!ctx) {
    const dbPath = resolveSchoolDatabasePath(safeId);
    const url = resolveSqliteConnectionUrl(dbPath);
    const client = createClient({ url });
    const schoolDb = drizzle(client, { schema });
    ctx = {
      schoolId: safeId,
      dbPath,
      client,
      db: schoolDb,
    };
    map.set(safeId, ctx);
  }
  if (!ctx.initPromise) {
    const currentCtx = ctx;
    currentCtx.initPromise = runMigrationsOnClient(currentCtx.client, currentCtx.db).catch((err) => {
      currentCtx.initPromise = undefined;
      throw err;
    });
  }
  await ctx.initPromise;
  return ctx;
}

export async function runWithSchoolDatabase<T>(
  schoolId: number,
  fn: () => Promise<T> | T
): Promise<T> {
  const ctx = await getOrInitSchoolDatabase(schoolId);
  return schoolStorage.run(ctx, fn);
}

// Dynamic proxies route every Drizzle & libSQL call to the active school's database
// when executing inside runWithSchoolDatabase(), and to the registry/default DB otherwise.
export const sqliteClient: Client = new Proxy({} as Client, {
  get(_target, prop, receiver) {
    const active = schoolStorage.getStore()?.client ?? registrySqliteClient;
    const value = Reflect.get(active, prop, receiver);
    return typeof value === 'function' ? value.bind(active) : value;
  },
});

export const db: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, prop, receiver) {
    const active = schoolStorage.getStore()?.db ?? registryDb;
    const value = Reflect.get(active, prop, receiver);
    return typeof value === 'function' ? value.bind(active) : value;
  },
});

export async function initializeSqliteDatabase(): Promise<void> {
  if (!global._sqliteInitPromise) {
    global._sqliteInitPromise = runMigrationsOnClient(registrySqliteClient, registryDb).catch(
      (err) => {
        global._sqliteInitPromise = undefined;
        throw err;
      }
    );
  }
  return global._sqliteInitPromise;
}

export async function checkDatabaseHealth(): Promise<void> {
  await registrySqliteClient.execute('SELECT 1');
}

export async function closeDatabase(): Promise<void> {
  const map = global._schoolDbMap;
  if (map) {
    for (const ctx of map.values()) {
      try {
        ctx.client.close();
      } catch {
        // Ignore close errors during shutdown
      }
    }
    map.clear();
  }
  if (global._sqliteClient) {
    global._sqliteClient.close();
    global._sqliteClient = undefined;
    global._sqliteInitPromise = undefined;
  }
}

/**
 * Closes the currently active database connection (per-school or default)
 * and removes it from the pool so the next request re-opens the replaced file.
 */
export async function resetActiveDatabaseConnection(): Promise<string> {
  const active = schoolStorage.getStore();
  if (active) {
    try {
      active.client.close();
    } catch {
      // Ignore close error
    }
    global._schoolDbMap?.delete(active.schoolId);
    return active.dbPath;
  }

  const dbPath = resolveSqliteDatabasePath();
  if (global._sqliteClient) {
    try {
      global._sqliteClient.close();
    } catch {
      // Ignore close error
    }
    global._sqliteClient = undefined;
    global._sqliteInitPromise = undefined;
  }
  return dbPath;
}

/**
 * Re-initializes the target database connection after an atomic file replacement.
 */
export async function reopenDatabaseAfterReplace(schoolId: number | null): Promise<void> {
  if (schoolId && schoolId > 0) {
    await getOrInitSchoolDatabase(schoolId);
  } else {
    await initializeSqliteDatabase();
  }
}

