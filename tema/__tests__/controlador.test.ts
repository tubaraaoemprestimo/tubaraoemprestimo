// A preferência de aparência: padrão preto, uma escolha por conta, página comercial fora, armazenamento bloqueado e outra aba.
import test from 'node:test';
import assert from 'node:assert/strict';

const guardado = new Map<string, string>(), ouvintes: Record<string, ((e: any) => void)[]> = {}, atributos: Record<string, string> = {};
let bloqueado = false, barra = '#D4AF37';
const falhar = () => { if (bloqueado) throw new Error('bloqueado'); };
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => { falhar(); return guardado.get(k) ?? null; }, setItem: (k: string, v: string) => { falhar(); guardado.set(k, v); }, removeItem: (k: string) => { guardado.delete(k); } } });
(globalThis as any).window = { addEventListener: (t: string, f: any) => { (ouvintes[t] ??= []).push(f); }, location: { hash: '#/login' } };
(globalThis as any).document = { documentElement: { getAttribute: (k: string) => atributos[k] ?? null, setAttribute: (k: string, v: string) => { atributos[k] = v; } }, querySelector: () => ({ setAttribute: (_: string, v: string) => { barra = v; } }) };
const tema = () => atributos['data-tubarao-theme'], entrar = (id: string | null) => { if (id) guardado.set('tubarao_user', JSON.stringify({ id })); else guardado.delete('tubarao_user'); };
const outraAba = (key: string | null, newValue: string | null) => { if (key && newValue !== null) guardado.set(key, newValue); ouvintes.storage.forEach(f => f({ key, newValue })); };
const { CHAVE, CHAVE_INICIO, escolherTema, paginaComercial, reavaliar, temaEscolhido } = await import('../controlador');

test('sem escolha, preto, e nada é gravado', () => {
  assert.equal(tema(), 'preto'); assert.equal(barra, '#D4AF37'); assert.equal(guardado.size, 0);
});
test('um ouvinte só para as outras abas', () => assert.equal(ouvintes.storage.length, 1));
test('escolher branco pinta, muda a barra e grava só o tema', () => {
  escolherTema('branco'); assert.equal(tema(), 'branco'); assert.equal(barra, '#FFFFFF');
  assert.deepEqual([...guardado], [[CHAVE, 'branco'], [CHAVE_INICIO, 'branco']]);
  escolherTema('preto'); assert.equal(tema(), 'preto'); assert.equal(guardado.get(CHAVE_INICIO), 'preto');
});
test('valor que não existe não muda nada', () => {
  (escolherTema as any)('azul'); assert.equal(tema(), 'preto');
  guardado.set(CHAVE, '{"quebrado'); reavaliar(); assert.equal(tema(), 'preto'); guardado.set(CHAVE, 'preto');
});
test('cada conta tem a sua, sem gravar quem é', () => {
  entrar('conta-a'); reavaliar(); escolherTema('branco'); assert.equal(tema(), 'branco');
  entrar('conta-b'); reavaliar(); assert.equal(tema(), 'preto');
  entrar(null); reavaliar(); assert.equal(tema(), 'preto');
  entrar('conta-a'); reavaliar(); assert.equal(tema(), 'branco');
  assert.ok(![...guardado.keys()].some(k => k.includes('conta-a')));
});
test('outra aba troca aqui também, e chave de outra parte é ignorada', () => {
  const minha = [...guardado.keys()].find(k => k.startsWith(CHAVE + ':') && k !== CHAVE_INICIO)!;
  outraAba(minha, 'preto'); assert.equal(temaEscolhido(), 'preto');
  outraAba('tubarao_auth', 'x'); assert.equal(temaEscolhido(), 'preto');
  outraAba(minha, 'branco'); assert.equal(temaEscolhido(), 'branco');
});
test('armazenamento bloqueado: a troca vale em memória', () => {
  bloqueado = true; escolherTema('preto'); assert.equal(tema(), 'preto'); escolherTema('branco'); assert.equal(tema(), 'branco'); bloqueado = false;
});
test('páginas comerciais ficam fora', () => {
  for (const r of ['/site', '/qualificacao', '/qualificacao/sucesso', '/funil', '/demo']) assert.ok(paginaComercial(r), r);
  for (const r of ['/', '/login', '/client/dashboard', '/admin', '/assinar/x', '/demonstracao']) assert.ok(!paginaComercial(r), r);
});
