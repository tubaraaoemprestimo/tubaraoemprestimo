import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

// Banco descartável e armazenamento de mentira na própria máquina. Nenhum documento real, nenhuma rede.
const URL_TESTE = process.env.OPERACAO_TESTE_DATABASE_URL, PASTA = fs.mkdtempSync(path.join(os.tmpdir(), 'uploads-'));
if (URL_TESTE) {
    if (!/@127\.0\.0\.1:\d+\/teste_/.test(URL_TESTE)) throw new Error('só banco descartável local');
    Object.assign(process.env, { DATABASE_URL: URL_TESTE, JWT_SECRET: 'segredo-de-teste', R2_PUBLIC_URL: 'https://arquivos.exemplo.test', R2_ACCOUNT_ID: 'x', R2_ACCESS_KEY_ID: 'publico', R2_SECRET_ACCESS_KEY: 'x', R2_BUCKET_NAME: 'antigo', R2_PRIVATE_BUCKET_NAME: 'privado', R2_PRIVATE_ACCESS_KEY_ID: 'privado', R2_PRIVATE_SECRET_ACCESS_KEY: 'x', UPLOADS_LEGADO_DIR: PASTA, DOCUMENTOS_PRIVADOS: 'true' });
}
const m = crypto.randomUUID().slice(0, 8), R2 = 'https://arquivos.exemplo.test';
type Obj = { corpo: Buffer; tipo: string; cache?: string };
const caixas: Record<string, Map<string, Obj>> = { antigo: new Map(), privado: new Map() }, leituras: string[] = [];

