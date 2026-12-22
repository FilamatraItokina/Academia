import { createClient } from '@libsql/client';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { pathToFileURL } from 'node:url';

const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, SCRYPT_OPTIONS).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

const COMMON_WEAK_PASSWORDS = new Set([
  'password123',
  'motdepasse1',
  'motdepasse123',
  'azerty1234',
  'qwerty1234',
  'admin12345',
  'academia2025',
  'academia2026',
  'welcome123',
  'bonjour123',
  '1234567890',
]);

function isStrongPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    return false;
  }
  if (!(/[A-Za-zÀ-ÿ]/.test(password) && /\d/.test(password))) {
    return false;
  }
  if (COMMON_WEAK_PASSWORDS.has(password.toLowerCase())) {
    return false;
  }
  if (new Set(password).size < 4 || /(.)\1{4,}/.test(password)) {
    return false;
  }
  return true;
}

async function main() {
  const dbPathArg = process.argv[2] || process.env.SQLITE_DB_PATH;
  const emailArg = (process.argv[3] || process.env.ADMIN_EMAIL || '').trim().toLowerCase();

  if (!dbPathArg || !emailArg) {
    console.error(
      'Usage : NEW_ADMIN_PASSWORD="..." node scripts/reset-admin-password.mjs <chemin-academia.db> <email-admin>'
    );
    process.exit(1);
  }

  const resolvedDbPath = path.resolve(dbPathArg);
  if (!fs.existsSync(resolvedDbPath)) {
    console.error(`Base SQLite introuvable : ${resolvedDbPath}`);
    process.exit(1);
  }

  let newPassword = process.env.NEW_ADMIN_PASSWORD ?? '';
  if (!newPassword) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      newPassword = await rl.question('Nouveau mot de passe administrateur (min. 10 caractères) : ');
    } finally {
      rl.close();
    }
  }

  if (!isStrongPassword(newPassword)) {
    console.error('Mot de passe refusé : au moins 10 caractères avec au moins une lettre et un chiffre.');
    process.exit(1);
  }

  const client = createClient({ url: pathToFileURL(resolvedDbPath).href });
  try {
    await client.execute('PRAGMA foreign_keys = ON');
    const userRes = await client.execute({
      sql: `SELECT u.id, u.email
            FROM users u
            INNER JOIN user_roles ur ON ur.user_id = u.id
            INNER JOIN roles r ON r.id = ur.role_id
            WHERE lower(u.email) = ? AND r.code = 'ADMIN'
            LIMIT 1`,
      args: [emailArg],
    });
    if (userRes.rows.length === 0) {
      console.error(`Aucun compte ADMIN trouvé pour ${emailArg}.`);
      process.exit(1);
    }

    const userId = Number(userRes.rows[0].id);
    const passwordHash = hashPassword(newPassword);
    const nowMs = Date.now();

    const tx = await client.transaction('write');
    try {
      await tx.execute({
        sql: `INSERT INTO local_credentials (user_id, password_hash, updated_at)
              VALUES (?, ?, ?)
              ON CONFLICT(user_id) DO UPDATE SET password_hash = excluded.password_hash, updated_at = excluded.updated_at`,
        args: [userId, passwordHash, nowMs],
      });
      await tx.execute({
        sql: `UPDATE users SET token_version = token_version + 1, is_active = 1, updated_at = ? WHERE id = ?`,
        args: [nowMs, userId],
      });
      await tx.execute({
        sql: `DELETE FROM login_attempts WHERE lower(email) = ?`,
        args: [emailArg],
      });
      await tx.execute({
        sql: `INSERT INTO audit_logs (actor_user_id, actor_email, action, entity_type, entity_id, details, ip_address, created_at)
              VALUES (?, ?, 'ADMIN_PASSWORD_RECOVERED_CLI', 'user', ?, ?, 'localhost-cli', ?)`,
        args: [
          userId,
          emailArg,
          String(userId),
          JSON.stringify({ recoveredVia: 'local_cli', sessionsRevoked: true }),
          nowMs,
        ],
      });
      await tx.commit();
    } catch (err) {
      await tx.rollback();
      throw err;
    }

    console.log(`Mot de passe administrateur réinitialisé pour ${emailArg}. Toutes les sessions existantes ont été révoquées.`);
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error('Échec de la récupération administrateur :', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
