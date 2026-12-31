// Regra do valor exato com as rotas reais, PostgreSQL local descartável (nome teste_*) e InfinitePay simulada em 127.0.0.1.
// Rodar: OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_valor npx vitest --run valorExato.integration
// Os 52 vetores vêm do pacote do responsável (casos-valor-exato.json); os valores esperados não são calculados pelo código.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { limpar } from '../operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../operacao360/__tests__/ambiente';
import vetores from './casos-valor-exato.json';

vi.setConfig({ testTimeout: Number(process.env.VALOR_EXATO_LIMITE || 60000), hookTimeout: 120000 });
const AGORA = new Date('2027-03-10T15:00:00Z'), HORA = 3600e3, DIA = 24 * HORA;
const SAIDA = process.env.VALOR_EXATO_SAIDA;
type Quem = 'adm' | 'cli' | 'outro';

/** InfinitePay de mentira: guarda os links pedidos e responde payment_check com o que o teste mandar. */
async function infinitePaySimulada() {
    const links: any[] = [], consultas: any[] = [];
    const s = { links, consultas, atraso: 0, fora: false, respostas: new Map<string, any>(), url: '', fechar: () => Promise.resolve() as Promise<any> };
    const srv = http.createServer((req, res) => {
        let b = '';
        req.on('data', d => { b += d; }).on('end', async () => {
            const corpo = b ? JSON.parse(b) : {};
            res.setHeader('content-type', 'application/json');
            if (s.atraso) await new Promise(ok => setTimeout(ok, s.atraso));
            if (s.fora) { res.statusCode = 503; res.end('{}'); return; }
            if (req.url === '/links') { links.push(corpo); res.end(JSON.stringify({ url: `https://checkout.infinitepay.io/simulado/${links.length}` })); return; }
            consultas.push(corpo);
            res.end(JSON.stringify(s.respostas.get(`${corpo.order_nsu}|${corpo.transaction_nsu || ''}`) ?? s.respostas.get(corpo.order_nsu) ?? { success: true, paid: false }));
        });
    });
    await new Promise<void>(ok => srv.listen(0, '127.0.0.1', ok));
    s.url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    s.fechar = () => new Promise(ok => { srv.closeAllConnections(); srv.close(ok); });
    return s;
}

