import { createClient } from '@libsql/client';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  getActiveDatabaseScopeKey,
  getActiveSchoolId,
  reopenDatabaseAfterReplace,
  resetActiveDatabaseConnection,
  resolveActiveDatabasePath,
  sqliteClient,
} from '../../../db/index.ts';
import { ValidationError } from '../../shared/errors.ts';

export const SQLITE_MAGIC_HEADER = Buffer.from('SQLite format 3\0', 'ascii');
export const MAX_SNAPSHOT_BYTES = 64 * 1024 * 1024; // 64 MB safety cap
const MAX_BACKUPS_KEPT = 10;

export interface SyncGroupDefinition {
  key: string;
  label: string;
  description: string;
  tables: string[];
  updatedAtTable?: string;
}

export const SYNC_GROUPS: SyncGroupDefinition[] = [
  {
    key: 'settings',
    label: 'Paramètres établissement',
    description: 'Nom, coordonnées, système académique et signataire.',
    tables: ['school_settings'],
    updatedAtTable: 'school_settings',
  },
  {
    key: 'academic_years',
    label: 'Années scolaires & Périodes',
    description: 'Années, trimestres/semestres et statuts.',
    tables: ['academic_years', 'terms'],
    updatedAtTable: 'academic_years',
  },
  {
    key: 'structure',
    label: 'Niveaux, Séries, Salles & Classes',
    description: 'Organisation pédagogique et capacités.',
    tables: ['levels', 'series', 'classrooms', 'classes'],
    updatedAtTable: 'classes',
  },
  {
    key: 'people',
    label: 'Élèves, Enseignants & Parents',
    description: 'Fiches élèves, inscriptions, profs et responsables légaux.',
    tables: ['students', 'enrollments', 'teachers', 'guardians', 'student_guardians'],
    updatedAtTable: 'students',
  },
  {
    key: 'curriculum',
    label: 'Matières & Programmes',
    description: 'Catalogue disciplinaire et affectations par classe.',
    tables: ['subjects', 'class_subjects'],
    updatedAtTable: 'class_subjects',
  },
  {
    key: 'timetable',
    label: 'Emplois du temps',
    description: 'Créneaux horaires hebdomadaires.',
    tables: ['timetable_slots'],
    updatedAtTable: 'timetable_slots',
  },
  {
    key: 'attendance',
    label: 'Absences & Retards',
    description: 'Registre des présences et justifications.',
    tables: ['student_attendances'],
    updatedAtTable: 'student_attendances',
  },
  {
    key: 'grades',
    label: 'Évaluations & Notes',
    description: 'Sessions multi-matières, épreuves et notes saisies.',
    tables: ['assessment_groups', 'assessments', 'grades'],
    updatedAtTable: 'grades',
  },
  {
    key: 'report_cards',
    label: 'Bulletins scolaires',
    description: 'Bulletins, rangs, remarques et codes de vérification.',
    tables: ['report_cards', 'report_card_subject_remarks'],
    updatedAtTable: 'report_cards',
  },
  {
    key: 'events',
    label: 'Événements scolaires',
    description: 'Agenda, examens, réunions et jours fériés.',
    tables: ['school_events'],
    updatedAtTable: 'school_events',
  },
];

export const SYNC_GROUP_MAP = new Map<string, SyncGroupDefinition>(
  SYNC_GROUPS.map((g) => [g.key, g]),
);

const ALLOWED_SYNC_TABLES = new Set(SYNC_GROUPS.flatMap((g) => g.tables));

export interface SyncGroupManifest {
  key: string;
  label: string;
  description: string;
  rowCount: number;
  lastUpdatedAt: string | null;
  hash: string;
}

export interface DatabaseManifest {
  engine: 'sqlite';
  schemaSignature: string;
  scopeKey: string;
  generatedAt: string;
  totalRows: number;
  groups: SyncGroupManifest[];
}

