import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VALIDADE_MS, assinar, assinarTexto, chaveDe, chaveValida, conferirLink, desassinar, documentosNaApi, linkDoContrato } from '../documentosPrivados';

const R2 = 'https://arquivos.exemplo.test', C = 'solicitacoes/u-a/1700000000000-rg.jpg', antes = { ...process.env };
beforeEach(() => { Object.assign(process.env, { R2_PUBLIC_URL: R2, JWT_SECRET: 'segredo-de-teste', DOCUMENTOS_PRIVADOS: 'true', API_PUBLIC_URL: 'https://api.exemplo.test' }); });
afterEach(() => { for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k]; Object.assign(process.env, antes); });
const partes = (l: string) => { const u = new URL(l); return [u.pathname.replace('/api/arquivos/', ''), u.searchParams.get('u')!, u.searchParams.get('e')!, u.searchParams.get('s')!] as const; };
const saida = (user: any, corpo: any, headers = {}) => { const res: any = { json: vi.fn(), type: vi.fn(), send: vi.fn() }, original = res.json, next = vi.fn(); const req: any = { headers, body: undefined, user }; documentosNaApi(req, res, next); res.json(corpo); return { res, original, next }; };

describe('Link de documento', () => {
    it('vale 5 minutos, para um arquivo e uma pessoa', () => {
        const agora = 1_800_000_000_000, [c, u, e, s] = partes(assinar(C, 'u-a', agora));
        expect(Number(e) - agora).toBe(VALIDADE_MS); expect(VALIDADE_MS).toBe(300_000);
        expect(conferirLink(c, u, e, s, agora)).toBe('ok'); expect(conferirLink(c, u, e, s, agora + VALIDADE_MS + 1)).toBe('vencido');
        expect(conferirLink(c, 'u-b', e, s, agora)).toBe('invalido'); expect(conferirLink('solicitacoes/u-b/x.jpg', u, e, s, agora)).toBe('invalido');
        expect(conferirLink(c, u, String(Number(e) + 60000), s, agora)).toBe('invalido'); expect(conferirLink(c, u, e, '', agora)).toBe('invalido');
    });
    it('sem segredo do servidor não assina nem aceita', () => { const [c, u, e, s] = partes(assinar(C, 'u-a')); delete process.env.JWT_SECRET; expect(() => assinar(C, 'u-a')).toThrow(); expect(conferirLink(c, u, e, s)).toBe('invalido'); });
    it('só aceita pastas de documento e nunca sobe de pasta', () => {
        for (const c of [C, 'comprovantes/c1/a.pdf', 'payment-receipts/c1/a..b.png', 'uploads/2026-01-02/a.webm']) expect(chaveValida(c)).toBe(true);
        for (const c of ['', 'videos/aula.mp4', 'status/a.jpg', '../.env', 'solicitacoes/../../.env', 'uploads/../.env', 'uploads/2026-01-02/../../.env', 'uploads/2026-01-02/.env', 'solicitacoes/a/b/c.jpg', `${C}\n`, 'solicitacoes/a/%2e%2e']) expect(chaveValida(c), c).toBe(false);
    });
});

describe('Troca entre referência e link', () => {
    it('reconhece o que o banco guarda e deixa o resto em paz', () => {
        expect(chaveDe(`${R2}/${C}`)).toBe(C); expect(chaveDe('/uploads/2026-01-02/a.jpg')).toBe('uploads/2026-01-02/a.jpg'); expect(chaveDe(assinar(C, 'u-a'))).toBe(C);
        for (const v of [`${R2}/videos/aula.mp4`, 'https://outro.test/solicitacoes/a/b.jpg', `${R2}/${C} e mais`, 'data:image/png;base64,AAAA', null, 3]) expect(chaveDe(v)).toBeNull();
    });
    it('ida e volta devolve o mesmo dado, inclusive lista em texto e HTML', () => {
        const dado = { a: `${R2}/${C}`, lista: JSON.stringify([`${R2}/${C}`, '/uploads/2026-01-02/a.jpg']), html: `<img src="${R2}/${C}">`, video: `${R2}/videos/aula.mp4`, texto: 'x' };
        const fora = assinarTexto(JSON.stringify(dado), 'u-a');
        expect(fora).not.toContain(`${R2}/solicitacoes`); expect(fora.match(/\/api\/arquivos\//g)).toHaveLength(4); expect(JSON.parse(fora).video).toBe(dado.video); expect(JSON.parse(JSON.parse(fora).lista)).toHaveLength(2);
        expect(JSON.parse(desassinar(fora))).toEqual(dado); expect(desassinar(JSON.parse(fora).html.replace(/&/g, '&amp;'))).toBe(dado.html);
    });
    it('a extensão continua no caminho: as telas separam PDF, vídeo e imagem por ela', () => { expect(assinar('solicitacoes/a/contrato.pdf', 'u')).toMatch(/\.pdf\?/); });
});

describe('Respostas da API', () => {
    it('quem está logado recebe link próprio; anônimo, atendimento interno e chave desligada recebem o dado como está', () => {
        const corpo = { url: `${R2}/${C}` };
        const a = saida({ id: 'u-a' }, corpo); expect(a.next).toHaveBeenCalledOnce(); expect(a.original).not.toHaveBeenCalled(); expect(JSON.parse(a.res.send.mock.calls[0][0]).url).toMatch(/\/api\/arquivos\/solicitacoes\/u-a\/.*u=u-a&/);
        expect(saida(undefined, corpo).original).toHaveBeenCalledWith(corpo); expect(saida({ id: 'u-a' }, corpo, { 'x-wa-admin': '1' }).original).toHaveBeenCalledWith(corpo);
        expect(saida({ id: 'u-a' }, { ok: 1 }).original).toHaveBeenCalledWith({ ok: 1 });
        process.env.DOCUMENTOS_PRIVADOS = 'false'; expect(saida({ id: 'u-a' }, corpo).original).toHaveBeenCalledWith(corpo);
    });
    it('o que volta do aplicativo é guardado sem prazo', () => {
        const req: any = { headers: {}, body: { url: assinar(C, 'u-a'), n: 1, dentro: { l: [assinar(C, 'u-a')] } } }; documentosNaApi(req, { json: () => { } }, () => { });
        expect(req.body).toEqual({ url: `${R2}/${C}`, n: 1, dentro: { l: [`${R2}/${C}`] } });
    });
    it('mensagem leva endereço do aplicativo, sem arquivo nem prazo', () => { expect(linkDoContrato('p1')).toMatch(/\/#\/documento\/contrato\/p1$/); });
});
