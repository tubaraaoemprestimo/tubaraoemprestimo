// O aplicativo não guarda no aparelho dados nem documentos de pessoas: duas contas podem usar o mesmo celular.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function montar() {
  const ouvintes: Record<string, (e: any) => void> = {}, guardados: string[] = [], apagados: string[] = [];
  const caches = {
    open: async () => ({ put: async (r: any) => { guardados.push(r.url); }, addAll: async () => {} }), match: async () => ({ antigo: true }),
    keys: async () => ['tubarao-dynamic-v8', 'tubarao-api-v8', 'tubarao-images-v8', 'outro'], delete: async (n: string) => { apagados.push(n); return true; },
  };
  const estado = { semInternet: false };
  const self: any = { addEventListener: (t: string, f: any) => { ouvintes[t] = f; }, location: { origin: 'https://app.exemplo.invalid' }, clients: { claim: async () => {} }, skipWaiting: async () => {} };
  vm.runInNewContext(fs.readFileSync(path.join(process.env.RAIZ!, 'public/sw.js'), 'utf8'), { self, caches, URL, Promise, console: { log() {}, error() {} }, fetch: async () => { if (estado.semInternet) throw new Error('sem internet'); return { ok: true, clone: () => ({}) }; } });
  const pedir = (url: string, mode = 'cors') => new Promise<any>((ok, ko) => { let respondeu = false; ouvintes.fetch({ request: { url, method: 'GET', mode }, respondWith: (p: Promise<any>) => { respondeu = true; Promise.resolve(p).then(ok, ko); } }); if (!respondeu) ok('navegador'); });
  return { ouvintes, guardados, apagados, estado, pedir };
}
const API = 'https://api.exemplo.invalid';

test('consulta da API e documento enviado não são guardados', async () => {
  const s = montar();
  for (const u of ['/api/loans', '/api/customers/x/overview', '/api/inbox/stream', '/uploads/2026-12-25/documento.jpg', '/uploads/2026-12-25/contrato.pdf']) await s.pedir(API + u);
  await new Promise(r => setTimeout(r, 5)); assert.deepEqual(s.guardados, []);
});
test('sem internet, a API falha em vez de mostrar dado antigo de outra conta', async () => {
  const s = montar(); s.estado.semInternet = true; await assert.rejects(s.pedir(`${API}/api/loans`), /sem internet/);
});
test('a página e os arquivos do aplicativo continuam funcionando sem internet', async () => {
  const s = montar(); await s.pedir('https://app.exemplo.invalid/', 'navigate'); await new Promise(r => setTimeout(r, 5)); assert.equal(s.guardados.length, 1);
  s.estado.semInternet = true; assert.deepEqual({ ...(await s.pedir('https://app.exemplo.invalid/assets/index.js')) }, { antigo: true }); assert.deepEqual({ ...(await s.pedir('https://app.exemplo.invalid/', 'navigate')) }, { antigo: true });
});
test('a atualização apaga o que as versões antigas guardaram', async () => {
  const s = montar(); let fim: any; s.ouvintes.activate({ waitUntil: (p: any) => { fim = p; } }); await fim; assert.deepEqual(s.apagados.sort(), ['tubarao-api-v8', 'tubarao-dynamic-v8', 'tubarao-images-v8']);
});