describe.skipIf(!URL_TESTE)('Valor exato — rotas reais e PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', evo: any, rede: any, ip: Awaited<ReturnType<typeof infinitePaySimulada>>;
    const correio: any[] = [], linhas: string[] = [];
    const pedir = async (quem: Quem | null, metodo: string, rota: string, corpo?: any) => {
        const t = quem && jwt.sign({ id: quem }, process.env.JWT_SECRET!, { expiresIn: '1h' });
        const r = await fetch(base + rota, { method: metodo, redirect: 'manual', headers: { 'content-type': 'application/json', connection: 'close', ...(t && { authorization: `Bearer ${t}` }) }, ...(metodo !== 'GET' && { body: JSON.stringify(corpo ?? {}) }) });
        const x = await r.text(); let j: any = x; try { j = JSON.parse(x); } catch { /* texto */ } return { s: r.status, j };
    };
    const relogio = (d: Date) => vi.setSystemTime(d);
    const passar = (ms: number) => relogio(new Date(Date.now() + ms));

    // ---- massa fictícia ----
    async function pessoa(id: string) {
        await db.user.create({ data: { id, name: `Conta ${id}`, email: `${id}@exemplo.invalid`, password: 'x', role: id === 'adm' ? 'ADMIN' : 'CLIENT' } });
        if (id !== 'adm') await db.customer.create({ data: { id: `c-${id}`, userId: id, name: `Cliente ${id}`, cpf: `0000000000${id.length}`, email: `${id}@exemplo.invalid`, phone: '11955550001' } });
    }
    async function contrato(id: string, dono: string, perfil: string, principal: number, taxa: number | null, parcelas: [number, number][], saldo = principal) {
        await db.loanRequest.create({ data: { id: `req-${id}`, userId: dono, customerId: `c-${dono}`, clientName: `Cliente ${dono}`, cpf: '00000000000', email: `${dono}@exemplo.invalid`, phone: '11955550001', amount: principal, status: 'ACTIVE', profileType: perfil } });
        await db.loan.create({ data: { id, customerId: `c-${dono}`, requestId: `req-${id}`, amount: principal, principalAmount: principal, remainingAmount: saldo, installmentsCount: parcelas.length, totalInstallments: parcelas.length, status: 'ACTIVE', startDate: AGORA, interestRate: taxa } });
        for (const [i, [valor, dias]] of parcelas.entries()) await db.installment.create({ data: { id: `${id}-p${i + 1}`, loanId: id, amount: valor, dueDate: new Date(AGORA.getTime() + dias * DIA), status: dias < 0 ? 'LATE' : 'OPEN' } });
    }
    const clt = (id = 'loan', dono = 'cli', dias = 9) => contrato(id, dono, 'CLT', 1000, 30, [[300, dias]]);
    const moto = (id = 'loan', dono = 'cli') => contrato(id, dono, 'MOTO', 970, null, [[485, 5], [485, 35]]);
    /** Cobrança gravada como o sistema grava, para os casos em que o link já existia. */
    const cobranca = (id: string, tipo: 'FULL' | 'INTEREST_ONLY', centavos: number, extra: object = {}) => db.paymentCharge.create({ data: { id, customerId: 'c-cli', loanId: 'loan', installmentId: 'loan-p1', chargeType: tipo, description: 'Fictícia', amountCents: centavos, status: 'PAYMENT_LINK_CREATED', checkoutUrl: 'https://checkout.infinitepay.io/simulado/x', createdAt: new Date(), expiresAt: new Date(Date.now() + DIA), ...extra } });
    const emitir = async (type: 'full' | 'interest_only', corpo: object = {}, quem: Quem = 'cli') => pedir(quem, 'POST', '/api/payments/infinitepay/charges', { loanId: 'loan', type, ...corpo });
    const pago = (amount: any, paid_amount: any, extra: object = {}) => ({ success: true, paid: true, ...(amount !== undefined && { amount }), ...(paid_amount !== undefined && { paid_amount }), installments: 1, capture_method: 'pix', ...extra });
    const aviso = (id: string, nsu = 'nsu-1', valor: any = undefined) => pedir(null, 'POST', '/api/webhooks/infinitepay', { invoice_slug: 'slug-1', order_nsu: id, transaction_nsu: nsu, amount: valor, paid_amount: valor, installments: 1, capture_method: 'pix', receipt_url: 'https://recibo.exemplo.invalid/1' });
    const retorno = (id: string, nsu?: string) => pedir('cli', 'GET', `/api/payments/infinitepay/charges/${id}${nsu ? `?transaction_nsu=${nsu}&slug=slug-1` : ''}`);
    const novaConsulta = async () => { try { return await require('../../cron/collectionCron').reconferirPagamentos?.(); } catch { return null; } };

    /** Fotografia em centavos, lida por SQL próprio (não usa as funções do sistema). */
    async function medir(loanId = 'loan') {
        const n = async (sql: string) => Number((await db.$queryRawUnsafe(sql))[0].n);
        const L = `loan_id = '${loanId}'`;
        return {
            principal: await n(`SELECT round(remaining_amount * 100)::bigint n FROM loans WHERE id = '${loanId}'`),
            abertas: await n(`SELECT count(*) n FROM installments WHERE ${L} AND status IN ('OPEN','LATE','AWAITING_CONFIRMATION') AND id LIKE '${loanId}-p%'`),
            jurosAbertos: await n(`SELECT coalesce(round(sum(amount) * 100), 0)::bigint n FROM installments WHERE ${L} AND status IN ('OPEN','LATE','AWAITING_CONFIRMATION') AND id LIKE '${loanId}-p%'`),
            caixa: await n(`SELECT coalesce(round(sum(amount) * 100), 0)::bigint n FROM transactions WHERE type = 'IN'`),
            lancamentos: await n(`SELECT count(*) n FROM transactions WHERE type = 'IN'`),
            pendente: await n(`SELECT coalesce(sum(paid_amount_cents), 0)::bigint n FROM payment_charges WHERE ${L} AND status = 'NEEDS_REVIEW'`),
            declaracoes: await n(`SELECT count(*) n FROM generated_documents WHERE ${L} AND type = 'DISCHARGE'`),
            recibos: await n(`SELECT count(*) n FROM generated_documents WHERE ${L} AND type = 'RECEIPT'`),
            comissoes: await n(`SELECT count(*) n FROM partner_commissions`),
            links: ip.links.length,
            status: (await db.loan.findUnique({ where: { id: loanId } })).status as string,
        };
    }

    async function semear() {
        await limpar(db); correio.length = 0; ip.links.length = 0; ip.consultas.length = 0; ip.respostas.clear(); ip.fora = false; ip.atraso = 0; relogio(AGORA);
        await pessoa('adm'); await pessoa('cli'); await pessoa('outro');
        for (const [key, value] of [['monthlyInterestRate', '30'], ['companyName', 'Credora Fictícia Ltda'], ['cnpj', '11222333000181'], ['pixKey', 'chave-ficticia'], ['pix_key', 'chave-ficticia'], ['payment_receipts_data', '[]']]) await db.systemSetting.create({ data: { key, value } });
    }

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); ip = await infinitePaySimulada();
        Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_ficticia', RESEND_API_KEY: 're_ficticia', WA_SEND_MIN_GAP_MS: '1', WA_SEND_MAX_GAP_MS: '2', INFINITEPAY_HANDLE: 'conta-ficticia', INFINITEPAY_API_URL: ip.url, INFINITEPAY_WEBHOOK_URL: 'https://api.exemplo.invalid/api/webhooks/infinitepay', INFINITEPAY_REDIRECT_URL: 'https://app.exemplo.invalid/#/pagamento/retorno', INFINITEPAY_LINK_SECRET: 's'.repeat(40) });
        for (const k of ['ADMIN_EMAIL', 'SMTP_USER', 'SMTP_PASS']) delete process.env[k];
        db = new PrismaClient(); (globalThis as any).prisma = db;
        vi.useFakeTimers({ toFake: ['Date'], now: AGORA });
        for (const n of ['log', 'warn', 'error'] as const) vi.spyOn(console, n).mockImplementation(() => {});
        const a = express(); a.use(express.json({ limit: '5mb' }));
        const fonte = fs.readFileSync(path.join(__dirname, '../../server.ts'), 'utf8'), de = new Map<string, [string, string]>();
        for (const m of fonte.matchAll(/^import (\w+)?,?\s*(?:\{([^}]+)\})?\s*from '(\.\/routes\/[^']+)';/gm)) { if (m[1]) de.set(m[1], [m[3], 'default']); for (const n of (m[2] || '').split(',')) if (n.trim()) de.set(n.trim(), [m[3], n.trim()]); }
        for (const m of fonte.matchAll(/^app\.use\('(\/api\/[^']+)', (?:express\.raw\([^)]*\), )?(\w+)\);/gm)) { const o = de.get(m[2]); if (o) a.use(m[1], require(path.join(__dirname, '../..', o[0]))[o[1]]); }
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    });
    beforeEach(semear);
    afterAll(async () => {
        if (SAIDA && linhas.length) fs.writeFileSync(SAIDA, ['caso;finalidade;canal;acao_esperada;devido;emitido;amount;paid_amount;aplicado_esperado;aplicado;pendente_esperado;pendente;baixas_esperadas;baixas;saldo_esperado;saldo;declaracoes_esperadas;declaracoes;recibos;abertas;links;http;resultado', ...linhas].join('\n') + '\n');
        vi.useRealTimers(); srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); await ip?.fechar(); rede?.restaurar(); await db?.$disconnect();
    });

    describe('vetores do responsável', () => {
        it('são 52, todos executados', () => { expect(vetores.casos).toHaveLength(52); });

        it.each(vetores.casos.map(c => [c.id, c.caso, c] as const))('%s — %s', async (id, _nome, caso: any) => {
            const e = caso.entrada, x = caso.esperado, tipo = e.finalidade === 'quitacao' ? 'full' : 'interest_only', nominal = e.finalidade === 'quitacao' ? 'FULL' : 'INTEREST_ONLY';
            const ehMoto = e.saldo_antes === 97000, atrasado = e.saldo_antes === 143000;
            if (ehMoto) await moto(); else if (id === 'VE50') await contrato('loan', 'cli', 'CLT', 1000, 1, [[300, 9]]); else if (id === 'VE51') await contrato('loan', 'cli', 'CLT', 1000, 0.01, [[300, 9]]); else await clt('loan', 'cli', atrasado ? -3 : 9);
            const ajuste = atrasado ? 13000 : 0; // multa de 7% (R$ 70) e três dias a R$ 20
            let r: any, cobrancaId = '';

            // 1. Emissão. O que o sistema de hoje não emite (cotação única da moto, valor errado) entra como link já existente.
            const legado = id === 'VE10' || id === 'VE18';
            if (e.canal !== 'emissao' && !['painel', 'comprovante', 'avulso'].includes(e.canal)) {
                if (legado || e.canal === 'conciliacao') { await cobranca('legada', nominal, e.emitido); cobrancaId = 'legada'; }
                else {
                    r = await emitir(tipo); expect(r.s, JSON.stringify(r.j)).toBe(200); cobrancaId = r.j.charge.id;
                    expect(ip.links.at(-1).items).toEqual([{ quantity: 1, price: e.emitido, description: expect.any(String) }]);
                }
            }
            const exata = pago(e.emitido, e.emitido);
            // Estados anteriores pedidos pelo vetor.
            if (e.condicao === 'outro_nsu_obrigacao_ja_baixada' || e.condicao === 'mesmo_nsu_ja_aplicado') { ip.respostas.set(cobrancaId, exata); await aviso(cobrancaId, 'nsu-1', e.emitido); }
            if (e.condicao === 'valor_ja_pendente') { ip.respostas.set(cobrancaId, pago(e.amount, e.paid_amount)); await aviso(cobrancaId, 'nsu-1', e.amount); }
            if (e.condicao === '50000_anteriores_ja_pendentes') { ip.respostas.set(cobrancaId, pago(e.amount, 50000)); await aviso(cobrancaId, 'nsu-0', e.amount); }
            if (e.condicao === 'nsu_de_outro_pedido') { await clt('origem', 'outro'); const o = await emitirDe('origem', 'outro', 'full'); ip.respostas.set(o, pago(130000, 130000)); await aviso(o, 'nsu-1', 130000); expect((await medir('origem')).status).toBe('COMPLETED'); }
            if (e.condicao === 'estorno_conhecido') await db.paymentCharge.update({ where: { id: cobrancaId }, data: { status: 'REFUNDED', transactionNsu: 'nsu-1', paidAmountCents: 130000 } });
            const antes = await medir();

            // 2. O fato do vetor.
            if (e.canal === 'emissao') {
                const corpo: Record<string, any> = { tentativa_129999: { amountCents: 129999 }, tentativa_130001: { amount: 1300.01 }, tentativa_0: { amount: 0 }, quantidade_2: { quantity: 2 }, valor_editavel: { valor_editavel: true } }[e.condicao as string] || {};
                if (e.condicao === 'dois_cliques_simultaneos') { ip.atraso = 120; const [a, b] = await Promise.all([emitir(tipo), emitir(tipo)]); ip.atraso = 0; r = a; expect(b.j.charge?.id).toBe(a.j.charge?.id); } else r = await emitir(tipo, corpo, e.condicao === 'titular_incorreto' ? 'outro' : 'cli');
            } else if (['painel', 'comprovante', 'avulso'].includes(e.canal)) {
                const recibo = await db.paymentReceipt.create({ data: { id: 'rec', installmentId: 'loan-p1', customerId: 'c-cli', receiptUrl: 'x.png', amount: 500, status: 'PENDING' } });
                if (e.canal === 'avulso') { r = await pedir('adm', 'POST', '/api/loans/loan/partial-payment', { amount: 0.01 }); await pedir('adm', 'POST', '/api/loans/loan/manual-payment', { installmentId: 'loan-p1', amount: 0.01 }); }
                else if (e.canal === 'comprovante') r = await pedir('adm', 'PUT', `/api/payment-receipts/${recibo.id}/approve`, { isDischarge: true, amount: 500 });
                else if (id === 'VE43') r = await pedir('adm', 'PUT', `/api/payment-receipts/${recibo.id}/approve`, { isDischarge: true, amount: 1300 });
                else r = await pedir('adm', 'POST', '/api/loans/loan/settle-all', { confirm: 'QUITAR' });
            } else if (e.canal === 'conciliacao') {
                const recibo = await db.paymentReceipt.create({ data: { id: 'rec', installmentId: 'loan-p1', customerId: 'c-cli', receiptUrl: 'x.png', amount: 200, status: 'PENDING' } });
                for (const [m, rota, c] of [['PUT', `/api/payment-receipts/${recibo.id}/approve`, { amount: 200 }], ['POST', '/api/loans/loan/partial-payment', { amount: 200 }], ['POST', '/api/loans/loan/manual-payment', { installmentId: 'loan-p1', amount: 200 }]] as const) r = await pedir('adm', m, rota, c);
                await novaConsulta();
            } else {
                const nsu = ['outro_nsu_obrigacao_ja_baixada', '50000_anteriores_ja_pendentes'].includes(e.condicao) ? 'nsu-2' : 'nsu-1';
                const resposta = e.condicao === 'paid_false' ? { success: true, paid: false, amount: e.amount } : pago(e.amount ?? undefined, e.paid_amount ?? undefined, { ...(e.condicao === 'liquido_lojista_128000' && { net_amount: 128000 }), ...(e.canal === 'cartao' && { capture_method: 'credit_card' }) });
                if (['timeout', 'sem_confirmacao'].includes(e.condicao)) ip.fora = true; else ip.respostas.set(cobrancaId, resposta);
                if (id === 'VE27') r = await retorno(cobrancaId, nsu);
                else if (e.condicao === 'cotacao_substituida_antes_do_pagamento') { passar(25 * HORA); const n = await emitir(tipo); expect(n.j.charge.id).not.toBe(cobrancaId); passar(HORA); r = await aviso(cobrancaId, nsu, e.amount); }
                else if (e.condicao === 'cotacao_valida_ao_pagar_obrigacao_aberta') { ip.fora = true; passar(HORA); await retorno(cobrancaId, nsu); ip.fora = false; passar(30 * HORA); r = await aviso(cobrancaId, nsu, e.amount); }
                else if (e.condicao === 'timeout_depois_confirmado') { ip.fora = true; r = await aviso(cobrancaId, nsu, e.amount); const meio = await medir(); expect([meio.principal, meio.caixa, meio.pendente]).toEqual([antes.principal, 0, 0]); ip.fora = false; passar(6 * 60e3); await novaConsulta(); await retorno(cobrancaId, nsu); }
                else if (e.condicao === 'uma_transacao_quatro_eventos') { await Promise.all([aviso(cobrancaId, nsu, e.amount), aviso(cobrancaId, nsu, e.amount), retorno(cobrancaId, nsu), novaConsulta()]); }
                else if (e.condicao === 'falha_depois_do_commit_e_retomada') {
                    await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION falha_teste() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'queda simulada'; END $$ LANGUAGE plpgsql`);
                    await db.$executeRawUnsafe('CREATE TRIGGER falha_teste BEFORE INSERT ON generated_documents FOR EACH ROW EXECUTE FUNCTION falha_teste()');
                    try { r = await aviso(cobrancaId, nsu, e.amount); const meio = await medir(); expect([meio.principal, meio.declaracoes]).toEqual([0, 0]); } finally { await db.$executeRawUnsafe('DROP TRIGGER falha_teste ON generated_documents'); }
                    await novaConsulta(); await novaConsulta(); await aviso(cobrancaId, nsu, e.amount);
                } else r = await aviso(cobrancaId, nsu, e.amount ?? undefined);
                ip.fora = false;
            }

            // 3. Medida independente, em centavos.
            const m = await medir(), saldoDe = (s: any) => ehMoto ? s.principal : s.principal + s.jurosAbertos + (s.abertas ? ajuste : 0);
            const obtido = { aplicado: m.caixa - antes.caixa, pendente: m.pendente - antes.pendente, baixas: m.lancamentos - antes.lancamentos, saldo: saldoDe(m), declaracoes: m.declaracoes - antes.declaracoes };
            const esperado = { aplicado: x.aplicado_novo, pendente: x.pendente_novo, baixas: x.baixas_novas, saldo: x.saldo_depois, declaracoes: x.declaracoes_novas };
            const links = m.links - antes.links, acaoOk = x.acao === 'emitir_fixo' ? r.s === 200 && links === 1 && ip.links.at(-1).items[0].price === e.emitido && ip.links.at(-1).items[0].quantity === 1 : x.acao === 'nao_emitir' ? r.s >= 400 && links === 0 : true;
            const ok = acaoOk && JSON.stringify(obtido) === JSON.stringify(esperado);
            linhas.push([id, e.finalidade, e.canal, x.acao, e.devido, e.emitido, e.amount, e.paid_amount, esperado.aplicado, obtido.aplicado, esperado.pendente, obtido.pendente, esperado.baixas, obtido.baixas, esperado.saldo, obtido.saldo, esperado.declaracoes, obtido.declaracoes, m.recibos, m.abertas, links, r?.s ?? '', ok ? 'passou' : 'falhou'].map(v => v ?? '').join(';'));
            expect(obtido).toEqual(esperado);
            if (['painel', 'comprovante', 'avulso'].includes(e.canal)) expect((await db.paymentReceipt.findUnique({ where: { id: 'rec' } })).status, 'comprovante preservado').toBe('PENDING');
            expect(acaoOk, `ação ${x.acao}: http ${r?.s}, links ${links}`).toBe(true);
            if (x.baixas_novas === 0) expect([m.comissoes, m.recibos, m.status]).toEqual([antes.comissoes, antes.recibos, antes.status]);
            if (id === 'VE11') expect([m.abertas, m.recibos, m.status]).toEqual([1, 1, 'ACTIVE']);
            if (id === 'VE31') expect((await medir('origem')).principal).toBe(0);
        });
    });
    const emitirDe = async (loanId: string, quem: Quem, type: string) => (await pedir(quem, 'POST', '/api/payments/infinitepay/charges', { loanId, type })).j.charge.id as string;

    describe('caminhos do painel', () => {
        const nada = async (acao: () => Promise<any>) => { const a = await medir(); const r = await acao(); expect(await medir()).toEqual(a); return r; };
        const ROTAS: [string, string, any][] = [
            ['POST', '/api/loans/loan/settle-all', { confirm: 'QUITAR', reason: 'cliente pagou em mãos' }], ['POST', '/api/loans/loan/manual-payment', { installmentId: 'loan-p1', amount: 300, notes: 'x' }], ['POST', '/api/loans/loan/partial-payment', { amount: 1300 }],
            ['PUT', '/api/payment-receipts/rec/approve', { isDischarge: true, amount: 1300 }], ['PUT', '/api/payment-receipts/rec/approve', { isInterestOnly: true, amount: 300 }], ['PUT', '/api/payment-receipts/rec/approve', {}], ['PUT', '/api/finance/receipts/fin/approve', {}],
        ];
        it.each(ROTAS)('%s %s sem pagamento confirmado: 409, contrato intacto e tentativa na trilha', async (m, rota, corpo) => {
            await clt(); await db.paymentReceipt.create({ data: { id: 'rec', installmentId: 'loan-p1', customerId: 'c-cli', receiptUrl: 'x.png', amount: 1300, status: 'PENDING' } });
            await db.systemSetting.updateMany({ where: { key: 'payment_receipts_data' }, data: { value: JSON.stringify([{ id: 'fin', installment_id: 'loan-p1', loan_id: 'loan', customer_id: 'c-cli', amount: 300, status: 'PENDING' }]) } });
            const r = await nada(() => pedir('adm', m, rota, corpo));
            expect(r.s).toBe(409); expect(r.j.code).toMatch(/SEM_PROVA|VALOR_DIVERGENTE/);
            expect(await db.auditLog.count({ where: { action: 'BAIXA_RECUSADA_SEM_PROVA' } })).toBe(1);
            expect((await db.paymentReceipt.findUnique({ where: { id: 'rec' } })).status).toBe('PENDING');
        });
        it('anexar comprovante guarda o arquivo e não paga a recorrência', async () => {
            await clt(); const r = await nada(() => pedir('adm', 'PUT', '/api/loans/loan/installments/loan-p1/proof', { proofUrl: 'comprovante.png' }));
            expect(r.j).toMatchObject({ success: true, settled: false }); expect(await db.paymentReceipt.findMany({ select: { status: true, amount: true } })).toEqual([{ status: 'PENDING', amount: null }]);
        });
        it('comprovante sem valor não assume que o cliente pagou o devido', async () => {
            await clt(); await pedir('cli', 'POST', '/api/payment-receipts', { installmentId: 'loan-p1', receiptUrl: 'x.png' });
            expect((await db.paymentReceipt.findFirst()).amount).toBeNull();
        });
        it('aviso perdido: o botão do painel encontra o pagamento exato na InfinitePay e baixa uma vez', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; ip.respostas.set(id, pago(130000, 130000));
            const [a, b] = await Promise.all([pedir('adm', 'POST', '/api/loans/loan/settle-all', { confirm: 'QUITAR' }), aviso(id, 'nsu-1', 130000)]);
            expect([a.s, b.s].sort()).toContain(200);
            expect(await medir()).toMatchObject({ principal: 0, caixa: 130000, lancamentos: 1, declaracoes: 1, pendente: 0, status: 'COMPLETED' });
        });
        it('pagamento divergente já em conferência não serve para nenhum botão, nem somado', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; ip.respostas.set(id, pago(130000, 80000)); await aviso(id, 'nsu-1', 130000);
            ip.respostas.set(`${id}|nsu-2`, pago(130000, 50000)); await aviso(id, 'nsu-2', 130000);
            expect((await medir()).pendente).toBe(130000);
            const r = await nada(() => pedir('adm', 'POST', '/api/loans/loan/settle-all', { confirm: 'QUITAR' }));
            expect([r.s, r.j.code]).toEqual([409, 'VALOR_DIVERGENTE']); expect((await emitir('full')).j.code).toBe('IN_PROGRESS');
        });
        it('baixa chamada direto no serviço, sem cobrança em confirmação, é recusada', async () => {
            await clt(); const { applyPaymentInTransaction } = require('../paymentConfirmationService');
            await expect(db.$transaction((tx: any) => applyPaymentInTransaction(tx, { id: 'inventado', installmentId: 'loan-p1', customerId: 'c-cli', amount: 1300 }, { isDischarge: true }))).rejects.toMatchObject({ codigo: 'SEM_PROVA' });
            await cobranca('falsa', 'FULL', 130000, { status: 'CONFIRMING', paidAmountCents: 129999 });
            await expect(db.$transaction((tx: any) => applyPaymentInTransaction(tx, { id: 'falsa', installmentId: 'loan-p1', customerId: 'c-cli', amount: 1300 }, { isDischarge: true }))).rejects.toMatchObject({ codigo: 'VALOR_DIVERGENTE' });
            await expect(db.$transaction((tx: any) => applyPaymentInTransaction(tx, { id: 'falsa', installmentId: 'loan-p1', customerId: 'c-cli', amount: 1300 }, { isDischarge: false }))).rejects.toMatchObject({ codigo: 'OBRIGACAO_MUDOU' });
            expect(await medir()).toMatchObject({ principal: 100000, caixa: 0 });
        });
    });

    describe('emissão', () => {
        const opcoes = async (quem: Quem = 'cli') => (await pedir(quem, 'GET', '/api/payments/infinitepay/options/loan')).j;
        it('mostra o valor fechado de cada opção, e o link sai com o mesmo valor', async () => {
            await clt(); const o = await opcoes();
            expect(o.options.map((x: any) => [x.kind, x.available, x.amount])).toEqual([['JUROS', true, 300], ['QUITACAO', true, 1300]]);
            const r = await emitir('full', { expectedAmount: 1300 }); expect([r.s, r.j.charge.amount, r.j.charge.checkoutUrl]).toEqual([200, 1300, expect.stringContaining('/api/payments/infinitepay/open/')]);
        });
        it('moto: paga a recorrência de R$ 485,00; a quitação fica para conferência até a decisão sobre R$ 970,00 ou R$ 1.455,00', async () => {
            await moto(); const o = await opcoes('adm');
            expect(o.options.map((x: any) => [x.kind, x.available, x.amount, x.reason])).toEqual([['PARCELA', true, 485, null], ['QUITACAO', false, null, 'QUOTE_REVIEW']]);
            expect((await opcoes()).options[1].detail).toBeUndefined();
            expect((await emitir('full')).j.code).toBe('QUOTE_REVIEW'); expect(ip.links).toHaveLength(0);
        });
        it('moto: duas recorrências de R$ 485,00 pagas em separado encerram o contrato', async () => {
            await moto();
            for (const [n, saldo, status] of [[1, 48500, 'ACTIVE'], [2, 0, 'COMPLETED']] as const) { const id = (await emitir('interest_only')).j.charge.id; ip.respostas.set(id, pago(48500, 48500)); await aviso(id, `nsu-${n}`, 48500); expect(await medir()).toMatchObject({ principal: saldo, status, lancamentos: n, recibos: n, pendente: 0 }); }
            expect((await emitir('interest_only')).s).toBe(400);
        });
        it('diária: a última com multa do dia encerra; o preço é base mais R$ 20 por dia', async () => {
            await contrato('loan', 'cli', 'AUTONOMO', 100, null, [[40, -2]], 40);
            const c = (await emitir('interest_only')).j.charge; expect(c.amount).toBe(80); ip.respostas.set(c.id, pago(8000, 8000)); await aviso(c.id, 'nsu-1', 8000);
            expect(await medir()).toMatchObject({ principal: 0, abertas: 0, caixa: 8000, status: 'COMPLETED' });
        });
        it('juros de CLT pagos: principal igual e próxima recorrência criada', async () => {
            await clt(); const id = (await emitir('interest_only')).j.charge.id; ip.respostas.set(id, pago(30000, 30000)); await aviso(id, 'nsu-1', 30000);
            expect(await medir()).toMatchObject({ principal: 100000, abertas: 0, caixa: 30000, recibos: 1, declaracoes: 0, status: 'ACTIVE' });
            expect(await db.installment.findMany({ where: { loanId: 'loan', status: 'OPEN' }, select: { amount: true } })).toEqual([{ amount: 300 }]);
        });
        const IMPEDIDOS: [string, () => Promise<any>, string][] = [
            ['taxa de contrato com 3000% escrita na recorrência', () => contrato('loan', 'cli', 'CLT', 1000, 30, [[31000, 9]]), 'interest_only'],
            ['taxa 1 sem unidade', () => contrato('loan', 'cli', 'CLT', 1000, 1, [[10, 9]]), 'interest_only'],
            ['quitação com duas recorrências vencidas', () => contrato('loan', 'cli', 'CLT', 1000, 30, [[300, -40], [300, -10]]), 'full'],
            ['recorrência maior que o saldo', () => contrato('loan', 'cli', 'MOTO', 970, null, [[485, 5]], 300), 'interest_only'],
        ];
        it.each(IMPEDIDOS)('%s: não emite, não mostra valor e não muda o contrato', async (_n, montar, type) => {
            await montar(); const a = await medir(); const r = await emitir(type as any); expect([r.s, r.j.code]).toEqual([409, 'QUOTE_REVIEW']); expect(await medir()).toEqual(a);
        });
        it('sem taxa em lugar nenhum: não adivinha 30%', async () => {
            await contrato('loan', 'cli', 'CLT', 1000, null, [[300, 9]]); await db.systemSetting.deleteMany({ where: { key: 'monthlyInterestRate' } });
            expect((await emitir('interest_only')).j.code).toBe('QUOTE_REVIEW');
        });
        it('valor abaixo de R$ 1,00 não é elevado para caber no mínimo', async () => {
            await contrato('loan', 'cli', 'MOTO', 100, null, [[0.5, 5]], 0.5); const r = await emitir('interest_only'); expect(r.s).toBe(400); expect(ip.links).toHaveLength(0);
        });
        it('tela desatualizada: informa o valor novo e não cria link', async () => {
            await clt('loan', 'cli', -1); passar(DIA); const r = await emitir('interest_only', { expectedAmount: 390 });
            expect([r.s, r.j.code, r.j.error]).toEqual([409, 'PRICE_CHANGED', expect.stringContaining('R$ 410,00')]); expect(ip.links).toHaveLength(0);
        });
        it('dez cliques ao mesmo tempo geram um link', async () => {
            await clt(); ip.atraso = 150; const rs = await Promise.all(Array.from({ length: 10 }, () => emitir('full')));
            expect(new Set(rs.map(r => r.j.charge?.id)).size).toBe(1); expect(ip.links).toHaveLength(1);
        });
        it('link antigo não abre depois que o preço muda; o novo abre', async () => {
            await clt('loan', 'cli', -1); const a = (await emitir('interest_only')).j.charge, abrir = (u: string) => pedir(null, 'GET', new URL(u).pathname);
            expect((await abrir(a.checkoutUrl)).s).toBe(302); passar(DIA - HORA); passar(HORA / 2); relogio(new Date(AGORA.getTime() + DIA)); expect((await abrir(a.checkoutUrl)).s).toBe(410);
            const b = (await emitir('interest_only')).j.charge; expect(b.id).not.toBe(a.id); expect((await abrir(b.checkoutUrl)).s).toBe(302);
        });
        it('chave Pix solta não é entregue com a cobrança online ligada', async () => {
            await clt(); const a = await pedir('cli', 'POST', '/api/loans/loan/generate-payment', { type: 'full' }); expect([a.s, a.j.code, JSON.stringify(a.j).includes('chave-ficticia')]).toEqual([409, 'USE_ONLINE_PAYMENT', false]);
            expect((await pedir('cli', 'POST', '/api/pix/generate/loan-p1', {})).s).toBe(409);
        });
    });

    describe('confirmação', () => {
        it('multa cresce depois da emissão: pago dentro da validade vale o preço cotado, mesmo com o dia seguinte', async () => {
            relogio(new Date(AGORA.getTime() + 10 * HORA)); await clt('loan', 'cli', -1); const c = (await emitir('interest_only')).j.charge; expect(c.amount).toBe(390);
            passar(20 * HORA); ip.respostas.set(c.id, pago(39000, 39000)); await aviso(c.id, 'nsu-1', 39000);
            expect(await medir()).toMatchObject({ caixa: 39000, abertas: 0, pendente: 0 });
        });
        it('pagamento identificado depois da validade e sem sinal anterior vai para conferência', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; passar(30 * HORA); ip.respostas.set(id, pago(130000, 130000)); await aviso(id, 'nsu-1', 130000);
            expect(await medir()).toMatchObject({ principal: 100000, caixa: 0, pendente: 130000, declaracoes: 0 });
        });
        it('dois links pagos (juros e quitação): a obrigação é baixada uma vez, o outro valor fica pendente', async () => {
            await clt(); const j = (await emitir('interest_only')).j.charge.id, q = (await emitir('full')).j.charge.id;
            ip.respostas.set(j, pago(30000, 30000)); ip.respostas.set(q, pago(130000, 130000)); await Promise.all([aviso(j, 'nsu-1', 30000), aviso(q, 'nsu-2', 130000)]);
            const m = await medir(); expect(m.lancamentos).toBe(1); expect(m.caixa + m.pendente).toBe(160000); expect([30000, 130000]).toContain(m.caixa);
        });
        it('vinte avisos, retornos e botões do painel ao mesmo tempo: uma baixa, um recibo de quitação', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; ip.respostas.set(id, pago(130000, 130000));
            await Promise.all(Array.from({ length: 20 }, (_, i) => i % 4 === 0 ? retorno(id, 'nsu-1') : i % 4 === 1 ? pedir('adm', 'POST', '/api/loans/loan/settle-all', { confirm: 'QUITAR' }) : aviso(id, 'nsu-1', 130000)));
            expect(await medir()).toMatchObject({ principal: 0, caixa: 130000, lancamentos: 1, declaracoes: 1, pendente: 0 });
            expect(await db.paymentReceipt.count()).toBe(1);
        });
        it('contrato CLT antigo, com taxa em fração e a próxima recorrência já criada: não duplica o mês nem cobra R$ 3,00', async () => {
            await contrato('loan', 'cli', 'CLT', 1000, 0.3, [[300, 9], [300, 40]]); const id = (await emitir('interest_only')).j.charge.id; ip.respostas.set(id, pago(30000, 30000)); await aviso(id, 'nsu-1', 30000);
            let ps = await db.installment.findMany({ where: { loanId: 'loan' }, orderBy: { dueDate: 'asc' } }); expect(ps.map((p: any) => [p.amount, p.status])).toEqual([[300, 'PAID'], [300, 'OPEN']]);
            passar(60e3); const b = (await emitir('interest_only')).j.charge.id; ip.respostas.set(b, pago(30000, 30000)); await aviso(b, 'nsu-2', 30000);
            ps = await db.installment.findMany({ where: { loanId: 'loan' }, orderBy: { dueDate: 'asc' } }); expect(ps.map((p: any) => [p.amount, p.status])).toEqual([[300, 'PAID'], [300, 'PAID'], [300, 'OPEN']]); expect(new Set(ps.map((p: any) => p.dueDate.toISOString().slice(0, 7))).size).toBe(3);
        });
        it('contrato aprovado e ainda não liberado não emite cobrança', async () => { await clt(); await db.loan.update({ where: { id: 'loan' }, data: { status: 'APPROVED' } }); expect((await emitir('interest_only')).s).toBeGreaterThanOrEqual(400); expect(ip.links).toHaveLength(0); });
        it('dois pagamentos distintos consultados antes da trava: uma baixa e o segundo valor pendente', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; for (const n of ['nsu-1', 'nsu-2']) ip.respostas.set(`${id}|${n}`, pago(130000, 130000));
            // As duas consultas ficam presas no provedor: ambas leem a cobrança aberta e só depois disputam a trava.
            ip.atraso = 400; try { await Promise.all([aviso(id, 'nsu-1', 130000), aviso(id, 'nsu-2', 130000)]); } finally { ip.atraso = 0; }
            expect(await medir()).toMatchObject({ principal: 0, caixa: 130000, lancamentos: 1, declaracoes: 1, pendente: 130000 });
            await Promise.all(['nsu-1', 'nsu-2', 'nsu-1', 'nsu-2'].map(n => aviso(id, n, 130000))); expect(await medir()).toMatchObject({ caixa: 130000, lancamentos: 1, pendente: 130000 });
        });
        it('segundo pagamento com a consulta fora do ar: a rotina encontra depois e guarda como pendente', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; for (const n of ['nsu-1', 'nsu-2']) ip.respostas.set(`${id}|${n}`, pago(130000, 130000));
            await aviso(id, 'nsu-1', 130000); ip.fora = true; try { await aviso(id, 'nsu-2', 130000); } finally { ip.fora = false; }
            expect(await medir()).toMatchObject({ caixa: 130000, pendente: 0 }); passar(6 * 60e3); await novaConsulta();
            expect(await medir()).toMatchObject({ caixa: 130000, lancamentos: 1, pendente: 130000 }); passar(6 * 60e3); await novaConsulta(); expect(await medir()).toMatchObject({ pendente: 130000 });
        });
        it('os dois avisos sem resposta do provedor: as rodadas seguintes fazem uma baixa e uma pendência', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; for (const n of ['nsu-1', 'nsu-2']) ip.respostas.set(`${id}|${n}`, pago(130000, 130000));
            ip.fora = true; try { await aviso(id, 'nsu-1', 130000); await aviso(id, 'nsu-2', 130000); } finally { ip.fora = false; }
            for (let i = 0; i < 2; i++) { passar(6 * 60e3); await novaConsulta(); } expect(await medir()).toMatchObject({ caixa: 130000, lancamentos: 1, pendente: 130000 });
        });
        it('aviso inventado em pedido pago: o provedor não confirma e nada fica pendente', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; ip.respostas.set(`${id}|nsu-1`, pago(130000, 130000)); await aviso(id, 'nsu-1', 130000); await aviso(id, 'inventada', 130000);
            passar(6 * 60e3); await novaConsulta(); expect(await medir()).toMatchObject({ caixa: 130000, lancamentos: 1, pendente: 0 });
        });
        it('falha ao gravar a baixa: nada pela metade; a nova consulta termina o serviço', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; ip.respostas.set(id, pago(130000, 130000));
            await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION falha_teste() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'queda simulada'; END $$ LANGUAGE plpgsql`);
            await db.$executeRawUnsafe('CREATE TRIGGER falha_teste BEFORE INSERT ON transactions FOR EACH ROW EXECUTE FUNCTION falha_teste()');
            try { await aviso(id, 'nsu-1', 130000); expect(await medir()).toMatchObject({ principal: 100000, abertas: 1, caixa: 0, pendente: 130000, declaracoes: 0 }); } finally { await db.$executeRawUnsafe('DROP TRIGGER falha_teste ON transactions'); }
            passar(6 * 60e3); await novaConsulta(); expect(await medir()).toMatchObject({ principal: 0, caixa: 130000, lancamentos: 1, pendente: 0, declaracoes: 1 });
        });
        it('aviso falso com valor menor não bloqueia nem baixa; a consulta seguinte confirma o pagamento certo', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; ip.respostas.set(id, pago(130000, 130000)); await aviso(id, 'nsu-1', 100);
            expect(await medir()).toMatchObject({ caixa: 0, pendente: 0 }); passar(6 * 60e3); await novaConsulta(); expect(await medir()).toMatchObject({ principal: 0, caixa: 130000 });
        });
        it('banco sem conseguir guardar o aviso: responde erro para a InfinitePay mandar de novo', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id;
            await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION falha_teste() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'queda simulada'; END $$ LANGUAGE plpgsql`);
            await db.$executeRawUnsafe('CREATE TRIGGER falha_teste BEFORE UPDATE ON payment_charges FOR EACH ROW EXECUTE FUNCTION falha_teste()');
            try { expect((await aviso(id, 'nsu-1', 130000)).s).toBe(400); } finally { await db.$executeRawUnsafe('DROP TRIGGER falha_teste ON payment_charges'); }
            expect((await aviso('nao-existe', 'nsu-1', 1)).s).toBe(200);
        });
        it('valores em texto não contam como confirmados', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; ip.respostas.set(id, pago('130000', '130000')); await aviso(id, 'nsu-1', 130000); expect(await medir()).toMatchObject({ caixa: 0, pendente: 0, principal: 100000 });
        });
        it('contrato alterado depois da emissão: o preço cotado não corresponde mais e vai para conferência', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; await db.loan.update({ where: { id: 'loan' }, data: { remainingAmount: 1200 } });
            ip.respostas.set(id, pago(130000, 130000)); await aviso(id, 'nsu-1', 130000); expect(await medir()).toMatchObject({ caixa: 0, pendente: 130000, principal: 120000 });
        });
        it('cobrança em conferência: lembrete segurado, tela pede para não pagar de novo', async () => {
            await clt(); const id = (await emitir('full')).j.charge.id; ip.respostas.set(id, pago(130000, 129999)); await aviso(id, 'nsu-1', 130000);
            const { collectionGate } = require('../collectionRules'), inst = await db.installment.findUnique({ where: { id: 'loan-p1' }, include: { loan: { include: { customer: true } } } });
            expect(await collectionGate(inst, 'INSTALLMENT_DUE_7', db)).toBe('PAGAMENTO_EM_CONFERENCIA');
            const o = (await pedir('cli', 'GET', '/api/payments/infinitepay/options/loan')).j; expect([o.review?.divergent, o.options.some((x: any) => x.available)]).toEqual([true, false]);
            expect((await retorno(id)).j.charge).toMatchObject({ status: 'NEEDS_REVIEW', divergent: true, checkoutUrl: null });
            const trilha = JSON.parse((await db.auditLog.findFirst({ where: { action: 'payment_needs_review' } })).details); expect(trilha).toMatchObject({ esperado: 130000, recebido: 129999, diferenca: -1, finalidade: 'FULL', source: 'webhook' });
        });
    });
});
