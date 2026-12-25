import { prisma } from '../prisma';
import { getLoanPayoffBalance, LoanPayoffBalance } from '../loanPayoffService';
import { diaDoInstante, diaDoVencimento, diasEntre, intervalo } from './tempo';

/**
 * Leituras financeiras da Operação 360. Só consulta: nada aqui grava, recalcula, cobra ou emite.
 * O saldo sai de getLoanPayoffBalance, a mesma função das telas de contrato e do "Operação de Hoje".
 * Empréstimos ficam em reais (Float) no banco e celulares em centavos: a conversão acontece uma vez, aqui.
 */
export const PENDENTES = ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'];
export const CONTRATO_VIVO = ['ACTIVE', 'DEFAULT', 'APPROVED', 'LATE', 'DEFAULTED', 'OVERDUE'];
/** Mesmos estados de GET /finance/today-summary. */
const CONTRATO_OPERACAO = ['ACTIVE', 'DEFAULT', 'APPROVED'];
export const VENDA_VIVA = ['active', 'in_collection'];
const ROLAGEM = ['CLT', 'GARANTIA', 'GARANTIA_VEICULO'];

export const centavos = (reais: number | null | undefined) => Math.round((Number(reais || 0) + Number.EPSILON) * 100);
export const refCurta = (id: string) => `#${id.slice(0, 8)}`;
const PRODUTO: Record<string, string> = { CLT: 'Empréstimo CLT', GARANTIA: 'Empréstimo com garantia', GARANTIA_VEICULO: 'Garantia de veículo', AUTONOMO: 'Comércio e autônomo', MOTO: 'Financiamento de moto', LIMPA_NOME: 'Limpa nome', CELULAR: 'Financiamento de celular' };
export const nomeProduto = (codigo?: string | null) => PRODUTO[(codigo || '').toUpperCase()] || 'Contrato';
export const ehJuros = (perfil: string | null | undefined, parcela: { isInterestPayment: boolean }) => parcela.isInterestPayment || ROLAGEM.includes(perfil || '');

export const parcelaSelect = { id: true, dueDate: true, amount: true, status: true, lateFeeAmount: true, fineAccumulated: true, isInterestPayment: true, paidAt: true } as const;
export const encargos = (i: { lateFeeAmount: number; fineAccumulated: number }) => Number(i.lateFeeAmount || i.fineAccumulated || 0);
/** Quanto falta nesta cobrança, com os encargos já lançados. */
export const abertoDaParcela = (i: { amount: number; lateFeeAmount: number; fineAccumulated: number }) => centavos(i.amount) + centavos(encargos(i));

/** Saldo oficial de vários contratos já carregados, sem uma consulta por contrato. */
export async function saldosOficiais(loans: any[]): Promise<Map<string, LoanPayoffBalance>> {
    const porId = new Map(loans.map(l => [l.id, { ...l, installments: l.installments.filter((i: any) => PENDENTES.includes(i.status)) }]));
    const db: any = { loan: { findUnique: async ({ where }: any) => porId.get(where.id) || null } };
    return new Map(await Promise.all(loans.map(async l => [l.id, await getLoanPayoffBalance(l.id, db)] as const)));
}

/**
 * Pendência mais antiga de cada contrato ativo, com o mesmo critério de "Operação de Hoje":
 * contrato com saldo, cobrança em aberto e sem pagamento parcial lançado hoje.
 */
export async function pendenciasPorContrato(agora = new Date()) {
    const hoje = diaDoInstante(agora);
    const [loans, pagas] = await Promise.all([
        prisma.loan.findMany({
            where: { status: { in: CONTRATO_OPERACAO }, remainingAmount: { gt: 0 } },
            select: { id: true, amount: true, principalAmount: true, remainingAmount: true, paymentFrequency: true, dailyInstallmentAmount: true, nextPaymentDate: true, customer: { select: { id: true, name: true } }, loanRequest: { select: { profileType: true } }, installments: { where: { status: { in: PENDENTES } }, orderBy: { dueDate: 'asc' }, select: parcelaSelect } },
        }),
        prisma.transaction.findMany({ where: { type: 'IN', category: 'PAYMENT', date: intervalo(hoje), description: { contains: 'contrato:' } }, select: { description: true } }),
    ]);
    const pagouHoje = new Set(pagas.map((t: any) => String(t.description).match(/contrato:([a-zA-Z0-9-]+)/)?.[1]).filter(Boolean));
    const saldos = await saldosOficiais(loans);
    const saida: { loan: any; parcela: any | null; vencimento: string; valorCentavos: number; diasAtraso: number; pagouHoje: boolean }[] = [];
    for (const loan of loans) {
        const perfil = loan.loanRequest?.profileType || '';
        const diaria = perfil === 'AUTONOMO' || loan.paymentFrequency === 'DAILY';
        const parcela = loan.installments[0] || null;
        const valor = diaria ? Number(parcela?.amount || loan.dailyInstallmentAmount || 0) + Number(parcela?.lateFeeAmount || 0) : saldos.get(loan.id)!.cycleChargeBalance;
        const quando = parcela?.dueDate || loan.nextPaymentDate;
        if (valor <= 0 || !quando) continue;
        const vencimento = diaDoVencimento(quando);
        saida.push({ loan, parcela, vencimento, valorCentavos: centavos(valor), diasAtraso: Math.max(0, diasEntre(vencimento, hoje)), pagouHoje: pagouHoje.has(loan.id) });
    }
    return saida;
}
