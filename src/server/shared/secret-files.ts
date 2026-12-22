import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface PersistentSecretOptions {
  secretPath: string;
  minLength: number;
  purpose: string;
  generateEncoding: 'hex' | 'utf8-hex';
  strictInProduction?: boolean;
}

/**
 * Ensures restrictive POSIX permissions on a secret's parent directory (0700)
 * and the secret file itself (0600). Best-effort on Windows filesystems.
 */
export function enforceSecretFilePermissions(filePath: string): void {
  if (process.platform === 'win32') return;
  try {
    const parentDir = path.dirname(filePath);
    if (fs.existsSync(parentDir)) {
      const parentStat = fs.statSync(parentDir);
      if ((parentStat.mode & 0o077) !== 0) {
        fs.chmodSync(parentDir, 0o700);
      }
    }
    if (fs.existsSync(filePath)) {
      const fileStat = fs.statSync(filePath);
      if ((fileStat.mode & 0o077) !== 0) {
        fs.chmodSync(filePath, 0o600);
      }
    }
  } catch (err) {
    console.warn(
      `Impossible d'appliquer les permissions restrictives sur le fichier de secret (${path.basename(filePath)}):`,
      err instanceof Error ? err.message : String(err)
    );
  }
}

/**
 * Reads an existing persistent secret or creates one atomically on first run.
 * NEVER silently overwrites a corrupted or truncated existing secret file.
 * NEVER prints secret material in errors or logs.
 */
export function readOrCreatePersistentSecret(options: PersistentSecretOptions): string {
  const { secretPath, minLength, purpose } = options;
  const parentDir = path.dirname(secretPath);

  if (fs.existsSync(secretPath)) {
    enforceSecretFilePermissions(secretPath);
    let raw: string;
    try {
      raw = fs.readFileSync(secretPath, 'utf8').trim();
    } catch (err) {
      throw new Error(
        `Impossible de lire le secret persistant (${purpose}) depuis ${path.basename(secretPath)} : ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
    if (raw.length < minLength) {
      throw new Error(
        `Le fichier de secret persistant (${purpose}) est invalide ou tronqué (${path.basename(
          secretPath
        )}). Restaurez le fichier d’origine ou supprimez-le explicitement après rotation.`
      );
    }
    return raw;
  }

  fs.mkdirSync(parentDir, { recursive: true, mode: 0o700 });
  enforceSecretFilePermissions(secretPath);

  const generated = crypto.randomBytes(32).toString('hex');
  try {
    // Exclusive creation ('wx') prevents racing processes from overwriting each other's secret.
    fs.writeFileSync(secretPath, generated, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    enforceSecretFilePermissions(secretPath);
    return generated;
  } catch (err) {
    const code = err && typeof err === 'object' ? (err as { code?: string }).code : undefined;
    if (code === 'EEXIST') {
      enforceSecretFilePermissions(secretPath);
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length < minLength) {
        throw new Error(
          `Le fichier de secret persistant (${purpose}) créé concurremment est invalide (${path.basename(
            secretPath
          )}).`
        );
      }
      return existing;
    }
    throw new Error(
      `Impossible de créer le secret persistant (${purpose}) dans ${path.basename(secretPath)} : ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }
}

export function assertDistinctSecrets(
  secretA: string | undefined | null,
  secretB: string | undefined | null,
  labelA: string,
  labelB: string
): void {
  const a = secretA?.trim();
  const b = secretB?.trim();
  if (a && b && a === b) {
    throw new Error(`Configuration invalide : ${labelA} doit être strictement différent de ${labelB}.`);
  }
}
