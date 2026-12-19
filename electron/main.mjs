import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MAX_SAVE_FILE_BYTES = 50 * 1024 * 1024;

let mainWindow = null;
let serverHandle = null;
let resolvedBackendUrl = '';
let resolvedDbPath = '';
let resolvedDataDir = '';
let isQuitting = false;

function isAllowedExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isSameOrigin(targetUrl, baseUrl) {
  if (!baseUrl) {
    return false;
  }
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
  const candidates =
    process.platform === 'win32'
      ? [path.join(__dirname, 'icons', 'icon.ico'), path.join(__dirname, 'icons', 'icon.png')]
      : [path.join(__dirname, 'icons', 'icon.png')];
  return candidates[0];
}

async function startEmbeddedBackend() {
  resolvedDataDir = app.getPath('userData');
  await fs.mkdir(resolvedDataDir, { recursive: true });
  resolvedDbPath = path.join(resolvedDataDir, 'academia.db');

  if (!app.isPackaged) {
    resolvedBackendUrl = (process.env.ACADEMIA_DEV_URL || 'http://127.0.0.1:3000').replace(
      /\/+$/,
      ''
    );
    return resolvedBackendUrl;
  }

  process.env.NODE_ENV = 'production';
  process.env.PORT = '0';
  process.env.ACADEMIA_DESKTOP_ELECTRON = 'true';
  process.env.ACADEMIA_ELECTRON_EMBEDDED = 'true';
  process.env.LOCAL_SINGLE_PC_MODE = 'true';
  process.env.SQLITE_DB_PATH = resolvedDbPath;
  process.env.ACADEMIA_MIGRATIONS_DIR = path.join(process.resourcesPath, 'drizzle');

  const serverBundlePath = path.resolve(__dirname, '..', 'dist-electron', 'server.mjs');
  const distDir = path.join(process.resourcesPath, 'dist');
  const serverModule = await import(pathToFileURL(serverBundlePath).href);

  serverHandle = await serverModule.startServer({
    port: 0,
    host: '127.0.0.1',
    embeddedDesktop: true,
    distDir,
    attachSignalHandlers: false,
  });

  resolvedBackendUrl = serverHandle.url;
  return resolvedBackendUrl;
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:get-backend-url', () => {
    if (!resolvedBackendUrl) {
      throw new Error("Le serveur local SQLite n'est pas encore prêt.");
    }
    return resolvedBackendUrl;
  });

  ipcMain.handle('desktop:get-info', () => ({
    version: app.getVersion(),
    dbPath: resolvedDbPath,
    dataDir: resolvedDataDir,
    runtime: 'electron',
    platform: process.platform,
  }));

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
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      await startEmbeddedBackend();
      registerIpcHandlers();
      await createMainWindow();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      dialog.showErrorBox(
        'Erreur de démarrage — Académia',
        `Impossible de démarrer l'application locale.\n\n${message}`
      );
      app.quit();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && resolvedBackendUrl) {
        void createMainWindow();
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
