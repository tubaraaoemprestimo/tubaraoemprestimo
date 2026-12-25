// Usa o esbuild que já vem com o Vite e o executor do Node, sem dependência nova.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), out = mkdtempSync(path.join(tmpdir(), 'operacao-')), saida = path.join(out, 'contratos.test.cjs');
await build({ entryPoints: [path.join(here, 'contratosNaLateral.test.ts')], outfile: saida, bundle: true, platform: 'node', format: 'cjs', logLevel: 'error', define: { 'import.meta.env': '{}' },
  banner: { js: "Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null,setItem(){},removeItem(){}},configurable:true});" } });
const run = spawnSync(process.execPath, ['--test', saida], { stdio: 'inherit' });
rmSync(out, { recursive: true, force: true });
process.exit(run.status ?? 1);
