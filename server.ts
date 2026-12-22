import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDatabase, initializeSqliteDatabase } from './src/db/index.ts';
import { createApiApp } from './src/server/app.ts';
import { ensureFoundationSeeded } from './src/server/config/rbac.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface StartServerOptions {
  port?: number;
  host?: string;
  embeddedDesktop?: boolean;
  distDir?: string;
  attachSignalHandlers?: boolean;
}

export interface StartedServerHandle {
  server: http.Server | https.Server;
  url: string;
  port: number;
  tlsEnabled: boolean;
  close: () => Promise<void>;
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1';
}

function resolveTlsOptions(): { key: Buffer; cert: Buffer; minVersion: 'TLSv1.2' } | null {
  const certPath = process.env.ACADEMIA_TLS_CERT_PATH?.trim();
  const keyPath = process.env.ACADEMIA_TLS_KEY_PATH?.trim();
  if (!certPath && !keyPath) return null;
  if (!certPath || !keyPath) {
    throw new Error(
      'Configuration TLS incomplète : ACADEMIA_TLS_CERT_PATH et ACADEMIA_TLS_KEY_PATH doivent être définis ensemble.'
    );
  }
  return {
    cert: fs.readFileSync(certPath),
    key: fs.readFileSync(keyPath),
    minVersion: 'TLSv1.2',
  };
}

export async function startServer(options: StartServerOptions = {}): Promise<StartedServerHandle> {
  const parsedPort =
    options.port !== undefined
      ? options.port
      : process.env.PORT !== undefined
        ? Number(process.env.PORT)
        : 3000;
  const PORT = Number.isFinite(parsedPort) && parsedPort >= 0 ? parsedPort : 3000;
  const embeddedDesktop =
    options.embeddedDesktop ?? process.env.ACADEMIA_ELECTRON_EMBEDDED === 'true';
  const isProduction = process.env.NODE_ENV === 'production' || embeddedDesktop;
  const host =
    options.host ??
    process.env.ACADEMIA_BIND_HOST?.trim() ??
    (embeddedDesktop ? '127.0.0.1' : '0.0.0.0');

  const tlsOptions = resolveTlsOptions();
  const tlsEnabled = Boolean(tlsOptions);
  if (isProduction && !isLoopbackHost(host) && !tlsEnabled) {
    if (process.env.ACADEMIA_ALLOW_INSECURE_LAN_HTTP === 'true') {
      console.warn(
        `[SÉCURITÉ] Le serveur écoute en HTTP non chiffré sur ${host}. ` +
          'Activez TLS (ACADEMIA_TLS_CERT_PATH / ACADEMIA_TLS_KEY_PATH) ou un reverse proxy HTTPS dès que possible. ' +
          'Ne jamais exposer ce port sur Internet.'
      );
    } else {
      throw new Error(
        `Refus de démarrer en production en HTTP non chiffré sur ${host}. ` +
          'Configurez ACADEMIA_TLS_CERT_PATH et ACADEMIA_TLS_KEY_PATH (recommandé), liez le serveur sur 127.0.0.1 derrière un reverse proxy HTTPS, ' +
          'ou définissez explicitement ACADEMIA_ALLOW_INSECURE_LAN_HTTP=true sur un LAN privé isolé.'
      );
    }
  }

  await initializeSqliteDatabase();
  await ensureFoundationSeeded();

  const app = createApiApp();
  const server = tlsOptions
    ? https.createServer(tlsOptions, app)
    : http.createServer(app);

  const htmlSecurityHeaders = (res: import('express').Response) => {
    const csp = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Frame-Options', 'DENY');
  };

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
    const distDir = options.distDir ?? path.resolve(__dirname, 'dist');
    const noCacheFiles = new Set(['index.html', 'sw.js', 'registerSW.js', 'manifest.webmanifest']);
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const baseName = path.basename(filePath);
          if (baseName === 'index.html') {
            htmlSecurityHeaders(res);
          }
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
        htmlSecurityHeaders(res);
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build introuvable.');
      }
    });
  }

  const actualPort = await new Promise<number>((resolve, reject) => {
    const onError = (err: Error) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address() as AddressInfo | null;
      resolve(addr ? addr.port : PORT);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(PORT, host);
  });

  const protocol = tlsEnabled ? 'https' : 'http';
  const url = `${protocol}://${host}:${actualPort}`;
  console.log(`Académia server listening on ${url}${tlsEnabled ? ' (TLS)' : ''}`);

  let closingPromise: Promise<void> | null = null;
  const close = () => {
    if (closingPromise) {
      return closingPromise;
    }
    closingPromise = new Promise<void>((resolve, reject) => {
      server.close(async (closeError) => {
        try {
          await closeDatabase();
        } catch (dbError) {
          console.error('Error while closing SQLite database:', dbError);
          if (!closeError) {
            reject(dbError);
            return;
          }
        }
        if (closeError) {
          reject(closeError);
          return;
        }
        resolve();
      });
    });
    return closingPromise;
  };

  const attachSignalHandlers = options.attachSignalHandlers ?? true;
  if (attachSignalHandlers) {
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

      close()
        .then(() => process.exit(0))
        .catch((err) => {
          console.error('Error during shutdown:', err);
          process.exit(1);
        });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  }

  return { server, url, port: actualPort, tlsEnabled, close };
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  startServer().catch((error) => {
    console.error('Failed to start Académia server:', error);
    process.exit(1);
  });
}
