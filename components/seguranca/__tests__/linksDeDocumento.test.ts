// Volta ao documento depois do login e troca de link vencido, sem navegador e sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';

const guardado = new Map<string, string>(), ouvintes: Record<string, (e: any) => any> = {}, abas: any[] = [], avisos: string[] = [], idas: string[] = [];
Object.assign(globalThis, {
    sessionStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => { guardado.set(k, v); }, removeItem: (k: string) => { guardado.delete(k); } },
    localStorage: { getItem: () => null, setItem() { }, removeItem() { } },
    document: { addEventListener: (t: string, f: any) => { ouvintes[t] = f; } }, alert: (t: string) => { avisos.push(t); }, Event: class { constructor(public type: string) { } },
    window: { addEventListener() { }, open: () => { const a: any = { opener: 1, fechada: false, foi: '', close() { this.fechada = true; }, location: { replace: (u: string) => { a.foi = u; } } }; abas.push(a); return a; }, location: { assign: (u: string) => { idas.push(u); } } },
});
const pedidos: any[] = []; let resposta: any = null;
require('../../../services/apiClient').api.post = async (u: string, c: any) => { pedidos.push([u, c]); return resposta; };
const { destino } = require('../../../services/destino'), { vencido } = require('../../../services/linksDeDocumento');
const link = (seg: number, n = 'a.jpg') => `https://app-api.exemplo.test/api/arquivos/solicitacoes/u/${n}?u=u&e=${Date.now() + seg * 1000}&s=x`, volta = () => new Promise(ok => setTimeout(ok, 5));
const toque = (href: string, target = '_blank') => { const a: any = { href, target }, e: any = { target: { closest: () => a }, evitado: false, preventDefault() { this.evitado = true; } }; ouvintes.click(e); return { a, e }; };
const zerar = () => { pedidos.length = abas.length = avisos.length = idas.length = 0; };

test('destino: volta uma vez, só para tela conhecida e com o papel certo', () => {
    destino.guardar('/documento/contrato/abc-1'); assert.equal(destino.tomar('CLIENT'), '/documento/contrato/abc-1'); assert.equal(destino.tomar('CLIENT'), null);
    destino.guardar('/admin/requests'); assert.equal(destino.tomar('CLIENT'), null); destino.guardar('/admin/finance-hub?tab=receipts'); assert.equal(destino.tomar('ADMIN'), '/admin/finance-hub?tab=receipts');
    for (const x of ['https://mal.test', '//mal.test', '/documento/contrato/../../admin', '/documento/contrato/a?x=1', '/admin/settings', 'javascript:alert(1)']) { destino.guardar(x); assert.equal(destino.tomar('ADMIN'), null, x); }
    guardado.set('tubarao.destino', `${Date.now()} //mal.test`); assert.equal(destino.tomar('ADMIN'), null); guardado.set('tubarao.destino', `${Date.now() - 31 * 60000} /documento/contrato/a`); assert.equal(destino.tomar('CLIENT'), null);
});
test('link com prazo abre direto; link de fora nunca é tocado', () => { zerar(); assert.equal(vencido(link(120)), false); assert.equal(vencido(link(-1)), true); assert.equal(toque(link(120)).e.evitado, false); assert.equal(toque('https://wa.me/55').e.evitado, false); assert.equal(pedidos.length, 0); });
test('link vencido: pede outro e abre na aba que o toque criou, sem ligação com a página', async () => { zerar(); const novo = link(300); resposta = { data: { url: novo }, error: null }; const { e, a } = toque(link(-60)); assert.equal(e.evitado, true); await volta(); assert.equal(pedidos[0][0], '/arquivos/-/renovar'); assert.equal(abas[0].foi, novo); assert.equal(abas[0].opener, null); assert.equal(a.href, novo); toque(link(-60), ''); await volta(); assert.deepEqual(idas, [novo]); });
test('acesso negado na renovação: fecha a aba e avisa', async () => { zerar(); resposta = { data: null, error: { error: 'x' } }; toque(link(-60)); await volta(); assert.equal(abas[0].fechada, true); assert.equal(avisos.length, 1); resposta = { data: { url: 'https://mal.test/x' }, error: null }; toque(link(-60)); await volta(); assert.equal(abas[1].foi, ''); });
test('imagem vencida troca o endereço uma vez; se não puder, a tela recebe a falha', async () => {
    zerar(); const avisado: string[] = [], m: any = { tagName: 'IMG', src: link(-60), dispatchEvent: (e: any) => { avisado.push(e.type); ouvintes.error({ target: m, stopImmediatePropagation() { avisado.push('parou'); } }); } }, novo = link(300);
    resposta = { data: { url: novo }, error: null }; ouvintes.error({ target: m, stopImmediatePropagation() { } }); await volta(); assert.equal(m.src, novo); assert.equal(pedidos.length, 1);
    m.src = link(-60, 'b.jpg'); resposta = { data: null, error: 'x' }; ouvintes.error({ target: m, stopImmediatePropagation() { } }); await volta(); assert.equal(pedidos.length, 2); assert.deepEqual(avisado, ['error']); // a segunda falha passa direto, sem laço
});
