// Conta A sai, conta B entra no mesmo aparelho. Nada que chegue atrasado de A pode mexer na sessão de B.
import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';

const guardado = new Map<string, string>(), ouvintes: Record<string, ((e: any) => void)[]> = {}; let recargas = 0;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => { guardado.set(k, v); }, removeItem: (k: string) => { guardado.delete(k); } } });
(globalThis as any).window = { addEventListener: (t: string, f: any) => { (ouvintes[t] ??= []).push(f); }, location: { href: '', hostname: 'localhost', reload: () => { recargas++; } } };
const cracha = (id: string, n = 0) => `x.${Buffer.from(JSON.stringify({ id, n })).toString('base64url')}.x`;
type Pedido = { url: string; metodo: string; auth: string; corpo: any; responder: (status: number, data?: any) => void; cair: () => void };
const pedidos: Pedido[] = [];
axios.defaults.adapter = (config: any) => new Promise((ok, ko) => pedidos.push({ url: config.url, metodo: config.method, auth: String(config.headers.Authorization || ''), corpo: config.data && JSON.parse(config.data),
  responder: (status, data = {}) => { const r = { status, data, headers: {}, config, statusText: '' }; if (status < 400) ok(r as any); else ko(Object.assign(new Error(`HTTP ${status}`), { config, response: r, isAxiosError: true })); }, cair: () => ko(Object.assign(new Error('Network Error'), { config, isAxiosError: true })) }));
const volta = () => new Promise(ok => setTimeout(ok, 5)), ultimo = async (url: string) => { await volta(); const p = [...pedidos].reverse().find(x => x.url.endsWith(url)); assert.ok(p, `sem pedido ${url}`); return p!; };
const tokenGuardado = () => JSON.parse(guardado.get('tubarao_auth') || '{}').accessToken;
const { api } = require('../../../services/apiClient'), { conexao } = require('../../../services/conexao'); // depois de o aparelho de mentira existir
const entrar = (id: string) => (api as any).setSession(cracha(id), `renova-${id}`);
const limpo = () => { pedidos.length = 0; recargas = 0; (globalThis as any).window.location.href = ''; conexao.limpar(); };

