import { prisma } from '../prisma';
import { getInfinitePayService } from '../infinitepay/infinitepayService';
import { withInstallmentTotalsList } from '../../routes/loans';
import { centavos, nomeProduto, PENDENTES } from '../operacao360/financeiro';
import { diaDoInstante, diaDoVencimento } from '../operacao360/tempo';

/**
 * Contratos do titular para o início, o calendário e as pendências. Só leitura: não cria cobrança e não calcula preço.
 * O valor da obrigação da vez é o de getOptions, a mesma consulta que a tela de pagamento faz; o das demais é o que GET /loans já devolve.
 */
export type Situacao = 'ATIVO' | 'AGUARDANDO_LIBERACAO' | 'QUITADO' | 'CANCELADO' | 'OUTRO';
export type Obrigacao = { id: string; contratoId: string; vencimento: string; situacao: 'PREVISTO' | 'VENCIDO' | 'CONFERENCIA' | 'PAGO'; valorCentavos: number | null; daVez: boolean; pagoEm: Date | null };
export type Conferencia = { tipo: 'PAGAMENTO' | 'COMPROVANTE'; desde: Date; divergente: boolean; comprovanteId: string | null; obrigacaoId: string | null };
export type ContratoConta = {
    id: string; modalidade: 'LOAN' | 'PHONE'; final: string; produto: string; situacao: Situacao; criadoEm: Date; concluidoEm: Date | null; antigo: boolean; saldoConferido: boolean;
    saldoCentavos: number | null; vencidoCentavos: number | null; vencidas: number; natureza: 'JUROS' | 'PARCELA'; obrigacoes: Obrigacao[]; daVez: Obrigacao | null; proxima: Obrigacao | null;
    conferencia: Conferencia | null; pagamento: { podePagar: boolean; valorCentavos: number | null; quitacaoCentavos: number | null; motivo: string | null } | null; pagas: number; /** Comprovante da transferência que a empresa fez. Vira link com prazo na resposta. */ transferenciaUrl: string | null;
};

const FINAIS: Record<string, Situacao> = { PAID: 'QUITADO', COMPLETED: 'QUITADO', PAID_OFF: 'QUITADO', CANCELLED: 'CANCELADO', CANCELED: 'CANCELADO' };
export const situacaoDoContrato = (status: string): Situacao => FINAIS[status.toUpperCase()] || (status === 'APPROVED' ? 'AGUARDANDO_LIBERACAO' : ['ACTIVE', 'active', 'in_collection', 'DEFAULT', 'DEFAULTED', 'LATE', 'OVERDUE'].includes(status) ? 'ATIVO' : 'OUTRO');
/** Contrato que ainda pode gerar obrigação ou decisão. Situação desconhecida conta como aberta: na dúvida ninguém ouve "quitado". */
export const emAberto = (s: Situacao) => s !== 'QUITADO' && s !== 'CANCELADO';
const porVencimento = (a: Obrigacao, b: Obrigacao) => (a.vencimento < b.vencimento ? -1 : a.vencimento > b.vencimento ? 1 : a.id < b.id ? -1 : 1);

