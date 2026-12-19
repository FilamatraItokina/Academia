import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import https from 'node:https';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverOutDir = path.resolve(rootDir, 'src-tauri', 'resources', 'server');
const nodeVersion = process.env.ACADEMIA_NODE_VERSION || '22.23.4';

function targetTriple() {
  return (process.env.TAURI_ENV_TARGET_TRIPLE || process.env.TARGET || `${process.arch}-${process.platform}`).toLowerCase();
}

function nodeArtifactForTarget(target) {
  const arch = target.includes('aarch64') || target.includes('arm64') ? 'arm64' : 'x64';
  if (target.includes('windows') || target.includes('win32')) {
    return { file: `node-v${nodeVersion}-win-${arch}.zip`, executable: 'node.exe', archiveType: 'zip' };
  }
  if (target.includes('darwin') || target.includes('macos')) {
    return { file: `node-v${nodeVersion}-darwin-${arch}.tar.gz`, executable: 'bin/node', archiveType: 'tar.gz' };
  }
  if (target.includes('linux') || target.includes('gnu')) {
    return { file: `node-v${nodeVersion}-linux-${arch}.tar.gz`, executable: 'bin/node', archiveType: 'tar.gz' };
  }
  throw new Error(`Plateforme Tauri non prise en charge pour le runtime Node.js: ${target}`);
}

function download(url, destination) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        download(new URL(response.headers.location, url).toString(), destination).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`Téléchargement impossible (${response.statusCode}): ${url}`));
        return;
      }
      const output = fs.createWriteStream(destination);
      response.pipe(output);
      output.on('finish', () => output.close(resolve));
      output.on('error', reject);
    });
    request.on('error', reject);
  });
}

async function bundleNodeRuntime() {
  const target = targetTriple();
  const artifact = nodeArtifactForTarget(target);
  const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'academia-node-'));
  const archivePath = path.join(runtimeDir, artifact.file);
  const extractedDir = path.join(runtimeDir, 'extracted');
  fs.mkdirSync(extractedDir);
  const archiveUrl = `https://nodejs.org/dist/v${nodeVersion}/${artifact.file}`;

  console.log(`Téléchargement du runtime Node.js ${nodeVersion} pour ${target}...`);
  await download(archiveUrl, archivePath);
  const extractionArgs = artifact.archiveType === 'tar.gz'
    ? ['-xzf', archivePath, '-C', extractedDir, '--strip-components=1']
    : ['-xf', archivePath, '-C', extractedDir, '--strip-components=1'];
  execFileSync('tar', extractionArgs, { stdio: 'inherit' });

  const source = path.join(extractedDir, artifact.executable);
  const destination = path.join(serverOutDir, artifact.executable.endsWith('.exe') ? 'node.exe' : 'node');
  if (!fs.existsSync(source)) throw new Error(`Runtime Node.js extrait introuvable: ${source}`);
  fs.copyFileSync(source, destination);
  if (!destination.endsWith('.exe')) fs.chmodSync(destination, 0o755);
  fs.rmSync(runtimeDir, { recursive: true, force: true });
  console.log(`Runtime Node.js embarqué: ${destination}`);
}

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
  if (!fs.existsSync(drizzleSrc)) throw new Error('Dossier drizzle/ introuvable.');
  fs.cpSync(drizzleSrc, path.resolve(serverOutDir, 'drizzle'), { recursive: true, force: true });

  const firebaseConfigSrc = path.resolve(rootDir, 'firebase-applet-config.json');
  if (fs.existsSync(firebaseConfigSrc)) fs.copyFileSync(firebaseConfigSrc, path.resolve(serverOutDir, 'firebase-applet-config.json'));

  const rootPkg = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8'));
  const runtimeDepNames = ['@libsql/client', 'docx', 'dotenv', 'drizzle-orm', 'express', 'express-rate-limit', 'firebase-admin', 'pdfkit', 'zod'];
  const runtimeDeps = {};
  for (const name of runtimeDepNames) {
    const version = rootPkg.dependencies?.[name];
    if (version) runtimeDeps[name] = version;
  }
  fs.writeFileSync(path.resolve(serverOutDir, 'package.json'), JSON.stringify({
    name: 'academia-desktop-server', private: true, type: 'module', dependencies: runtimeDeps,
  }, null, 2));

  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  execFileSync(npmCmd, ['install', '--omit=dev', '--no-audit', '--no-fund'], { cwd: serverOutDir, stdio: 'inherit' });
  await bundleNodeRuntime();
  console.log(`Serveur SQLite desktop prêt dans ${serverOutDir}`);
}

buildDesktopServer().catch((err) => {
  console.error('Échec de la préparation du serveur bureautique :', err);
  process.exit(1);
});
