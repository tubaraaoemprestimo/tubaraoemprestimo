// Usa o esbuild que já vem com o Vite e o executor do Node, sem dependência nova.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), out = mkdtempSync(path.join(tmpdir(), 'operacao-')), nomes = ['contratosNaLateral'], saidas = nomes.map(n => path.join(out, `${n}.test.cjs`));
await build({ entryPoints: nomes.map(n => path.join(here, `${n}.test.ts`)), outdir: out, outExtension: { '.js': '.cjs' }, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', define: { 'import.meta.env': '{}' },
  banner: { js: "Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null,setItem(){},removeItem(){}},configurable:true});globalThis.window={addEventListener(){},location:{hostname:'localhost'}};" } });
const run = spawnSync(process.execPath, ['--test', ...saidas], { stdio: 'inherit', env: { ...process.env, RAIZ: path.resolve(here, '../../../..') } });
rmSync(out, { recursive: true, force: true });
process.exit(run.status ?? 1);
