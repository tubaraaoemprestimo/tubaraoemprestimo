import { prisma } from '../prisma';
import { centavos, ehJuros, nomeProduto } from '../operacao360/financeiro';
import { dataValida, diaDoInstante } from '../operacao360/tempo';
import { ErroConta } from './titular';
import { situacaoDoContrato } from './contratos';

/**
 * Pagamentos confirmados dos contratos do titular. O caixa da empresa (transactions) não identifica pessoa e não é consultado.
 * Fato que vale: parcela com baixa, com o valor da cobrança online ou do comprovante aprovado que a baixou. Cada baixa conta uma vez;
 * na quitação, as parcelas encerradas junto não viram outros pagamentos. Sem valor registrado: null, nunca zero.
 */
export type Pagamento = { id: string; em: Date; dia: string; contratoId: string; contratoFinal: string; produto: string; descricao: string; valorCentavos: number | null; situacao: 'CONFIRMADO'; reciboId: string | null; parcelaId: string | null };
const JANELA_QUITACAO = 5 * 60_000;

export async function pagamentosDaConta(clientes: string[]): Promise<Pagamento[]> {
    const loans = await prisma.loan.findMany({ where: { customerId: { in: clientes }, isInvestment: false }, select: { id: true, loanRequest: { select: { profileType: true } }, installments: { select: { id: true, amount: true, status: true, paidAt: true, isInterestPayment: true } } } });
    const ids = loans.map((l: any) => l.id), parcelas = loans.flatMap((l: any) => l.installments.map((i: any) => i.id));
    const [recibos, cobrancas, documentos, celular] = await Promise.all([
        parcelas.length ? prisma.paymentReceipt.findMany({ where: { customerId: { in: clientes }, status: 'APPROVED', installmentId: { in: parcelas } }, select: { id: true, installmentId: true, amount: true, reviewedAt: true, createdAt: true } }) : [],
        ids.length ? prisma.paymentCharge.findMany({ where: { customerId: { in: clientes }, status: 'PAID', loanId: { in: ids } }, select: { id: true, installmentId: true, loanId: true, chargeType: true, amountCents: true, paidAmountCents: true, paidAt: true } }) : [],
        prisma.$queryRaw<{ id: string; type: string; loan_id: string | null; installment_id: string | null; metadata: any; created_at: Date }[]>`SELECT id, type, loan_id, installment_id, metadata, created_at FROM generated_documents WHERE customer_id = ANY(${clientes}) AND type IN ('RECEIPT','DISCHARGE')`,
        prisma.phoneSalePayment.findMany({ where: { status: 'PAID', sale: { customerId: { in: clientes } } }, select: { id: true, saleId: true, amountCents: true, paidAmountCents: true, paidAt: true, createdAt: true } }),
    ]);
    const saida: Pagamento[] = [];
    for (const l of loans as any[]) {
        const base = { contratoId: l.id, contratoFinal: l.id.slice(-4), produto: nomeProduto(l.loanRequest?.profileType), situacao: 'CONFIRMADO' as const };
        const quitacoes = documentos.filter(d => d.type === 'DISCHARGE' && d.loan_id === l.id), encerradas = new Set<string>();
        const evento = (id: string, em: Date, parcela: any, valor: number | null, quitacao: boolean) => {
            const doc = documentos.find(d => d.id === `pagamento-${id}`) || (quitacao ? quitacoes[0] : documentos.find(d => d.type === 'RECEIPT' && d.installment_id === parcela?.id));
            saida.push({ ...base, id, em, dia: diaDoInstante(em), descricao: quitacao ? 'Quitação do contrato' : ehJuros(l.loanRequest?.profileType, parcela || { isInterestPayment: false }) ? 'Pagamento de juros' : 'Pagamento de parcela', valorCentavos: valor, reciboId: doc?.id || null, parcelaId: parcela?.id || null });
        };
        const cobertas = new Set<string>();
        // O recibo da cobrança online tem o mesmo id da cobrança: entra uma vez só.
        const fatos = new Map<string, { em: Date; parcelaId: string | null; valor: number | null; quitacao: boolean }>();
        for (const r of recibos as any[]) if (l.installments.some((i: any) => i.id === r.installmentId)) {
            const q = quitacoes.some(d => d.metadata?.receiptId === r.id || d.id === `pagamento-${r.id}`);
            fatos.set(r.id, { em: r.reviewedAt || r.createdAt, parcelaId: r.installmentId, valor: r.amount == null ? null : centavos(r.amount), quitacao: q });
        }
        for (const c of cobrancas as any[]) if (c.loanId === l.id) fatos.set(c.id, { em: c.paidAt || fatos.get(c.id)?.em || new Date(0), parcelaId: c.installmentId, valor: c.paidAmountCents ?? c.amountCents, quitacao: c.chargeType === 'FULL' });
        for (const [id, f] of fatos) {
            const p = l.installments.find((i: any) => i.id === f.parcelaId); if (p) cobertas.add(p.id);
            if (f.quitacao) for (const i of l.installments) if (i.paidAt && Math.abs(+i.paidAt - +(p?.paidAt || f.em)) <= JANELA_QUITACAO) encerradas.add(i.id);
            evento(id, p?.paidAt && !f.quitacao && Math.abs(+p.paidAt - +f.em) <= JANELA_QUITACAO ? p.paidAt : f.em, p, f.valor, f.quitacao);
        }
        for (const i of l.installments) if (i.status === 'PAID' && i.paidAt && !cobertas.has(i.id) && !encerradas.has(i.id)) evento(i.id, i.paidAt, i, i.amount > 0 ? centavos(i.amount) : null, false);
    }
    for (const p of celular as any[]) { const em = p.paidAt || p.createdAt; saida.push({ id: p.id, em, dia: diaDoInstante(em), contratoId: p.saleId, contratoFinal: p.saleId.slice(-4), produto: nomeProduto('CELULAR'), descricao: 'Pagamento de parcela', valorCentavos: p.paidAmountCents ?? p.amountCents, situacao: 'CONFIRMADO', reciboId: null, parcelaId: null }); }
    return saida.sort((a, b) => +b.em - +a.em || (a.id < b.id ? -1 : 1));
}

