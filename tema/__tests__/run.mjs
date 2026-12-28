// Usa o esbuild que já vem com o Vite e o executor do Node, sem dependência nova. Nenhum teste usa rede.
// Uso: node tema/__tests__/run.mjs
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), out = mkdtempSync(path.join(tmpdir(), 'tema-')), saida = path.join(out, 'controlador.test.mjs');
await build({ entryPoints: [path.join(here, 'controlador.test.ts')], outfile: saida, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }, nodePaths: [path.resolve(here, '../../node_modules')], define: { 'process.env.NODE_ENV': '"production"' } });
const run = spawnSync(process.execPath, ['--test', saida], { stdio: 'inherit' });
rmSync(out, { recursive: true, force: true });
process.exit(run.status ?? 1);
