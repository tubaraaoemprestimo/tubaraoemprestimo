import { prisma } from '../prisma';
import type { Capacidades } from './capacidades';
import { ErroOperacao } from './erro';
import { abertoDaParcela, centavos, CONTRATO_VIVO, ehJuros, nomeProduto, parcelaSelect, PENDENTES, refCurta, saldosOficiais, VENDA_VIVA } from './financeiro';
import { mascararTelefone } from './identidade';
import { listarDoCliente } from './promessas';
import { versoesPorCliente } from '../fotoPerfil';
import { indicadoresDaLista } from '../conta/indicadores';
import { diaDoInstante, diaDoVencimento, diasEntre } from './tempo';

/** Resumo de consulta do cliente. Cada seção falha sozinha; valor ausente vira null, nunca R$ 0,00. */
const MAX_ELEGIVEIS = 60;
type Secao<T> = { ok: true; origem: string; dados: T } | { ok: false; origem: string };
async function secao<T>(origem: string, f: () => Promise<T>): Promise<Secao<T>> {
    try { return { ok: true, origem, dados: await f() }; }
    catch (e: any) { console.error('[Operacao360] seção indisponível:', origem, e?.code || e?.name); return { ok: false, origem }; }
}

export async function contratosDoCliente(clienteId: string) {
    const hoje = diaDoInstante(new Date());
    const [loans, vendas] = await Promise.all([
        prisma.loan.findMany({
            where: { customerId: clienteId, isInvestment: false }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
            select: { id: true, status: true, amount: true, principalAmount: true, remainingAmount: true, isLegacy: true, legacyBalanceConfirmed: true, loanRequest: { select: { profileType: true } }, installments: { orderBy: { dueDate: 'asc' }, select: parcelaSelect } },
        }),
        prisma.phoneSale.findMany({ where: { customerId: clienteId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: { id: true, status: true, installments: { orderBy: { number: 'asc' }, select: { id: true, dueDate: true, amountCents: true, paidCents: true, status: true } } } }),
    ]);
    const saldos = await saldosOficiais(loans);
    const linha = (parcelas: { id: string; vencimento: string; abertoCentavos: number; tipo: string }[], pagas: number) => {
        const vencidas = parcelas.filter(p => p.vencimento < hoje);
        return {
            proxima: parcelas.find(p => p.vencimento >= hoje) || null, diasAtraso: vencidas.length ? diasEntre(vencidas[0].vencimento, hoje) : 0,
            vencidoCentavos: vencidas.reduce((s, p) => s + p.abertoCentavos, 0), parcelas: { pagas, abertas: parcelas.length, vencidas: vencidas.length },
        };
    };
    return [
        ...loans.map((l: any) => {
            const vivo = CONTRATO_VIVO.includes(l.status), perfil = l.loanRequest?.profileType, saldo = saldos.get(l.id)!;
            const abertas = l.installments.filter((i: any) => PENDENTES.includes(i.status)).map((i: any) => ({ id: i.id, vencimento: diaDoVencimento(i.dueDate), abertoCentavos: abertoDaParcela(i), tipo: ehJuros(perfil, i) ? 'INTEREST' : 'INSTALLMENT', emConferencia: i.status === 'AWAITING_CONFIRMATION' }));
            const conferido = !l.isLegacy || l.legacyBalanceConfirmed;
            return {
                id: l.id, modalidade: 'LOAN' as const, ref: refCurta(l.id), produto: nomeProduto(perfil), situacao: l.status, vivo, antigo: l.isLegacy, saldoConferido: conferido,
                // Conceitos separados: capital vivo, cobranças em aberto (juros e encargos) e total para quitar.
                principalCentavos: conferido ? centavos(saldo.principalBalance) : null, cobrancasCentavos: conferido ? centavos(saldo.cycleChargeBalance) : null, quitacaoCentavos: conferido ? centavos(saldo.totalPayoffBalance) : null,
                ...linha(vivo ? abertas : [], l.installments.filter((i: any) => i.status === 'PAID').length),
                elegiveis: vivo ? abertas.slice(0, MAX_ELEGIVEIS) : [], haMais: abertas.length > MAX_ELEGIVEIS, permiteSemParcela: vivo && !abertas.length && Number(l.remainingAmount) > 0,
            };
        }),
        ...vendas.map((v: any) => {
            const vivo = VENDA_VIVA.includes(v.status);
            const abertas = v.installments.filter((i: any) => ['OPEN', 'PARTIAL'].includes(i.status)).map((i: any) => ({ id: i.id, vencimento: diaDoVencimento(i.dueDate), abertoCentavos: i.amountCents - i.paidCents, tipo: 'INSTALLMENT', emConferencia: false }));
            const aberto = abertas.reduce((s: number, i: any) => s + i.abertoCentavos, 0);
            return {
                id: v.id, modalidade: 'PHONE' as const, ref: refCurta(v.id), produto: nomeProduto('CELULAR'), situacao: v.status, vivo, antigo: false, saldoConferido: true,
                principalCentavos: null, cobrancasCentavos: aberto, quitacaoCentavos: null,
                ...linha(vivo ? abertas : [], v.installments.filter((i: any) => i.status === 'PAID').length),
                elegiveis: vivo ? abertas.slice(0, MAX_ELEGIVEIS) : [], haMais: abertas.length > MAX_ELEGIVEIS, permiteSemParcela: false,
            };
        }),
    ];
}

async function pagamentos(clienteId: string) {
    const [pagas, celulares] = await Promise.all([
        prisma.installment.findMany({ where: { status: 'PAID', paidAt: { not: null }, loan: { customerId: clienteId, isInvestment: false } }, orderBy: [{ paidAt: 'desc' }, { id: 'asc' }], take: 5, select: { id: true, amount: true, paidAt: true, loanId: true, isInterestPayment: true, loan: { select: { loanRequest: { select: { profileType: true } } } } } }),
        prisma.phoneSalePayment.findMany({ where: { status: 'PAID', sale: { customerId: clienteId } }, orderBy: [{ paidAt: 'desc' }, { id: 'asc' }], take: 5, select: { id: true, amountCents: true, paidAt: true, saleId: true } }),
    ]);
    // Baixa que zerou o valor da recorrência: o valor vem do comprovante aprovado ou da cobrança online (mesma regra da ficha original).
    const ids = pagas.map((p: any) => p.id);
    const [recibos, cobrancas] = ids.length ? await Promise.all([
        prisma.paymentReceipt.findMany({ where: { installmentId: { in: ids }, status: 'APPROVED' }, select: { installmentId: true, amount: true } }),
        prisma.paymentCharge.findMany({ where: { installmentId: { in: ids }, status: 'PAID' }, select: { installmentId: true, amountCents: true, paidAmountCents: true } }),
    ]) : [[], []];
    const valor = (p: any): number | null => {
        if (p.amount > 0) return centavos(p.amount);
        const r = recibos.find((x: any) => x.installmentId === p.id && x.amount), c = cobrancas.find((x: any) => x.installmentId === p.id);
        return r ? centavos(r.amount) : c ? c.paidAmountCents ?? c.amountCents : null;
    };
    return [
        ...pagas.map((p: any) => ({ id: p.id, contratoRef: refCurta(p.loanId), tipo: ehJuros(p.loan?.loanRequest?.profileType, p) ? 'Juros' : 'Recorrência', valorCentavos: valor(p), em: p.paidAt })),
        ...celulares.map((p: any) => ({ id: p.id, contratoRef: refCurta(p.saleId), tipo: 'Celular', valorCentavos: p.amountCents, em: p.paidAt })),
    ].sort((a, b) => +new Date(b.em || 0) - +new Date(a.em || 0)).slice(0, 5);
}

export async function montarFicha(clienteId: string, caps: Capacidades) {
    const c = await prisma.customer.findUnique({ where: { id: clienteId }, select: { id: true, name: true, phone: true, status: true, internalScore: true, isLegacy: true, userId: true } });
    if (!c) throw new ErroOperacao(404, 'CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
    // Só a versão, e só para quem vê os dados do cliente. Falhou: a ficha continua, com as iniciais.
    const foto = caps.cliente && c.userId ? await versoesPorCliente(c.id).then(v => v[c.id] || null, () => null) : null;
    const [atendimento, contratos, ultimos, comprovantes, cadastro, promessas] = await Promise.all([
        secao('Central WhatsApp', async () => {
            // Só conversa com vínculo confirmado; telefone igual não basta.
            const v = await prisma.waConversation.findFirst({ where: { customerId: clienteId, lastMessageAt: { not: null } }, orderBy: { lastMessageAt: 'desc' }, select: { id: true, lastMessageAt: true, mode: true, assignedTo: true } });
            const u = v?.assignedTo ? await prisma.user.findUnique({ where: { id: v.assignedTo }, select: { name: true } }) : null;
            return v ? { conversaId: v.id, em: v.lastMessageAt, modo: v.mode, responsavel: u?.name || null } : null;
        }),
        secao('Contratos e recorrências', () => contratosDoCliente(clienteId)),
        secao('Baixas do financeiro', () => pagamentos(clienteId)),
        secao('Comprovantes enviados', async () => {
            const rows = await prisma.paymentReceipt.findMany({ where: { customerId: clienteId, status: 'PENDING' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 20, select: { id: true, amount: true, createdAt: true } });
            return rows.map((r: any) => ({ id: r.id, valorCentavos: r.amount === null ? null : centavos(r.amount), em: r.createdAt }));
        }),
        caps.cliente ? secao('Cadastro, acesso e ativação', async () => (await indicadoresDaLista(clienteId))(c)) : Promise.resolve(undefined),
        caps.promessas ? secao('Acompanhamento de promessas', () => listarDoCliente(clienteId)) : Promise.resolve(undefined),
    ]);
    return {
        cliente: { id: c.id, nome: c.name, contato: mascararTelefone(c.phone), situacao: c.status, score: c.internalScore, antigo: c.isLegacy, contaNoApp: !!c.userId, foto },
        geradaEm: new Date(), atendimento, contratos, pagamentos: ultimos, comprovantes, ...(cadastro ? { cadastro } : {}), ...(promessas ? { promessas } : {}),
    };
}