export function lerPeriodo(b: any): { de: string | null; ate: string | null } {
    const ler = (v: unknown) => { if (v === undefined || v === null || v === '') return null; if (!dataValida(v)) throw new ErroConta(422, 'PERIODO_INVALIDO', 'Confira as datas do período.'); return v; };
    const de = ler(b?.de), ate = ler(b?.ate); if (de && ate && ate < de) throw new ErroConta(422, 'PERIODO_INVALIDO', 'A data final vem antes da inicial.');
    return { de, ate };
}

/** Tudo do período, sem corte silencioso: é a mesma lista do PDF. */
export async function extrato(clientes: string[], b: any) {
    const { de, ate } = lerPeriodo(b), todos = await pagamentosDaConta(clientes), itens = todos.filter(p => (!de || p.dia >= de) && (!ate || p.dia <= ate));
    return { de, ate, itens, totalCentavos: itens.reduce((s, p) => s + (p.valorCentavos || 0), 0), semValor: itens.filter(p => p.valorCentavos === null).length, primeiroRegistro: todos.length ? todos[todos.length - 1].dia : null, existeForaDoPeriodo: todos.length > itens.length };
}

/** Relação com a empresa e conta no aplicativo são datas diferentes. Cancelado não é quitado; promessa não é pagamento. */
export async function historico(conta: { createdAt: Date }, cliente: { id: string; joinedAt: Date; isLegacy: boolean }, clientes: string[]) {
    const [loans, vendas, pagos] = await Promise.all([
        prisma.loan.findMany({ where: { customerId: { in: clientes }, isInvestment: false }, select: { id: true, status: true, createdAt: true, startDate: true, updatedAt: true, isLegacy: true, legacyOriginalDate: true, legacyPaidAmount: true, loanRequest: { select: { profileType: true } }, installments: { where: { status: 'PAID' }, select: { paidAt: true } } } }),
        prisma.phoneSale.findMany({ where: { customerId: { in: clientes } }, select: { id: true, status: true, createdAt: true, paidOffAt: true } }), pagamentosDaConta(clientes),
    ]);
    const inicio = (l: any): Date => l.legacyOriginalDate || l.startDate || l.createdAt;
    const desde = new Date(Math.min(+cliente.joinedAt, +conta.createdAt, ...loans.map((l: any) => +inicio(l)), ...vendas.map((v: any) => +v.createdAt)));
    type Evento = { id: string; tipo: 'CADASTRO' | 'CONTRATO' | 'QUITACAO' | 'PAGAMENTO'; em: Date; titulo: string; detalhe: string | null; valorCentavos: number | null; destino: string | null };
    const ev: Evento[] = [{ id: 'conta', tipo: 'CADASTRO', em: conta.createdAt, titulo: 'Conta criada no aplicativo', detalhe: null, valorCentavos: null, destino: null }];
    const contrato = (id: string, produto: string, aberto: Date, situacao: string, fim: Date | null, destino: string) => {
        if (situacao === 'CANCELADO') return; // cancelado não entra no histórico de conquistas nem como quitação
        ev.push({ id: `c:${id}`, tipo: 'CONTRATO', em: aberto, titulo: 'Contrato iniciado', detalhe: `${produto}, final ${id.slice(-4)}`, valorCentavos: null, destino });
        if (situacao === 'QUITADO' && fim) ev.push({ id: `q:${id}`, tipo: 'QUITACAO', em: fim, titulo: 'Contrato concluído', detalhe: `${produto}, final ${id.slice(-4)}`, valorCentavos: null, destino });
    };
    for (const l of loans as any[]) contrato(l.id, nomeProduto(l.loanRequest?.profileType), inicio(l), situacaoDoContrato(l.status), l.installments.reduce((m: Date | null, i: any) => (i.paidAt && (!m || i.paidAt > m) ? i.paidAt : m), null) || l.updatedAt, `/client/contracts?contrato=${l.id}`);
    for (const v of vendas as any[]) contrato(v.id, nomeProduto('CELULAR'), v.createdAt, situacaoDoContrato(v.status), v.paidOffAt, '/client/financiamento-celulares');
    for (const p of pagos) ev.push({ id: `p:${p.id}`, tipo: 'PAGAMENTO', em: p.em, titulo: p.descricao, detalhe: `${p.produto}, final ${p.contratoFinal}`, valorCentavos: p.valorCentavos, destino: p.reciboId ? `/client/documents?item=${p.reciboId}` : `/client/contracts?contrato=${p.contratoId}` });
    ev.sort((a, b) => +b.em - +a.em || (a.id < b.id ? -1 : 1));
    const concluidos = ev.filter(e => e.tipo === 'QUITACAO').length;
    return { clienteDesde: diaDoInstante(desde), contaDesde: diaDoInstante(conta.createdAt), relacionamentoAnterior: diaDoInstante(desde) < diaDoInstante(conta.createdAt), concluidos, pagamentos: pagos.length, periodoIncompleto: cliente.isLegacy || loans.some((l: any) => l.isLegacy), primeiroPagamento: pagos.length ? pagos[pagos.length - 1].dia : null, eventos: ev.map(e => ({ ...e, dia: diaDoInstante(e.em) })) };
}
