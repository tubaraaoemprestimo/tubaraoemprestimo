// Comprovantes em aberto, vínculo da conta, Pix manual, identificação da empresa, rascunho e teste de notificação, com as rotas reais e
// PostgreSQL local descartável (teste_*). InfinitePay, WhatsApp, e-mail e push são simulados em 127.0.0.1: nada sai para a rede.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import jwt from 'jsonwebtoken';
import webpush from 'web-push';
import { randomUUID } from 'crypto';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { limpar } from '../../services/operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, ligar, URL_TESTE, variaveisDeTeste } from '../../services/operacao360/__tests__/ambiente';

vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });
const AGORA = new Date('2027-03-10T15:00:00Z'), DIA = 864e5, em = (dias: number) => new Date(+AGORA + dias * DIA);
const DINHEIRO = ['loans', 'installments', 'transactions', 'payment_charges', 'payment_receipts', 'payment_promises', 'collection_dispatches'];
const LINK = 'https://checkout.infinitepay.io/simulado/1', CNPJ_FIXO = /61\.?086\.?937/;

describe.skipIf(!URL_TESTE)('Sete pendências — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', rede: any, evo: any, ip: any, ipUrl = '', k = 0;
    const pagos = new Map<string, any>(), pushes: any[] = []; let falhaPush: any = null, ipFora = false;
    const chave = () => `chave-${++k}-xxxx`;
    const pedir = async (quem: string | null, metodo: string, rota: string, corpo?: any) => {
        const r = await fetch(base + rota, { method: metodo, headers: { 'content-type': 'application/json', connection: 'close', 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile', 'cf-connecting-ip': `10.9.0.${k % 250}`, ...(quem && { authorization: `Bearer ${jwt.sign({ id: quem, email: `${quem}@exemplo.invalid`, name: quem, role: quem.startsWith('adm') ? 'ADMIN' : 'CLIENT' }, process.env.JWT_SECRET!)}` }) }, body: metodo === 'GET' ? undefined : JSON.stringify(corpo ?? {}) });
        const x = await r.text(); let j: any = x; try { j = JSON.parse(x); } catch { /* texto */ } return { s: r.status, j, txt: x };
    };
    const foto = async (ts = DINHEIRO) => { const s: any = {}; for (const t of ts) s[t] = (await db.$queryRawUnsafe(`SELECT count(*)::int n, md5(coalesce(string_agg(x::text,'|' ORDER BY x::text),'')) h FROM ${t} x`))[0]; return s; };
    const conta = (id: string, p: any = {}) => db.user.create({ data: { id, name: `Conta ${id}`, email: `${id}@exemplo.invalid`, password: 'x', role: id.startsWith('adm') ? 'ADMIN' : 'CLIENT', createdAt: em(-300), ...p } });
    const ficha = (id: string, userId: string | null, p: any = {}) => db.customer.create({ data: { id, userId, name: `Pessoa ${id}`, cpf: `REG_${id}`, email: `${id}@exemplo.invalid`, phone: '11955550001', joinedAt: em(-300), ...p } });
    const contrato = async (id: string, customerId: string, userId: string | null, p: any = {}) => {
        await db.loanRequest.create({ data: { id: `req-${id}`, userId, customerId, clientName: 'x', cpf: '00000000000', email: 'x@exemplo.invalid', phone: '11955550001', amount: 1000, status: 'APPROVED', profileType: p.perfil || 'CLT' } });
        await db.loan.create({ data: { id, customerId, requestId: `req-${id}`, amount: 1000, principalAmount: 1000, remainingAmount: 1000, installmentsCount: 1, totalInstallments: 1, status: p.status || 'ACTIVE', startDate: em(-60), createdAt: em(-60), interestRate: 30 } });
    };
    const parcela = (id: string, loanId: string, dias: number, p: any = {}) => db.installment.create({ data: { id, loanId, amount: 300, dueDate: em(dias), status: dias < 0 ? 'LATE' : 'OPEN', createdAt: em(-60), ...p } });
    const envio = (id: string, installmentId: string, customerId: string, p: any = {}) => db.paymentReceipt.create({ data: { id, installmentId, customerId, receiptUrl: `/uploads/${id}.png`, amount: 300, status: 'PENDING', createdAt: em(-2), ...p } });
    const cobranca = (id: string, p: any = {}) => db.paymentCharge.create({ data: { id, customerId: 'c-ana', loanId: 'l1', installmentId: 'p1', chargeType: 'INTEREST_ONLY', description: 'x', amountCents: 30000, status: 'PAYMENT_LINK_CREATED', checkoutUrl: LINK, createdAt: em(-3), expiresAt: em(3), ...p } });
    const config = (m: Record<string, string>) => Promise.all(Object.entries(m).map(([key, value]) => db.systemSetting.upsert({ where: { key }, create: { key, value }, update: { value } })));
    const U = 'https://arquivos.exemplo.invalid/x.pdf', pedido = (x: any = {}) => ({ clientName: 'Ana Fictícia', cpf: '529.982.247-25', email: 'ana@exemplo.invalid', phone: '11955550001', amount: 1000, profileType: 'CLT', income: 3000, contactTrust1Name: 'Um', contactTrust1: '11955550011', contactTrust2Name: 'Dois', contactTrust2: '11955550012', selfieUrl: U, idCardUrl: U, idCardBackUrl: U, proofOfAddressUrl: U, signatureUrl: U, videoSelfieUrl: U, videoHouseUrl: U, workCardUrl: U, ...x });
    const automatico = (sim: boolean) => { if (sim) process.env.INFINITEPAY_HANDLE = 'conta-ficticia'; else delete process.env.INFINITEPAY_HANDLE; };

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url);
        ip = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }).on('end', () => { res.setHeader('content-type', 'application/json'); if (ipFora) { res.statusCode = 503; res.end('{}'); return; } const c = b ? JSON.parse(b) : {}; res.end(JSON.stringify(req.url === '/links' ? { url: LINK } : pagos.get(c.order_nsu) || { success: true, paid: false })); }); });
        await new Promise<void>(ok => ip.listen(0, '127.0.0.1', ok)); ipUrl = `http://127.0.0.1:${ip.address().port}`;
        Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_ficticia', RESEND_API_KEY: 're_ficticia', WA_SEND_MIN_GAP_MS: '0', WA_SEND_MAX_GAP_MS: '0', INFINITEPAY_HANDLE: 'conta-ficticia', INFINITEPAY_API_URL: ipUrl, INFINITEPAY_WEBHOOK_URL: 'https://exemplo.invalid/aviso', INFINITEPAY_REDIRECT_URL: 'https://exemplo.invalid/volta', VAPID_SUBJECT: 'mailto:x@exemplo.invalid', PUBLIC_BASE_URL: 'https://api.exemplo.invalid' });
        const v = webpush.generateVAPIDKeys(); process.env.VAPID_PUBLIC_KEY = v.publicKey; process.env.VAPID_PRIVATE_KEY = v.privateKey;
        vi.spyOn(webpush, 'sendNotification').mockImplementation(async (s: any, corpo: any) => { pushes.push({ endpoint: s.endpoint, corpo: JSON.parse(corpo) }); if (falhaPush) throw falhaPush; return { statusCode: 201 } as any; });
        for (const k of ['ADMIN_EMAIL', 'SMTP_USER', 'SMTP_PASS', 'LOGIN_REQUIRE_LOCATION', 'PIX_KEY']) delete process.env[k];
        db = new PrismaClient(); (globalThis as any).prisma = db; vi.useFakeTimers({ toFake: ['Date'], now: AGORA }); for (const n of ['log', 'warn'] as const) vi.spyOn(console, n).mockImplementation(() => {});
        // As mesmas rotas do servidor, lidas de server.ts.
        const a = express(); a.use(express.json({ limit: '5mb' })); const fonte = fs.readFileSync(path.join(__dirname, '../../server.ts'), 'utf8'), de = new Map<string, [string, string]>();
        for (const m of fonte.matchAll(/^import (\w+)?,?\s*(?:\{([^}]+)\})?\s*from '(\.\/routes\/[^']+)';/gm)) { if (m[1]) de.set(m[1], [m[3], 'default']); for (const n of (m[2] || '').split(',')) if (n.trim()) de.set(n.trim(), [m[3], n.trim()]); }
        for (const m of fonte.matchAll(/^app\.use\('(\/api\/[^']+)', (?:express\.raw\([^)]*\), )?(\w+)\);/gm)) { const o = de.get(m[2]); if (o) a.use(m[1], require(path.join(__dirname, '../..', o[0]))[o[1]]); }
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    });
    beforeEach(async () => {
        vi.setSystemTime(AGORA); await limpar(db); ligar('OPERACAO_360', 'CLIENTE_360_PAINEL'); pagos.clear(); pushes.length = 0; falhaPush = null; ipFora = false; evo.chamadas.length = 0; automatico(true);
        for (const id of ['adm', 'adm2', 'ana', 'bia']) await conta(id); await ficha('c-ana', 'ana'); await ficha('c-bia', 'bia'); await config({ monthlyInterestRate: '30' });
    });
    afterAll(async () => { vi.useRealTimers(); srv?.closeAllConnections(); srv?.close(); ip?.closeAllConnections(); ip?.close(); await evo?.fechar(); rede?.restaurar(); vi.restoreAllMocks(); await db?.$disconnect(); });

    describe('P01 comprovantes em aberto', () => {
        const abertos = async () => (await pedir('adm', 'GET', '/api/payment-receipts/abertos')).j.items as any[], classe = async () => Object.fromEntries((await abertos()).map(i => [i.id, i.classe]));
        beforeEach(async () => { await contrato('l1', 'c-ana', 'ana'); await parcela('p1', 'l1', 9); });

        it('classifica cada caso pelo fato, com o valor exigido na data do envio, e consultar não grava', async () => {
            await contrato('l2', 'c-ana', 'ana'); await parcela('p2', 'l2', -5); await envio('r-atraso', 'p2', 'c-ana', { amount: 430, createdAt: em(-2) }); await envio('r-hoje', 'p2', 'c-ana', { amount: 470, createdAt: em(-1) });
            await envio('r-cent', 'p1', 'c-ana', { amount: 299.99, createdAt: em(-9) }); await envio('r-ok', 'p1', 'c-ana', { createdAt: em(-8) }); await envio('r-copia', 'p1', 'c-ana', { createdAt: new Date(+em(-8) + 3600e3) }); await envio('r-sem', 'p1', 'c-ana', { amount: null, createdAt: em(-7) }); await envio('r-outro', 'p1', 'c-bia', { createdAt: em(-6) }); await envio('r-pago', 'p1', 'c-ana', { status: 'APPROVED' });
            const antes = await foto(), i = await abertos(); expect(Object.fromEntries(i.map(x => [x.id, x.classe]))).toEqual({ 'r-atraso': 'SEM_REFERENCIA', 'r-hoje': 'DIVERGENCIA_VALOR', 'r-cent': 'DIVERGENCIA_VALOR', 'r-ok': 'SEM_REFERENCIA', 'r-copia': 'POSSIVEL_DUPLICIDADE', 'r-sem': 'SEM_VALOR', 'r-outro': 'DIVERGENCIA_CONTRATO' });
            // 300 de juros + 7% de 1.000 + 3 dias a R$ 20 no dia do envio, e não o valor de hoje (5 dias).
            expect(i.find(x => x.id === 'r-atraso')).toMatchObject({ referencia: 'r-atra', exigidoCentavos: 43000, informadoCentavos: 43000, contratoFinal: 'l2', parcelaStatus: 'LATE', cliente: 'Pessoa c-ana' }); expect(i.find(x => x.id === 'r-hoje').exigidoCentavos).toBe(45000);
            await abertos(); expect(await foto()).toEqual(antes); expect(pushes.length + evo.chamadas.length).toBe(0);
        });
        it('cobrança online criada depois do envio não vira referência de um pagamento antigo', async () => { await envio('r1', 'p1', 'c-ana', { createdAt: em(-20) }); await cobranca('cob1'); expect(await classe()).toEqual({ r1: 'SEM_REFERENCIA' }); });
        it('parcela paga segue na conciliação antiga e não aparece aqui', async () => { await parcela('pg', 'l1', -30, { status: 'PAID', paidAt: em(-29) }); await envio('r-pg', 'pg', 'c-ana'); expect(await classe()).toEqual({}); expect((await pedir('adm', 'GET', '/api/payment-receipts/reconciliation')).j.items.map((i: any) => i.receiptId)).toEqual(['r-pg']); });
        it('só a administração vê e registra', async () => { await envio('r1', 'p1', 'c-ana'); for (const [q, s] of [[null, 401], ['ana', 403]] as any[]) { expect((await pedir(q, 'GET', '/api/payment-receipts/abertos')).s).toBe(s); expect((await pedir(q, 'POST', '/api/payment-receipts/r1/conferencia', {})).s).toBe(s); } });
        it('conferência guarda motivo, operador e data, não repete, não dá baixa e não avisa o cliente', async () => {
            await envio('r1', 'p1', 'c-ana'); const antes = await foto(), c = chave(), b = { resultado: 'CREDITO_NAO_LOCALIZADO', motivo: 'Extrato de junho conferido, sem o crédito.', chave: c };
            expect((await pedir('adm', 'POST', '/api/payment-receipts/r1/conferencia', { ...b, motivo: 'curto' })).s).toBe(422); expect((await pedir('adm', 'POST', '/api/payment-receipts/r1/conferencia', { ...b, resultado: 'CREDITO_LOCALIZADO' })).s).toBe(422);
            const [x, y] = await Promise.all([pedir('adm', 'POST', '/api/payment-receipts/r1/conferencia', b), pedir('adm', 'POST', '/api/payment-receipts/r1/conferencia', b)]); expect([x.s, y.s]).toEqual([200, 200]);
            expect((await abertos())[0].conferencias).toMatchObject([{ resultado: 'CREDITO_NAO_LOCALIZADO', por: 'Conta adm' }]); expect(await db.receiptCheck.count()).toBe(1); expect(await foto()).toEqual(antes); expect(await db.notification.count()).toBe(0); expect(evo.chamadas).toEqual([]);
            await db.paymentReceipt.update({ where: { id: 'r1' }, data: { status: 'REJECTED' } }); expect((await pedir('adm2', 'POST', '/api/payment-receipts/r1/conferencia', { ...b, chave: chave() })).s).toBe(409);
        });
        it('sem confirmação do provedor o botão oficial não baixa; provedor fora do ar também não', async () => {
            await envio('r1', 'p1', 'c-ana'); const antes = await foto(); expect(await pedir('adm', 'PUT', '/api/payment-receipts/r1/approve')).toMatchObject({ s: 409, j: { settled: false } }); await cobranca('cob1'); ipFora = true; expect((await pedir('adm', 'PUT', '/api/payment-receipts/r1/approve')).s).toBeGreaterThanOrEqual(409); ipFora = false;
            await db.paymentCharge.deleteMany(); expect(await foto()).toEqual(antes);
        });
        it('pagamento confirmado no valor exato: dois operadores ao mesmo tempo dão uma baixa só e repetir não baixa de novo', async () => {
            await envio('r1', 'p1', 'c-ana'); await cobranca('cob1'); expect(await classe()).toEqual({ r1: 'AGUARDA_CONFIRMACAO' }); pagos.set('cob1', { success: true, paid: true, amount: 30000, paid_amount: 30000, installments: 1, capture_method: 'pix' });
            const [a, b] = await Promise.all([pedir('adm', 'PUT', '/api/payment-receipts/r1/approve'), pedir('adm2', 'PUT', '/api/payment-receipts/r1/approve')]); expect([a.s, b.s].filter(s => s === 200).length).toBeGreaterThanOrEqual(1);
            expect(await db.transaction.count({ where: { type: 'IN' } })).toBe(1); expect(await db.installment.findUnique({ where: { id: 'p1' } })).toMatchObject({ status: 'PAID' }); expect(await db.loan.findUnique({ where: { id: 'l1' } })).toMatchObject({ remainingAmount: 1000, status: 'ACTIVE' }); // juros não quitam
            expect((await pedir('adm', 'PUT', '/api/payment-receipts/r1/approve')).s).toBe(409); expect(await db.transaction.count({ where: { type: 'IN' } })).toBe(1); expect(await classe()).toEqual({});
        });
        it('um centavo a menos fica em conferência e continua na fila', async () => { await envio('r1', 'p1', 'c-ana'); await cobranca('cob1'); pagos.set('cob1', { success: true, paid: true, amount: 30000, paid_amount: 29999, installments: 1, capture_method: 'pix' }); expect((await pedir('adm', 'PUT', '/api/payment-receipts/r1/approve')).s).toBe(409); expect(await classe()).toEqual({ r1: 'EM_CONFERENCIA' }); expect(await db.transaction.count({ where: { type: 'IN' } })).toBe(0); });
    });

    describe('P02 conta com dois cadastros', () => {
        const vinculo = (rota = '', b: any = {}, id = 'c-ana', quem = 'adm') => pedir(quem, 'POST', `/api/operacao/clientes/${id}/vinculo${rota}`, b);
        const vistos = async (quem = 'ana') => ((await pedir(quem, 'GET', '/api/minha-conta/contratos')).j.itens || []).map((c: any) => c.id).sort();
        beforeEach(async () => { await contrato('ativo', 'c-ana', 'ana'); await parcela('pa', 'ativo', 5); });

        it.each([['cancelado criado depois', 1], ['cancelado criado antes', -1]])('%s: o ativo aparece, o outro espera a equipe, e todas as telas concordam', async (_n, sinal) => {
            await ficha('c-dois', 'ana', { joinedAt: em(-300 + sinal), name: 'Outro Nome' }); await contrato('velho', 'c-dois', 'ana', { status: 'CANCELLED' }); await parcela('pv', 'velho', -20);
            expect(await vistos()).toEqual(['ativo']); expect((await pedir('ana', 'GET', '/api/minha-conta/inicio')).j.contratos.map((c: any) => c.id)).toEqual(['ativo']); expect((await pedir('ana', 'GET', '/api/loans')).txt).not.toContain('velho');
            expect((await pedir('ana', 'GET', '/api/minha-conta/agenda?mes=2027-03')).txt).not.toContain('velho'); for (const r of ['/api/loans/velho', '/api/payments/infinitepay/loans/velho/options']) expect((await pedir('ana', 'GET', r)).s, r).toBeGreaterThanOrEqual(400);
            expect((await pedir('ana', 'POST', '/api/payments/infinitepay/charges', { loanId: 'velho', type: 'interest_only' })).s).toBeGreaterThanOrEqual(400); expect((await pedir('ana', 'POST', '/api/payment-receipts', { installmentId: 'pv', receiptUrl: '/uploads/x.png', amount: 1 })).s).toBe(404);
            const v = (await vinculo()).j; expect(v).toMatchObject({ aplica: true, aConferir: 1 }); expect(v.itens.map((i: any) => [i.id, i.principal, i.prova]).sort()).toEqual([['c-ana', true, 'NASCEU_COM_A_CONTA'], ['c-dois', false, null]]); expect(JSON.stringify(v)).not.toContain('11955550001');
        });
        it('decisão da equipe: confirma, mostra o cancelado sem pagamento, repete sem duplicar, desfaz e nada muda de dono', async () => {
            await ficha('c-dois', 'ana', { joinedAt: em(-200) }); await contrato('velho', 'c-dois', 'ana', { status: 'CANCELLED' }); await parcela('pv', 'velho', -20); const antes = await foto([...DINHEIRO, 'customers', 'loan_requests']), v = (await vinculo()).j, c = chave(), b = { cadastroId: 'c-dois', decisao: 'CONFIRMADO', motivo: 'Documento conferido pela equipe.', marca: v.marca, chave: c };
            expect((await vinculo('/decidir', { ...b, motivo: 'x' })).s).toBe(422); expect((await vinculo('/decidir', { ...b, marca: 'velha' })).s).toBe(409); expect((await vinculo('/decidir', { ...b, cadastroId: 'c-bia' })).s).toBe(404); expect((await vinculo('/decidir', b, 'c-ana', 'ana')).s).toBe(403);
            const [x, y] = await Promise.all([vinculo('/decidir', b), vinculo('/decidir', b)]); expect([x.s, y.s].sort()[0]).toBe(200); expect((await vinculo('/decidir', b)).s).toBe(200); expect(await db.accountLinkReview.count()).toBe(1);
            expect(await vistos()).toEqual(['ativo', 'velho']); const velho = (await pedir('ana', 'GET', '/api/minha-conta/contratos')).j.itens.find((i: any) => i.id === 'velho'); expect(velho.situacao).toBe('CANCELADO'); expect(velho.pagamento?.podePagar || false).toBe(false); expect((await pedir('ana', 'POST', '/api/payments/infinitepay/charges', { loanId: 'velho', type: 'interest_only' })).s).toBeGreaterThanOrEqual(400);
            const h = (await vinculo()).j.historico[0]; expect(h).toMatchObject({ decisao: 'CONFIRMADO', motivo: 'Documento conferido pela equipe.', por: 'Conta adm' }); expect((await vinculo('/desfazer', { decisaoId: h.id, motivo: 'Confirmação feita por engano.' })).s).toBe(200); expect(await vistos()).toEqual(['ativo']);
            expect((await vinculo('/desfazer', { decisaoId: h.id, motivo: 'Confirmação feita por engano.' })).s).toBe(409); expect(await foto([...DINHEIRO, 'customers', 'loan_requests'])).toEqual(antes);
        });
        it('recusar o cadastro errado e mudança de vínculo durante a navegação valem no pedido seguinte', async () => {
            await ficha('c-dois', 'ana', { joinedAt: em(-300) }); await contrato('b2', 'c-dois', 'ana'); expect(await vistos()).toEqual(['ativo', 'b2']); const v = (await vinculo()).j; expect((await vinculo('/decidir', { cadastroId: 'c-dois', decisao: 'RECUSADO', motivo: 'Cadastro é de outra pessoa.', marca: v.marca, chave: chave() })).s).toBe(200);
            expect(await vistos()).toEqual(['ativo']); expect((await pedir('ana', 'GET', '/api/loans/b2')).s).toBeGreaterThanOrEqual(400);
        });
        it('cadastro recusado continua de fora mesmo se virar o único da conta; desfazer devolve o principal anterior', async () => {
            await ficha('c-dois', 'ana', { joinedAt: em(-200) }); const decidir = async (cadastroId: string, x: any = {}) => vinculo('/decidir', { cadastroId, decisao: 'CONFIRMADO', motivo: 'Documento conferido pela equipe.', marca: (await vinculo()).j.marca, chave: chave(), ...x });
            await decidir('c-ana', { principal: true }); vi.setSystemTime(em(0.01)); expect((await decidir('c-dois', { principal: true })).j.itens.find((i: any) => i.principal).id).toBe('c-dois'); vi.setSystemTime(em(0.02)); const h = (await vinculo()).j.historico.find((x: any) => x.cadastroId === 'c-dois' && !x.desfeita);
            expect((await vinculo('/desfazer', { decisaoId: h.id, motivo: 'Principal trocado por engano.' })).j.itens.find((i: any) => i.principal).id).toBe('c-ana'); expect((await db.accountLinkReview.findMany({ where: { revokedAt: null } })).map((r: any) => [r.customerId, r.isPrimary])).toEqual([['c-ana', true]]);
            await decidir('c-ana', { decisao: 'RECUSADO' }); await db.customer.update({ where: { id: 'c-dois' }, data: { userId: null } }); expect(await vistos()).toEqual([]); expect((await pedir('ana', 'GET', '/api/loans/ativo')).s).toBeGreaterThanOrEqual(400); expect((await vinculo()).j.itens.map((i: any) => i.prova)).toEqual(['RECUSADO']);
        });
        it('primeiro pedido de conta sem ficha: uma ficha só, com o CPF informado, mesmo com dois envios juntos', async () => {
            await conta('nova'); const r = await Promise.all([1, 2].map(() => pedir('nova', 'POST', '/api/loan-requests', pedido({ email: 'nova@exemplo.invalid', chaveEnvio: randomUUID() })))); expect(r.map(x => x.s).sort()).toEqual([201, 400]); expect(await db.customer.findMany({ where: { userId: 'nova' } })).toMatchObject([{ cpf: '529.982.247-25' }]);
        });
        it('homônimo, telefone igual, legado sem conta e cadastro de outra conta não entram', async () => {
            await ficha('c-homo', null, { name: 'Pessoa c-ana', email: 'c-ana@exemplo.invalid', isLegacy: true }); await contrato('homo', 'c-homo', null); await contrato('dabia', 'c-bia', 'bia'); expect(await vistos()).toEqual(['ativo']); expect(await vistos('bia')).toEqual(['dabia']); expect((await vinculo()).j).toMatchObject({ aplica: false });
            for (const id of ['homo', 'dabia']) expect((await pedir('ana', 'GET', `/api/loans/${id}`)).s).toBeGreaterThanOrEqual(400);
        });
        it('o pedido de crédito não troca o dono de um cadastro que já existe com o mesmo CPF', async () => {
            await db.customer.update({ where: { id: 'c-bia' }, data: { cpf: '52998224725' } }); const r = await pedir('ana', 'POST', '/api/loan-requests', pedido()); expect(r.s, r.txt).toBe(201); expect((await db.loanRequest.findUnique({ where: { id: r.j.id } })).customerId).toBe('c-ana');
            expect((await db.customer.findUnique({ where: { id: 'c-bia' } })).userId).toBe('bia'); expect((await db.customer.findUnique({ where: { id: 'c-ana' } })).userId).toBe('ana');
        });
    });

    describe('P03 Pix manual sem chave fixa', () => {
        const CHAVE = '11144477735', boa = { pixKey: CHAVE, pixKeyType: 'CPF', pixReceiverName: 'Recebedora Fictícia' };
        const gerar = (loanId = 'l1', type = 'interest_only') => pedir('ana', 'POST', `/api/loans/${loanId}/generate-payment`, { type });
        beforeEach(async () => { await contrato('l1', 'c-ana', 'ana'); await parcela('p1', 'l1', 9); });
        it('cobrança online ligada: nenhuma chave sai, com ou sem configuração', async () => { for (const c of [{}, boa]) { await config(c); const r = await gerar(); expect(r.txt).not.toContain(CHAVE); expect(r.txt).not.toMatch(CNPJ_FIXO); expect((await pedir('ana', 'GET', '/api/settings')).txt).not.toContain(CHAVE); } });
        it.each([['ausente', {}], ['vazia', { ...boa, pixKey: '  ' }], ['inválida', { ...boa, pixKey: '111.111.111-11' }], ['tipo trocado', { ...boa, pixKeyType: 'CNPJ' }], ['sem recebedor', { ...boa, pixReceiverName: '' }], ['divergente', { ...boa, pix_key: 'outra@exemplo.com.br', pix_key_type: 'EMAIL' }]])('manual com chave %s: para antes de gerar, avisa a equipe e não mostra chave', async (_n, c: any) => {
            automatico(false); await config(c); const antes = await foto(); for (const t of ['interest_only', 'full']) { const r = await gerar('l1', t); expect(r).toMatchObject({ s: 409, j: { code: 'PIX_INDISPONIVEL' } }); expect(r.txt).not.toMatch(CNPJ_FIXO); expect(r.txt).not.toContain(CHAVE); }
            const avisos = await db.notification.findMany(); expect(avisos.length).toBe(1); expect(JSON.stringify(avisos)).not.toContain(CHAVE); expect(await foto()).toEqual(antes); expect(JSON.stringify(evo.chamadas)).not.toMatch(/\d{11}(?=")/);
        });
        it('manual com chave válida: mesmo valor, chave e recebedor nas duas operações', async () => { automatico(false); await config(boa); const a = await gerar(), b = await gerar('l1', 'full'); expect([a.s, b.s]).toEqual([200, 200]); expect(a.txt).toContain(CHAVE); expect(a.txt).toContain('Recebedora Fictícia'); expect(a.txt).toMatch(/300/); expect(b.txt).toMatch(/1300/); });
    });

    describe('P04 identificação da empresa', () => {
        it('nome abreviado do mesmo CNPJ sai completo; outra empresa não é trocada; sem dado válido não há identidade', async () => {
            const empresa = async (m = '') => (await pedir('ana', 'GET', `/api/settings/empresa${m ? `?modalidade=${m}` : ''}`)); await config({ companyName: 'BM SOLUCTION MARKETING LTDA', cnpj: '57241795000147' }); expect((await empresa()).txt).toContain('BM SOLUCTION MARKETING E GERENCIAMENTO LTDA');
            await config({ empresa_por_papel: JSON.stringify({ credor: { MOTO: { razaoSocial: 'Credora Fictícia S.A.', cnpj: '11222333000181' } } }) }); expect((await empresa('MOTO')).txt).toContain('Credora Fictícia S.A.'); expect((await empresa('CLT')).txt).toContain('BM SOLUCTION MARKETING E GERENCIAMENTO LTDA');
            await db.systemSetting.deleteMany({ where: { key: { in: ['companyName', 'cnpj', 'empresa_por_papel'] } } }); const r = await empresa(); expect(r.j.credor).toBeNull(); expect(r.txt).not.toMatch(/Financeira S\.A\.|Paulista/);
        });
    });

    it('Configurações gerais não devolvem nem gravam a empresa por função; a chave Pix antiga acompanha a nova', async () => {
        const f = (b: any, q = 'adm') => pedir(q, 'PUT', '/api/settings/empresa/funcoes', b), boa = { papel: 'credor', modalidade: 'GARANTIA', razaoSocial: 'Credora Fictícia S.A.', cnpj: '11.222.333/0001-81', motivo: 'Cartão CNPJ conferido hoje.' };
        expect((await f(boa, 'ana')).s).toBe(403); expect((await f({ ...boa, cnpj: '11.222.333/0001-80' })).s).toBe(422); expect((await f({ ...boa, motivo: '' })).s).toBe(422); expect((await f({ ...boa, razaoSocial: 'BM SOLUCTION MARKETING LTDA', cnpj: '57241795000147' })).s).toBe(422); expect((await f(boa)).s).toBe(200);
        await config({ pix_key: 'velha@exemplo.com.br', pix_key_type: 'EMAIL' }); expect((await pedir('adm', 'GET', '/api/settings')).j.empresa_por_papel).toBeUndefined(); expect((await pedir('adm', 'PUT', '/api/settings', { empresa_por_papel: '{}', pixKey: 'nova@exemplo.com.br', pixKeyType: 'EMAIL', pixReceiverName: 'Recebedora Fictícia' })).s).toBe(200);
        expect((await pedir('ana', 'GET', '/api/settings/empresa?modalidade=GARANTIA_VEICULO')).j.credor.razaoSocial).toBe('Credora Fictícia S.A.'); const g = (await pedir('adm', 'GET', '/api/settings/empresa/funcoes')); expect(g.j.pix).toMatchObject({ automatico: true, valido: true }); expect(g.txt).not.toContain('@exemplo.com.br'); expect((await db.auditLog.findMany({ where: { action: 'EMPRESA_POR_FUNCAO' } })).length).toBe(1);
    });

    describe('P06 rascunho da solicitação', () => {
        const R = '/api/minha-conta/rascunho', corpo = (id: string, versao = 0, x: any = {}) => ({ id, versao, formulario: 1, perfil: 'CLT', etapa: 3, dados: { form: { name: 'Ana Fictícia', cpf: '52998224725', income: '3.000,00' }, valor: { escolhido: 1000 }, ...x } });
        it('salva por conta, só os campos da lista, e devolve onde parou', async () => {
            const id = randomUUID(), antes = await foto([...DINHEIRO, 'loan_requests', 'customers', 'notifications', 'service_tickets']); const b = corpo(id, 0, { arquivos: { idCardFront: ['https://api.exemplo.invalid/api/arquivos/solicitacoes/ana/a.pdf?s=1', 'https://x/solicitacoes/bia/b.pdf'], selfie: ['x'] }, aceite: true }); Object.assign(b.dados.form, { password: 'p', selfie: 'data:image', signature: 's', termsAccepted: true, latitude: -1, videoSelfie: 'v', token: 't' });
            expect(await pedir('ana', 'PUT', R, b)).toMatchObject({ s: 200, j: { id, versao: 1 } }); const g = (await db.requestDraft.findUnique({ where: { id } })), txt = JSON.stringify(g.data); for (const p of ['password', 'selfie', 'signature', 'termsAccepted', 'latitude', 'video', 'token', 'aceite', 'solicitacoes/bia', 's=1']) expect(txt, p).not.toContain(p);
            const r = (await pedir('ana', 'GET', R)).j.rascunho; expect(r).toMatchObject({ id, perfil: 'CLT', etapa: 3, versao: 1, dados: { form: { name: 'Ana Fictícia' }, valor: { escolhido: 1000 } } }); expect((await pedir('bia', 'GET', R)).j).toEqual({ rascunho: null }); expect((await pedir(null, 'GET', R)).s).toBe(401);
            expect((await pedir('bia', 'PUT', R, corpo(id, 1))).s).toBe(404); expect((await pedir('bia', 'DELETE', `${R}?id=${id}`)).s).toBe(404); expect(await foto([...DINHEIRO, 'loan_requests', 'customers', 'notifications', 'service_tickets'])).toEqual(antes); expect(evo.chamadas.length + pushes.length).toBe(0);
            expect((await pedir('ana', 'GET', '/api/minha-conta/inicio')).txt).toContain('/client/wizard?continuar=1'); expect((await pedir('bia', 'GET', '/api/minha-conta/inicio')).txt).not.toContain('continuar=1');
        });
        it('outra aba ou resposta atrasada não apaga o mais novo', async () => {
            const id = randomUUID(); await pedir('ana', 'PUT', R, corpo(id)); expect((await pedir('ana', 'PUT', R, { ...corpo(id, 1), etapa: 5 })).j.versao).toBe(2); expect(await pedir('ana', 'PUT', R, corpo(id, 1))).toMatchObject({ s: 409, j: { codigo: 'RASCUNHO_MUDOU', rascunho: { versao: 2, etapa: 5 } } });
            expect(await pedir('ana', 'PUT', R, corpo(randomUUID()))).toMatchObject({ s: 409, j: { codigo: 'RASCUNHO_MUDOU', rascunho: { id } } }); const [x, y] = await Promise.all([pedir('ana', 'PUT', R, corpo(id, 2)), pedir('ana', 'PUT', R, corpo(id, 2))]); expect([x.s, y.s].sort()).toEqual([200, 409]); expect(await db.requestDraft.count()).toBe(1);
        });
        it('descartar apaga o conteúdo e um salvamento atrasado não recria', async () => { const id = randomUUID(); await pedir('ana', 'PUT', R, corpo(id)); expect((await pedir('ana', 'DELETE', `${R}?id=${id}`)).s).toBe(200); expect(await pedir('ana', 'PUT', R, corpo(id, 1))).toMatchObject({ s: 410, j: { codigo: 'RASCUNHO_ENCERRADO' } }); expect((await db.requestDraft.findUnique({ where: { id } })).data).toEqual({}); const novo = randomUUID(); await pedir('ana', 'DELETE', `${R}?id=${novo}`); expect((await pedir('ana', 'PUT', R, corpo(novo))).s).toBe(410); expect((await pedir('ana', 'PUT', R, corpo(randomUUID()))).s).toBe(200); });
        it('vencido não volta, perde o conteúdo e libera um novo; versão antiga do formulário é recusada', async () => { const id = randomUUID(); await pedir('ana', 'PUT', R, corpo(id)); vi.setSystemTime(em(31)); expect((await pedir('ana', 'GET', R)).j.rascunho).toBeNull(); expect(await require('../../services/conta/rascunho').limparRascunhosVencidos()).toBe(1); expect(await db.requestDraft.findUnique({ where: { id } })).toMatchObject({ status: 'VENCIDO', data: {} }); expect((await pedir('ana', 'PUT', R, corpo(randomUUID()))).s).toBe(200); expect(await pedir('ana', 'PUT', R, { ...corpo(randomUUID()), formulario: 0 })).toMatchObject({ s: 409, j: { codigo: 'FORMULARIO_MUDOU' } }); });
        it('envio por outro caminho encerra o rascunho da conta; o de outra pessoa não é tocado; o contrato só entra se faltar', async () => {
            const id = randomUUID(), alheio = randomUUID(); await pedir('ana', 'PUT', R, corpo(id)); await pedir('bia', 'PUT', R, corpo(alheio)); const r = await pedir('ana', 'POST', '/api/loan-requests', pedido({ chaveEnvio: alheio })); expect(r.s, r.txt).toBe(201);
            expect(await db.requestDraft.findUnique({ where: { id } })).toMatchObject({ status: 'ENVIADO', loanRequestId: r.j.id, data: {} }); expect(await db.requestDraft.findUnique({ where: { id: alheio } })).toMatchObject({ status: 'ATIVO', userId: 'bia' });
            const pdf = (u: string, x: any = {}) => pedir('ana', 'PUT', `/api/loan-requests/${r.j.id}/contract`, { contractPdfUrl: u, ...x }); await pdf('https://x.invalid/1.pdf', { seVazio: true }); expect((await pdf('https://x.invalid/2.pdf', { seVazio: true })).j.mantido).toBe(true); expect((await db.loanRequest.findUnique({ where: { id: r.j.id } })).contractPdfUrl).toBe('https://x.invalid/1.pdf');
            await pedir('bia', 'POST', '/api/loan-requests', pedido({ cpf: '111.444.777-35', email: 'bia@exemplo.invalid', profileType: 'LIMPA_NOME' })); expect((await db.requestDraft.findUnique({ where: { id: alheio } })).status).toBe('ATIVO');
        });
        it('envio final em duas abas e repetido cria um pedido só e encerra o rascunho', async () => {
            const id = randomUUID(); await pedir('ana', 'PUT', R, corpo(id)); const b = pedido({ chaveEnvio: id });
            const [x, y] = await Promise.all([pedir('ana', 'POST', '/api/loan-requests', b), pedir('ana', 'POST', '/api/loan-requests', b)]), z = await pedir('ana', 'POST', '/api/loan-requests', b); expect([x.s, y.s, z.s], JSON.stringify([x.j, y.j, z.j])).toEqual([expect.any(Number), expect.any(Number), 200]); expect([x.s, y.s].sort()).toEqual([200, 201]); expect(new Set([x.j.id, y.j.id, z.j.id]).size).toBe(1); expect(await db.loanRequest.count()).toBe(1);
            expect(await db.requestDraft.findUnique({ where: { id } })).toMatchObject({ status: 'ENVIADO', loanRequestId: x.j.id, data: {} }); expect((await pedir('ana', 'PUT', R, corpo(id, 1))).s).toBe(410); expect((await pedir('ana', 'GET', '/api/minha-conta/inicio')).txt).not.toContain('continuar=1'); expect(await db.loan.count() + await db.paymentCharge.count()).toBe(0);
        });
    });

    describe('P07 notificação', () => {
        const inscrever = (quem: string, n = 'x', p256dh = 'P') => pedir(quem, 'POST', '/api/push/register', { endpoint: `https://push.simulado/${n}`, p256dh, auth: 'A' }), testar = (quem: string, n = 'x', b: any = {}) => pedir(quem, 'POST', '/api/push/teste', { endpoint: `https://push.simulado/${n}`, confirmo: true, chave: chave(), ...b });
        it('o aparelho passa para a conta atual; quem só sabe o endereço não tira o de ninguém', async () => { await inscrever('ana'); await inscrever('bia', 'x', 'OUTRA'); expect(await db.pushSubscription.count()).toBe(2); await inscrever('adm'); await inscrever('adm'); expect((await db.pushSubscription.findMany({ where: { p256dh: 'P' } })).map((s: any) => s.userId)).toEqual(['adm']); });
        it('uma notificação neutra, só para este aparelho desta pessoa; etapas separadas', async () => {
            await inscrever('adm'); await inscrever('adm', 'celular2'); await inscrever('adm2', 'y'); await inscrever('ana', 'z'); const c = chave(), r = await testar('adm', 'x', { chave: c }); expect(r).toMatchObject({ s: 200, j: { teste: { status: 'ACEITO', aparelho: 'Chrome no Android', recebidoEm: null, exibidoEm: null, abertoEm: null } } });
            expect((await testar('adm', 'x', { chave: c })).j.repetido).toBe(true); expect(pushes.map(p => p.endpoint)).toEqual(['https://push.simulado/x']); const { title, body, data } = pushes[0].corpo; expect(title).toBe('Tubarão • Teste de notificação'); expect(body).not.toMatch(/R\$|contrato|parcela|adm/i); expect(data.teste.retorno).toBe('https://api.exemplo.invalid/api/push/teste'); expect(data.link).toMatch(/^\/#\/admin/);
            const evento = (e: string, s = data.teste.segredo) => pedir(null, 'POST', `/api/push/teste/${data.teste.id}/evento`, { evento: e, segredo: s }); expect((await evento('RECEBIDO', 'errado')).s).toBe(404); expect((await evento('INVENTADO')).s).toBe(404); for (const e of ['RECEBIDO', 'EXIBIDO']) expect((await evento(e)).s).toBe(204);
            const t = (await pedir('adm', 'GET', '/api/push/teste')).j; expect(t.itens[0]).toMatchObject({ abertoEm: null }); expect(t.itens[0].exibidoEm).toBeTruthy(); expect(t.liberaEm).toBeTruthy(); expect((await pedir('adm2', 'GET', '/api/push/teste')).j.itens).toEqual([]); expect(JSON.stringify(await db.pushTest.findMany())).not.toContain('push.simulado');
            expect(await testar('adm')).toMatchObject({ s: 429, j: { codigo: 'AGUARDE' } }); expect(pushes.length).toBe(1);
        });
        it('sem confirmação, cliente, aparelho de outra conta ou inexistente: cancela antes de enviar', async () => { await inscrever('ana', 'z'); await inscrever('adm2', 'y'); expect((await testar('adm', 'z', { confirmo: false })).s).toBe(422); expect((await testar('ana', 'z')).s).toBe(403); expect((await pedir(null, 'POST', '/api/push/teste', {})).s).toBe(401); for (const n of ['z', 'y', 'nada']) expect(await testar('adm', n)).toMatchObject({ s: 409, j: { codigo: 'APARELHO_NAO_CONFERE' } }); expect(pushes).toEqual([]); expect(await db.pushTest.count()).toBe(0); });
        it('tempo esgotado fica indeterminado e expirada sai; nenhum caso envia de novo', async () => { await inscrever('adm'); falhaPush = new Error('Socket timeout'); expect((await testar('adm')).j.teste).toMatchObject({ status: 'INDETERMINADO', aceitoEm: null }); vi.setSystemTime(new Date(+AGORA + 11 * 60_000)); falhaPush = Object.assign(new Error('x'), { statusCode: 410 }); expect((await testar('adm')).j.teste).toMatchObject({ status: 'FALHOU', codigo: 'HTTP_410' }); expect(await db.pushSubscription.count()).toBe(0); expect(pushes.length).toBe(2); });
        it('aviso de uma conta não aparece no aparelho que hoje é de outra', async () => { for (const [u, d] of [['ana', -9], ['bia', -1]] as any[]) await db.pushSubscription.create({ data: { userId: u, endpoint: 'https://push.simulado/dividido', p256dh: 'P', auth: 'A', createdAt: em(d) } }); const { sendPushToUser } = require('../push'); await sendPushToUser('ana', 't', 'b'); expect(pushes).toEqual([]); await sendPushToUser('bia', 't', 'b', { url: '/client/help' }); expect(pushes[0].corpo.data.url).toBe('/#/client/help'); });
    });
});