test('renovação da conta A que termina depois da entrada de B não troca a sessão de B', async () => {
  limpo(); entrar('A'); const p = api.get('/loans'); (await ultimo('/loans')).responder(401); const r = await ultimo('/auth/refresh');
  await api.auth.signOut(); entrar('B'); r.responder(200, { accessToken: cracha('A', 1), refreshToken: 'renova-A1' }); const { data, error } = await p;
  assert.equal(data, null); assert.ok(error); assert.equal(tokenGuardado(), cracha('B')); assert.equal((api.auth.getSession() as any).access_token, cracha('B')); assert.equal(pedidos.filter(x => x.url.endsWith('/loans')).length, 1);
});
test('gravação de A recusada depois da troca não é refeita com o crachá de B', async () => {
  limpo(); entrar('A'); const p = api.post('/profile', { nome: 'A' }); const x = await ultimo('/profile'); await api.auth.signOut(); entrar('B'); x.responder(401); await p; await volta();
  assert.equal(pedidos.length, 1); assert.equal(tokenGuardado(), cracha('B'));
});
test('renovação recusada de A não encerra a sessão de B', async () => {
  limpo(); entrar('A'); const p = api.get('/loans'); (await ultimo('/loans')).responder(401); const r = await ultimo('/auth/refresh'); await api.auth.signOut(); entrar('B'); r.responder(401); await p; assert.equal(tokenGuardado(), cracha('B')); assert.equal((globalThis as any).window.location.href, '');
});
test('na mesma conta, duas consultas vencidas renovam uma vez só e as duas são refeitas', async () => {
  limpo(); entrar('A'); const a = api.get('/loans'), b = api.get('/auth/me'); await volta(); pedidos[0].responder(401); pedidos[1].responder(401); (await ultimo('/auth/refresh')).responder(200, { accessToken: cracha('A', 2), refreshToken: 'renova-A2' }); await volta();
  assert.equal(pedidos.filter(x => x.url.endsWith('/auth/refresh')).length, 1); const refeitos = pedidos.slice(3); assert.deepEqual(refeitos.map(x => x.auth), [`Bearer ${cracha('A', 2)}`, `Bearer ${cracha('A', 2)}`]); refeitos.forEach(x => x.responder(200, { ok: 1 })); assert.deepEqual([(await a).data, (await b).data], [{ ok: 1 }, { ok: 1 }]);
});
test('sessão vencida de verdade continua levando ao login', async () => {
  limpo(); entrar('A'); const p = api.get('/loans'); (await ultimo('/loans')).responder(401); (await ultimo('/auth/refresh')).responder(401); await p; assert.equal((globalThis as any).window.location.href, '/login'); assert.equal(guardado.has('tubarao_auth'), false);
});
test('queda da internet durante a renovação não encerra a sessão e fica marcada como sem resposta', async () => {
  limpo(); entrar('A'); const p = api.get('/loans'); (await ultimo('/loans')).responder(401); (await ultimo('/auth/refresh')).cair(); await p; assert.equal(tokenGuardado(), cracha('A')); assert.equal(conexao.comFalha(), true);
});
test('outra aba: troca de conta e saída recomeçam a aba antiga; renovação da mesma conta não', async () => {
  limpo(); entrar('A'); const mudou = (v: string | null) => { if (v === null) guardado.delete('tubarao_auth'); else guardado.set('tubarao_auth', JSON.stringify({ accessToken: v, refreshToken: 'r' })); ouvintes.storage.forEach(f => f({ key: 'tubarao_auth' })); };
  mudou(cracha('A', 9)); assert.equal(recargas, 0); assert.equal((api.auth.getSession() as any).access_token, cracha('A', 9)); mudou(cracha('B')); assert.equal(recargas, 1); mudou(null); assert.equal(recargas, 2);
});
test('voltar do navegador com a página guardada de outra conta recomeça', () => {
  limpo(); entrar('A'); ouvintes.pageshow.forEach(f => f({ persisted: true })); assert.equal(recargas, 0); guardado.set('tubarao_auth', JSON.stringify({ accessToken: cracha('B') })); ouvintes.pageshow.forEach(f => f({ persisted: false })); assert.equal(recargas, 0); ouvintes.pageshow.forEach(f => f({ persisted: true })); assert.equal(recargas, 1);
});
test('consulta sem resposta fica marcada até responder; recusa do servidor e consulta acessória não marcam', async () => {
  limpo(); entrar('A'); let p: any = api.get('/loans'); (await ultimo('/loans')).cair(); assert.equal(typeof (await p).error, 'string'); assert.equal(conexao.comFalha(), true);
  p = api.get('/loans'); (await ultimo('/loans')).responder(200, []); await p; assert.equal(conexao.comFalha(), false);
  p = api.get('/loans'); (await ultimo('/loans')).responder(500, { error: 'x' }); await p; assert.equal(conexao.comFalha(), false); p = api.get('/notifications'); (await ultimo('/notifications')).cair(); await p; assert.equal(conexao.comFalha(), false);
});
test('aba aberta antes do login adota a sessão da outra aba e consulta com ela; depois da saída, recomeça', async () => {
  limpo(); await api.auth.signOut(); guardado.delete('tubarao_auth'); const sem = api.get('/loans'); assert.equal((await ultimo('/loans')).auth, ''); pedidos[0].responder(401); assert.equal((await sem).data, null);
  guardado.set('tubarao_auth', JSON.stringify({ accessToken: cracha('A'), refreshToken: 'renova-A' })); ouvintes.storage.forEach(f => f({ key: 'tubarao_auth' })); assert.equal(recargas, 0);
  pedidos.length = 0; const com = api.get('/loans'); const p = await ultimo('/loans'); assert.equal(p.auth, `Bearer ${cracha('A')}`); p.responder(200, [1]); assert.deepEqual((await com).data, [1]);
  guardado.delete('tubarao_auth'); ouvintes.storage.forEach(f => f({ key: 'tubarao_auth' })); assert.equal(recargas, 1);
});
