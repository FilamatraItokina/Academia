import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { pathToFileURL } from 'node:url';

const REQUIRED_TABLES = [
  'schools',
  'school_settings',
  'users',
  'local_credentials',
  'roles',
  'permissions',
  'user_roles',
  'academic_years',
  'students',
  'report_cards',
  'revoked_report_card_codes',
  'revoked_session_jtis',
  'login_attempts',
  'idempotency_keys',
  'rate_limit_buckets',
  'audit_logs',
  'technical_categories',
  'timetable_breaks',
  'exam_sessions',
  'exam_papers',
  'exam_candidates',
  'exam_invigilators',
  'exam_results',
  'exam_deliberations',
  'result_archives',
  'result_archive_entries',
  'tasks',
  'internal_notifications',
  'user_access_scopes',
  'deliberations',
  'deliberation_decisions',
];

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-mig-verify-'));
  const dbPath = path.join(tmpDir, 'verify.db');
  const client = createClient({ url: pathToFileURL(dbPath).href });
  try {
    await client.execute('PRAGMA foreign_keys = ON');
    await client.execute('PRAGMA journal_mode = WAL');
    const db = drizzle(client);
    const migrationsFolder = path.resolve(process.cwd(), 'drizzle');
    await migrate(db, { migrationsFolder });

    const integrity = await client.execute('PRAGMA integrity_check');
    if (String(integrity.rows[0]?.[0] ?? '').toLowerCase() !== 'ok') {
      throw new Error('PRAGMA integrity_check failed after running migrations.');
    }

    const fkCheck = await client.execute('PRAGMA foreign_key_check');
    if (fkCheck.rows.length > 0) {
      throw new Error(`PRAGMA foreign_key_check found ${fkCheck.rows.length} violation(s).`);
    }

    const tablesRes = await client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table'"
    );
    const tableNames = new Set(tablesRes.rows.map((r) => String(r[0] ?? '')));
    const missing = REQUIRED_TABLES.filter((name) => !tableNames.has(name));
    if (missing.length > 0) {
      throw new Error(`Missing required tables after migration: ${missing.join(', ')}`);
    }

    // Confirm re-running migrate is strictly idempotent.
    await migrate(db, { migrationsFolder });
    console.log(`Migrations SQLite vérifiées avec succès (${tableNames.size} tables, intégrité OK, FK OK).`);
  } finally {
    client.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('Échec de la vérification des migrations SQLite :', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
