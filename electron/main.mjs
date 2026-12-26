import { app, BrowserWindow, dialog, ipcMain, nativeImage, safeStorage, shell } from 'electron';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  isBlockedMetadataHost,
  isLoopbackHostname,
  isPlainObject,
  isSafeBrandingIconDataUrl,
  isTrustedStartupSenderUrl,
  MAX_IPC_BRANDING_NAME_LENGTH,
  MAX_SAVE_FILE_BYTES,
  normalizeRemoteServerUrl,
  sanitizeSaveFileName,
  sanitizeScopeKey,
  selectPinnedAddress,
  validateConfigPatch,
  validatePort,
  validateSecureTokenInput,
} from './security-utils.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_CACHE_FILE_BYTES = 5 * 1024 * 1024;
const REMOTE_HEALTH_TIMEOUT_MS = 4500;
const configuredServerUrl = String(process.env.ACADEMIA_SERVER_URL || '').trim();
const isSchoolServer = process.env.ACADEMIA_SERVER_MODE === 'true';
const DEFAULT_CONFIG = {
  // Les postes clients peuvent recevoir ACADEMIA_SERVER_URL à l'installation.
  // Le serveur de l'école utilise ACADEMIA_SERVER_MODE=true pour écouter sur le LAN.
  mode: configuredServerUrl ? 'lan' : 'local',
  port: 3000,
  shareOnLan: isSchoolServer,
  remoteUrl: configuredServerUrl,
  // Le premier écran affiché doit être l'inscription de l'école ou le login utilisateur,
  // jamais l'assistant de sélection/connexion à un établissement.
  askPortOnStartup: false,
};

let mainWindow = null;
let startupWindow = null;
let serverHandle = null;
let serverModuleCache = null;
let resolvedBackendUrl = '';
let resolvedActivePort = 3000;
let resolvedDbPath = '';
let configuredDbPath = '';
let resolvedDataDir = '';
let isQuitting = false;
let currentConfig = { ...DEFAULT_CONFIG };

function getConfigPath() {
  return path.join(resolvedDataDir, 'config.json');
}

function getTokenPath() {
  return path.join(resolvedDataDir, 'session.enc');
}

function getCacheDir() {
  return path.join(resolvedDataDir, 'cache');
}

function getOutboxPath() {
  return path.join(resolvedDataDir, 'outbox.json');
}

function getLocalLanUrls(port, scheme = undefined) {
  const safePort = Number.isInteger(Number(port)) && Number(port) > 0 ? Number(port) : 3000;
  const resolvedScheme =
    scheme ||
    (process.env.ACADEMIA_TLS_CERT_PATH && process.env.ACADEMIA_TLS_KEY_PATH ? 'https' : 'http');
  const interfaces = os.networkInterfaces();
  const urls = [];
  const seen = new Set();
  for (const entries of Object.values(interfaces)) {
    if (!Array.isArray(entries)) continue;
    for (const info of entries) {
      if (!info || info.internal || info.family !== 'IPv4') continue;
      if (seen.has(info.address)) continue;
      seen.add(info.address);
      urls.push(`${resolvedScheme}://${info.address}:${safePort}`);
    }
  }
  return urls;
}

function pinnedHealthRequest(parsedOrigin, pinnedRecord, timeoutMs) {
  return new Promise((resolve, reject) => {
    const isHttps = parsedOrigin.protocol === 'https:';
    const transport = isHttps ? https : http;
    const rawHost = parsedOrigin.hostname.replace(/^\[|\]$/g, '');
    const port = parsedOrigin.port ? Number(parsedOrigin.port) : isHttps ? 443 : 80;
    const isIpLiteral = net.isIP(rawHost) !== 0;

    const req = transport.request(
      {
        hostname: pinnedRecord.address,
        family: pinnedRecord.family,
        port,
        path: '/healthz',
        method: 'GET',
        timeout: timeoutMs,
        headers: {
          Host: parsedOrigin.host,
          Accept: 'application/json',
          Connection: 'close',
        },
        ...(isHttps && !isIpLiteral ? { servername: rawHost } : {}),
      },
      (res) => {
        const chunks = [];
        let total = 0;
        const maxBytes = 64 * 1024;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total <= maxBytes) {
            chunks.push(chunk);
          }
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );

    req.on('timeout', () => {
      const err = new Error('Timeout');
      err.name = 'AbortError';
      req.destroy(err);
    });
    req.on('error', reject);
    req.end();
  });
}

