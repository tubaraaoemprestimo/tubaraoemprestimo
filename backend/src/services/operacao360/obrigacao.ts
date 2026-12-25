import { ErroOperacao } from './erro';
import { abertoDaParcela, centavos, CONTRATO_VIVO, ehJuros, parcelaSelect, PENDENTES, saldosOficiais, VENDA_VIVA } from './financeiro';
import { diaDoVencimento } from './tempo';

export type Modalidade = 'LOAN' | 'PHONE';
export interface Obrigacao {
    modality: Modalidade; obligationKind: 'INSTALLMENT' | 'INTEREST' | 'CONTRACT';
    loanId: string | null; installmentId: string | null; phoneSaleId: string | null; phoneInstallmentId: string | null;
    vencimento: string | null; abertoCentavos: number; saldoComprovado: boolean;
}
const naoEncontrado = () => new ErroOperacao(404, 'OBRIGACAO_NAO_ENCONTRADA', 'Contrato ou recorrência não encontrado para este cliente.');
const encerrada = () => new ErroOperacao(409, 'OBRIGACAO_ENCERRADA', 'Esta obrigação já foi paga, cancelada ou renegociada. Atualize a ficha.');

/**
 * Confere no banco, no momento da gravação, que contrato e parcela pertencem ao cliente e ainda estão em aberto.
 * Nunca confia nos ids do navegador. Só leitura.
 */
export async function resolverObrigacao(db: any, p: { clienteId: string; modalidade: Modalidade; contratoId: string; parcelaId: string | null }): Promise<Obrigacao> {
    if (p.modalidade === 'PHONE') {
        const venda = await db.phoneSale.findFirst({ where: { id: p.contratoId, customerId: p.clienteId }, select: { id: true, status: true, installments: { select: { id: true, dueDate: true, amountCents: true, paidCents: true, status: true } } } });
        if (!venda) throw naoEncontrado();
        if (!p.parcelaId) throw new ErroOperacao(422, 'PARCELA_OBRIGATORIA', 'Escolha a recorrência do celular.');
        const i = venda.installments.find((x: any) => x.id === p.parcelaId);
        if (!i) throw naoEncontrado();
        if (!VENDA_VIVA.includes(venda.status) || !['OPEN', 'PARTIAL'].includes(i.status)) throw encerrada();
        return { modality: 'PHONE', obligationKind: 'INSTALLMENT', loanId: null, installmentId: null, phoneSaleId: venda.id, phoneInstallmentId: i.id, vencimento: diaDoVencimento(i.dueDate), abertoCentavos: i.amountCents - i.paidCents, saldoComprovado: true };
    }
    const loan = await db.loan.findFirst({
        where: { id: p.contratoId, customerId: p.clienteId, isInvestment: false },
        select: { id: true, status: true, amount: true, principalAmount: true, remainingAmount: true, isLegacy: true, legacyBalanceConfirmed: true, loanRequest: { select: { profileType: true } }, installments: { select: parcelaSelect, orderBy: { dueDate: 'asc' } } },
    });
    if (!loan) throw naoEncontrado();
    const base = { modality: 'LOAN' as const, loanId: loan.id, phoneSaleId: null, phoneInstallmentId: null, saldoComprovado: !loan.isLegacy || loan.legacyBalanceConfirmed };
    if (p.parcelaId) {
        const i = loan.installments.find((x: any) => x.id === p.parcelaId);
        if (!i) throw naoEncontrado();
        if (!CONTRATO_VIVO.includes(loan.status) || !PENDENTES.includes(i.status)) throw encerrada();
        return { ...base, obligationKind: ehJuros(loan.loanRequest?.profileType, i) ? 'INTEREST' : 'INSTALLMENT', installmentId: i.id, vencimento: diaDoVencimento(i.dueDate), abertoCentavos: abertoDaParcela(i) };
    }
    if (!CONTRATO_VIVO.includes(loan.status) || Number(loan.remainingAmount) <= 0) throw encerrada();
    if (loan.installments.some((i: any) => PENDENTES.includes(i.status))) throw new ErroOperacao(422, 'PARCELA_OBRIGATORIA', 'Este contrato tem recorrência em aberto. Escolha qual delas o cliente prometeu pagar.');
    const saldo = (await saldosOficiais([loan])).get(loan.id)!;
    return { ...base, obligationKind: 'CONTRACT', installmentId: null, vencimento: null, abertoCentavos: centavos(saldo.totalPayoffBalance) };
}
