import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const sqlHost = process.env.SQL_HOST ?? '';
    const isLocalOrSocketHost =
      sqlHost.startsWith('/') ||
      sqlHost === 'localhost' ||
      sqlHost === '127.0.0.1' ||
      sqlHost === 'postgres';
    const sslEnabled =
      process.env.SQL_SSL === 'true'
        ? true
        : process.env.SQL_SSL === 'false' ||
            process.env.LOCAL_SINGLE_PC_MODE === 'true' ||
            isLocalOrSocketHost
          ? false
          : process.env.NODE_ENV === 'production';
    const sslConfig = sslEnabled
      ? { rejectUnauthorized: process.env.SQL_SSL_REJECT_UNAUTHORIZED !== 'false' }
      : undefined;

    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      port: Number(process.env.SQL_PORT) || 5432,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      connectionTimeoutMillis: 15000,
      ...(sslConfig ? { ssl: sslConfig } : {}),
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();

export const db = drizzle(pool, { schema });
