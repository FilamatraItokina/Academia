import { app, BrowserWindow, dialog, ipcMain, nativeImage, safeStorage, shell } from 'electron';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_SAVE_FILE_BYTES = 50 * 1024 * 1024;
const DEFAULT_CENTRAL_SERVER_URL =
  'https://ais-pre-pback5mnupxufntqjjnmtu-569911712810.europe-west3.run.app';
const DEFAULT_CONFIG = {
  port: 3000,
  askPortOnStartup: true,
  centralServerUrl: DEFAULT_CENTRAL_SERVER_URL,
};

let mainWindow = null;
let startupWindow = null;
let serverHandle = null;
let serverModuleCache = null;
let resolvedBackendUrl = '';
let resolvedActivePort = 3000;
let resolvedDbPath = '';
let resolvedDataDir = '';
let isQuitting = false;
let currentConfig = { ...DEFAULT_CONFIG };

function getConfigPath() {
  return path.join(resolvedDataDir, 'config.json');
}

function getTokenPath() {
  return path.join(resolvedDataDir, 'session.enc');
}

function getSchoolDevicePath() {
  return path.join(resolvedDataDir, 'school-device.enc');
}

async function readSecureFile(filePath) {
  try {
    const buf = await fs.readFile(filePath);
    if (safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(buf);
    }
    return buf.toString('utf8');
  } catch {
    return null;
  }
}

async function writeSecureFile(filePath, value) {
  if (!value) {
    await fs.unlink(filePath).catch(() => undefined);
    return true;
  }
  await fs.mkdir(resolvedDataDir, { recursive: true });
  if (safeStorage.isEncryptionAvailable()) {
    await fs.writeFile(filePath, safeStorage.encryptString(String(value)));
  } else {
    await fs.writeFile(filePath, String(value), { encoding: 'utf8', mode: 0o600 });
  }
  return true;
}

function getCacheDir() {
  return path.join(resolvedDataDir, 'cache');
}

function getOutboxPath() {
  return path.join(resolvedDataDir, 'outbox.json');
}

function sanitizeScopeKey(raw) {
  return String(raw || 'default')
    .replace(/[^a-zA-Z0-9._:-]/g, '_')
    .slice(0, 120);
}

function normalizeServerUrl(raw) {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return trimmed;
  } catch {
    return '';
  }
}

function validatePort(rawPort) {
  const port = Number(rawPort);
  if (!Number.isInteger(port) || (port !== 0 && (port < 1024 || port > 65535))) {
    throw new Error('Port invalide : choisissez 0 (automatique) ou un entier entre 1024 et 65535.');
  }
  return port;
}

function checkPortAvailable(port) {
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
    tester.listen(port, '127.0.0.1');
  });
}

async function loadConfig() {
  try {
    const raw = await fs.readFile(getConfigPath(), 'utf8');
    const parsed = JSON.parse(raw);
    const port =
      typeof parsed.port === 'number' &&
      Number.isInteger(parsed.port) &&
      (parsed.port === 0 || (parsed.port >= 1024 && parsed.port <= 65535))
        ? parsed.port
        : DEFAULT_CONFIG.port;
    const askPortOnStartup =
      typeof parsed.askPortOnStartup === 'boolean'
        ? parsed.askPortOnStartup
        : DEFAULT_CONFIG.askPortOnStartup;
    const centralServerUrl =
      typeof parsed.centralServerUrl !== 'string'
        ? DEFAULT_CENTRAL_SERVER_URL
        : parsed.centralServerUrl.trim() === ''
          ? ''
          : normalizeServerUrl(parsed.centralServerUrl) || DEFAULT_CENTRAL_SERVER_URL;
    currentConfig = { port, askPortOnStartup, centralServerUrl };
  } catch {
    currentConfig = { ...DEFAULT_CONFIG };
  }
  return currentConfig;
}

