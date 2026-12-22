import * as dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

dotenv.config();

const rawDbPath = process.env.SQLITE_DB_PATH?.trim() || 'data/academia.db';
const dbUrl = rawDbPath.startsWith('file:')
  ? rawDbPath
  : pathToFileURL(path.resolve(process.cwd(), rawDbPath)).href;

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: dbUrl,
  },
  verbose: false,
});