describe.skipIf(!URL_TESTE)('Documentos privados — PostgreSQL descartável e armazenamento simulado', () => {
    let s3: http.Server, app: http.Server, base = '', prisma: any, D: any; const id: Record<string, any> = {}, cracha: Record<string, string> = {};
    const ler = (url: string, quem?: string, headers: any = {}) => fetch(url.replace(/^https?:\/\/[^/]+/, base), { headers: { ...(quem ? { authorization: `Bearer ${cracha[quem]}` } : {}), ...headers } });
    const mandar = (rota: string, corpo: any, quem: string, method = 'POST') => fetch(`${base}${rota}`, { method, headers: { authorization: `Bearer ${cracha[quem]}`, 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
    const guardar = (chave: string, texto: string, tipo = 'image/jpeg', caixa = 'antigo') => { caixas[caixa].set(chave, { corpo: Buffer.from(texto), tipo }); return `${R2}/${chave}`; };

    beforeAll(async () => {
        s3 = http.createServer((req, res) => {
            const [, caixa, ...r] = decodeURIComponent(req.url!.split('?')[0]).split('/'), chave = r.join('/'), partes: Buffer[] = [], c = caixas[caixa];
            if (!c || !String(req.headers.authorization).includes(`Credential=${caixa === 'privado' ? 'privado' : 'publico'}/`)) { res.statusCode = 403; res.end('<Error><Code>AccessDenied</Code></Error>'); return; } // credencial de um não abre o outro
            req.on('data', x => partes.push(x)).on('end', () => {
                if (req.method === 'PUT') { c.set(chave, { corpo: Buffer.concat(partes), tipo: String(req.headers['content-type']), cache: String(req.headers['cache-control']) }); res.end(); return; }
                leituras.push(`${caixa}/${chave}`); const o = c.get(chave);
                if (!o) { res.statusCode = 404; res.setHeader('content-type', 'application/xml'); res.end('<Error><Code>NoSuchKey</Code></Error>'); return; }
                const f = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), i = f ? Number(f[1]) : 0, e = f?.[2] ? Number(f[2]) : o.corpo.length - 1, p = o.corpo.subarray(i, e + 1);
                if (f) { res.statusCode = 206; res.setHeader('content-range', `bytes ${i}-${e}/${o.corpo.length}`); } res.setHeader('content-type', o.tipo); res.setHeader('content-length', p.length); res.end(p);
            });
        });
        await new Promise<void>(ok => s3.listen(0, '127.0.0.1', ok)); process.env.R2_ENDPOINT = `http://127.0.0.1:${(s3.address() as any).port}`;
        vi.resetModules(); ({ prisma } = await import('../../services/prisma')); D = await import('../../services/documentosPrivados');
        const express = (await import('express')).default, auth = await import('../../middleware/auth');
        const u = async (n: string, role: string) => { const x = await prisma.user.create({ data: { name: n, email: `${n}-${m}@exemplo.test`, password: 'x', role } }); cracha[n] = auth.generateAccessToken(x); return x.id; };
        for (const [n, r] of [['A', 'CLIENT'], ['B', 'CLIENT'], ['admin', 'ADMIN'], ['restrito', 'OPERATOR']]) id[n] = await u(n, r);
        for (const n of ['A', 'B']) id[`c${n}`] = (await prisma.customer.create({ data: { name: n, cpf: `${m}${n}`, email: `${n}-${m}@exemplo.test`, phone: '0', userId: id[n] } })).id;
        id.rg = guardar(`solicitacoes/${id.A}/rg.jpg`, 'rg de A'); id.contrato = guardar(`solicitacoes/${id.admin}/contrato-${m}.pdf`, 'contrato de A', 'application/pdf'); id.video = guardar(`solicitacoes/${id.A}/casa.webm`, 'video longo', 'video/webm;codecs=vp9');
        id.pix = guardar(`solicitacoes/${id.admin}/pix-${m}.jpg`, 'pix para A'); id.comp = guardar(`comprovantes/${id.cA}/c.jpg`, 'comprovante de A'); id.html = guardar(`solicitacoes/${id.A}/x.html`, '<script>1</script>', 'text/html');
        const pedido = (n: string, d: any) => prisma.loanRequest.create({ data: { clientName: n, cpf: `${m}${n}`, email: `${n}@exemplo.test`, phone: '0', userId: id[n], customerId: id[`c${n}`], ...d } });
        const p = await pedido('A', { idCardUrl: id.rg, contractPdfUrl: id.contrato }); id.pedido = p.id;
        await prisma.loan.create({ data: { customerId: id.cA, requestId: p.id, amount: 1, installmentsCount: 1, remainingAmount: 1, startDate: new Date(), pixReceiptUrl: id.pix } });
        id.pedidoB = (await pedido('B', { idCardUrl: id.rg, selfieUrl: `/uploads/2026-01-02/dois-${m}.jpg` })).id; // B cita o RG de A no próprio pedido
        await pedido('A', { selfieUrl: `/uploads/2026-01-02/so-a-${m}.jpg`, idCardBackUrl: `/uploads/2026-01-02/dois-${m}.jpg` });
        fs.mkdirSync(path.join(PASTA, '2026-01-02')); for (const n of ['so-a', 'dois', 'cupom', 'solto']) fs.writeFileSync(path.join(PASTA, '2026-01-02', `${n}-${m}.jpg`), n);
        const inv = await prisma.investmentRecord.create({ data: { customerId: id.cA, amount: 1, createdBy: id.admin } }); id.repasse = guardar(`solicitacoes/${id.admin}/repasse-${m}.jpg`, 'repasse'); await prisma.investmentPayout.create({ data: { investmentId: inv.id, paidAt: new Date(), amount: 1, createdBy: id.admin, receiptUrl: id.repasse } });
        await prisma.coupon.create({ data: { code: `T${m}`, discount: 1, description: '', expiresAt: new Date(), imageUrl: `/uploads/2026-01-02/cupom-${m}.jpg` } });

        const x = express(); x.use(express.json()); x.use('/api', D.documentosNaApi); x.use('/uploads', D.uploadsSoPublicos, express.static(PASTA));
        x.use('/api/arquivos', (await import('../arquivos')).arquivosRouter); x.use('/api/upload', (await import('../upload')).uploadRouter); x.use('/api/loan-requests', (await import('../loanRequests')).loanRequestsRouter); x.use('/api/settings', (await import('../settings')).settingsRouter);
        x.get('/api/pedido/:id', auth.authenticate, async (q, r) => { r.json(await prisma.loanRequest.findUnique({ where: { id: String(q.params.id) } })); });
        x.put('/api/pedido/:id', auth.authenticate, async (q, r) => { r.json(await prisma.loanRequest.update({ where: { id: String(q.params.id) }, data: { selfieUrl: q.body.selfieUrl } })); });
        await new Promise<void>(ok => { app = x.listen(0, '127.0.0.1', ok) as any; }); base = `http://127.0.0.1:${(app.address() as any).port}`;
    }, 60000);
    afterAll(async () => { app?.close(); s3?.close(); await prisma?.$disconnect(); fs.rmSync(PASTA, { recursive: true, force: true }); });
    const abrir = (ref: string, quem: string, h?: any) => ler(D.assinar(D.chaveDe(ref), id[quem]), undefined, h);

    it('titular abre os próprios documentos e o que a empresa registrou para ele', async () => {
        for (const [r, t] of [['rg', 'rg de A'], ['contrato', 'contrato de A'], ['pix', 'pix para A'], ['comp', 'comprovante de A'], ['repasse', 'repasse']]) { const x = await abrir(id[r], 'A'); expect(x.status, r).toBe(200); expect(await x.text()).toBe(t); expect(x.headers.get('cache-control')).toBe('private, no-store'); expect(x.headers.get('x-content-type-options')).toBe('nosniff'); }
    });
    it('outra pessoa, operador sem papel de administração e visitante não abrem, nem com link assinado', async () => {
        for (const q of ['B', 'restrito']) for (const r of ['rg', 'contrato', 'pix', 'comp', 'repasse', 'video']) expect((await abrir(id[r], q)).status, `${q} ${r}`).toBe(403);
        const n = leituras.length, c = D.chaveDe(id.rg); expect((await ler(`${base}/api/arquivos/${c}`)).status).toBe(403); expect((await ler(`${base}/api/arquivos/${c}`, 'A')).status).toBe(403); expect(leituras.length).toBe(n); // nega antes de tocar no armazenamento
    });
    it('administração abre', async () => { for (const r of ['rg', 'contrato', 'comp']) expect((await abrir(id[r], 'admin')).status).toBe(200); });
    it('trocar pessoa, arquivo ou prazo no endereço não funciona; vencido avisa', async () => {
        const l = D.assinar(D.chaveDe(id.rg), id.B); expect((await ler(l.replace(id.B, id.A))).status).toBe(403); expect((await ler(D.assinar(D.chaveDe(id.rg), id.A).replace('rg.jpg', 'casa.webm'))).status).toBe(403);
        const v = await ler(D.assinar(D.chaveDe(id.rg), id.A, Date.now() - 301000)); expect(v.status).toBe(410); expect(await v.text()).toContain('venceu');
    });
    it('quem perdeu a conta perde o acesso no mesmo link', async () => { const u = await prisma.user.create({ data: { name: 'x', email: `x-${m}@exemplo.test`, password: 'x', role: 'ADMIN' } }), l = D.assinar(D.chaveDe(id.rg), u.id); expect((await ler(l)).status).toBe(200); await prisma.user.delete({ where: { id: u.id } }); expect((await ler(l)).status).toBe(403); });
    it('arquivo antigo sem dono no nome: abre para o único dono, fecha quando há dúvida', async () => {
        const f = (n: string) => `/uploads/2026-01-02/${n}-${m}.jpg`; expect((await abrir(f('so-a'), 'A')).status).toBe(200); expect((await abrir(f('so-a'), 'B')).status).toBe(403);
        for (const q of ['A', 'B']) { expect((await abrir(f('dois'), q)).status).toBe(403); expect((await abrir(f('solto'), q)).status).toBe(403); } expect((await abrir(f('dois'), 'admin')).status).toBe(200);
    });
    it('/uploads sem login só entrega o que é material público', async () => { for (const [n, s] of [['so-a', 404], ['dois', 404], ['solto', 404], ['cupom', 200]] as const) expect((await ler(`${base}/uploads/2026-01-02/${n}-${m}.jpg`)).status, n).toBe(s); expect((await ler(`${base}/uploads/2026-01-02/x/..%2f..%2fcupom-${m}.jpg`)).status).toBe(404); });
    it('vídeo toca por partes; arquivo que não é foto, vídeo ou PDF só baixa', async () => {
        const v = await abrir(id.video, 'A', { range: 'bytes=0-4' }); expect(v.status).toBe(206); expect(await v.text()).toBe('video'); expect(v.headers.get('content-range')).toBe('bytes 0-4/11'); expect(v.headers.get('content-type')).toBe('video/webm');
        const h = await abrir(id.html, 'A'); expect(h.headers.get('content-type')).toBe('application/octet-stream'); expect(h.headers.get('content-disposition')).toMatch(/^attachment/);
    });
    it('a API entrega link próprio, o banco guarda referência sem prazo e a volta não grava link', async () => {
        const j: any = await (await ler(`${base}/api/pedido/${id.pedido}`, 'A')).json(); expect(j.idCardUrl).toContain(`/api/arquivos/solicitacoes/${id.A}/rg.jpg?u=${id.A}`); expect(await (await ler(j.idCardUrl)).text()).toBe('rg de A');
        await mandar(`/api/pedido/${id.pedido}`, { selfieUrl: j.idCardUrl }, 'A', 'PUT'); expect((await prisma.loanRequest.findUnique({ where: { id: id.pedido } })).selfieUrl).toBe(id.rg);
        const b: any = await (await ler(`${base}/api/pedido/${id.pedidoB}`, 'B')).json(); expect((await ler(b.idCardUrl)).status).toBe(403); // citou o RG de A: recebe endereço que não abre
    });
    it('renovação confere o acesso de novo', async () => { const l = D.assinar(D.chaveDe(id.rg), id.A, Date.now() - 400000); const r: any = await (await mandar('/api/arquivos/-/renovar', { url: l }, 'A')).json(); expect((await ler(r.url)).status).toBe(200); expect((await mandar('/api/arquivos/-/renovar', { url: l }, 'B')).status).toBe(404); expect((await mandar('/api/arquivos/-/renovar', { url: 'https://outro.test/a.jpg' }, 'A')).status).toBe(404); });
    it('link estável do contrato: titular e administração sim, outro cliente não, visitante precisa entrar', async () => {
        for (const [q, s] of [['A', 200], ['admin', 200], ['B', 404], ['restrito', 404], [undefined, 401]] as const) expect((await ler(`${base}/api/arquivos/-/contrato/${id.pedido}`, q)).status, String(q)).toBe(s);
        const r: any = await (await ler(`${base}/api/arquivos/-/contrato/${id.pedido}`, 'A')).json(); expect(await (await ler(r.url)).text()).toBe('contrato de A');
    });
    it('cliente não ganha acesso citando arquivo de outra pessoa como se fosse o próprio contrato', async () => {
        for (const r of [id.contrato, id.rg, `/uploads/2026-01-02/so-a-${m}.jpg`]) expect((await mandar(`/api/loan-requests/${id.pedidoB}/contract`, { contractPdfUrl: r }, 'B', 'PUT')).status).toBe(400); expect((await mandar(`/api/loan-requests/${id.pedido}/contract`, { contractPdfUrl: id.contrato }, 'B', 'PUT')).status).toBe(403);
        const meu = guardar(`solicitacoes/${id.B}/meu.pdf`, 'de B', 'application/pdf'); expect((await mandar(`/api/loan-requests/${id.pedidoB}/contract`, { contractPdfUrl: meu }, 'B', 'PUT')).status).toBe(200); expect((await abrir(meu, 'B')).status).toBe(200); expect((await abrir(id.contrato, 'B')).status).toBe(403);
    });
    it('envio novo vai só para o privado, com a mesma referência de sempre', async () => {
        const n = caixas.antigo.size, r: any = await (await mandar('/api/upload/base64', { base64: `data:image/png;base64,${Buffer.from('novo').toString('base64')}`, filename: 'novo.png' }, 'A')).json();
        const c = D.chaveDe(r.url); expect(c).toMatch(new RegExp(`^solicitacoes/${id.A}/`)); expect(caixas.antigo.size).toBe(n); expect(caixas.privado.get(c)?.cache).toBe('private, no-store'); expect(await (await ler(r.url)).text()).toBe('novo');
    });
    it('armazenamento privado fora do ar: o envio falha, sem cair no público', async () => {
        const n = caixas.antigo.size, k = process.env.R2_PRIVATE_BUCKET_NAME; process.env.R2_PRIVATE_BUCKET_NAME = 'inexistente';
        try { expect((await mandar('/api/upload/base64', { base64: 'data:image/png;base64,AAAA' }, 'A')).status).toBe(500); expect(caixas.antigo.size).toBe(n); } finally { process.env.R2_PRIVATE_BUCKET_NAME = k; }
    });
    it('durante a mudança, o privado vem primeiro e o antigo atende o que falta', async () => { caixas.privado.set(D.chaveDe(id.rg), { corpo: Buffer.from('rg de A'), tipo: 'image/jpeg' }); leituras.length = 0; await (await abrir(id.rg, 'A')).text(); expect(leituras).toEqual([`privado/${D.chaveDe(id.rg)}`]); leituras.length = 0; await (await abrir(id.comp, 'A')).text(); expect(leituras.map(x => x.split('/')[0])).toEqual(['privado', 'antigo']); });
    it('imagem escolhida para divulgação vira cópia pública; PDF e referência de fora não', async () => {
        const url = await D.publicar(id.pix); expect(url).toMatch(/^https:\/\/arquivos\.exemplo\.test\/publico\/[\w-]+\.jpg$/); expect(caixas.antigo.get(url.replace(`${R2}/`, ''))?.corpo.toString()).toBe('pix para A'); expect(D.chaveDe(url)).toBeNull();
        await expect(D.publicar(id.contrato)).rejects.toThrow(); expect(await D.publicar('https://outro.test/a.jpg')).toBe('https://outro.test/a.jpg'); expect(await D.publicar(null)).toBeNull();
    });
    it('desligado, tudo volta a responder como antes', async () => { process.env.DOCUMENTOS_PRIVADOS = 'false'; try { expect((await abrir(id.rg, 'A')).status).toBe(404); expect((await ler(`${base}/uploads/2026-01-02/so-a-${m}.jpg`)).status).toBe(200); expect(((await (await ler(`${base}/api/pedido/${id.pedidoB}`, 'B')).json()) as any).idCardUrl).toBe(id.rg); } finally { process.env.DOCUMENTOS_PRIVADOS = 'true'; } });
});
