import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDatabase, initializeSqliteDatabase } from './src/db/index.ts';
import { createApiApp } from './src/server/app.ts';
import { resolveStartupPort } from './src/server/config/port.ts';
import { ensureFoundationSeeded } from './src/server/config/rbac.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isTauriSidecar = process.env.ACADEMIA_TAURI_SIDECAR === 'true';

async function startServer() {
  const PORT = await resolveStartupPort();
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction && process.env.OPEN_TEST_ACCESS === 'true') {
    console.warn(
      '[SECURITY WARNING] OPEN_TEST_ACCESS=true is active in production. Disable it before exposing real school data.'
    );
  }

  await initializeSqliteDatabase();
  await ensureFoundationSeeded();

  const app = createApiApp();
  const server = http.createServer(app);

  if (!isProduction && !isTauriSidecar) {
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
            .replace('setupForwardConsoleHandler(transport, forwardConsole);', '')
            .replace(
              'else throw new SendBeforeConnectError("send was called before connect");',
              'else return;'
            )
            .replace(
              'else throw new SendBeforeConnectError("invoke was called before connect");',
              'else return;'
            );
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else if (!isTauriSidecar) {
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
    app.use((req, res, next) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/')) {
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

  const host = isTauriSidecar ? '127.0.0.1' : '0.0.0.0';
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Le port ${PORT} est déjà utilisé. Choisissez un autre port avec --port <PORT> ou PORT=<PORT>.`
      );
      process.exit(1);
    }
    console.error('HTTP server error:', err);
    process.exit(1);
  });

  server.listen(PORT, host, () => {
    const addr = server.address() as AddressInfo | null;
    const actualPort = addr ? addr.port : PORT;
    if (isTauriSidecar) {
      console.log(`ACADEMIA_SERVER_READY=http://127.0.0.1:${actualPort}`);
    }
    console.log(`Académia server listening on http://${host}:${actualPort}`);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`Received ${signal}. Closing HTTP server and SQLite database...`);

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
        await closeDatabase();
      } catch (dbError) {
        console.error('Error while closing SQLite database:', dbError);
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
