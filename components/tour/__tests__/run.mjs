// Testes da ajuda guiada, sem dependência nova: usa o esbuild que já vem com o Vite e o executor do Node.
// Uso: node components/tour/__tests__/run.mjs
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const out = mkdtempSync(path.join(tmpdir(), 'tour-'));
const names = ['motor', 'cobertura'];
await build({
  entryPoints: names.map(n => path.join(here, `${n}.test.ts`)),
  outdir: out, outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error',
  alias: { typescript: path.join(root, 'node_modules/typescript/lib/typescript.js') },
  external: [path.join(root, 'node_modules/typescript/lib/typescript.js')],
});
const run = spawnSync(process.execPath, ['--test', ...names.map(n => path.join(out, `${n}.test.cjs`))], { stdio: 'inherit', env: { ...process.env, TOUR_ROOT: root } });
rmSync(out, { recursive: true, force: true });
process.exit(run.status ?? 1);
