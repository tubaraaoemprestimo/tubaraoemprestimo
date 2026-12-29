// Aceite, ativação e próxima recorrência com as rotas reais, PostgreSQL local descartável (nome teste_*).
// Rodar: OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_x npx vitest --run contratacao.integration
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { limpar } from '../operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../operacao360/__tests__/ambiente';
import { fracaoDaTaxa, proximoVencimento, valorDaRecorrencia, vencimentos } from '../contratacao';

vi.setConfig({ testTimeout: 120000, hookTimeout: 120000 });
const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('regras puras da contratação', () => {
    it.each([['30', 0.3], [30, 0.3], ['30,5', 0.305], [0.3, 0.3], [0, null], ['', null], [null, null], ['x', null]])('taxa %s', (v, esperado) => { const r = fracaoDaTaxa(v); esperado === null ? expect(r).toBeNull() : expect(r).toBeCloseTo(esperado as number, 9); });
    it('30% de R$ 1.000,00 no CLT é R$ 300,00, nunca R$ 31.000,00', () => {
        expect(valorDaRecorrencia({ perfil: 'CLT', principal: 1000, quantidade: 1, fracao: 0.3 })).toBe(300);
        expect(valorDaRecorrencia({ perfil: 'GARANTIA', principal: 1000, quantidade: 6, fracao: 0.3 })).toBe(300);
        expect(valorDaRecorrencia({ perfil: 'MOTO', principal: 1000, quantidade: 2, fracao: 0.3 })).toBe(650);
        expect(valorDaRecorrencia({ perfil: 'AUTONOMO', principal: 1000, quantidade: 30, fracao: 0, diaria: 43.33 })).toBe(43.33);
        expect(valorDaRecorrencia({ perfil: 'MOTO', principal: 970, quantidade: 2, fracao: 0.3, fixo: 485 })).toBe(485);
    });
    it.each([
        ['paga antes, no mês anterior', '2027-01-05', '2026-12-28', '2027-02-05'], ['paga antes, no mesmo mês', '2027-01-05', '2027-01-03', '2027-02-05'], ['paga no dia', '2027-01-05', '2027-01-05', '2027-02-05'],
        ['paga atrasada: como já era', '2026-11-05', '2026-12-10', '2027-01-05'], ['dia 31 em mês curto', '2027-01-31', '2027-01-30', '2027-02-28'],
    ])('próxima recorrência, %s', (_n, vence, hoje, esperado) => { expect(dia(proximoVencimento(new Date(`${vence}T12:00:00`), new Date(`${hoje}T12:00:00`)))).toBe(esperado); });
    it('pagamento tarde da noite mantém a hora do vencimento', () => { expect(proximoVencimento(new Date(2027, 0, 5), new Date(2027, 0, 5, 22, 30)).getTime()).toBe(new Date(2027, 1, 5).getTime()); });
    it('a primeira recorrência é a data informada, mesmo com outro dia de vencimento', () => { expect(vencimentos('2027-01-27T12:00:00', 3, 'MONTHLY', 10).map(dia)).toEqual(['2027-01-27', '2027-02-10', '2027-03-10']); });
    it('diária pula domingo; mensal não transborda o mês curto', () => {
        expect(vencimentos('2027-01-02T12:00:00', 3, 'DAILY').map(dia)).toEqual(['2027-01-02', '2027-01-04', '2027-01-05']);
        expect(vencimentos('2027-01-31T12:00:00', 3, 'MONTHLY', 31).map(dia)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
    });
});

describe.skipIf(!URL_TESTE)('contratação — rotas reais e PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', evo: any, rede: any;
    const pedir = async (quem: string, metodo: string, rota: string, corpo: any = {}) => {
        const r = await fetch(base + rota, { method: metodo, headers: { 'content-type': 'application/json', connection: 'close', authorization: `Bearer ${jwt.sign({ id: quem }, process.env.JWT_SECRET!, { expiresIn: '1h' })}` }, body: JSON.stringify(corpo) });
        const t = await r.text(); try { return { s: r.status, j: JSON.parse(t) }; } catch { return { s: r.status, j: t as any }; }
    };
    const pedido = (perfil: string, status: string, extra: object = {}) => db.loanRequest.create({ data: { id: 'ped', userId: 'cli', customerId: 'c-cli', clientName: 'Pessoa Fictícia', cpf: '1', email: 'cli@exemplo.invalid', phone: '11955550001', amount: 1000, installments: 1, status, profileType: perfil, ...extra } });
    const ativar = (extra: object = {}) => pedir('adm', 'POST', '/api/loan-requests/ped/activate-contract', { principalAmount: 1000, totalInstallments: 1, firstPaymentDate: '2027-01-21', pixReceiptUrl: 'data:image/png;base64,AA==', interestRate: 30, paymentFrequency: 'MONTHLY', dueDay: 21, ...extra });
    const parcelas = () => db.installment.findMany({ orderBy: { dueDate: 'asc' } });

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); Object.assign(process.env, { STRIPE_SECRET_KEY: 'x', RESEND_API_KEY: 'x', WA_SEND_MIN_GAP_MS: '1', WA_SEND_MAX_GAP_MS: '2' });
        db = new PrismaClient(); (globalThis as any).prisma = db; for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => {});
        const a = express(); a.use(express.json({ limit: '5mb' })); a.use('/api/loan-requests', require('../../routes/loanRequests').loanRequestsRouter);
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    });
    beforeEach(async () => {
        await limpar(db);
        for (const [id, role] of [['adm', 'ADMIN'], ['cli', 'CLIENT'], ['outro', 'CLIENT']]) await db.user.create({ data: { id, name: id, email: `${id}@exemplo.invalid`, password: 'x', role } });
        await db.customer.create({ data: { id: 'c-cli', userId: 'cli', name: 'Pessoa Fictícia', cpf: '00000000001', email: 'cli@exemplo.invalid', phone: '11955550001' } });
        await db.systemSetting.create({ data: { key: 'monthlyInterestRate', value: '30' } });
    });
    afterAll(async () => { srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); rede?.restaurar(); await db?.$disconnect(); });

    it('CLT com 30%: recorrência de R$ 300,00, e a cobrança aceita esse preço', async () => {
        await pedido('CLT', 'APPROVED'); expect((await ativar()).s).toBe(200); expect((await parcelas()).map((p: any) => p.amount)).toEqual([300]);
        const loan = await db.loan.findFirst({ include: { installments: true, customer: true, loanRequest: { select: { profileType: true } } } }); expect(loan).toMatchObject({ status: 'ACTIVE', interestRate: 30, remainingAmount: 1000 });
        const { computeLoanPaymentQuote } = require('../../routes/loans'); expect(await computeLoanPaymentQuote(loan, loan.customer, 'interest_only', { referencia: new Date('2027-01-10T15:00:00Z') })).toMatchObject({ impedimento: null, paymentAmount: 300 });
    });
    it('sem taxa: CLT usa a da configuração; moto divide só o capital', async () => {
        await pedido('CLT', 'APPROVED'); await ativar({ interestRate: null }); expect((await parcelas())[0].amount).toBe(300);
        await db.installment.deleteMany(); await db.loan.deleteMany(); await db.loanRequest.deleteMany(); await pedido('MOTO', 'APPROVED'); await ativar({ interestRate: null, totalInstallments: 2 }); expect((await parcelas()).map((p: any) => p.amount)).toEqual([500, 500]);
    });
    it('taxa negociada na proposta vale quando o campo vem vazio', async () => { await pedido('GARANTIA', 'APPROVED', { monthlyRate: 10 }); await ativar({ interestRate: null }); expect((await parcelas())[0].amount).toBe(100); expect((await db.loan.findFirst()).interestRate).toBe(10); });
    it('link gerado antes da liberação e não pago não trava a ativação; com aviso de pagamento, trava', async () => {
        await pedido('CLT', 'PENDING', { monthlyRate: 30 }); await pedir('adm', 'PUT', '/api/loan-requests/ped/approve'); const l = await db.loan.findFirst(), cob = (id: string, x: object = {}) => db.paymentCharge.create({ data: { id, customerId: 'c-cli', loanId: l.id, installmentId: 'antiga', chargeType: 'INTEREST_ONLY', description: 'x', amountCents: 30000, status: 'PAYMENT_LINK_CREATED', ...x } });
        await cob('k1', { webhookPayload: { eventos: [{ nsu: 'n' }] } }); expect((await ativar()).s).toBe(409); await db.paymentCharge.deleteMany(); await cob('k2'); expect((await ativar()).s).toBe(200); expect((await db.paymentCharge.findFirst()).status).toBe('CANCELLED');
    });
    it('taxa em fração na tela é recusada: 0,3 pode ser 0,3% ou 30%', async () => { await pedido('CLT', 'APPROVED'); for (const t of [0.3, 1]) expect((await ativar({ interestRate: t })).s).toBe(400); expect(await db.loan.count()).toBe(0); });
    it('taxa acima de 100% é recusada e nada é criado', async () => { await pedido('CLT', 'APPROVED'); expect((await ativar({ interestRate: 3000 })).s).toBe(400); expect(await db.loan.count()).toBe(0); });
    it('dois cliques: um contrato, uma saída de caixa; reativar não devolve o saldo já pago', async () => {
        await pedido('MOTO', 'APPROVED'); const r = await Promise.all([ativar(), ativar()]); expect(r.map(x => x.s)).toEqual([200, 200]); expect(r.filter(x => x.j.repetido)).toHaveLength(1);
        expect([await db.loan.count(), await db.transaction.count(), await db.installment.count()]).toEqual([1, 1, 1]);
        await db.loan.updateMany({ data: { remainingAmount: 400 } }); expect((await ativar()).j.repetido).toBe(true); expect((await db.loan.findFirst()).remainingAmount).toBe(400);
    });
    it('contrato pré-criado na aprovação: as recorrências são refeitas com o valor certo e o caixa não repete', async () => {
        await pedido('CLT', 'PENDING', { monthlyRate: 30 }); expect((await pedir('adm', 'PUT', '/api/loan-requests/ped/approve')).s).toBe(200); expect((await parcelas())[0].amount).toBe(300);
        expect((await ativar({ principalAmount: 2000 })).s).toBe(200); expect((await parcelas()).map((p: any) => p.amount)).toEqual([600]); expect([await db.loan.count(), await db.transaction.count()]).toEqual([1, 1]); expect((await db.transaction.findFirst()).amount).toBe(2000); expect((await db.customer.findFirst()).totalDebt).toBe(2000);
    });
    it('três meses em dia, com a rotina diária junto: um juro por mês, mesmo com dia de vencimento diferente da primeira data', async () => {
        await pedido('CLT', 'APPROVED'); await ativar({ firstPaymentDate: '2027-01-27', dueDay: 10 }); const { catchUpInterestOnlyRolloverInstallments } = require('../collectionAutomationService'), { applyPaymentInTransaction } = require('../paymentConfirmationService');
        const pagar = async (n: number) => { const p = (await parcelas()).find((x: any) => x.status === 'OPEN')!, l = await db.loan.findFirst(), id = `pg-${n}`; await db.paymentCharge.create({ data: { id, provider: 'INFINITEPAY', customerId: 'c-cli', loanId: l.id, installmentId: p.id, chargeType: 'INTEREST_ONLY', description: 'x', amountCents: 30000, paidAmountCents: 30000, status: 'CONFIRMING' } }); const r = await db.paymentReceipt.create({ data: { id, installmentId: p.id, customerId: 'c-cli', receiptUrl: 'x', amount: 300, status: 'APPROVED' } }); await db.$transaction((tx: any) => applyPaymentInTransaction(tx, r, {})); };
        vi.useFakeTimers({ toFake: ['Date'] });
        try { for (const [i, d] of ['2027-01-27', '2027-02-27', '2027-03-27'].entries()) { for (const x of [3, 11, 20]) await catchUpInterestOnlyRolloverInstallments(new Date(`${d.slice(0, 8)}${String(x).padStart(2, '0')}T12:00:00`)); vi.setSystemTime(new Date(`${d}T12:00:00`)); await pagar(i); } await catchUpInterestOnlyRolloverInstallments(new Date('2027-04-15T12:00:00')); } finally { vi.useRealTimers(); }
        const ps = await parcelas(); expect(ps.map((p: any) => [dia(p.dueDate).slice(0, 7), p.amount, p.status])).toEqual([['2027-01', 300, 'PAID'], ['2027-02', 300, 'PAID'], ['2027-03', 300, 'PAID'], ['2027-04', 300, 'OPEN']]);
    });
    it('taxa da contraproposta fora do percentual é recusada', async () => { await pedido('CLT', 'PENDING'); for (const interestRate of [0.3, 1, 3000]) expect((await pedir('adm', 'PUT', '/api/loan-requests/ped/approve-with-counteroffer', { approvedAmount: 800, interestRate })).s).toBe(400); expect((await db.loanRequest.findFirst()).status).toBe('PENDING'); });
    it('contraproposta: o aceite responde certo, não cria contrato nem caixa, e a equipe ativa depois', async () => {
        await pedido('CLT', 'PENDING_ACCEPTANCE', { approvedAmount: 800, requestedAmount: 1000, monthlyRate: 30 });
        expect((await pedir('outro', 'PUT', '/api/loan-requests/ped/accept-counteroffer')).s).toBe(403);
        const r = await Promise.all([1, 2].map(() => pedir('cli', 'PUT', '/api/loan-requests/ped/accept-counteroffer'))); expect(r.map(x => x.s)).toEqual([200, 200]); expect(r.filter(x => x.j.repetido)).toHaveLength(1);
        expect(await db.loanRequest.findFirst()).toMatchObject({ status: 'APPROVED', counterOfferAccepted: true, amount: 800 }); expect([await db.loan.count(), await db.transaction.count()]).toEqual([0, 0]);
        expect((await ativar({ principalAmount: 800 })).s).toBe(200); expect((await parcelas())[0].amount).toBe(240);
    });
});
