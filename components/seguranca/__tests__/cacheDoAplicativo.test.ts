// O aplicativo não guarda no aparelho dados nem documentos de pessoas: duas contas podem usar o mesmo celular.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const RAIZ = process.env.RAIZ!, SITE = 'https://app.exemplo.invalid', API = 'https://api.exemplo.invalid';
const HTML = '<link rel="stylesheet" href="/assets/index-novo.css"><script type="module" src="/assets/index-novo.js"></script>';
type Guardado = Map<string, Response>;

function montar(antes: Record<string, string[]> = {}) {
  const ouvintes: Record<string, (e: any) => void> = {}, gavetas = new Map<string, Guardado>(), pedidos: { url: string; cache?: string }[] = [];
  const estado = { semInternet: false, limpezaFalha: false, cabecalho: {} as Record<string, string>, rotulo: 'rede' };
  const abs = (r: any) => new URL(typeof r === 'string' ? r : r.url, `${SITE}/`).href;
  const rede = async (r: any, o: any = {}) => {
    const url = abs(r); pedidos.push({ url, cache: o.cache }); if (estado.semInternet) throw new TypeError('sem internet');
    const pagina = /\/(?:index\.html)?(?:\?.*)?$/.test(url);
    return new Response(pagina ? HTML : `${estado.rotulo} ${url}`, { headers: { 'content-type': pagina ? 'text/html' : /\.js$/.test(url) ? 'text/javascript' : 'application/octet-stream', ...estado.cabecalho } });
  };
  const gaveta = (m: Guardado) => ({ put: async (r: any, x: Response) => { m.set(abs(r), x); }, match: async (r: any) => m.get(abs(r))?.clone(), keys: async () => [...m.keys()].map(url => ({ url })), delete: async (r: any) => m.delete(abs(r)),
    add: async (r: any) => { m.set(abs(r), await rede(r)); }, addAll: async (l: any[]) => { for (const r of l) m.set(abs(r), await rede(r)); } });
  const caches = {
    open: async (n: string) => { if (!gavetas.has(n)) gavetas.set(n, new Map()); return gaveta(gavetas.get(n)!); }, keys: async () => [...gavetas.keys()],
    match: async (r: any) => { for (const m of gavetas.values()) { const x = m.get(abs(r)); if (x) return x.clone(); } return undefined; },
    delete: async (n: string) => { if (estado.limpezaFalha) throw new Error('recusado pelo navegador'); return gavetas.delete(n); },
  };
  for (const [n, urls] of Object.entries(antes)) gavetas.set(n, new Map(urls.map(u => [u, new Response(`conta A ${u}`)])));
  const self: any = { addEventListener: (t: string, f: any) => { ouvintes[t] = f; }, location: { origin: SITE }, clients: { claim: async () => {} }, skipWaiting: async () => {} };
  vm.runInNewContext(fs.readFileSync(path.join(RAIZ, 'public/sw.js'), 'utf8'), { self, caches, URL, Promise, Object, console: { log() {}, error() {} }, fetch: rede });
  const ciclo = async (t: string) => { let fim: any; ouvintes[t]({ waitUntil: (p: any) => { fim = p; } }); await fim; };
  /** O que a página recebe. Sem interceptação, o navegador vai direto à rede. */
  const pedir = async (url: string, o: any = {}) => {
    const request = { url, method: 'GET', mode: 'cors', destination: '', headers: new Headers(o.headers), ...o }; let p: any, extra: any; ouvintes.fetch({ request, respondWith: (x: any) => { p = x; }, waitUntil: (x: any) => { extra = x; } });
    const r = await (p ?? rede(request)); await extra; await new Promise(ok => setTimeout(ok, 5)); return { texto: await r.text(), interceptado: !!p };
  };
  const guardados = () => [...gavetas.values()].flatMap(m => [...m.keys()]).sort();
  return { estado, pedir, ciclo, guardados, gavetas, pedidos };
}
const PRIVADOS = [`${API}/api/loans`, `${API}/api/customers/x/overview`, `${API}/uploads/2026-12-25/documento.jpg`, `${API}/uploads/2026-12-25/contrato.pdf`, `${SITE}/api/loans`, `${SITE}/uploads/2026-12-25/rosto.png`, 'https://terceiro.exemplo.invalid/foto.png'];