export interface SyncDiffItem {
  key: string;
  label: string;
  description: string;
  localCount: number;
  remoteCount: number;
  delta: number;
  localUpdatedAt: string | null;
  remoteUpdatedAt: string | null;
  status: 'IDENTICAL' | 'LOCAL_ONLY' | 'REMOTE_ONLY' | 'DIVERGED';
}

export interface SyncDiffSummary {
  schemaCompatible: boolean;
  localSchemaSignature: string;
  remoteSchemaSignature: string;
  localGeneratedAt: string;
  remoteGeneratedAt: string;
  identicalCount: number;
  divergedCount: number;
  items: SyncDiffItem[];
}

export interface SafetyBackupInfo {
  filename: string;
  reason: string;
  sizeBytes: number;
  createdAt: string;
}

const BACKUP_FILE_REGEX = /^academia-backup-[a-z0-9_-]{1,32}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.db$/i;

function resolveBackupsDirectory(): string {
  const activePath = resolveActiveDatabasePath();
  if (activePath === ':memory:') {
    throw new ValidationError('Les sauvegardes locales sont indisponibles sur une base en mémoire.');
  }
  const safeScope = getActiveDatabaseScopeKey().replace(/[^a-zA-Z0-9_-]/g, '-');
  return path.resolve(path.dirname(activePath), 'backups', safeScope);
}

function assertSafeBackupPath(filename: string): { dir: string; fullPath: string } {
  const base = path.basename(filename.trim());
  if (!BACKUP_FILE_REGEX.test(base)) {
    throw new ValidationError('Nom de fichier de sauvegarde invalide.');
  }
  const dir = resolveBackupsDirectory();
  const fullPath = path.resolve(dir, base);
  if (!fullPath.startsWith(dir + path.sep)) {
    throw new ValidationError('Chemin de sauvegarde non autorisé.');
  }
  return { dir, fullPath };
}

function sanitizeBackupReason(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return cleaned || 'manual';
}

async function listExistingTables(client: typeof sqliteClient): Promise<Set<string>> {
  const res = await client.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  );
  return new Set(res.rows.map((r) => String(r.name ?? '')));
}

async function computeSchemaSignature(client: typeof sqliteClient): Promise<string> {
  const tables = [...(await listExistingTables(client))]
    .filter((t) => ALLOWED_SYNC_TABLES.has(t))
    .sort();
  return crypto.createHash('sha256').update(tables.join(',')).digest('hex').slice(0, 16);
}

async function computeGroupManifest(
  client: typeof sqliteClient,
  group: SyncGroupDefinition,
  existingTables: Set<string>,
): Promise<SyncGroupManifest> {
  let totalRowCount = 0;
  let latestMs = 0;
  const hash = crypto.createHash('sha256');

  for (const tableName of group.tables) {
    if (!ALLOWED_SYNC_TABLES.has(tableName) || !existingTables.has(tableName)) {
      continue;
    }
    const countRes = await client.execute(`SELECT COUNT(*) AS cnt FROM "${tableName}"`);
    const cnt = Number(countRes.rows[0]?.cnt ?? 0);
    totalRowCount += cnt;
    hash.update(`T:${tableName}:${cnt}|`);

    const colsRes = await client.execute(`PRAGMA table_info("${tableName}")`);
    const colNames = colsRes.rows.map((r) => String(r.name ?? ''));
    const safeCols = colNames.filter(
      (c) => c !== 'password_hash' && c !== 'report_card_signing_secret',
    );
    const hasUpdatedAt = colNames.includes('updated_at');
    const hasCreatedAt = colNames.includes('created_at');
    const orderCol = colNames.includes('id')
      ? `"id"`
      : safeCols.length > 0
        ? `"${safeCols[0]}"`
        : null;

    if (hasUpdatedAt || hasCreatedAt) {
      const tsCol = hasUpdatedAt ? 'updated_at' : 'created_at';
      const maxRes = await client.execute(`SELECT MAX("${tsCol}") AS mx FROM "${tableName}"`);
      const mx = Number(maxRes.rows[0]?.mx ?? 0);
      if (Number.isFinite(mx) && mx > latestMs) latestMs = mx;
    }

    if (safeCols.length > 0 && cnt > 0) {
      const selectCols = safeCols.map((c) => `"${c}"`).join(', ');
      const rowsRes = await client.execute(
        `SELECT ${selectCols} FROM "${tableName}"${orderCol ? ` ORDER BY ${orderCol}` : ''}`,
      );
      for (const row of rowsRes.rows) {
        const vals = safeCols.map((c) => {
          const v = row[c];
          if (v === null || v === undefined) return '∅';
          if (v instanceof Uint8Array) return `<bin:${v.byteLength}>`;
          return String(v);
        });
        hash.update(vals.join('\x1f') + '\x1e');
      }
    }
  }

  return {
    key: group.key,
    label: group.label,
    description: group.description,
    rowCount: totalRowCount,
    lastUpdatedAt: latestMs > 0 ? new Date(latestMs).toISOString() : null,
    hash: hash.digest('hex').slice(0, 20),
  };
}

