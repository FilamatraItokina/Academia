import { createClient } from '@libsql/client';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  enforceSqliteFilePermissions,
  initializeSqliteDatabase,
  resetActiveDatabaseConnection,
  resolveActiveDatabasePath,
  sqliteClient,
} from '../../../db/index.ts';
import { ValidationError } from '../../shared/errors.ts';

export const BACKUP_ENVELOPE_MAGIC = Buffer.from('ACABKP1\0', 'ascii');
const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'ascii');
const SALT_BYTES = 16;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEADER_BYTES = BACKUP_ENVELOPE_MAGIC.length + SALT_BYTES + IV_BYTES + AUTH_TAG_BYTES;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const MIN_BACKUP_PASSPHRASE_LENGTH = 12;
const DEFAULT_SAFETY_RETENTION = 10;

const REQUIRED_CORE_TABLES = [
  'schools',
  'users',
  'local_credentials',
  'school_settings',
  'academic_years',
] as const;

export function isEncryptedBackupBuffer(buf: Buffer): boolean {
  return (
    buf.length >= BACKUP_ENVELOPE_MAGIC.length &&
    buf.subarray(0, BACKUP_ENVELOPE_MAGIC.length).equals(BACKUP_ENVELOPE_MAGIC)
  );
}

export function sha256Hex(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

export function encryptBackupBuffer(plainSqlite: Buffer, passphrase: string): Buffer {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new ValidationError(
      `La phrase de chiffrement doit contenir au moins ${MIN_BACKUP_PASSPHRASE_LENGTH} caractères.`
    );
  }
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = scryptSync(passphrase, salt, 32, SCRYPT_PARAMS);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(BACKUP_ENVELOPE_MAGIC);
  const ciphertext = Buffer.concat([cipher.update(plainSqlite), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([BACKUP_ENVELOPE_MAGIC, salt, iv, authTag, ciphertext]);
}

export function decryptBackupBuffer(encrypted: Buffer, passphrase: string): Buffer {
  if (!isEncryptedBackupBuffer(encrypted) || encrypted.length <= HEADER_BYTES) {
    throw new ValidationError('Archive de sauvegarde chiffrée invalide ou tronquée.');
  }
  if (!passphrase || typeof passphrase !== 'string') {
    throw new ValidationError('Phrase de déchiffrement requise pour restaurer cette sauvegarde chiffrée.');
  }

  let offset = BACKUP_ENVELOPE_MAGIC.length;
  const salt = encrypted.subarray(offset, offset + SALT_BYTES);
  offset += SALT_BYTES;
  const iv = encrypted.subarray(offset, offset + IV_BYTES);
  offset += IV_BYTES;
  const authTag = encrypted.subarray(offset, offset + AUTH_TAG_BYTES);
  offset += AUTH_TAG_BYTES;
  const ciphertext = encrypted.subarray(offset);

  try {
    const key = scryptSync(passphrase, salt, 32, SCRYPT_PARAMS);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(BACKUP_ENVELOPE_MAGIC);
    decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new ValidationError(
      'Impossible de déchiffrer la sauvegarde : phrase secrète incorrecte ou fichier altéré.'
    );
  }
}

export async function verifySqliteBackupFile(filePath: string): Promise<void> {
  const client = createClient({ url: pathToFileURL(filePath).href });
  try {
    const integrity = await client.execute('PRAGMA integrity_check');
    const firstResult = String(integrity.rows[0]?.[0] ?? '').toLowerCase();
    if (firstResult !== 'ok') {
      throw new ValidationError('Vérification d’intégrité SQLite échouée (PRAGMA integrity_check).');
    }

    await client.execute('PRAGMA foreign_keys = ON');
    const fkViolations = await client.execute('PRAGMA foreign_key_check');
    if (fkViolations.rows.length > 0) {
      throw new ValidationError(
        `La sauvegarde contient ${fkViolations.rows.length} incohérence(s) de clé étrangère.`
      );
    }

    const tablesRes = await client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table'"
    );
    const tableNames = new Set(tablesRes.rows.map((r) => String(r[0] ?? '')));
    const missing = REQUIRED_CORE_TABLES.filter((t) => !tableNames.has(t));
    if (missing.length > 0) {
      throw new ValidationError(
        `La sauvegarde ne semble pas être une base Académia valide (tables manquantes : ${missing.join(', ')}).`
      );
    }
  } finally {
    client.close();
  }
}

async function createPrivateTempDir(baseDir: string, prefix: string): Promise<string> {
  await fs.mkdir(baseDir, { recursive: true, mode: 0o700 });
  await fs.chmod(baseDir, 0o700).catch(() => undefined);
  const tempDir = await fs.mkdtemp(path.join(baseDir, prefix));
  await fs.chmod(tempDir, 0o700).catch(() => undefined);
  return tempDir;
}

async function pruneOldBackups(backupDir: string, retention: number): Promise<void> {
  const entries = await fs.readdir(backupDir).catch(() => []);
  const preRestoreFiles = entries
    .filter((name) => name.startsWith('pre-restore-') && name.endsWith('.db'))
    .sort()
    .reverse();

  for (const stale of preRestoreFiles.slice(retention)) {
    await fs.unlink(path.join(backupDir, stale)).catch(() => undefined);
  }
}

export async function createVerifiedSqliteBackupBuffer(): Promise<{
  buffer: Buffer;
  sha256: string;
}> {
  const dbPath = resolveActiveDatabasePath();
  if (dbPath === ':memory:') {
    throw new ValidationError('Sauvegarde indisponible sur une base en mémoire.');
  }

  const backupRoot = path.join(path.dirname(dbPath), '.academia-tmp-backups');
  const privateDir = await createPrivateTempDir(backupRoot, 'export-');
  const tmpFile = path.join(privateDir, 'snapshot.db');
  try {
    await sqliteClient.execute({ sql: 'VACUUM INTO ?', args: [tmpFile] });
    await fs.chmod(tmpFile, 0o600).catch(() => undefined);
    await verifySqliteBackupFile(tmpFile);
    const buffer = await fs.readFile(tmpFile);
    return { buffer, sha256: sha256Hex(buffer) };
  } finally {
    await fs.rm(privateDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function restoreDatabaseFromBackupBuffer(
  rawPayload: Buffer,
  options: {
    passphrase?: string;
    expectedSha256?: string;
    retention?: number;
  } = {}
): Promise<{
  sha256: string;
  wasEncrypted: boolean;
  safetyBackupFile: string;
}> {
  const dbPath = resolveActiveDatabasePath();
  if (dbPath === ':memory:') {
    throw new ValidationError('Restauration indisponible sur une base en mémoire.');
  }
  if (!Buffer.isBuffer(rawPayload) || rawPayload.length === 0) {
    throw new ValidationError('Fichier de sauvegarde vide.');
  }
  if (rawPayload.length > MAX_BACKUP_BYTES) {
    throw new ValidationError('La sauvegarde dépasse la taille maximale autorisée (50 Mo).');
  }

  if (options.expectedSha256) {
    const actualRawHash = sha256Hex(rawPayload);
    const normalizedExpected = options.expectedSha256.trim().toLowerCase();
    const hashesEqual =
      actualRawHash.length === normalizedExpected.length &&
      timingSafeEqual(Buffer.from(actualRawHash, 'utf8'), Buffer.from(normalizedExpected, 'utf8'));
    if (!hashesEqual) {
      throw new ValidationError('Empreinte SHA-256 invalide : le fichier de sauvegarde est altéré.');
    }
  }

  const wasEncrypted = isEncryptedBackupBuffer(rawPayload);
  const plainSqlite = wasEncrypted
    ? decryptBackupBuffer(rawPayload, options.passphrase ?? '')
    : rawPayload;

  if (
    plainSqlite.length < SQLITE_MAGIC.length ||
    !plainSqlite.subarray(0, SQLITE_MAGIC.length).equals(SQLITE_MAGIC)
  ) {
    throw new ValidationError('Format de fichier invalide : ce fichier n’est pas une base SQLite valide.');
  }

  const dbDir = path.dirname(dbPath);
  const stagingRoot = path.join(dbDir, '.academia-tmp-backups');
  const privateDir = await createPrivateTempDir(stagingRoot, 'restore-');
  const stagedFile = path.join(privateDir, 'candidate.db');
  const backupDir = path.join(dbDir, 'backups');
  await fs.mkdir(backupDir, { recursive: true, mode: 0o700 });
  await fs.chmod(backupDir, 0o700).catch(() => undefined);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safetyBackupFile = `pre-restore-${stamp}.db`;
  const safetyBackupPath = path.join(backupDir, safetyBackupFile);

  try {
    await fs.writeFile(stagedFile, plainSqlite, { mode: 0o600 });
    await verifySqliteBackupFile(stagedFile);

    // Create safety snapshot of current live database before swapping.
    await sqliteClient.execute({ sql: 'VACUUM INTO ?', args: [safetyBackupPath] });
    await fs.chmod(safetyBackupPath, 0o600).catch(() => undefined);
    await verifySqliteBackupFile(safetyBackupPath);

    await resetActiveDatabaseConnection();
    for (const sidecar of [`${dbPath}-wal`, `${dbPath}-shm`]) {
      await fs.unlink(sidecar).catch(() => undefined);
    }

    try {
      await fs.rename(stagedFile, dbPath);
      enforceSqliteFilePermissions(dbPath);
      await initializeSqliteDatabase();
      await verifySqliteBackupFile(dbPath);
    } catch (swapError) {
      // Roll back to pre-restore snapshot immediately if swap, migration, or post-restore check fails.
      await resetActiveDatabaseConnection().catch(() => undefined);
      for (const sidecar of [`${dbPath}-wal`, `${dbPath}-shm`]) {
        await fs.unlink(sidecar).catch(() => undefined);
      }
      await fs.copyFile(safetyBackupPath, dbPath);
      enforceSqliteFilePermissions(dbPath);
      await initializeSqliteDatabase();
      throw swapError;
    }

    await pruneOldBackups(backupDir, options.retention ?? DEFAULT_SAFETY_RETENTION);

    return {
      sha256: sha256Hex(plainSqlite),
      wasEncrypted,
      safetyBackupFile,
    };
  } finally {
    await fs.rm(privateDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