export async function contratosDaConta(userId: string, clientes: string[], agora = new Date()): Promise<ContratoConta[]> {
    const hoje = diaDoInstante(agora);
    const [brutos, vendas] = await Promise.all([
        prisma.loan.findMany({ where: { customerId: { in: clientes }, isInvestment: false }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], include: { customer: true, installments: true, loanRequest: { select: { profileType: true, monthlyRate: true, contractMonths: true } } } }),
        prisma.phoneSale.findMany({ where: { customerId: { in: clientes } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: { id: true, status: true, createdAt: true, paidOffAt: true, installments: { orderBy: { number: 'asc' } }, payments: { where: { status: { in: ['CONFIRMING', 'NEEDS_REVIEW', 'AWAITING_SECOND_APPROVAL'] } }, orderBy: { updatedAt: 'desc' }, take: 1, select: { installmentId: true, amountCents: true, paidAmountCents: true, updatedAt: true } } } }),
    ]);
    const loans = await withInstallmentTotalsList(brutos), ids = loans.flatMap((l: any) => l.installments.map((i: any) => i.id));
    const enviados = ids.length ? await prisma.paymentReceipt.findMany({ where: { customerId: { in: clientes }, status: 'PENDING', installmentId: { in: ids } }, orderBy: { createdAt: 'desc' }, select: { id: true, installmentId: true, createdAt: true } }) : [];
    const saida: ContratoConta[] = [];
    for (const l of loans as any[]) {
        const situacao = situacaoDoContrato(l.status), rolagem = ['CLT', 'GARANTIA', 'GARANTIA_VEICULO'].includes(l.loanRequest?.profileType || ''), saldoConferido = !l.isLegacy || l.legacyBalanceConfirmed;
        const comprovante = (id: string) => enviados.find((r: any) => r.installmentId === id);
        const abertas: Obrigacao[] = situacao === 'ATIVO' ? l.installments.filter((i: any) => PENDENTES.includes(i.status)).map((i: any) => {
            const vencimento = diaDoVencimento(i.dueDate);
            return { id: i.id, contratoId: l.id, vencimento, situacao: i.status === 'AWAITING_CONFIRMATION' || comprovante(i.id) ? 'CONFERENCIA' : vencimento < hoje ? 'VENCIDO' : 'PREVISTO', valorCentavos: centavos(i.totalAmount), daVez: false, pagoEm: null };
        }).sort(porVencimento) : [];
        const pagas = l.installments.filter((i: any) => i.status === 'PAID');
        let pagamento: ContratoConta['pagamento'] = null, conferencia: Conferencia | null = null;
        if (abertas.length) {
            const o = await getInfinitePayService().getOptions(userId, false, l.id), vez = o.options.find((x: any) => x.type === 'interest_only'), tudo = o.options.find((x: any) => x.type === 'full');
            const alvo = abertas.find(x => x.id === vez?.installmentId) || abertas[0];
            alvo.daVez = true; alvo.valorCentavos = vez?.amount == null ? null : centavos(vez.amount);
            if (o.review) {
                const c = await prisma.paymentCharge.findUnique({ where: { id: o.review.chargeId }, select: { installmentId: true, updatedAt: true } });
                conferencia = { tipo: 'PAGAMENTO', desde: c?.updatedAt || agora, divergente: !!o.review.divergent, comprovanteId: null, obrigacaoId: c?.installmentId || alvo.id };
                const x = abertas.find(y => y.id === conferencia!.obrigacaoId); if (x) x.situacao = 'CONFERENCIA';
            } else {
                const x = abertas.find(y => y.situacao === 'CONFERENCIA'), r = x && comprovante(x.id);
                if (x) conferencia = { tipo: 'COMPROVANTE', desde: r?.createdAt || agora, divergente: false, comprovanteId: r?.id || null, obrigacaoId: x.id };
            }
            pagamento = { podePagar: !!vez?.available && alvo.situacao !== 'CONFERENCIA', valorCentavos: alvo.valorCentavos, quitacaoCentavos: tudo?.amount == null ? null : centavos(tudo.amount), motivo: vez?.reason || (o.enabled ? null : 'INDISPONIVEL') };
        }
        const vencidas = abertas.filter(x => x.vencimento < hoje);
        saida.push({
            id: l.id, modalidade: 'LOAN', final: l.id.slice(-4), produto: nomeProduto(l.loanRequest?.profileType), situacao, criadoEm: l.createdAt, antigo: l.isLegacy, saldoConferido,
            concluidoEm: situacao === 'QUITADO' ? pagas.reduce((m: Date | null, i: any) => (i.paidAt && (!m || i.paidAt > m) ? i.paidAt : m), null) || l.updatedAt : null,
            saldoCentavos: saldoConferido ? centavos(situacao === 'QUITADO' ? 0 : l.remainingAmount) : null, natureza: rolagem ? 'JUROS' : 'PARCELA',
            vencidoCentavos: vencidas.some(x => x.valorCentavos === null) ? null : vencidas.reduce((s, x) => s + x.valorCentavos!, 0), vencidas: vencidas.length,
            obrigacoes: [...abertas, ...pagas.map((i: any): Obrigacao => ({ id: i.id, contratoId: l.id, vencimento: diaDoVencimento(i.dueDate), situacao: 'PAGO', valorCentavos: null, daVez: false, pagoEm: i.paidAt }))],
            daVez: abertas.find(x => x.daVez) || null, proxima: abertas.find(x => x.vencimento >= hoje) || null, conferencia, pagamento, pagas: pagas.length, transferenciaUrl: situacao === 'ATIVO' ? l.pixReceiptUrl : null,
        });
    }
    for (const v of vendas as any[]) {
        // Antes da entrega só a entrada é devida; sem ela em aberto, resta esperar a liberação.
        const aberta = (i: any) => ['OPEN', 'PARTIAL'].includes(i.status), antes = v.status === 'pending_contract', entrada = antes && v.installments.some((i: any) => i.kind === 'DOWN_PAYMENT' && aberta(i));
        const situacao: Situacao = entrada ? 'ATIVO' : antes ? 'AGUARDANDO_LIBERACAO' : situacaoDoContrato(v.status), pagas = v.installments.filter((i: any) => i.status === 'PAID');
        const abertas: Obrigacao[] = situacao === 'ATIVO' ? v.installments.filter((i: any) => aberta(i) && (!entrada || i.kind === 'DOWN_PAYMENT')).map((i: any) => { const vencimento = diaDoVencimento(i.dueDate); return { id: i.id, contratoId: v.id, vencimento, situacao: vencimento < hoje ? 'VENCIDO' : 'PREVISTO', valorCentavos: i.amountCents - i.paidCents, daVez: false, pagoEm: null }; }).sort(porVencimento) : [];
        if (abertas[0]) abertas[0].daVez = true;
        const g = v.payments[0], emConferencia = g && (abertas.find(x => x.id === g.installmentId) || (g.installmentId ? null : abertas[0]));
        if (emConferencia) emConferencia.situacao = 'CONFERENCIA';
        const conferencia: Conferencia | null = emConferencia ? { tipo: 'PAGAMENTO', desde: g.updatedAt, divergente: g.paidAmountCents !== null && g.paidAmountCents !== g.amountCents, comprovanteId: null, obrigacaoId: emConferencia.id } : null;
        const vencidas = abertas.filter(x => x.vencimento < hoje);
        saida.push({
            id: v.id, modalidade: 'PHONE', final: v.id.slice(-4), produto: nomeProduto('CELULAR'), situacao, criadoEm: v.createdAt, antigo: false, saldoConferido: true, concluidoEm: situacao === 'QUITADO' ? v.paidOffAt : null, natureza: 'PARCELA',
            saldoCentavos: abertas.reduce((s, x) => s + x.valorCentavos!, 0), vencidoCentavos: vencidas.reduce((s, x) => s + x.valorCentavos!, 0), vencidas: vencidas.length,
            obrigacoes: [...abertas, ...pagas.map((i: any): Obrigacao => ({ id: i.id, contratoId: v.id, vencimento: diaDoVencimento(i.dueDate), situacao: 'PAGO', valorCentavos: null, daVez: false, pagoEm: i.paidAt }))],
            daVez: abertas[0] || null, proxima: abertas.find(x => x.vencimento >= hoje) || null, conferencia, pagamento: abertas[0] ? { podePagar: abertas[0].situacao !== 'CONFERENCIA', valorCentavos: abertas[0].valorCentavos, quitacaoCentavos: null, motivo: null } : null, pagas: pagas.length, transferenciaUrl: null,
        });
    }
    return saida;
}