export async function buildLocalManifest(): Promise<DatabaseManifest> {
  const existingTables = await listExistingTables(sqliteClient);
  const schemaSignature = await computeSchemaSignature(sqliteClient);
  const groups: SyncGroupManifest[] = [];
  let totalRows = 0;

  for (const group of SYNC_GROUPS) {
    const gm = await computeGroupManifest(sqliteClient, group, existingTables);
    groups.push(gm);
    totalRows += gm.rowCount;
  }

  return {
    engine: 'sqlite',
    schemaSignature,
    scopeKey: getActiveDatabaseScopeKey(),
    generatedAt: new Date().toISOString(),
    totalRows,
    groups,
  };
}

export function compareManifests(
  local: DatabaseManifest,
  remote: DatabaseManifest,
): SyncDiffSummary {
  const localByKey = new Map(local.groups.map((g) => [g.key, g]));
  const remoteByKey = new Map(remote.groups.map((g) => [g.key, g]));

  const items: SyncDiffItem[] = SYNC_GROUPS.map((def) => {
    const l = localByKey.get(def.key);
    const r = remoteByKey.get(def.key);
    const localCount = l?.rowCount ?? 0;
    const remoteCount = r?.rowCount ?? 0;
    const localHash = l?.hash ?? '';
    const remoteHash = r?.hash ?? '';

    let status: SyncDiffItem['status'] = 'IDENTICAL';
    if (localHash === remoteHash && localCount === remoteCount) {
      status = 'IDENTICAL';
    } else if (localCount > 0 && remoteCount === 0) {
      status = 'LOCAL_ONLY';
    } else if (localCount === 0 && remoteCount > 0) {
      status = 'REMOTE_ONLY';
    } else {
      status = 'DIVERGED';
    }

    return {
      key: def.key,
      label: def.label,
      description: def.description,
      localCount,
      remoteCount,
      delta: localCount - remoteCount,
      localUpdatedAt: l?.lastUpdatedAt ?? null,
      remoteUpdatedAt: r?.lastUpdatedAt ?? null,
      status,
    };
  });

  const identicalCount = items.filter((i) => i.status === 'IDENTICAL').length;
  const divergedCount = items.length - identicalCount;

  return {
    schemaCompatible: local.schemaSignature === remote.schemaSignature,
    localSchemaSignature: local.schemaSignature,
    remoteSchemaSignature: remote.schemaSignature,
    localGeneratedAt: local.generatedAt,
    remoteGeneratedAt: remote.generatedAt,
    identicalCount,
    divergedCount,
    items,
  };
}