async function testRemoteServer(rawUrl) {
  let origin;
  try {
    origin = normalizeRemoteServerUrl(rawUrl);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Adresse du serveur invalide.',
    };
  }

  let parsedOrigin;
  let insecureHttp = false;
  let pinnedRecord;
  try {
    parsedOrigin = new URL(origin);
    const bareHost = parsedOrigin.hostname.replace(/^\[|\]$/g, '');
    const ipFamily = net.isIP(bareHost);
    const resolved =
      ipFamily !== 0
        ? [{ address: bareHost, family: ipFamily }]
        : await dns.lookup(bareHost, { all: true, verbatim: true });
    pinnedRecord = selectPinnedAddress(parsedOrigin.protocol, bareHost, resolved);
    insecureHttp =
      parsedOrigin.protocol === 'http:' && !isLoopbackHostname(pinnedRecord.address);
  } catch (err) {
    return {
      ok: false,
      url: origin,
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de valider la destination réseau du serveur.',
    };
  }

  try {
    const res = await pinnedHealthRequest(parsedOrigin, pinnedRecord, REMOTE_HEALTH_TIMEOUT_MS);
    if (res.status >= 300 && res.status < 400) {
      return { ok: false, url: origin, error: 'Le serveur a renvoyé une redirection inattendue.' };
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, url: origin, error: `Le serveur a répondu avec le code HTTP ${res.status}.` };
    }
    let data = null;
    try {
      data = JSON.parse(res.body);
    } catch {
      return { ok: false, url: origin, error: 'Cette adresse ne semble pas correspondre à un serveur Académia.' };
    }
    if (!data || data.status !== 'ok' || data.engine !== 'sqlite') {
      return { ok: false, url: origin, error: 'Cette adresse ne correspond pas à un serveur Académia valide.' };
    }
    return { ok: true, url: origin, insecureHttp };
  } catch (err) {
    const isAbort = err && err.name === 'AbortError';
    return {
      ok: false,
      url: origin,
      error: isAbort
        ? 'Délai dépassé : vérifiez que le serveur de l’école est allumé et sur le même réseau.'
        : 'Impossible de joindre le serveur. Vérifiez l’adresse IP, le port et le pare-feu du serveur.',
    };
  }
}

function buildConfigPayload(cfg = currentConfig) {
  const effectivePort = cfg.mode === 'local' ? resolvedActivePort : cfg.port;
  return {
    ...cfg,
    activePort: effectivePort,
    backendUrl: resolvedBackendUrl,
    lanUrls: cfg.mode === 'local' ? getLocalLanUrls(effectivePort) : [],
    isPackaged: app.isPackaged,
  };
}

function checkPortAvailable(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    if (port === 0) {
      resolve({ available: true });
      return;
    }
    const tester = net.createServer();
    tester.once('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        resolve({ available: false, reason: `Le port ${port} est déjà utilisé par une autre application.` });
      } else {
        resolve({ available: false, reason: err?.message || `Le port ${port} est indisponible.` });
      }
    });
    tester.once('listening', () => {
      tester.close(() => resolve({ available: true }));
    });
    tester.listen(port, host);
  });
}

async function loadConfig() {
  try {
    const raw = await fs.readFile(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw);
    const mode = parsed.mode === 'lan' ? 'lan' : 'local';
    const port =
      typeof parsed.port === 'number' &&
      Number.isInteger(parsed.port) &&
      (parsed.port === 0 || (parsed.port >= 1024 && parsed.port <= 65535))
        ? parsed.port
        : DEFAULT_CONFIG.port;
    const shareOnLan = typeof parsed.shareOnLan === 'boolean' ? parsed.shareOnLan : false;
    let remoteUrl = '';
    if (typeof parsed.remoteUrl === 'string' && parsed.remoteUrl.trim()) {
      try {
        remoteUrl = normalizeRemoteServerUrl(parsed.remoteUrl);
      } catch {
        remoteUrl = '';
      }
    }
    const askPortOnStartup =
      typeof parsed.askPortOnStartup === 'boolean'
        ? parsed.askPortOnStartup
        : DEFAULT_CONFIG.askPortOnStartup;
    currentConfig = { mode, port, shareOnLan, remoteUrl, askPortOnStartup };
  } catch {
    currentConfig = { ...DEFAULT_CONFIG };
  }
  return currentConfig;
}

