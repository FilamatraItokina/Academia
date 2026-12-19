import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.resolve(rootDir, 'dist-electron');

async function buildElectronServer() {
  console.log('Préparation du serveur SQLite embarqué pour Electron...');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  await esbuild.build({
    entryPoints: [path.resolve(rootDir, 'server.ts')],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    packages: 'external',
    outfile: path.resolve(outDir, 'server.mjs'),
    logLevel: 'info',
  });

  console.log(`Serveur Electron compilé dans ${outDir}`);
}

buildElectronServer().catch((err) => {
  console.error('Échec du build du serveur Electron :', err);
  process.exit(1);
});