export async function exportSqliteSnapshotBuffer(): Promise<Buffer> {
  const activePath = resolveActiveDatabasePath();
  if (activePath === ':memory:') {
    throw new ValidationError('Export impossible sur une base en mémoire.');
  }
  const tmpFile = path.join(os.tmpdir(), `academia-sync-snap-${crypto.randomUUID()}.db`);
  try {
    await sqliteClient.execute({ sql: 'VACUUM INTO ?', args: [tmpFile] });
    return await fs.readFile(tmpFile);
  } finally {
    await fs.unlink(tmpFile).catch(() => undefined);
  }
}

export async function validateSqliteSnapshotBuffer(buffer: Buffer): Promise<{
  schemaSignature: string;
  tables: Set<string>;
}> {
  if (!Buffer.isBuffer(buffer) || buffer.length < 100) {
    throw new ValidationError('Le fichier de base de données est vide ou tronqué.');
  }
  if (buffer.length > MAX_SNAPSHOT_BYTES) {
    throw new ValidationError('La taille du fichier dépasse la limite autorisée (64 Mo).');
  }
  if (!buffer.subarray(0, SQLITE_MAGIC_HEADER.length).equals(SQLITE_MAGIC_HEADER)) {
    throw new ValidationError('Format de fichier invalide : base SQLite attendue.');
  }

  const tmpFile = path.join(os.tmpdir(), `academia-sync-verify-${crypto.randomUUID()}.db`);
  let checkClient: ReturnType<typeof createClient> | null = null;
  try {
    await fs.writeFile(tmpFile, buffer);
    checkClient = createClient({ url: pathToFileURL(tmpFile).href });
    const integrityRes = await checkClient.execute('PRAGMA integrity_check');
    const integrity = String(integrityRes.rows[0]?.integrity_check ?? '');
    if (integrity.toLowerCase() !== 'ok') {
      throw new ValidationError('Contrôle d’intégrité SQLite échoué : base corrompue.');
    }
    const tables = await listExistingTables(checkClient);
    const required = ['academic_years', 'classes', 'students', 'subjects', 'grades', 'report_cards'];
    for (const reqTable of required) {
      if (!tables.has(reqTable)) {
        throw new ValidationError(`Schéma incompatible : table manquante (${reqTable}).`);
      }
    }
    const schemaSignature = await computeSchemaSignature(checkClient);
    return { schemaSignature, tables };
  } finally {
    try {
      checkClient?.close();
    } catch {
      // Ignore close error
    }
    await fs.unlink(tmpFile).catch(() => undefined);
  }
}

export async function createSafetyBackup(reasonRaw = 'manual'): Promise<SafetyBackupInfo> {
  const dir = resolveBackupsDirectory();
  await fs.mkdir(dir, { recursive: true });
  const reason = sanitizeBackupReason(reasonRaw);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filename = `academia-backup-${reason}-${stamp}.db`;
  const fullPath = path.resolve(dir, filename);

  await sqliteClient.execute({ sql: 'VACUUM INTO ?', args: [fullPath] });
  const stat = await fs.stat(fullPath);

  // Prune older backups, keep newest MAX_BACKUPS_KEPT
  const files = (await fs.readdir(dir))
    .filter((f) => BACKUP_FILE_REGEX.test(f))
    .sort()
    .reverse();
  for (const stale of files.slice(MAX_BACKUPS_KEPT)) {
    await fs.unlink(path.resolve(dir, stale)).catch(() => undefined);
  }

  return {
    filename,
    reason,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
  };
}

