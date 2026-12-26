// Controle com valores fictícios: o verificador precisa achar cada tipo, não pode mostrar o valor e não pode acusar referência a configuração.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { examinar } from '../verificar-segredos.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), j = (...p) => p.join('');
const FALSOS = {
  'banco com senha': j('postgresql://postgres:', 'Valor9Falso@localhost:5432/x'), 'senha de banco': j('PGPASSWORD=', 'Valor9Falso psql'),
  'chave ou token': j("const API_KEY = '", 'a1'.repeat(20), "';"), 'chave de provedor': j('x = sk_', 'live_', 'A1b2'.repeat(6)),
  JWT: j('eyJ', 'a'.repeat(20), '.eyJ', 'b'.repeat(20), '.', 'c'.repeat(20)), portador: j('Authorization: Bearer ', 'Z9'.repeat(16)),
  'chave privada': j('-----BEGIN RSA PRIVATE', ' KEY-----\n', 'M'.repeat(40)), senha: j("password: '", "Valor9Falso'"),
};

test('acha cada tipo de credencial', () => {
  for (const [c, t] of Object.entries(FALSOS)) assert.deepEqual(examinar(`linha 1\n${t}`).map(x => [x.linha, x.categoria]), [[2, c]], c);
  assert.equal(examinar(j('      POSTGRES_PASSWORD: ${DB_PASSWORD:-', 'Valor9Falso}')).length, 1);
  assert.equal(examinar(j('      - AUTHENTICATION_API_KEY=', 'A1b2C3d4'.repeat(4))).length, 1);
});
test('não acusa referência a configuração nem modelo', () => {
  for (const t of ['PGPASSWORD="${POSTGRES_PASSWORD:?defina no servidor}" psql', 'const KEY = process.env.TRACKFLOW_API_TOKEN;', 'DATABASE_URL="postgresql://tubarao:SUA_SENHA_FORTE@localhost/x"', "api_key = current_setting('app.evolution_api_key')", '"webhookSecretEnvName": "EVO_PILOT_WEBHOOK_SECRET"', 'headers: { Authorization: `Bearer ${token}` }', 'TRACKFLOW_API_TOKEN=""']) assert.deepEqual(examinar(t), [], t);
});
test('numa pasta com valor plantado, avisa, sai com erro e não mostra o valor', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'segredos-'));
  try {
    const rodar = () => { const r = spawnSync(process.execPath, [path.join(RAIZ, 'scripts/verificar-segredos.mjs'), d], { encoding: 'utf8' }); return { s: r.status, t: r.stdout + r.stderr }; };
    fs.writeFileSync(path.join(d, 'limpo.js'), 'export const a = process.env.API_KEY;'); assert.equal(rodar().s, 0);
    fs.mkdirSync(path.join(d, 'assets')); fs.writeFileSync(path.join(d, 'assets/site.js'), FALSOS['chave ou token']); fs.writeFileSync(path.join(d, 'x.pem'), 'x');
    const r = rodar(); assert.equal(r.s, 1); assert.match(r.t, /assets\/site\.js:1/); assert.match(r.t, /x\.pem/); assert.ok(!r.t.includes('a1a1a1'));
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
test('nos arquivos versionados não há achado fora das pendências registradas', () => {
  const r = spawnSync(process.execPath, [path.join(RAIZ, 'scripts/verificar-segredos.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout.split('\n').filter(l => l.startsWith('NOVO')).join('\n'));
});