test('consulta, documento, imagem de cliente e endereço de terceiro não são guardados', async () => {
  const s = montar(); for (const u of PRIVADOS) await s.pedir(u); assert.deepEqual(s.guardados(), []);
});
test('sem internet, dado privado falha mesmo que a versão antiga o tenha guardado', async () => {
  const s = montar({ 'tubarao-dynamic-v8': PRIVADOS, 'tubarao-images-v8': PRIVADOS }); s.estado.semInternet = true;
  for (const u of PRIVADOS) await assert.rejects(s.pedir(u), /sem internet/, u);
});
test('documento ignora a cópia que o próprio navegador guardou por um ano', async () => {
  const s = montar(); await s.pedir(`${API}/uploads/2026-12-25/documento.jpg`); assert.equal(s.pedidos.at(-1)!.cache, 'no-store');
});
test('atualizar apaga o que era privado e leva para a versão nova o que é público', async () => {
  const publicos = [`${SITE}/assets/index-antigo.js`, `${SITE}/Logo.png`, 'https://fonts.gstatic.com/x.woff2'];
  const s = montar({ 'tubarao-static-v8': [publicos[0]], 'tubarao-images-v8': [publicos[1], ...PRIVADOS], 'tubarao-dynamic-v8': [`${SITE}/?token=segredo`, ...PRIVADOS], 'tubarao-api-v8': [publicos[2]], outro: [`${SITE}/preferencia.png`] });
  await s.ciclo('install'); await s.ciclo('activate');
  for (const u of PRIVADOS) assert.ok(!s.guardados().includes(u), u); assert.ok(!s.guardados().some(u => u.includes('token')));
  for (const u of publicos) assert.ok(s.guardados().includes(u), u);
  assert.ok(![...s.gavetas.keys()].some(n => /tubarao-.*-v8/.test(n))); assert.ok(s.gavetas.has('outro'));
});
test('se o navegador recusar a limpeza, nada privado volta e a próxima abertura tenta de novo', async () => {
  const s = montar({ 'tubarao-dynamic-v8': PRIVADOS }); s.estado.limpezaFalha = true; await s.ciclo('install'); await s.ciclo('activate');
  assert.ok(s.gavetas.has('tubarao-dynamic-v8')); s.estado.semInternet = true; for (const u of PRIVADOS) await assert.rejects(s.pedir(u), /sem internet/);
  s.estado.limpezaFalha = false; await s.pedir(`${SITE}/`, { mode: 'navigate' }); assert.ok(!s.gavetas.has('tubarao-dynamic-v8'));
});
test('instalado, abre sem internet com os arquivos da mesma versão', async () => {
  const s = montar(); await s.ciclo('install'); await s.ciclo('activate'); s.estado.semInternet = true;
  assert.equal((await s.pedir(`${SITE}/?x=1`, { mode: 'navigate' })).texto, HTML);
  for (const u of ['/assets/index-novo.js', '/assets/index-novo.css', '/Logo.png', '/manifest.json']) assert.match((await s.pedir(SITE + u)).texto, /^rede/, u);
});
test('endereço com parâmetros não fica guardado, só a página', async () => {
  const s = montar(); await s.pedir(`${SITE}/?token=segredo`, { mode: 'navigate' }); assert.deepEqual(s.guardados(), [`${SITE}/index.html`]);
});
test('resposta marcada como privada e página no lugar de arquivo não entram', async () => {
  const s = montar(); s.estado.cabecalho = { 'cache-control': 'private' }; await s.pedir(`${SITE}/assets/a.js`); s.estado.cabecalho = { 'content-type': 'text/html' }; await s.pedir(`${SITE}/assets/b.js`); assert.deepEqual(s.guardados(), []);
});
test('vídeo em partes e consulta ao vivo ficam com o navegador', async () => {
  const s = montar(); assert.equal((await s.pedir(`${API}/uploads/a/v.mp4`, { destination: 'video' })).interceptado, false); assert.equal((await s.pedir(`${API}/api/inbox/stream`)).interceptado, false);
});
test('o servidor marca consulta e arquivo enviado como não guardáveis, e nenhuma rota de arquivo volta a ser pública', () => {
  const f = fs.readFileSync(path.join(RAIZ, 'backend/src/server.ts'), 'utf8'), regra = f.indexOf("app.use(['/api', '/uploads']");
  assert.match(f.slice(regra, regra + 160), /'Cache-Control', 'private, no-store'/); assert.ok(regra < f.indexOf("app.get('/uploads/") && regra < f.indexOf("app.use('/api/auth'")); assert.doesNotMatch(f, /public, max-age/); assert.match(f, /'uploads'\), \{ cacheControl: false \}/);
});
