// Indicadores do painel: rotas reais, PostgreSQL descartável, relógio fixo. Os valores esperados vêm do JSON de casos ou estão escritos à mão.
// Rodar: OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_x npx vitest --run indicadores.integration
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import path from 'path';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { limpar } from '../../operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../../operacao360/__tests__/ambiente';
import CASOS from './casos-financeiro.json';

vi.setConfig({ testTimeout: 300000, hookTimeout: 180000 });
const uuid = (k: string) => { const h = Buffer.from(k.padEnd(16, '_')).toString('hex').slice(0, 32); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };

describe.skipIf(!URL_TESTE)('Indicadores — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', evo: any, rede: any;
    const pedir = async (quem: string | null, metodo: string, rota: string, corpo?: any) => {
        const r = await fetch(base + rota, { method: metodo, headers: { 'content-type': 'application/json', connection: 'close', ...(quem && { authorization: `Bearer ${jwt.sign({ id: quem }, process.env.JWT_SECRET!, { expiresIn: '900d' })}` }) }, ...(metodo !== 'GET' && { body: JSON.stringify(corpo ?? {}) }) });
        const t = await r.text(); try { return { s: r.status, j: JSON.parse(t) }; } catch { return { s: r.status, j: t as any }; }
    };
    const ler = async (rota: string) => { const r = await pedir('adm', 'GET', `/api/indicadores${rota}`); expect(r.s, JSON.stringify(r.j).slice(0, 200)).toBe(200); return r.j; };
    const valores = async (ids: string, q = '') => { const { indicadores } = await ler(`?ids=${ids}${q}`); return Object.fromEntries(Object.entries<any>(indicadores).map(([k, v]) => [k, v.valor])); };
    const tudo = async (id: string, q = '') => { const itens: any[] = []; let cursor = '', p: any; do { p = await ler(`/${id}?${q}${cursor && `&cursor=${cursor}`}`); itens.push(...p.itens); cursor = p.proximo || ''; } while (cursor); return { itens, p }; };
    const cliente = (id: string, extra: object = {}) => db.customer.create({ data: { id, name: `Pessoa ${id}`, cpf: `9${id.replace(/\D/g, '').padStart(10, '0')}`.slice(0, 11), email: `${id}@exemplo.invalid`, phone: '11955550000', joinedAt: new Date('2026-10-01T12:00:00Z'), ...extra } });
    async function contrato(id: string, dono: string, valor: number, perfil = 'CLT', status = 'ACTIVE', inicio = '2026-10-05T12:00:00Z') {
        await db.loanRequest.create({ data: { id: `ped-${id}`, customerId: dono, clientName: `Pessoa ${dono}`, cpf: '1', email: 'x@exemplo.invalid', phone: '1', amount: valor, status: 'ACTIVE', profileType: perfil, createdAt: new Date(inicio) } });
        await db.loan.create({ data: { id, customerId: dono, requestId: `ped-${id}`, amount: valor, principalAmount: valor, remainingAmount: valor, installmentsCount: 1, totalInstallments: 1, status, interestRate: 30, startDate: new Date(inicio) } });
    }
    const mov = (id: string, valor: number, quando: string, descricao: string, x: object = {}) => db.transaction.create({ data: { id, type: 'IN', category: 'PAYMENT', amount: valor, date: new Date(quando), createdAt: new Date(quando), description: descricao, ...x } });
    const divisao = (loan: string, enc: number, jur: number, cap: number) => `contrato:${loan} method:PIX fees:${enc} interest:${jur} principal:${cap}`;

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); Object.assign(process.env, { STRIPE_SECRET_KEY: 'x', RESEND_API_KEY: 'x' });
        db = new PrismaClient(); (globalThis as any).prisma = db;
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-29T15:00:00Z') }); for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => {});
        const a = express(), raiz = path.join(__dirname, '../../..'); a.use(express.json());
        for (const [r, f, m] of [['/api/indicadores', 'indicadores', 'indicadoresRouter'], ['/api/finance', 'finance', 'financeRouter'], ['/api/loans', 'loans', 'loansRouter'], ['/api/payment-receipts', 'paymentReceipts', 'paymentReceiptsRouter']]) a.use(r, require(path.join(raiz, 'routes', f))[m]);
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    });
    beforeEach(async () => {
        vi.setSystemTime(new Date('2026-12-29T15:00:00Z')); await limpar(db);
        for (const [id, role] of [['adm', 'ADMIN'], ['cli', 'CLIENT']]) await db.user.create({ data: { id, name: id, email: `${id}@exemplo.invalid`, password: 'x', role } });
    });
    afterAll(async () => { vi.useRealTimers(); srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); rede?.restaurar(); await db?.$disconnect(); });

    describe('A · quitação de R$ 1.300,00', () => {
        const L = uuid('contrato-a');
        beforeEach(async () => { await cliente('c-a1'); await contrato(L, 'c-a1', 1000); await db.installment.create({ data: { id: 'p-a', loanId: L, amount: 300, dueDate: new Date('2027-01-07T00:00:00Z'), status: 'OPEN', isInterestPayment: true } }); });
        it('conta R$ 1.300,00 uma vez em todo lugar; resultado de R$ 300,00', async () => {
            // A baixa digitada não existe mais; o histórico que ela deixou continua legível.
            expect((await pedir('adm', 'POST', `/api/loans/${L}/partial-payment`, { amount: 1300, paymentMethod: 'PIX' })).s).toBeGreaterThanOrEqual(400); expect(await db.transaction.count()).toBe(0);
            await mov('antiga', 1300, '2026-12-29T14:59:00Z', `Pagamento parcial ${divisao(L, 0, 300, 1000)}`); await db.installment.update({ where: { id: 'p-a' }, data: { amount: 0, status: 'PAID', paidAt: new Date('2026-12-29T14:59:00Z') } });
            const hoje = (await pedir('adm', 'GET', '/api/finance/today-summary')).j; expect([hoje.paymentsReceivedToday, hoje.paymentsReceivedCount]).toEqual([1300, 1]);
            for (const q of ['&periodo=hoje', '&periodo=mes', '&periodo=ano', '&periodo=tudo']) expect(await valores('recebido_bruto,resultado,recebido_liquido,despesas', q), q).toEqual({ recebido_bruto: 130000, resultado: 30000, recebido_liquido: 130000, despesas: 0 });
            const { p, itens } = await tudo('recebido_bruto', 'periodo=hoje'); expect([p.valor, p.quantidade, itens.length]).toEqual([130000, 1, 1]); expect(itens[0]).toMatchObject({ contratoId: L, clienteId: 'c-a1', parcela: 130000, situacao: 'Vínculo comprovado', extra: { capital: 100000, juros: 30000, encargos: 0 } });
            // A parcela foi zerada pela própria baixa: somar parcelas pagas daria R$ 0,00.
            expect((await db.installment.findUnique({ where: { id: 'p-a' } })).amount).toBe(0); expect(p.conferencia.fontes.map((f: any) => f.valor)).toEqual([130000, 0, 0, 0]); expect(p.conferencia.pontos[0].texto).toMatch(/à mão no painel, R\$ 1\.300,00/);
        });
        it('comprovante aprovado gera um ingresso só; sem divisão gravada o resultado fica indisponível, não estimado', async () => {
            const em = new Date('2026-12-29T14:59:00Z'); await db.paymentReceipt.create({ data: { id: 'rec-a', installmentId: 'p-a', customerId: 'c-a1', receiptUrl: 'x', amount: 1300, createdAt: em } });
            expect((await pedir('adm', 'PUT', '/api/payment-receipts/rec-a/approve', { isDischarge: true, amount: 1300 })).s).toBeGreaterThanOrEqual(400); expect(await db.transaction.count()).toBe(0);
            await db.paymentReceipt.update({ where: { id: 'rec-a' }, data: { status: 'APPROVED', reviewedAt: em } }); await mov('conf', 1300, em.toISOString(), `Pagamento confirmado - ${L.slice(0, 8)}`);
            const { indicadores: i } = await ler('?ids=recebido_bruto,resultado,comprovantes_aprovados&periodo=hoje'); expect([i.recebido_bruto.valor, i.recebido_bruto.quantidade, i.comprovantes_aprovados.valor]).toEqual([130000, 1, 130000]);
            expect(i.resultado).toMatchObject({ valor: null, disponibilidade: 'indisponivel' }); expect(i.resultado.aviso).toMatch(/R\$ 1\.300,00, o sistema não gravou/);
            const { itens } = await tudo('recebido_bruto', 'periodo=hoje'); expect(itens[0]).toMatchObject({ clienteId: null, situacao: 'Vínculo não comprovado' });
            const e = await ler(`/evento/movimentos/${itens[0].id}`); expect(e.vinculos).toEqual([]); expect(e.indicios).toHaveLength(1); expect(e.indicios[0].detalhe).toMatch(/indício, não prova/);
        });
        it('estorno total: entrada no dia dela, saída no dia dela, caixa zero e as duas linhas visíveis', async () => {
            await mov('t1', 1300, '2026-11-20T12:00:00Z', `Pagamento parcial ${divisao(L, 0, 300, 1000)}`); await mov('t2', 1300, '2026-12-03T12:00:00Z', `Estorno: ${divisao(L, 0, 300, 1000)}`, { type: 'OUT' });
            expect(await valores('recebido_bruto,devolucoes,recebido_liquido,resultado')).toEqual({ recebido_bruto: 130000, devolucoes: 130000, recebido_liquido: 0, resultado: 0 });
            expect(await valores('recebido_bruto,devolucoes,recebido_liquido', '&periodo=mes')).toEqual({ recebido_bruto: 0, devolucoes: 130000, recebido_liquido: -130000 }); expect((await tudo('recebido_liquido')).itens.map((x: any) => x.parcela)).toEqual([-130000, 130000]);
        });
    });

    describe('B · casos do arquivo independente', () => {
        beforeEach(async () => {
            for (const c of ['C01', 'C02']) await cliente(c); for (const c of CASOS.entrada.contratos) await contrato(uuid(c.contrato_id), c.cliente_id, 1000);
            for (const r of CASOS.entrada.registros as any[]) {
                const d = divisao(uuid(r.contrato_id || ''), 0, (r.juros || 0) / 100, (r.capital || 0) / 100);
                if (r.tipo === 'recebimento_confirmado') await mov(r.id, r.valor / 100, r.instante_utc, `Pagamento parcial ${d}`); if (r.tipo === 'devolucao_confirmada') await mov(r.id, r.valor / 100, r.instante_utc, `Estorno: ${d}`, { type: 'OUT' });
                if (r.tipo === 'despesa_geral_paga') await mov(r.id, r.valor / 100, r.instante_utc, 'Conta de luz', { type: 'OUT', category: 'EXPENSE' });
                if (r.tipo === 'pagamento_pendente' || r.tipo === 'comprovante_vinculado') { await db.installment.create({ data: { id: `i-${r.id}`, loanId: uuid(r.contrato_id), amount: r.valor / 100, dueDate: new Date(r.instante_utc), status: 'OPEN' } }); await db.paymentReceipt.create({ data: { id: r.id, installmentId: `i-${r.id}`, customerId: CASOS.entrada.contratos.find(c => c.contrato_id === r.contrato_id)!.cliente_id, receiptUrl: 'x', amount: r.valor / 100, createdAt: new Date(r.instante_utc), ...(r.tipo === 'comprovante_vinculado' && { status: 'APPROVED', reviewedAt: new Date(r.instante_utc) }) } }); }
            }
        });
        const q = (e: any) => { const f = new Date(+new Date(e.fim_exclusivo) - 1); return `de=${e.inicio_inclusivo.slice(0, 10)}&ate=${new Date(+f - 3 * 36e5).toISOString().slice(0, 10)}`; };
        it.each(CASOS.esperado.map(e => [e.periodo, e] as const))('%s: total, cliente, contrato e lista em centavos', async (_n, e) => {
            const t: any = e.total, ids = 'recebido_bruto,devolucoes,recebido_liquido,despesas,fluxo_apos_despesas,resultado,capital_recuperado,juros_recebidos,encargos_recebidos', { indicadores: i } = await ler(`?ids=${ids}&${q(e)}`);
            expect([i.recebido_bruto.quantidade, i.devolucoes.quantidade, ...ids.split(',').map(k => i[k].valor)]).toEqual([t.recebimentos_confirmados, t.devolucoes_confirmadas, t.recebido_bruto, t.devolvido, t.recebido_apos_devolucoes, t.despesas, t.fluxo_apos_despesas, t.juros_liquidos - t.despesas, t.capital_liquido, t.juros_liquidos, 0]);
            const { itens, p } = await tudo('fluxo_apos_despesas', q(e)); expect(itens.map((x: any) => x.id).sort()).toEqual([...e.eventos_financeiros].sort()); expect(itens.reduce((s: number, x: any) => s + x.parcela, 0)).toBe(p.valor);
            for (const [chave, mapa] of [['clienteId', e.por_cliente], ['contratoId', e.por_contrato]] as const) for (const [k, v] of Object.entries<any>(mapa)) {
                const alvo = chave === 'contratoId' ? uuid(k) : k, dele = itens.filter((x: any) => x[chave] === alvo && x.classe !== 'DESPESA'), soma = (f: (x: any) => number) => dele.reduce((s: number, x: any) => s + f(x), 0);
                expect([k, soma(x => x.parcela), soma(x => (x.classe === 'RECEBIMENTO' ? x.extra.capital : -x.extra.capital)), soma(x => (x.classe === 'RECEBIMENTO' ? x.extra.juros : -x.extra.juros))]).toEqual([k, v.recebido_apos_devolucoes, v.capital_liquido, v.juros_liquidos]);
            }
            const total = (await ler(`/recebido_bruto?${q(e)}`)); if (e.periodo.startsWith('novembro')) expect(total.conferencia.pontos.some((x: any) => /mesmo valor no mesmo segundo/.test(x.texto))).toBe(true);
        });
        it('virada em Brasília: 23h59min59s de 30/11 é novembro; meia-noite de 01/12 é dezembro', async () => {
            expect(await valores('recebido_bruto', '&de=2026-11-30&ate=2026-11-30')).toEqual({ recebido_bruto: 97000 }); expect(await valores('recebido_bruto', '&de=2026-12-01&ate=2026-12-01')).toEqual({ recebido_bruto: 130000 });
            const { pontos } = await ler('/serie?ids=recebido_bruto,devolucoes&passo=mes&periodo=tudo'); expect(pontos.map((x: any) => [x.dia, x.recebido_bruto, x.devolucoes])).toEqual([['2026-11-01', 97000, 0], ['2026-12-01', 130000, 48500]]);
        });
        it('contrato com entrada e devolução: líquido zero e os dois movimentos abertos', async () => {
            const { itens, p } = await tudo('recebido_liquido', `busca=${uuid('CT02')}`); expect(itens.map((x: any) => x.id).sort()).toEqual(['D01', 'R01']); expect(p.filtrado).toEqual({ valor: 0, quantidade: 2 }); expect(p.valor).toBe(178500);
            const e = await ler(`/evento/contratos/${uuid('CT02')}`); expect(e.vinculos.filter((v: any) => v.familia === 'movimentos')).toHaveLength(2);
        });
    });

    describe('lista, busca e retrato', () => {
        it.each([0, 1, 49, 50, 51, 199, 200, 201, 350])('%i entradas de R$ 100,00: a soma de todas as páginas bate com o card', async q => {
            await cliente('c-1'); await contrato(uuid('lote'), 'c-1', 1000);
            await db.transaction.createMany({ data: Array.from({ length: q }, (_, k) => ({ id: `t${String(k).padStart(4, '0')}`, type: 'IN', category: 'PAYMENT', amount: 100, date: new Date('2026-12-10T12:00:00Z'), description: `Pagamento parcial contrato:${uuid('lote')} fees:0 interest:100 principal:0` })) });
            for (const ordem of ['recentes', 'menor']) { const { itens, p } = await tudo('recebido_bruto', `ordem=${ordem}`); expect([p.valor, p.quantidade, itens.length, new Set(itens.map((x: any) => x.id)).size, itens.reduce((s: number, x: any) => s + x.parcela, 0)]).toEqual([q * 10000, q, q, q, q * 10000]); }
        });
        it('registro novo entre duas páginas: avisa que o retrato mudou', async () => {
            await db.transaction.createMany({ data: Array.from({ length: 60 }, (_, k) => ({ id: `t${k}`, type: 'IN', category: 'PAYMENT', amount: 10, date: new Date('2026-12-10T12:00:00Z'), description: 'x' })) });
            const a = await ler('/recebido_bruto?'), q = `corte=${a.corte}&versao=${a.versao}&cursor=${a.proximo}`; expect((await ler(`/recebido_bruto?${q}`)).mudou).toBe(false);
            await mov('novo', 5, '2026-12-11T12:00:00Z', 'x'); const b = await ler(`/recebido_bruto?${q}`); expect([b.mudou, b.valor]).toEqual([true, 60500]);
        });
        it('valor editado sem mudar a quantidade também muda o retrato', async () => { await mov('e', 10, '2026-12-01T12:00:00Z', 'x'); const a = await ler('/recebido_bruto?'); await db.transaction.update({ where: { id: 'e' }, data: { amount: 10.01 } }); const b = await ler(`/recebido_bruto?versao=${a.versao}`); expect([a.valor, b.valor, b.mudou]).toEqual([1000, 1001, true]); });
        it('centavos quebrados não acumulam erro; movimento futuro fica fora', async () => { for (let i = 0; i < 30; i++) await mov(`c${i}`, 0.1, '2026-12-02T12:00:00Z', 'x'); await mov('fut', 999, '2026-12-30T12:00:00Z', 'x'); expect(await valores('recebido_bruto', '&periodo=mes')).toEqual({ recebido_bruto: 300 }); });
        it('busca com caractere especial é texto; filtro mostra subtotal sem trocar o total', async () => {
            await mov('a', 10, '2026-12-01T12:00:00Z', 'Pagamento manual - Fulano 100%'); await mov('b', 20, '2026-12-01T12:00:00Z', 'Pagamento confirmado - abc'); const r = await ler(`/recebido_bruto?busca=${encodeURIComponent('100%')}`); expect([r.valor, r.filtrado.valor, r.itens.length]).toEqual([3000, 1000, 1]);
            const f = await ler(`/recebido_bruto?origem=${encodeURIComponent('Painel: baixa manual')}`); expect([f.filtrado, f.filtros.origens.length]).toEqual([{ valor: 1000, quantidade: 1 }, 2]);
        });
    });

    describe('fontes e classificação', () => {
        it('aporte, correção, repasse e empréstimo não viram recebimento', async () => {
            for (const [i, type, category] of [['1', 'IN', 'PAYMENT'], ['2', 'IN', 'INVESTMENT'], ['3', 'IN', 'FEE'], ['4', 'OUT', 'LOAN'], ['5', 'OUT', 'INVESTMENT_PAYOUT'], ['6', 'OUT', 'EXPENSE'], ['7', 'OUT', 'OUTRA']]) await mov(i, 100, '2026-12-01T12:00:00Z', 'x', { type, category });
            expect(await valores('recebido_bruto,capital_liberado,despesas,a_classificar,devolucoes,entradas,saidas,saldo_movimento,repasses')).toEqual({ recebido_bruto: 10000, capital_liberado: 10000, despesas: 10000, a_classificar: 0, devolucoes: 0, entradas: 20000, saidas: 30000, saldo_movimento: -10000, repasses: 10000 }); expect((await tudo('a_classificar')).itens).toHaveLength(2);
        });
        it('comprovante de novembro aprovado em dezembro: caixa em dezembro, com a data do envio à vista', async () => {
            await cliente('c-1'); await contrato(uuid('nov'), 'c-1', 1000, 'MOTO'); await db.installment.create({ data: { id: 'pn', loanId: uuid('nov'), amount: 200, dueDate: new Date('2026-11-25T00:00:00Z'), status: 'OPEN' } }); await db.paymentReceipt.create({ data: { id: 'rn', installmentId: 'pn', customerId: 'c-1', receiptUrl: 'x', amount: 200, createdAt: new Date('2026-11-20T12:00:00Z') } });
            expect(await valores('comprovantes_pendentes,comprovantes_a_conferir')).toEqual({ comprovantes_pendentes: 20000, comprovantes_a_conferir: 1 }); const em = new Date('2026-12-29T14:59:00Z'); await db.paymentReceipt.update({ where: { id: 'rn' }, data: { status: 'APPROVED', reviewedAt: em } }); await mov('mn', 200, em.toISOString(), `Pagamento confirmado - ${uuid('nov').slice(0, 8)}`);
            expect(await valores('recebido_bruto,comprovantes_aprovados', '&periodo=mes')).toEqual({ recebido_bruto: 20000, comprovantes_aprovados: 20000 }); expect(await valores('recebido_bruto', '&periodo=mes_passado')).toEqual({ recebido_bruto: 0 });
            const e = await ler('/evento/comprovantes/rn'); expect(e.campos.map((c: any) => c.nome)).toEqual(expect.arrayContaining(['Enviado em', 'Conferido em', 'Vencimento da parcela']));
        });
        it('cobrança só gerada, em conferência e comprovante recusado ficam fora do recebido', async () => {
            await cliente('c-1'); await contrato(uuid('cob'), 'c-1', 1000); for (const [i, status, pago] of [['c1', 'PAYMENT_LINK_CREATED', null], ['c2', 'NEEDS_REVIEW', 29999], ['c3', 'PAID', 30000]] as const) await db.paymentCharge.create({ data: { id: i, customerId: 'c-1', loanId: uuid('cob'), chargeType: 'INTEREST_ONLY', description: 'x', amountCents: 30000, status, paidAmountCents: pago, paidAt: pago ? new Date('2026-12-01T12:00:00Z') : null } });
            const r = await ler('/recebido_bruto?'); expect(r.valor).toBe(0); expect(r.conferencia.pontos.map((p: any) => p.abrir)).toEqual(['online_confirmado', 'online_revisao']); expect(r.conferencia.externa).toMatch(/pendente/);
        });
        it('20 avisos do mesmo pagamento: uma linha', async () => { const { applyPaymentInTransaction } = require('../../paymentConfirmationService'); await cliente('c-1'); await contrato(uuid('rep'), 'c-1', 1000); await db.installment.create({ data: { id: 'pr', loanId: uuid('rep'), amount: 300, dueDate: new Date('2027-01-10T00:00:00Z'), status: 'OPEN' } }); const rec = await db.paymentReceipt.create({ data: { id: 'rr', installmentId: 'pr', customerId: 'c-1', receiptUrl: 'x', amount: 300, status: 'APPROVED', reviewedAt: new Date() } }); await db.paymentCharge.create({ data: { id: 'rr', provider: 'INFINITEPAY', customerId: 'c-1', loanId: uuid('rep'), installmentId: 'pr', chargeType: 'INTEREST_ONLY', description: 'x', amountCents: 30000, paidAmountCents: 30000, status: 'CONFIRMING' } }); const aplicar = () => db.$transaction((tx: any) => applyPaymentInTransaction(tx, rec, {})); await aplicar(); await db.paymentCharge.update({ where: { id: 'rr' }, data: { status: 'PAID', paidAt: new Date() } }); for (let i = 0; i < 20; i++) await expect(aplicar()).rejects.toThrow(/sem pagamento confirmado/); const { p } = await tudo('recebido_bruto'); expect([p.valor, p.quantidade]).toEqual([30000, 1]); });
        it('dois clientes de mesmo nome e um cliente com três contratos: conta pessoas, não nomes nem contratos', async () => {
            await cliente('c-1', { name: 'João Fictício' }); await cliente('c-2', { name: 'João Fictício' }); await cliente('c-3'); for (const k of ['x1', 'x2', 'x3']) await contrato(uuid(k), 'c-1', 1000); await contrato(uuid('y1'), 'c-2', 500, 'CLT', 'COMPLETED');
            expect(await valores('clientes_cadastrados,clientes_ativos,contratos_ativos,contratos_total,capital_contratado,ticket_medio')).toEqual({ clientes_cadastrados: 3, clientes_ativos: 2, contratos_ativos: 3, contratos_total: 4, capital_contratado: 350000, ticket_medio: 87500 });
        });
    });

    describe('atraso, taxas e ranking', () => {
        beforeEach(async () => { await cliente('c-1'); await cliente('c-2'); await contrato(uuid('v1'), 'c-1', 1000); await contrato(uuid('v2'), 'c-2', 1000, 'CLT', 'COMPLETED'); for (const [i, l, due, st] of [['hoje', 'v1', '2026-12-29T00:00:00Z', 'OPEN'], ['ontem', 'v1', '2026-12-28T00:00:00Z', 'OPEN'], ['fut', 'v1', '2027-01-28T00:00:00Z', 'OPEN'], ['paga', 'v1', '2026-11-28T00:00:00Z', 'PAID'], ['fechado', 'v2', '2026-11-28T00:00:00Z', 'LATE']]) await db.installment.create({ data: { id: i, loanId: uuid(l), amount: 100, dueDate: new Date(due), status: st, paidAt: st === 'PAID' ? new Date() : null } }); });
        it('vencida é a de ontem: a de hoje, a futura e a de contrato encerrado não contam', async () => { expect(await valores('vencido,contratos_atrasados,taxa_vencido')).toEqual({ vencido: 10000, contratos_atrasados: 1, taxa_vencido: 5 }); expect((await tudo('vencido')).itens[0]).toMatchObject({ id: 'ontem', extra: { vencimento: '2026-12-28', dias: 1 } }); expect(await valores('a_receber', '&periodo=mes')).toEqual({ a_receber: 20000 }); });
        it.each([['2026-12-29T03:00:00Z', 'meia-noite'], ['2026-12-29T15:00:00Z', 'meio-dia'], ['2026-12-30T01:30:00Z', '22h30, quando em UTC já é dia 30']])('operação de hoje às %s (%s): o dia é o de Brasília', async agora => {
            await db.installment.deleteMany({ where: { id: 'ontem' } }); await db.installment.update({ where: { id: 'hoje' }, data: { amount: 300 } }); vi.setSystemTime(new Date(agora)); const { j } = await pedir('adm', 'GET', '/api/finance/today-summary'); expect([j.installmentsDueCount, j.loansInDefaultCount]).toEqual([1, 0]);
            await db.installment.create({ data: { id: 'ontem', loanId: uuid('v1'), amount: 300, dueDate: new Date('2026-12-28T00:00:00Z'), status: 'OPEN' } }); const b = (await pedir('adm', 'GET', '/api/finance/today-summary')).j; expect([b.installmentsDueCount, b.loansInDefaultCount, b.loansInDefault[0].daysOverdue]).toEqual([0, 1, 1]);
        });
        it('taxa abre numerador e denominador; sem base não inventa percentual', async () => { const t = await ler('/taxa_vencido?'); expect([t.partes.numerador.valor, t.partes.denominador.valor]).toEqual([10000, 200000]); await limpar(db); await db.user.create({ data: { id: 'adm', name: 'adm', email: 'a@exemplo.invalid', password: 'x', role: 'ADMIN' } }); const v = await ler('/taxa_vencido?'); expect([v.valor, v.disponibilidade]).toEqual([null, 'indisponivel']); expect(v.aviso).toMatch(/Não há o que dividir/); });
        it('ranking usa vencimento e aprovação reais, e nunca muda sozinho', async () => {
            await db.installment.create({ data: { id: 'p2', loanId: uuid('v2'), amount: 100, dueDate: new Date('2026-12-10T00:00:00Z'), status: 'PAID' } }); for (const [i, c, inst, em] of [['a', 'c-1', 'paga', '2026-11-28T12:00:00Z'], ['b', 'c-1', 'ontem', '2026-12-29T12:00:00Z'], ['c', 'c-2', 'p2', '2026-12-11T01:00:00Z']]) await db.paymentReceipt.create({ data: { id: i, installmentId: inst, customerId: c, receiptUrl: 'x', amount: 100, status: 'APPROVED', reviewedAt: new Date(em), createdAt: new Date(em) } });
            const a = await ler('/ranking?tipo=pagadores'); expect(a.itens.map((x: any) => [x.clienteId, x.pagamentos, x.emDia, x.sequencia, x.pontos])).toEqual([['c-1', 2, 1, 0, 250], ['c-2', 1, 1, 1, 150]]); expect((await ler('/ranking?tipo=pagadores')).itens).toEqual(a.itens); expect((await ler('/ranking?tipo=risco')).itens).toEqual([expect.objectContaining({ clienteId: 'c-1', vencido: 10000, dias: 1 })]);
        });
    });

    describe('trilha, acesso e segurança', () => {
        it('indicador, movimento, cliente, contrato e parcela: cada passo existe e volta ao mesmo contrato', async () => {
            const L = uuid('trilha'); await cliente('c-7', { cpf: '11144477735' }); await contrato(L, 'c-7', 1000); await db.installment.create({ data: { id: 'pt', loanId: L, amount: 300, dueDate: new Date('2027-01-07T00:00:00Z'), status: 'OPEN' } }); await mov('mt', 300, '2026-12-01T12:00:00Z', `Pagamento parcial ${divisao(L, 0, 300, 0)}`); await db.auditLog.create({ data: { userId: 'adm', userName: 'Operação', action: 'ACAO_ADMINISTRATIVA', entity: 'ROTA', entityId: `POST /api/loans/${L}/partial-payment` } });
            const m = await ler('/evento/movimentos/mt'), c = await ler(`/evento/clientes/${m.vinculos.find((v: any) => v.familia === 'clientes').id}`), l = await ler(`/evento/contratos/${c.vinculos.find((v: any) => v.familia === 'contratos').id}`), p = await ler(`/evento/parcelas/${l.vinculos.find((v: any) => v.familia === 'parcelas').id}`);
            expect([m.contratoId, l.id, p.contratoId]).toEqual([L, L, L]); expect(m.cpf).toBe('***.444.777-**'); expect(JSON.stringify([m, c, l, p])).not.toContain('11144477735'); expect(m.historico[0]).toMatchObject({ quem: 'Operação', texto: expect.stringContaining('partial-payment') });
        });
        it('data interna do evento sai com fuso: pago às 15h22 de Brasília não aparece às 18h22', async () => {
            const L = uuid('fuso'), em = new Date('2026-12-01T18:22:00Z'); await cliente('c-8'); await contrato(L, 'c-8', 1000); await db.installment.create({ data: { id: 'pf', loanId: L, amount: 300, dueDate: new Date('2026-12-01T00:00:00Z'), status: 'PAID', paidAt: em } });
            await db.paymentReceipt.create({ data: { id: 'rf', installmentId: 'pf', customerId: 'c-8', receiptUrl: 'x', amount: 300, status: 'APPROVED', createdAt: em, reviewedAt: em } });
            for (const [r, nome] of [['parcelas/pf', 'Paga em'], ['comprovantes/rf', 'Enviado em'], ['comprovantes/rf', 'Conferido em']]) expect((await ler(`/evento/${r}`)).campos.find((c: any) => c.nome === nome)?.valor, nome).toMatch(/T18:22:00(\.000)?Z$/);
        });
        it('contrato do lançamento diferente do contrato do comprovante: revisão, sem abrir cliente nem contrato', async () => {
            const [A, B, R] = ['conf-a', 'conf-b', 'conf-r'].map(uuid); await cliente('c-91'); await cliente('c-92'); await contrato(A, 'c-91', 1000); await contrato(B, 'c-92', 1000);
            await db.installment.create({ data: { id: 'pc', loanId: B, amount: 300, dueDate: new Date('2027-01-07T00:00:00Z'), status: 'PAID' } }); await db.paymentReceipt.create({ data: { id: R, installmentId: 'pc', customerId: 'c-92', receiptUrl: 'x', amount: 300, status: 'APPROVED' } });
            await mov('mc', 300, '2026-12-01T12:00:00Z', `Pagamento da recorrência contrato:${A} comprovante:${R}`); const e = await ler('/evento/movimentos/mc');
            expect(e).toMatchObject({ situacao: 'Vínculo em conflito', clienteId: null, contratoId: null }); expect(e.vinculos.some((v: any) => ['clientes', 'contratos'].includes(v.familia))).toBe(false); expect(e.avisos[0]).toMatch(/diferente do contrato/); expect((await valores('sem_vinculo')).sem_vinculo).toBe(30000);
        });
        it('cobrança paga sem valor informado não vira dinheiro confirmado', async () => {
            await cliente('c-93'); const L = uuid('semvalor'); await contrato(L, 'c-93', 1000); await db.paymentCharge.create({ data: { id: 'cob', customerId: 'c-93', loanId: L, chargeType: 'FULL', description: 'x', amountCents: 5000, status: 'PAID', paidAt: new Date('2026-12-01T12:00:00Z') } });
            expect((await ler('?ids=online_confirmado')).indicadores.online_confirmado).toMatchObject({ valor: 0, quantidade: 1, disponibilidade: 'parcial' });
        });
        it('contrato com mais registros que o limite: mostra o corte e a quantidade', async () => {
            await cliente('c-94'); const L = uuid('muitas'); await contrato(L, 'c-94', 1000); for (let i = 0; i < 65; i++) await db.installment.create({ data: { id: `m-${i}`, loanId: L, amount: 10, dueDate: new Date(Date.UTC(2027, 0, 1 + i)), status: 'OPEN' } });
            const e = await ler(`/evento/contratos/${L}`); expect(e.vinculos.filter((v: any) => v.familia === 'parcelas')).toHaveLength(60); expect(e.avisos).toContain('Mostrando 60 de 65 parcelas.');
        });
        it('só administração lê; chave, cursor, período e família inválidos são recusados', async () => {
            for (const r of ['?ids=recebido_bruto', '/recebido_bruto', '/serie?ids=recebido_bruto', '/ranking?tipo=risco', '/evento/clientes/x']) { expect((await pedir(null, 'GET', `/api/indicadores${r}`)).s, r).toBe(401); expect((await pedir('cli', 'GET', `/api/indicadores${r}`)).s, r).toBe(403); }
            for (const [r, s] of [['?ids=transactions', 400], ['?ids=', 400], ['?ids=__proto__', 400], ['/constructor', 404], ['/recebido_bruto?cursor=xx', 400], [`/recebido_bruto?cursor=${Buffer.from(JSON.stringify(["1'; drop", 'a'])).toString('base64url')}`, 400], ['/recebido_bruto?periodo=sempre', 400], ['/recebido_bruto?de=2026-02-30&ate=2026-03-01', 400], ['/recebido_bruto?de=2026-12-02&ate=2026-12-01', 400], ['/evento/users/adm', 404], ['/evento/clientes/nada', 404]] as const) expect((await pedir('adm', 'GET', `/api/indicadores${r}`)).s, r).toBe(s);
        });
        it('leitura não grava nada, nem com texto malicioso na busca', async () => { await mov('g', 10, '2026-12-01T12:00:00Z', 'x'); const antes = JSON.stringify(await db.transaction.findMany()); await ler(`/recebido_bruto?busca=${encodeURIComponent("'; DELETE FROM transactions; --")}`); const { lendo } = require('../consulta'); await expect(lendo((tx: any) => tx.transaction.deleteMany())).rejects.toThrow(/read-only/i); expect(JSON.stringify(await db.transaction.findMany())).toBe(antes); });
        it('banco fora do ar vira erro, nunca zero', async () => { await db.$executeRawUnsafe('ALTER TABLE transactions RENAME TO t_fora'); try { const r = await pedir('adm', 'GET', '/api/indicadores?ids=recebido_bruto'); expect([r.s, r.j.error]).toEqual([503, 'Não foi possível calcular agora. O número não foi zerado: tente de novo.']); } finally { await db.$executeRawUnsafe('ALTER TABLE t_fora RENAME TO transactions'); } });
        it('todas as chaves do catálogo respondem, com e sem dados, no detalhe e no resumo', async () => { const { CATALOGO } = require('../catalogo'), ids = Object.keys(CATALOGO); await cliente('c-1'); await contrato(uuid('todas'), 'c-1', 1000); for (let i = 0; i < ids.length; i += 40) await ler(`?ids=${ids.slice(i, i + 40).join(',')}&periodo=mes&comparar=1`); for (const id of ids) { const d = await ler(`/${id}?periodo=ano`); expect(d.definicao, id).toBeTruthy(); } });
    });

    it('comparação usa o mesmo trecho do mês anterior', async () => { await mov('m1', 100, '2026-11-05T12:00:00Z', 'x'); await mov('m2', 900, '2026-11-30T12:00:00Z', 'x'); await mov('m3', 150, '2026-12-05T12:00:00Z', 'x'); const { indicadores: i } = await ler('?ids=recebido_bruto,devolucoes&periodo=mes&comparar=1'); expect(i.recebido_bruto.comparacao).toMatchObject({ valor: 10000, variacao: 50 }); expect(i.devolucoes.comparacao.variacao).toBeNull(); });
});