export async function listSafetyBackups(): Promise<SafetyBackupInfo[]> {
  const activePath = resolveActiveDatabasePath();
  if (activePath === ':memory:') return [];
  const dir = resolveBackupsDirectory();
  try {
    const entries = await fs.readdir(dir);
    const result: SafetyBackupInfo[] = [];
    for (const name of entries) {
      if (!BACKUP_FILE_REGEX.test(name)) continue;
      const fullPath = path.resolve(dir, name);
      if (!fullPath.startsWith(dir + path.sep)) continue;
      const stat = await fs.stat(fullPath);
      const match = name.match(/^academia-backup-([a-z0-9_-]+)-(\d{4}-\d{2}-\d{2}T)/i);
      result.push({
        filename: name,
        reason: match?.[1] ?? 'backup',
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      });
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function applyFullSnapshotReplace(
  snapshotBuffer: Buffer,
  reason = 'sync-replace',
): Promise<{ backup: SafetyBackupInfo }> {
  const activePath = resolveActiveDatabasePath();
  if (activePath === ':memory:') {
    throw new ValidationError('Remplacement impossible sur une base en mémoire.');
  }
  const schoolId = getActiveSchoolId();

  // Validate snapshot & verify schema compatibility before touching live DB
  const [{ schemaSignature }, localSchemaSignature] = await Promise.all([
    validateSqliteSnapshotBuffer(snapshotBuffer),
    computeSchemaSignature(sqliteClient),
  ]);
  if (schemaSignature !== localSchemaSignature) {
    throw new ValidationError(
      'Version de schéma incompatible entre le PC et le serveur. Mettez les deux instances à jour.',
    );
  }

  // Always create automatic safety backup before overwriting
  const backup = await createSafetyBackup(reason);
  const tmpNew = path.join(path.dirname(activePath), `.tmp-sync-${crypto.randomUUID()}.db`);
  await fs.writeFile(tmpNew, snapshotBuffer);

  try {
    const targetPath = await resetActiveDatabaseConnection();
    await fs.unlink(`${targetPath}-wal`).catch(() => undefined);
    await fs.unlink(`${targetPath}-shm`).catch(() => undefined);
    await fs.rename(tmpNew, targetPath);
    await reopenDatabaseAfterReplace(schoolId);
  } catch (err) {
    await fs.unlink(tmpNew).catch(() => undefined);
    // Attempt reopen from original or backup if swap failed
    await reopenDatabaseAfterReplace(schoolId).catch(() => undefined);
    throw err;
  }

  return { backup };
}

export async function applySelectiveGroupMerge(
  snapshotBuffer: Buffer,
  groupKeys: string[],
  reason = 'sync-merge',
): Promise<{ backup: SafetyBackupInfo; updatedGroups: string[]; updatedRows: number }> {
  const validGroups: SyncGroupDefinition[] = [];
  for (const key of groupKeys) {
    const def = SYNC_GROUP_MAP.get(key);
    if (!def) {
      throw new ValidationError(`Groupe de synchronisation inconnu : ${key}`);
    }
    if (!validGroups.some((g) => g.key === def.key)) {
      validGroups.push(def);
    }
  }
  if (validGroups.length === 0) {
    throw new ValidationError('Sélectionnez au moins un module à synchroniser.');
  }

  const [{ schemaSignature, tables: remoteTables }, localSchemaSignature, localTables] =
    await Promise.all([
      validateSqliteSnapshotBuffer(snapshotBuffer),
      computeSchemaSignature(sqliteClient),
      listExistingTables(sqliteClient),
    ]);

  if (schemaSignature !== localSchemaSignature) {
    throw new ValidationError(
      'Version de schéma incompatible entre le PC et le serveur. Mettez les deux instances à jour.',
    );
  }

  const backup = await createSafetyBackup(reason);

  const tmpFile = path.join(os.tmpdir(), `academia-sync-merge-${crypto.randomUUID()}.db`);
  await fs.writeFile(tmpFile, snapshotBuffer);
  let srcClient: ReturnType<typeof createClient> | null = null;
  let updatedRows = 0;

  try {
    srcClient = createClient({ url: pathToFileURL(tmpFile).href });
    const tablesToReplace = validGroups
      .flatMap((g) => g.tables)
      .filter((t) => ALLOWED_SYNC_TABLES.has(t) && localTables.has(t) && remoteTables.has(t));

    // Read all incoming rows first before touching local DB
    const stagedData = new Map<string, { cols: string[]; rows: Array<Array<unknown>> }>();
    for (const tableName of tablesToReplace) {
      const localColsRes = await sqliteClient.execute(`PRAGMA table_info("${tableName}")`);
      const remoteColsRes = await srcClient.execute(`PRAGMA table_info("${tableName}")`);
      const remoteColSet = new Set(remoteColsRes.rows.map((r) => String(r.name ?? '')));
      const commonCols = localColsRes.rows
        .map((r) => String(r.name ?? ''))
        .filter((c) => remoteColSet.has(c));

      if (commonCols.length === 0) continue;
      const selectSql = commonCols.map((c) => `"${c}"`).join(', ');
      const srcRows = await srcClient.execute(`SELECT ${selectSql} FROM "${tableName}"`);
      stagedData.set(tableName, {
        cols: commonCols,
        rows: srcRows.rows.map((row) => commonCols.map((c) => row[c] ?? null)),
      });
    }

    // Apply atomically with foreign_keys paused for cross-table ordering
    await sqliteClient.execute('PRAGMA foreign_keys = OFF');
    try {
      const statements: Array<{ sql: string; args?: unknown[] }> = [];
      for (const tableName of [...tablesToReplace].reverse()) {
        if (stagedData.has(tableName)) {
          statements.push({ sql: `DELETE FROM "${tableName}"` });
        }
      }
      for (const tableName of tablesToReplace) {
        const entry = stagedData.get(tableName);
        if (!entry || entry.rows.length === 0) continue;
        const colList = entry.cols.map((c) => `"${c}"`).join(', ');
        const placeholders = entry.cols.map(() => '?').join(', ');
        const insertSql = `INSERT INTO "${tableName}" (${colList}) VALUES (${placeholders})`;
        for (const rowArgs of entry.rows) {
          statements.push({ sql: insertSql, args: rowArgs });
          updatedRows++;
        }
      }

      if (statements.length > 0) {
        // libSQL batch executes all statements inside a single transaction
        await sqliteClient.batch(
          statements.map((s) => ({
            sql: s.sql,
            args: (s.args ?? []) as Array<string | number | bigint | Uint8Array | null>,
          })),
          'write',
        );
      }
    } finally {
      await sqliteClient.execute('PRAGMA foreign_keys = ON');
    }
  } finally {
    try {
      srcClient?.close();
    } catch {
      // Ignore close error
    }
    await fs.unlink(tmpFile).catch(() => undefined);
  }

  return {
    backup,
    updatedGroups: validGroups.map((g) => g.key),
    updatedRows,
  };
}

export async function restoreSafetyBackup(filename: string): Promise<{ restored: string; safetyBackup: SafetyBackupInfo }> {
  const { fullPath } = assertSafeBackupPath(filename);
  const buffer = await fs.readFile(fullPath).catch(() => {
    throw new ValidationError('Sauvegarde introuvable.');
  });
  const { backup } = await applyFullSnapshotReplace(buffer, 'pre-restore');
  return { restored: path.basename(fullPath), safetyBackup: backup };
}

/**
 * Validates a user-supplied remote Académia server URL (LAN HTTP or HTTPS).
 * Strictly blocks dangerous schemes, embedded credentials, and link-local cloud metadata hosts.
 */
export function validateRemoteServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ValidationError('Veuillez saisir l’adresse du serveur distant.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ValidationError('Adresse de serveur invalide (ex. http://192.168.1.10:3000 ou https://ecole.domaine.com).');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('Seuls les protocoles HTTP (LAN) et HTTPS sont autorisés.');
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError('Les identifiants ne doivent pas être inclus dans l’URL du serveur.');
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host.startsWith('169.254.') ||
    host === 'metadata.google.internal' ||
    host === 'metadata.goog' ||
    host === '0.0.0.0'
  ) {
    throw new ValidationError('Adresse serveur non autorisée.');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}
