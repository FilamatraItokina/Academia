import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const electronBin = require('electron');

const port = process.env.PORT || '3000';
const devUrl = `http://127.0.0.1:${port}`;
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const serverProc = spawn(npmCmd, ['run', 'dev'], {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    PORT: port,
    LOCAL_SINGLE_PC_MODE: 'true',
    ACADEMIA_DESKTOP_ELECTRON: 'true',
  },
});

async function waitForServer(timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${devUrl}/healthz`);
      if (res.ok) {
        return;
      }
    } catch {
      // Server still booting
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Le serveur local (${devUrl}) n'a pas répondu dans les délais.`);
}

let electronProc = null;
let cleanedUp = false;

function cleanup(exitCode = 0) {
  if (cleanedUp) {
    return;
  }
  cleanedUp = true;
  if (electronProc && !electronProc.killed) {
    electronProc.kill('SIGTERM');
  }
  if (!serverProc.killed) {
    serverProc.kill('SIGTERM');
  }
  process.exit(exitCode);
}

process.on('SIGINT', () => cleanup(0));
process.on('SIGTERM', () => cleanup(0));

serverProc.on('exit', (code) => {
  if (!cleanedUp) {
    cleanup(code ?? 0);
  }
});

waitForServer()
  .then(() => {
    electronProc = spawn(electronBin, ['.'], {
      cwd: rootDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        ACADEMIA_DEV_URL: devUrl,
        LOCAL_SINGLE_PC_MODE: 'true',
        ACADEMIA_DESKTOP_ELECTRON: 'true',
      },
    });
    electronProc.on('exit', (code) => cleanup(code ?? 0));
  })
  .catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    cleanup(1);
  });
