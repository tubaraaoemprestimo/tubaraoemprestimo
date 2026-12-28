#!/usr/bin/env node
/**
 * Confere, ANTES de publicar, se o servidor novo vai subir. Só leitura: mostra o nome e a situação, nunca o valor.
 * Uso, na própria máquina do servidor: node conferir-segredos.cjs /caminho/do/.env
 * Sai com 0 se está tudo certo e com 1 se o servidor recusaria subir.
 */
const fs = require('fs');
const CONHECIDOS = ['default-secret', 'default-refresh-secret', 'trocar-por-chave-secreta-longa-e-aleatoria', 'trocar-por-outra-chave-secreta-diferente', 'secret', 'jwt-secret', 'jwt_secret', 'changeme', 'change-me', 'your-secret-key', 'sua-chave-secreta', 'undefined', 'null'];
const arquivo = process.argv[2];
if (!arquivo || !fs.existsSync(arquivo)) { console.error('Informe o caminho do .env.'); process.exit(2); }
const env = {};
for (const l of fs.readFileSync(arquivo, 'utf8').split(/\r?\n/)) { const m = /^\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(l); if (m) env[m[1]] = /^(["'`]).*\1$/.test(m[2]) ? m[2].slice(1, -1) : m[2].replace(/\s+#.*$/, ''); }
let ruim = false; const v = n => env[n];
for (const n of ['JWT_SECRET', 'JWT_REFRESH_SECRET']) {
  const s = v(n) === undefined ? 'AUSENTE' : !v(n).trim() ? 'VAZIO' : CONHECIDOS.includes(v(n).trim().toLowerCase()) ? 'VALOR DE EXEMPLO' : 'ok';
  if (s !== 'ok') ruim = true;
  console.log(`${n}: ${s}${s === 'ok' && v(n).length < 32 ? ' (curto: planeje a troca)' : ''}`);
}
if (!ruim && v('JWT_SECRET') === v('JWT_REFRESH_SECRET')) console.log('Os dois são iguais: planeje a troca.');
console.log(ruim ? 'O servidor novo NÃO vai subir com este arquivo.' : 'O servidor novo sobe com este arquivo.');
process.exit(ruim ? 1 : 0);
