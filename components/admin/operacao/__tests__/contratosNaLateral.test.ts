// Regra do bloco original "Contratos" na lateral da conversa. Uso: node components/admin/operacao/__tests__/run.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { Contratos360, usaContratosOriginais } from '../../../../services/operacao360';

const ESTADOS: Contratos360[] = ['carregando', 'mostrando', 'fora'];

test('promessas ligada e Cliente 360 desligado: o bloco original fica', () => {
  for (const e of ESTADOS) assert.equal(usaContratosOriginais(true, false, e, true), true);
});
test('tudo desligado: igual a antes, sem condição nova', () => {
  for (const e of ESTADOS) for (const mesmo of [true, false]) assert.equal(usaContratosOriginais(false, false, e, mesmo), true);
});
test('Cliente 360 ligado: nunca os dois blocos ao mesmo tempo, e o original volta se a ficha falhar', () => {
  assert.equal(usaContratosOriginais(true, true, 'mostrando', true), false);
  assert.equal(usaContratosOriginais(true, true, 'carregando', true), false);
  assert.equal(usaContratosOriginais(true, true, 'fora', true), true);
});
test('cadastro lido não é o do vínculo atual: não mostra contratos', () => {
  for (const cliente of [true, false]) for (const e of ESTADOS) assert.equal(usaContratosOriginais(true, cliente, e, false), false);
});
