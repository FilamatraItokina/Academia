import { createClient, type Client } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as schema from './schema.ts';

declare global {
  var _sqliteClient: Client | undefined;
  var _sqliteInitPromise: Promise<void> | undefined;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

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

export function resolveSqliteConnectionUrl(): string {
  const dbPath = resolveSqliteDatabasePath();
  if (dbPath === ':memory:') {
    return ':memory:';
  }
  const hasExplicitPath = Boolean(
    process.env.SQLITE_DB_PATH?.trim() || process.env.DATABASE_URL?.trim()
  );
  try {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.accessSync(path.dirname(dbPath), fs.constants.W_OK);
    return pathToFileURL(dbPath).href;
  } catch (err) {
    if (hasExplicitPath) {
      throw err;
    }
    const fallbackPath = path.join(os.tmpdir(), 'academia-data', 'academia.db');
    fs.mkdirSync(path.dirname(fallbackPath), { recursive: true });
    return pathToFileURL(fallbackPath).href;
  }
}

export const createSqliteClient = (): Client => {
  if (!global._sqliteClient) {
    const url = resolveSqliteConnectionUrl();
    global._sqliteClient = createClient({ url });
  }
  return global._sqliteClient;
};

export const sqliteClient = createSqliteClient();

export const db = drizzle(sqliteClient, { schema });

export async function initializeSqliteDatabase(): Promise<void> {
  if (!global._sqliteInitPromise) {
    global._sqliteInitPromise = (async () => {
      await sqliteClient.execute('PRAGMA foreign_keys = ON');
      await sqliteClient.execute('PRAGMA journal_mode = WAL');
      await sqliteClient.execute('PRAGMA busy_timeout = 5000');

      const candidates = [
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

      await migrate(db, { migrationsFolder });
      await sqliteClient.execute('PRAGMA foreign_keys = ON');
    })().catch((err) => {
      global._sqliteInitPromise = undefined;
      throw err;
    });
  }
  return global._sqliteInitPromise;
}

export async function checkDatabaseHealth(): Promise<void> {
  await sqliteClient.execute('SELECT 1');
}

export async function closeDatabase(): Promise<void> {
  if (global._sqliteClient) {
    global._sqliteClient.close();
    global._sqliteClient = undefined;
    global._sqliteInitPromise = undefined;
  }
}
