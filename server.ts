import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from './src/db/index.ts';
import { createApiApp } from './src/server/app.ts';
import { ensureFoundationSeeded } from './src/server/config/rbac.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction && process.env.OPEN_TEST_ACCESS === 'true') {
    console.warn(
      '[SECURITY WARNING] OPEN_TEST_ACCESS=true is active in production. Disable it before exposing real school data.'
    );
  }

  const app = createApiApp();
  const server = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    if (process.env.DISABLE_HMR === 'true') {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed) {
            next();
            return;
          }
          const patched = transformed.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR disabled (DISABLE_HMR=true): WebSocket transport skipped */'
            )
            .replace('setupForwardConsoleHandler(transport, forwardConsole);', '');
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const requiredDatabaseVariables = ['SQL_HOST', 'SQL_USER', 'SQL_PASSWORD', 'SQL_DB_NAME'];
    const missingDatabaseVariables = requiredDatabaseVariables.filter(
      (name) => !process.env[name]
    );
    if (missingDatabaseVariables.length > 0) {
      throw new Error(
        `Missing required database configuration: ${missingDatabaseVariables.join(', ')}`
      );
    }

    const schemaState = await pool.query<{
      users_reg: string | null;
      roles_reg: string | null;
      settings_reg: string | null;
      migrations_reg: string | null;
    }>(`
      SELECT
        to_regclass('public.users')::text AS users_reg,
        to_regclass('public.roles')::text AS roles_reg,
        to_regclass('public.school_settings')::text AS settings_reg,
        to_regclass('drizzle.__drizzle_migrations')::text AS migrations_reg
    `);
    const state = schemaState.rows[0];
    const coreTablesExist = Boolean(state?.users_reg && state?.roles_reg && state?.settings_reg);

    if (!coreTablesExist || state?.migrations_reg) {
      await migrate(db, { migrationsFolder: path.resolve(__dirname, 'drizzle') });
    } else {
      console.log('Core database schema already provisioned; skipping Drizzle schema bootstrap.');
    }
    await ensureFoundationSeeded();

    const distDir = path.resolve(__dirname, 'dist');
    const noCacheFiles = new Set(['index.html', 'sw.js', 'registerSW.js', 'manifest.webmanifest']);
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const baseName = path.basename(filePath);
          if (noCacheFiles.has(baseName)) {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=3600');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Académia server listening on http://0.0.0.0:${PORT}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`Received ${signal}. Closing HTTP server and database connections...`);

    const forceTimer = setTimeout(() => {
      console.error('Forced shutdown after timeout.');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(async (closeError) => {
      if (closeError) {
        console.error('Error while closing HTTP server:', closeError);
      }
      try {
        await pool.end();
      } catch (poolError) {
        console.error('Error while closing database pool:', poolError);
      }
      process.exit(closeError ? 1 : 0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((error) => {
  console.error('Failed to start Académia server:', error);
  process.exit(1);
});