async function saveConfig(patch) {
  const next = { ...currentConfig };
  if (patch.port !== undefined) {
    next.port = validatePort(patch.port);
  }
  if (patch.askPortOnStartup !== undefined) {
    next.askPortOnStartup = Boolean(patch.askPortOnStartup);
  }
  if (patch.centralServerUrl !== undefined) {
    next.centralServerUrl =
      String(patch.centralServerUrl).trim() === ''
        ? ''
        : normalizeServerUrl(patch.centralServerUrl);
    if (String(patch.centralServerUrl).trim() !== '' && !next.centralServerUrl) {
      throw new Error('Adresse du serveur central invalide (http:// ou https:// requis).');
    }
  }
  currentConfig = next;
  await fs.mkdir(resolvedDataDir, { recursive: true });
  await fs.writeFile(getConfigPath(), JSON.stringify(currentConfig, null, 2), 'utf8');
  return currentConfig;
}

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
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

async function startEmbeddedBackend(requestedPort) {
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

  if (serverHandle) {
    await serverHandle.close();
    serverHandle = null;
  }

  process.env.NODE_ENV = 'production';
  process.env.PORT = String(requestedPort);
  process.env.ACADEMIA_DESKTOP_ELECTRON = 'true';
  process.env.ACADEMIA_ELECTRON_EMBEDDED = 'true';
  process.env.LOCAL_SINGLE_PC_MODE = 'true';
  process.env.SQLITE_DB_PATH = resolvedDbPath;
  process.env.ACADEMIA_MIGRATIONS_DIR = path.join(process.resourcesPath, 'drizzle');

  if (!serverModuleCache) {
    const serverBundlePath = path.resolve(__dirname, '..', 'dist-electron', 'server.mjs');
    serverModuleCache = await import(pathToFileURL(serverBundlePath).href);
  }

  const distDir = path.join(process.resourcesPath, 'dist');
  serverHandle = await serverModuleCache.startServer({
    port: requestedPort,
    host: '127.0.0.1',
    embeddedDesktop: true,
    distDir,
    attachSignalHandlers: false,
  });

  resolvedBackendUrl = serverHandle.url;
  resolvedActivePort = serverHandle.port;
  return resolvedBackendUrl;
}

