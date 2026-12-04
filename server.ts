import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db } from './src/db/index.ts';
import { createApiApp } from './src/server/app.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = createApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const requiredDatabaseVariables = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'];
    const missingDatabaseVariables = requiredDatabaseVariables.filter(
      (name) => !process.env[name]
    );
    if (missingDatabaseVariables.length > 0) {
      throw new Error(`Missing required database configuration: ${missingDatabaseVariables.join(', ')}`);
    }
    await migrate(db, { migrationsFolder: path.resolve(__dirname, 'drizzle') });

    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Académia server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