async function saveConfig(patch) {
  const safePatch = validateConfigPatch(patch);
  const next = { ...currentConfig };
  if (safePatch.mode !== undefined) {
    next.mode = safePatch.mode === 'lan' ? 'lan' : 'local';
  }
  if (safePatch.port !== undefined) {
    next.port = validatePort(safePatch.port);
  }
  if (safePatch.shareOnLan !== undefined) {
    next.shareOnLan = Boolean(safePatch.shareOnLan);
  }
  if (safePatch.remoteUrl !== undefined) {
    const raw = typeof safePatch.remoteUrl === 'string' ? safePatch.remoteUrl.trim() : '';
    next.remoteUrl = raw ? normalizeRemoteServerUrl(raw) : '';
  }
  if (safePatch.askPortOnStartup !== undefined) {
    next.askPortOnStartup = Boolean(safePatch.askPortOnStartup);
  }
  if (next.mode === 'lan' && !next.remoteUrl) {
    throw new Error('Veuillez indiquer l’adresse du serveur de l’école.');
  }
  currentConfig = next;
  await fs.mkdir(resolvedDataDir, { recursive: true, mode: 0o700 });
  await fs.writeFile(getConfigPath(), JSON.stringify(currentConfig, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return currentConfig;
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (parsed.username || parsed.password) return false;
    if (isBlockedMetadataHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function isSameOrigin(targetUrl, baseUrl) {
  if (!baseUrl) return false;
  try {
    return new URL(targetUrl).origin === new URL(baseUrl).origin;
  } catch {
    return false;
  }
}

function sanitizeFileName(rawName) {
  const base = path.basename(String(rawName || 'export').trim());
  const cleaned = base.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  return cleaned || 'export';
}

function resolveWindowIcon() {
  return process.platform === 'win32'
    ? path.join(__dirname, 'icons', 'icon.ico')
    : path.join(__dirname, 'icons', 'icon.png');
}

async function stopEmbeddedBackend() {
  if (serverHandle) {
    await serverHandle.close();
    serverHandle = null;
  }
}

async function connectToConfiguredBackend(cfg) {
  resolvedDataDir = app.getPath('userData');
  await fs.mkdir(resolvedDataDir, { recursive: true });
  resolvedDbPath = path.join(resolvedDataDir, 'academia.db');

  if (cfg.mode === 'lan') {
    const check = await testRemoteServer(cfg.remoteUrl);
    if (!check.ok || !check.url) {
      throw new Error(check.error || 'Serveur de l’école inaccessible.');
    }
    await stopEmbeddedBackend();
    resolvedBackendUrl = check.url;
    try {
      const parsed = new URL(check.url);
      resolvedActivePort = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
    } catch {
      resolvedActivePort = cfg.port;
    }
    return resolvedBackendUrl;
  }

  return startEmbeddedBackend(cfg.port, Boolean(cfg.shareOnLan));
}

async function startEmbeddedBackend(requestedPort, shareOnLan = false) {
  resolvedDataDir = app.getPath('userData');
  await fs.mkdir(resolvedDataDir, { recursive: true });
  resolvedDbPath = path.join(resolvedDataDir, 'academia.db');

  if (!app.isPackaged) {
    const devUrl = (process.env.ACADEMIA_DEV_URL || `http://127.0.0.1:${requestedPort || 3000}`).replace(
      /\/+$/,
      ''
    );
    resolvedBackendUrl = devUrl;
    try {
      const parsed = new URL(devUrl);
      resolvedActivePort = Number(parsed.port || 3000);
    } catch {
      resolvedActivePort = requestedPort || 3000;
    }
    return resolvedBackendUrl;
  }

  await stopEmbeddedBackend();

  const bindHost = shareOnLan ? '0.0.0.0' : '127.0.0.1';
  process.env.NODE_ENV = 'production';
  process.env.PORT = String(requestedPort);
  process.env.ACADEMIA_DESKTOP_ELECTRON = 'true';
  process.env.ACADEMIA_ELECTRON_EMBEDDED = 'true';
  process.env.SQLITE_DB_PATH = configuredDbPath || resolvedDbPath;
  process.env.ACADEMIA_MIGRATIONS_DIR = path.join(process.resourcesPath, 'drizzle');

  if (!serverModuleCache) {
    const serverBundlePath = path.resolve(__dirname, '..', 'dist-electron', 'server.mjs');
    serverModuleCache = await import(pathToFileURL(serverBundlePath).href);
  }
  if (typeof serverModuleCache.resolveSqliteDatabasePath === 'function') {
    resolvedDbPath = serverModuleCache.resolveSqliteDatabasePath();
  }

  const distDir = path.join(process.resourcesPath, 'dist');
  serverHandle = await serverModuleCache.startServer({
    port: requestedPort,
    host: bindHost,
    embeddedDesktop: true,
    distDir,
    attachSignalHandlers: false,
  });

  // Always connect the host window via loopback (connecting to 0.0.0.0 fails on Windows)
  resolvedActivePort = serverHandle.port;
  resolvedBackendUrl = `http://127.0.0.1:${serverHandle.port}`;
  return resolvedBackendUrl;
}

function resolveSafeCacheFile(scopeKey) {
  const cacheDir = path.resolve(getCacheDir());
  const target = path.resolve(cacheDir, `${sanitizeScopeKey(scopeKey)}.json`);
  if (!target.startsWith(`${cacheDir}${path.sep}`)) {
    throw new Error('Chemin de cache invalide.');
  }
  return target;
}

function assertTrustedIpcSender(event, channelGroup) {
  const senderUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
  const senderWindow = event?.sender ? BrowserWindow.fromWebContents(event.sender) : null;
  if (channelGroup === 'startup') {
    if (!startupWindow || senderWindow !== startupWindow) {
      throw new Error('Expéditeur IPC non autorisé.');
    }
    const expectedStartupUrl = pathToFileURL(path.join(__dirname, 'startup.html')).href;
    if (!isTrustedStartupSenderUrl(senderUrl, expectedStartupUrl)) {
      throw new Error('Origine de la fenêtre de démarrage non autorisée.');
    }
    return;
  }
  if (!mainWindow || senderWindow !== mainWindow) {
    throw new Error('Expéditeur IPC non autorisé.');
  }
  if (!resolvedBackendUrl || !isSameOrigin(senderUrl, resolvedBackendUrl)) {
    throw new Error('Origine IPC non autorisée.');
  }
}

function registerIpcHandlers() {
  ipcMain.handle('startup:get-config', (event) => {
    assertTrustedIpcSender(event, 'startup');
    return buildConfigPayload();
  });
  ipcMain.handle('startup:check-port', (event, port, shareOnLan) => {
    assertTrustedIpcSender(event, 'startup');
    return checkPortAvailable(validatePort(port), Boolean(shareOnLan) ? '0.0.0.0' : '127.0.0.1');
  });
  ipcMain.handle('startup:get-lan-addresses', (event, port) => {
    assertTrustedIpcSender(event, 'startup');
    return getLocalLanUrls(validatePort(port));
  });
  ipcMain.handle('startup:test-remote', (event, url) => {
    assertTrustedIpcSender(event, 'startup');
    return testRemoteServer(url);
  });
  ipcMain.handle('startup:confirm-start', async (event, payload) => {
    assertTrustedIpcSender(event, 'startup');
    try {
      const prevMode = currentConfig.mode;
      const prevRemote = currentConfig.remoteUrl;
      const candidateMode = payload?.mode === 'lan' ? 'lan' : 'local';
      const candidatePort =
        payload?.port !== undefined ? validatePort(payload.port) : currentConfig.port;
      const candidateShare = Boolean(payload?.shareOnLan);
      const candidateRemote =
        candidateMode === 'lan' ? normalizeRemoteServerUrl(payload?.remoteUrl) : currentConfig.remoteUrl;

      if (candidateMode === 'lan') {
        const check = await testRemoteServer(candidateRemote);
        if (!check.ok) {
          return { ok: false, error: check.error || 'Serveur de l’école inaccessible.' };
        }
      } else if (app.isPackaged) {
        const availability = await checkPortAvailable(
          candidatePort,
          candidateShare ? '0.0.0.0' : '127.0.0.1'
        );
        if (!availability.available) {
          return { ok: false, error: availability.reason || 'Port déjà utilisé.' };
        }
      }

      const nextCfg = await saveConfig({
        mode: candidateMode,
        port: candidatePort,
        shareOnLan: candidateShare,
        remoteUrl: candidateRemote,
        askPortOnStartup: payload?.askPortOnStartup,
      });

      if (prevMode !== nextCfg.mode || (nextCfg.mode === 'lan' && prevRemote !== nextCfg.remoteUrl)) {
        await fs.unlink(getTokenPath()).catch(() => undefined);
      }

      await connectToConfiguredBackend(nextCfg);
      await createMainWindow();
      if (startupWindow) {
        startupWindow.close();
        startupWindow = null;
      }
      return { ok: true, url: resolvedBackendUrl, port: resolvedActivePort, mode: nextCfg.mode };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('desktop:get-backend-url', (event) => {
    assertTrustedIpcSender(event, 'desktop');
    if (!resolvedBackendUrl) {
      throw new Error("Le serveur local n'est pas encore prêt.");
    }
    return resolvedBackendUrl;
  });

  ipcMain.handle('desktop:get-info', (event) => {
    assertTrustedIpcSender(event, 'desktop');
    return {
      version: app.getVersion(),
      dbPath: resolvedDbPath,
      dataDir: resolvedDataDir,
      runtime: 'electron',
      platform: process.platform,
      arch: process.arch,
      activePort: resolvedActivePort,
    };
  });

  ipcMain.handle('desktop:get-config', (event) => {
    assertTrustedIpcSender(event, 'desktop');
    return buildConfigPayload();
  });

  ipcMain.handle('desktop:save-config', async (event, patch) => {
    assertTrustedIpcSender(event, 'desktop');
    const saved = await saveConfig(patch);
    return buildConfigPayload(saved);
  });

  ipcMain.handle('desktop:check-port', (event, port, shareOnLan) => {
    assertTrustedIpcSender(event, 'desktop');
    return checkPortAvailable(validatePort(port), Boolean(shareOnLan) ? '0.0.0.0' : '127.0.0.1');
  });

  ipcMain.handle('desktop:test-remote', (event, url) => {
    assertTrustedIpcSender(event, 'desktop');
    return testRemoteServer(url);
  });

  ipcMain.handle('desktop:apply-server-config', async (event, payload) => {
    assertTrustedIpcSender(event, 'desktop');
    try {
      const prevMode = currentConfig.mode;
      const prevRemote = currentConfig.remoteUrl;
      const prevShare = currentConfig.shareOnLan;
      const candidateMode = payload?.mode === 'lan' ? 'lan' : 'local';
      const candidatePort =
        payload?.port !== undefined ? validatePort(payload.port) : currentConfig.port;
      const candidateShare = Boolean(payload?.shareOnLan);
      const candidateRemote =
        candidateMode === 'lan' ? normalizeRemoteServerUrl(payload?.remoteUrl) : currentConfig.remoteUrl;

      if (candidateMode === 'lan') {
        const check = await testRemoteServer(candidateRemote);
        if (!check.ok) {
          return { ok: false, error: check.error || 'Serveur de l’école inaccessible.' };
        }
        const nextCfg = await saveConfig({
          mode: 'lan',
          port: candidatePort,
          shareOnLan: false,
          remoteUrl: check.url || candidateRemote,
          askPortOnStartup: payload?.askPortOnStartup,
        });
        if (prevMode !== 'lan' || prevRemote !== nextCfg.remoteUrl) {
          await fs.unlink(getTokenPath()).catch(() => undefined);
        }
        await connectToConfiguredBackend(nextCfg);
        if (mainWindow) {
          await mainWindow.loadURL(resolvedBackendUrl);
        }
        return {
          ok: true,
          requiresManualRestart: false,
          mode: 'lan',
          port: resolvedActivePort,
          url: resolvedBackendUrl,
          lanUrls: [],
        };
      }

      if (!app.isPackaged) {
        const nextCfg = await saveConfig({
          mode: 'local',
          port: candidatePort,
          shareOnLan: candidateShare,
          remoteUrl: candidateRemote,
          askPortOnStartup: payload?.askPortOnStartup,
        });
        if (prevMode !== 'local') {
          await fs.unlink(getTokenPath()).catch(() => undefined);
        }
        return {
          ok: true,
          requiresManualRestart: true,
          mode: 'local',
          port: nextCfg.port,
          url: resolvedBackendUrl,
          lanUrls: getLocalLanUrls(nextCfg.port),
          message: 'Configuration enregistrée. Elle sera appliquée dans la version installée ou au prochain démarrage.',
        };
      }

      if (prevMode === 'local' && (candidatePort !== resolvedActivePort || candidateShare !== prevShare)) {
        const check = await checkPortAvailable(
          candidatePort,
          candidateShare ? '0.0.0.0' : '127.0.0.1'
        );
        if (!check.available && candidatePort !== resolvedActivePort) {
          return { ok: false, error: check.reason || `Le port ${candidatePort} est déjà utilisé.` };
        }
      }

      const nextCfg = await saveConfig({
        mode: 'local',
        port: candidatePort,
        shareOnLan: candidateShare,
        remoteUrl: candidateRemote,
        askPortOnStartup: payload?.askPortOnStartup,
      });

      if (prevMode !== 'local') {
        await fs.unlink(getTokenPath()).catch(() => undefined);
      }

      await connectToConfiguredBackend(nextCfg);
      if (mainWindow) {
        await mainWindow.loadURL(resolvedBackendUrl);
      }
      return {
        ok: true,
        requiresManualRestart: false,
        mode: 'local',
        port: resolvedActivePort,
        url: resolvedBackendUrl,
        lanUrls: getLocalLanUrls(resolvedActivePort),
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('desktop:restart-server', async (event, rawPort) => {
    assertTrustedIpcSender(event, 'desktop');
    const port = validatePort(rawPort);
    if (!app.isPackaged) {
      await saveConfig({ mode: 'local', port });
      return {
        ok: true,
        requiresManualRestart: true,
        port,
        url: resolvedBackendUrl,
        message: 'Port enregistré. Il sera appliqué dans la version installée ou au prochain démarrage.',
      };
    }
    if (port !== resolvedActivePort) {
      const check = await checkPortAvailable(port, currentConfig.shareOnLan ? '0.0.0.0' : '127.0.0.1');
      if (!check.available) {
        return { ok: false, error: check.reason || `Le port ${port} est déjà utilisé.` };
      }
    }
    await saveConfig({ mode: 'local', port });
    await startEmbeddedBackend(port, currentConfig.shareOnLan);
    if (mainWindow) {
      await mainWindow.loadURL(resolvedBackendUrl);
    }
    return {
      ok: true,
      requiresManualRestart: false,
      port: resolvedActivePort,
      url: resolvedBackendUrl,
    };
  });

  ipcMain.handle('desktop:get-token', async (event) => {
    assertTrustedIpcSender(event, 'desktop');
    if (!safeStorage.isEncryptionAvailable()) {
      await fs.unlink(getTokenPath()).catch(() => undefined);
      return null;
    }
    try {
      const buf = await fs.readFile(getTokenPath());
      return safeStorage.decryptString(buf);
    } catch {
      return null;
    }
  });

  ipcMain.handle('desktop:set-token', async (event, token) => {
    assertTrustedIpcSender(event, 'desktop');
    const safeToken = validateSecureTokenInput(token);
    if (!safeToken || !safeStorage.isEncryptionAvailable()) {
      await fs.unlink(getTokenPath()).catch(() => undefined);
      return false;
    }
    await fs.mkdir(resolvedDataDir, { recursive: true, mode: 0o700 });
    const encrypted = safeStorage.encryptString(safeToken);
    await fs.writeFile(getTokenPath(), encrypted, { mode: 0o600 });
    return true;
  });

  ipcMain.handle('desktop:read-cache', async (event, scopeKey) => {
    assertTrustedIpcSender(event, 'desktop');
    try {
      const file = resolveSafeCacheFile(scopeKey);
      const raw = await fs.readFile(file, 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });

  ipcMain.handle('desktop:write-cache', async (event, data) => {
    assertTrustedIpcSender(event, 'desktop');
    if (!isPlainObject(data)) return false;
    const serialized = JSON.stringify(data.payload ?? null);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_CACHE_FILE_BYTES) {
      return false;
    }
    await fs.mkdir(getCacheDir(), { recursive: true, mode: 0o700 });
    const file = resolveSafeCacheFile(data.scopeKey);
    await fs.writeFile(file, serialized, { encoding: 'utf8', mode: 0o600 });
    return true;
  });

  ipcMain.handle('desktop:clear-cache', async (event, scopeKey) => {
    assertTrustedIpcSender(event, 'desktop');
    if (scopeKey === undefined || scopeKey === null || scopeKey === '') {
      await fs.rm(getCacheDir(), { recursive: true, force: true }).catch(() => undefined);
      return true;
    }
    const file = resolveSafeCacheFile(scopeKey);
    await fs.unlink(file).catch(() => undefined);
    return true;
  });

  ipcMain.handle('desktop:read-outbox', async (event) => {
    assertTrustedIpcSender(event, 'desktop');
    try {
      const raw = await fs.readFile(getOutboxPath(), 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  ipcMain.handle('desktop:write-outbox', async (event, items) => {
    assertTrustedIpcSender(event, 'desktop');
    await fs.mkdir(resolvedDataDir, { recursive: true, mode: 0o700 });
    const safeItems = Array.isArray(items) ? items : [];
    const serialized = JSON.stringify(safeItems, null, 2);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_CACHE_FILE_BYTES) {
      return false;
    }
    await fs.writeFile(getOutboxPath(), serialized, { encoding: 'utf8', mode: 0o600 });
    return true;
  });

  ipcMain.handle('desktop:set-branding', (event, branding) => {
    assertTrustedIpcSender(event, 'desktop');
    if (!mainWindow || !isPlainObject(branding)) {
      return false;
    }
    const rawName =
      typeof branding.appName === 'string'
        ? branding.appName.trim().slice(0, MAX_IPC_BRANDING_NAME_LENGTH)
        : '';
    const title = rawName ? `${rawName} — Gestion Scolaire` : 'Académia — Gestion Scolaire';
    app.setName(rawName || 'Académia');
    mainWindow.setTitle(title);

    const rawIcon = typeof branding.appIconUrl === 'string' ? branding.appIconUrl.trim() : '';
    if (process.platform !== 'darwin') {
      try {
        if (rawIcon && isSafeBrandingIconDataUrl(rawIcon)) {
          const img = nativeImage.createFromDataURL(rawIcon);
          if (!img.isEmpty()) {
            mainWindow.setIcon(img);
            return true;
          }
        }
        mainWindow.setIcon(resolveWindowIcon());
      } catch {
        // Ignore invalid image buffers cleanly
      }
    }
    return true;
  });

  ipcMain.handle('desktop:open-pdf-preview', async (event, payload) => {
    assertTrustedIpcSender(event, 'desktop');
    if (!isPlainObject(payload)) {
      throw new Error('Paramètres de prévisualisation invalides.');
    }

    const defaultFileName = sanitizeSaveFileName(payload.defaultFileName);
    const rawBytes = payload.bytes;
    let buffer;
    if (rawBytes instanceof Uint8Array) {
      buffer = Buffer.from(rawBytes);
    } else if (rawBytes instanceof ArrayBuffer) {
      buffer = Buffer.from(new Uint8Array(rawBytes));
    } else {
      throw new Error('Contenu PDF invalide.');
    }

    if (buffer.byteLength === 0 || buffer.byteLength > MAX_SAVE_FILE_BYTES) {
      throw new Error('Le PDF est vide ou dépasse la taille maximale autorisée (50 Mo).');
    }
    if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('Le fichier transmis n’est pas un PDF valide.');
    }

    const previewDir = path.join(app.getPath('temp'), 'academia-pdf-preview');
    await fs.mkdir(previewDir, { recursive: true, mode: 0o700 });
    const previewPath = path.join(previewDir, `${crypto.randomUUID()}.pdf`);
    await fs.writeFile(previewPath, buffer, { flag: 'wx', mode: 0o600 });

    const previewWindow = new BrowserWindow({
      title: `Aperçu — ${defaultFileName}`,
      width: 1120,
      height: 820,
      minWidth: 720,
      minHeight: 540,
      show: false,
      autoHideMenuBar: false,
      backgroundColor: '#f8fafc',
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    previewWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    previewWindow.webContents.on('will-navigate', (navigationEvent, url) => {
      if (url !== pathToFileURL(previewPath).href) navigationEvent.preventDefault();
    });
    previewWindow.once('ready-to-show', () => previewWindow.show());
    previewWindow.once('closed', () => {
      void fs.rm(previewPath, { force: true }).catch(() => undefined);
    });

    try {
      await previewWindow.loadURL(pathToFileURL(previewPath).href);
      if (!previewWindow.isDestroyed() && !previewWindow.isVisible()) previewWindow.show();
      return true;
    } catch (error) {
      if (!previewWindow.isDestroyed()) previewWindow.destroy();
      await fs.rm(previewPath, { force: true }).catch(() => undefined);
      throw error;
    }
  });
  ipcMain.handle('desktop:save-binary-file', async (event, payload) => {
    assertTrustedIpcSender(event, 'desktop');
    if (!isPlainObject(payload)) {
      throw new Error('Paramètres de sauvegarde invalides.');
    }

    const defaultFileName = sanitizeSaveFileName(payload.defaultFileName);
    const rawBytes = payload.bytes;
    let buffer;
    if (rawBytes instanceof Uint8Array) {
      buffer = Buffer.from(rawBytes);
    } else if (rawBytes instanceof ArrayBuffer) {
      buffer = Buffer.from(new Uint8Array(rawBytes));
    } else {
      throw new Error('Contenu binaire invalide.');
    }

    if (buffer.byteLength > MAX_SAVE_FILE_BYTES) {
      throw new Error('Le fichier dépasse la taille maximale autorisée (50 Mo).');
    }

    const ext = defaultFileName.includes('.')
      ? defaultFileName.split('.').pop()?.toLowerCase()
      : undefined;
    const filters = ext ? [{ name: ext.toUpperCase(), extensions: [ext] }] : undefined;

    const ownerWindow = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
    const result = await dialog.showSaveDialog(ownerWindow, {
      defaultPath: defaultFileName,
      filters,
    });

    if (result.canceled || !result.filePath) {
      return false;
    }

    await fs.writeFile(result.filePath, buffer, { mode: 0o600 });
    return true;
  });
}

async function createStartupWindow() {
  startupWindow = new BrowserWindow({
    title: 'Académia — Configuration du démarrage',
    width: 520,
    height: 610,
    resizable: false,
    autoHideMenuBar: true,
    icon: resolveWindowIcon(),
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'startup-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
    },
  });

  startupWindow.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });
  startupWindow.webContents.session.setPermissionCheckHandler(() => false);

  startupWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const startupUrl = pathToFileURL(path.join(__dirname, 'startup.html')).href;
  startupWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedStartupSenderUrl(url, startupUrl)) {
      event.preventDefault();
    }
  });

  startupWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  startupWindow.on('closed', () => {
    startupWindow = null;
  });

  await startupWindow.loadFile(path.join(__dirname, 'startup.html'));
}

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: 'Académia — Gestion Scolaire',
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    icon: resolveWindowIcon(),
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: false,
    },
  });

  mainWindow.webContents.session.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });
  mainWindow.webContents.session.setPermissionCheckHandler(() => false);

  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternalUrl(url) && !isSameOrigin(url, resolvedBackendUrl)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isSameOrigin(url, resolvedBackendUrl)) {
      event.preventDefault();
      if (isAllowedExternalUrl(url)) {
        void shell.openExternal(url);
      }
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(resolvedBackendUrl);
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const target = mainWindow ?? startupWindow;
    if (target) {
      if (target.isMinimized()) target.restore();
      target.focus();
    }
  });

  app.whenReady().then(async () => {
    resolvedDataDir = app.getPath('userData');
    await fs.mkdir(resolvedDataDir, { recursive: true, mode: 0o700 });
    await fs.chmod(resolvedDataDir, 0o700).catch(() => undefined);
    configuredDbPath = path.join(resolvedDataDir, 'academia.db');
    resolvedDbPath = configuredDbPath;
    await loadConfig();
    registerIpcHandlers();

    try {
      if (currentConfig.askPortOnStartup) {
        await createStartupWindow();
      } else {
        await connectToConfiguredBackend(currentConfig);
        await createMainWindow();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox(
        'Erreur de démarrage — Académia',
        `Impossible de démarrer l'application locale.\n\n${message}`
      );
      await createStartupWindow();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        if (resolvedBackendUrl) {
          void createMainWindow();
        } else {
          void createStartupWindow();
        }
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('before-quit', async (event) => {
    if (isQuitting || !serverHandle) {
      return;
    }
    event.preventDefault();
    isQuitting = true;
    try {
      await serverHandle.close();
    } catch (error) {
      console.error('Erreur lors de la fermeture du serveur SQLite:', error);
    } finally {
      serverHandle = null;
      app.quit();
    }
  });
}