function registerIpcHandlers() {
  ipcMain.handle('startup:get-config', () => ({ ...currentConfig }));
  ipcMain.handle('startup:check-port', (_event, port) => checkPortAvailable(Number(port)));
  ipcMain.handle('startup:confirm-start', async (_event, payload) => {
    try {
      const nextCfg = await saveConfig(payload || {});
      if (app.isPackaged) {
        const availability = await checkPortAvailable(nextCfg.port);
        if (!availability.available) {
          return { ok: false, error: availability.reason || 'Port déjà utilisé.' };
        }
      }
      await startEmbeddedBackend(nextCfg.port);
      await createMainWindow();
      if (startupWindow) {
        startupWindow.close();
        startupWindow = null;
      }
      return { ok: true, url: resolvedBackendUrl, port: resolvedActivePort };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  ipcMain.handle('desktop:get-backend-url', () => {
    if (!resolvedBackendUrl) {
      throw new Error("Le serveur local n'est pas encore prêt.");
    }
    return resolvedBackendUrl;
  });

  ipcMain.handle('desktop:get-info', () => ({
    version: app.getVersion(),
    dbPath: resolvedDbPath,
    dataDir: resolvedDataDir,
    runtime: 'electron',
    platform: process.platform,
    arch: process.arch,
    activePort: resolvedActivePort,
    centralServerUrl: currentConfig.centralServerUrl,
  }));

  ipcMain.handle('desktop:get-config', () => ({
    ...currentConfig,
    activePort: resolvedActivePort,
    backendUrl: resolvedBackendUrl,
    isPackaged: app.isPackaged,
  }));

  ipcMain.handle('desktop:save-config', async (_event, patch) => {
    const saved = await saveConfig(patch || {});
    return {
      ...saved,
      activePort: resolvedActivePort,
      backendUrl: resolvedBackendUrl,
      isPackaged: app.isPackaged,
    };
  });

  ipcMain.handle('desktop:check-port', (_event, port) => checkPortAvailable(Number(port)));

  ipcMain.handle('desktop:restart-server', async (_event, rawPort) => {
    const port = validatePort(rawPort);
    if (!app.isPackaged) {
      await saveConfig({ port });
      return {
        ok: true,
        requiresManualRestart: true,
        port,
        url: resolvedBackendUrl,
        message: 'Port enregistré. Il sera appliqué dans la version installée ou au prochain démarrage.',
      };
    }
    if (port !== resolvedActivePort) {
      const check = await checkPortAvailable(port);
      if (!check.available) {
        return { ok: false, error: check.reason || `Le port ${port} est déjà utilisé.` };
      }
    }
    await saveConfig({ port });
    await startEmbeddedBackend(port);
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

  ipcMain.handle('desktop:get-token', () => readSecureFile(getTokenPath()));
  ipcMain.handle('desktop:set-token', (_event, token) => writeSecureFile(getTokenPath(), token));
  ipcMain.handle('desktop:get-school-device', () => readSecureFile(getSchoolDevicePath()));
  ipcMain.handle('desktop:set-school-device', (_event, value) =>
    writeSecureFile(getSchoolDevicePath(), value)
  );

  ipcMain.handle('desktop:read-cache', async (_event, scopeKey) => {
    try {
      const file = path.join(getCacheDir(), `${sanitizeScopeKey(scopeKey)}.json`);
      const raw = await fs.readFile(file, 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });

  ipcMain.handle('desktop:write-cache', async (_event, data) => {
    if (!data || typeof data !== 'object') return false;
    await fs.mkdir(getCacheDir(), { recursive: true });
    const file = path.join(getCacheDir(), `${sanitizeScopeKey(data.scopeKey)}.json`);
    await fs.writeFile(file, JSON.stringify(data.payload ?? null), 'utf8');
    return true;
  });

  ipcMain.handle('desktop:clear-cache', async (_event, scopeKey) => {
    if (!scopeKey) {
      await fs.rm(getCacheDir(), { recursive: true, force: true }).catch(() => undefined);
      return true;
    }
    const file = path.join(getCacheDir(), `${sanitizeScopeKey(scopeKey)}.json`);
    await fs.unlink(file).catch(() => undefined);
    return true;
  });

  ipcMain.handle('desktop:read-outbox', async () => {
    try {
      const raw = await fs.readFile(getOutboxPath(), 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  ipcMain.handle('desktop:write-outbox', async (_event, items) => {
    await fs.mkdir(resolvedDataDir, { recursive: true });
    const safeItems = Array.isArray(items) ? items : [];
    await fs.writeFile(getOutboxPath(), JSON.stringify(safeItems, null, 2), 'utf8');
    return true;
  });

  ipcMain.handle('desktop:set-branding', (_event, branding) => {
    if (!mainWindow || !branding || typeof branding !== 'object') {
      return false;
    }
    const rawName = typeof branding.appName === 'string' ? branding.appName.trim() : '';
    const title = rawName ? `${rawName} — Gestion Scolaire` : 'Académia — Gestion Scolaire';
    mainWindow.setTitle(title);

    const rawIcon = typeof branding.appIconUrl === 'string' ? branding.appIconUrl.trim() : '';
    if (process.platform !== 'darwin') {
      try {
        if (rawIcon.startsWith('data:image/')) {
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

  ipcMain.handle('desktop:save-binary-file', async (event, payload) => {
    if (!payload || typeof payload !== 'object') {
      throw new Error('Paramètres de sauvegarde invalides.');
    }

    const defaultFileName = sanitizeFileName(payload.defaultFileName);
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

    await fs.writeFile(result.filePath, buffer);
    return true;
  });
}

async function createStartupWindow() {
  startupWindow = new BrowserWindow({
    title: 'Académia — Configuration du démarrage',
    width: 480,
    height: 520,
    resizable: false,
    autoHideMenuBar: true,
    icon: resolveWindowIcon(),
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'startup-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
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
    },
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
    await fs.mkdir(resolvedDataDir, { recursive: true });
    resolvedDbPath = path.join(resolvedDataDir, 'academia.db');
    await loadConfig();
    registerIpcHandlers();

    try {
      if (currentConfig.askPortOnStartup) {
        await createStartupWindow();
      } else {
        await startEmbeddedBackend(currentConfig.port);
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
