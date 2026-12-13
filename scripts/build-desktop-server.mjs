import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverOutDir = path.resolve(rootDir, 'src-tauri', 'resources', 'server');

async function buildDesktopServer() {
  console.log('Préparation du serveur SQLite embarqué pour Tauri...');
  fs.rmSync(serverOutDir, { recursive: true, force: true });
  fs.mkdirSync(serverOutDir, { recursive: true });

  await esbuild.build({
    entryPoints: [path.resolve(rootDir, 'server.ts')],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    packages: 'external',
    outfile: path.resolve(serverOutDir, 'server.mjs'),
    logLevel: 'info',
  });

  const drizzleSrc = path.resolve(rootDir, 'drizzle');
  const drizzleDest = path.resolve(serverOutDir, 'drizzle');
  if (!fs.existsSync(drizzleSrc)) {
    throw new Error('Dossier drizzle/ introuvable.');
  }
  fs.cpSync(drizzleSrc, drizzleDest, { recursive: true, force: true });

  const firebaseConfigSrc = path.resolve(rootDir, 'firebase-applet-config.json');
  if (fs.existsSync(firebaseConfigSrc)) {
    fs.copyFileSync(firebaseConfigSrc, path.resolve(serverOutDir, 'firebase-applet-config.json'));
  }

  const rootPkg = JSON.parse(
    fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8')
  );

  const runtimeDepNames = [
    '@libsql/client',
    'docx',
    'dotenv',
    'drizzle-orm',
    'express',
    'express-rate-limit',
    'firebase-admin',
    'pdfkit',
    'zod',
  ];

  const runtimeDeps = {};
  for (const name of runtimeDepNames) {
    const version = rootPkg.dependencies?.[name];
    if (version) {
      runtimeDeps[name] = version;
    }
  }

  fs.writeFileSync(
    path.resolve(serverOutDir, 'package.json'),
    JSON.stringify(
      {
        name: 'academia-desktop-server',
        private: true,
        type: 'module',
        dependencies: runtimeDeps,
      },
      null,
      2
    )
  );

  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(
    npmCmd,
    ['install', '--omit=dev', '--no-audit', '--no-fund'],
    {
      cwd: serverOutDir,
      stdio: 'inherit',
    }
  );

  console.log(`Serveur SQLite embarqué prêt dans ${serverOutDir}`);
}

buildDesktopServer().catch((err) => {
  console.error('Échec de la préparation du serveur bureautique :', err);
  process.exit(1);
});
