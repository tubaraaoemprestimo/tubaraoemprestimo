import { prisma } from './prisma';

/** Aceite, valor da recorrência e vencimentos da contratação. Uma regra só para aprovação, ativação e aceite. */
export class ContratacaoRecusada extends Error { constructor(readonly status: number, message: string) { super(message); } }
export const ACEITE_RECEBIDO = 'Aceite recebido. Aguarde a liberação.';

/** Taxa mensal em fração. A tela envia percentual (30 = 30%); contratos antigos podem ter fração (0,30). Mesma leitura da cobrança. */
export function fracaoDaTaxa(valor: unknown): number | null {
    const n = valor === null || valor === undefined || valor === '' ? NaN : Number(typeof valor === 'string' ? valor.replace(',', '.') : valor);
    return !Number.isFinite(n) || n <= 0 ? null : n > 1 ? n / 100 : n;
}

const SO_JUROS = ['CLT', 'GARANTIA', 'GARANTIA_VEICULO'];
/** Taxa que vale para o contrato: a informada; em CLT e garantia, sem ela, a do cliente, a da configuração ou 30%, como na cobrança. */
export async function taxaDaContratacao(perfil: string | null | undefined, informada: unknown, cliente: any, db: any = prisma): Promise<number> {
    const direta = fracaoDaTaxa(informada);
    if (direta !== null) return direta;
    if (!SO_JUROS.includes(perfil || '')) return 0;
    const config = await db.systemSetting.findFirst({ where: { key: 'monthlyInterestRate' } });
    return fracaoDaTaxa(cliente?.lateInterestMonthly ?? cliente?.monthlyInterestRate) ?? fracaoDaTaxa(config?.value) ?? 0.3;
}

/**
 * Valor de cada recorrência. Prioridade: valor fixo, diária, cálculo.
 * CLT e garantia: só o juro do mês, o capital fica no saldo. Demais: capital com juro, dividido.
 */
export function valorDaRecorrencia(e: { perfil?: string | null; principal: number; quantidade: number; fracao: number; fixo?: number | null; diaria?: number | null }): number {
    const v = e.fixo || e.diaria || (SO_JUROS.includes(e.perfil || '') ? e.principal * e.fracao : (e.principal * (1 + e.fracao)) / e.quantidade);
    return Math.round((v + Number.EPSILON) * 100) / 100;
}

/** Próxima recorrência de juro. Pagar antes do vencimento não pode repetir a mesma competência. */
export function proximoVencimento(vencimento: Date | null | undefined, agora = new Date()): Date {
    const hora = vencimento ? new Date(vencimento) : agora;
    const noMes = (base: Date, meses: number, dia: number) => { const r = new Date(base); r.setDate(1); r.setHours(hora.getHours(), hora.getMinutes(), hora.getSeconds(), hora.getMilliseconds()); r.setMonth(r.getMonth() + meses); r.setDate(Math.min(dia, new Date(r.getFullYear(), r.getMonth() + 1, 0).getDate())); return r; };
    if (!vencimento) return noMes(agora, 1, agora.getDate());
    const v = new Date(vencimento), r = noMes(agora, 1, v.getDate()), mes = (d: Date) => d.getFullYear() * 12 + d.getMonth();
    return mes(r) > mes(v) ? r : noMes(v, 1, v.getDate());
}

const travarPedido = (tx: any, id: string) => tx.$queryRaw`SELECT id FROM loan_requests WHERE id = ${id} FOR UPDATE`;

/**
 * Aceite da contraproposta pelo titular (aplicativo e WhatsApp). Grava só o aceite: contrato, recorrências e saída de
 * caixa nascem na ativação feita pela equipe, com o comprovante da transferência. Repetir devolve o mesmo resultado.
 */
export async function aceitarContraproposta(id: string, userId: string, db: any = prisma): Promise<{ repetido: boolean; request: any }> {
    return db.$transaction(async (tx: any) => {
        await travarPedido(tx, id);
        const r = await tx.loanRequest.findUnique({ where: { id } });
        if (!r) throw new ContratacaoRecusada(404, 'Solicitação não encontrada');
        if (r.userId !== userId) throw new ContratacaoRecusada(403, 'Acesso negado');
        if (r.counterOfferAccepted) return { repetido: true, request: r };
        if (r.status !== 'PENDING_ACCEPTANCE') throw new ContratacaoRecusada(400, 'Esta solicitação não está aguardando aceite');
        const valor = Number(r.approvedAmount || r.amount);
        const request = await tx.loanRequest.update({ where: { id }, data: { counterOfferAccepted: true, counterOfferAcceptedAt: new Date(), status: 'APPROVED', amount: valor } });
        await tx.notification.create({ data: { title: '✅ Cliente Aceitou Contraproposta', message: `${r.clientName} aceitou a contraproposta de ${valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}. Ative o contrato para liberar.`, type: 'SUCCESS', requestId: id } });
        await tx.auditLog.create({ data: { userId, userName: r.clientName || 'Cliente', action: 'CONTRAPROPOSTA_ACEITA', entity: 'LOAN_REQUEST', entityId: id, details: JSON.stringify({ valor }) } });
        return { repetido: false, request };
    });
}

export interface Ativacao {
    principal: number; quantidade: number; primeiroPagamento: string; pixReceiptUrl: string; taxa?: unknown;
    fixo?: number | null; diaria?: number | null; frequencia: string; dia?: number | null; notas?: string | null;
}

/** Vencimentos da ativação: a primeira é a data informada; diária pula domingo; nas seguintes, mensal usa o dia do contrato. */
export function vencimentos(primeiro: string, quantidade: number, frequencia: string, dia?: number | null): Date[] {
    const base = new Date(primeiro), datas: Date[] = [];
    base.setHours(0, 0, 0, 0);
    if (frequencia === 'DAILY') {
        const d = new Date(base), pular = () => { while (d.getDay() === 0) d.setDate(d.getDate() + 1); };
        for (let i = 0; i < quantidade; i++) { pular(); datas.push(new Date(d)); d.setDate(d.getDate() + 1); }
        return datas;
    }
    for (let i = 0; i < quantidade; i++) {
        const d = new Date(base);
        if (i === 0) { datas.push(d); continue; }
        if (frequencia === 'WEEKLY') d.setDate(d.getDate() + i * 7);
        else { const alvo = dia || base.getDate(); d.setDate(1); d.setMonth(d.getMonth() + i); d.setDate(Math.min(alvo, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
        datas.push(d);
    }
    return datas;
}

/**
 * Ativação numa transação só, com o pedido travado: dois cliques criam um contrato e uma saída de caixa.
 * Contrato que já está ativo não é refeito: reativar devolvia o saldo ao valor inicial e apagava o que já foi pago.
 */
export async function ativarContrato(id: string, a: Ativacao): Promise<{ repetido: boolean; loan: any; request: any }> {
    return prisma.$transaction(async (tx: any) => {
        await tx.$queryRaw`SELECT id FROM loans WHERE request_id = ${id} FOR UPDATE`;
        await travarPedido(tx, id);
        const request = await tx.loanRequest.findUnique({ where: { id }, include: { customer: true, loan: { include: { installments: true } } } });
        if (!request) throw new ContratacaoRecusada(404, 'Solicitação não encontrada');
        const existente = request.loan;
        if (existente && existente.status !== 'APPROVED') {
            if (!existente.pixReceiptUrl) await tx.loan.update({ where: { id: existente.id }, data: { pixReceiptUrl: a.pixReceiptUrl } });
            return { repetido: true, loan: existente, request };
        }
        if (!['APPROVED', 'PENDING_ACCEPTANCE', 'ACTIVE'].includes(request.status)) throw new ContratacaoRecusada(400, 'Solicitação precisa estar aprovada ou ativa');
        if (!request.customerId) throw new ContratacaoRecusada(400, 'Cliente não encontrado');

        const perfil = request.profileType || '', fracao = await taxaDaContratacao(perfil, a.taxa || (perfil !== 'INVESTIDOR' && request.monthlyRate) || null, request.customer, tx), datas = vencimentos(a.primeiroPagamento, a.quantidade, a.frequencia, a.dia);
        const valor = valorDaRecorrencia({ perfil, principal: a.principal, quantidade: a.quantidade, fracao, fixo: a.fixo, diaria: a.diaria });
        const proxima = new Date(a.primeiroPagamento);
        if (a.frequencia === 'DAILY') proxima.setDate(proxima.getDate() + 1); else if (a.frequencia === 'WEEKLY') proxima.setDate(proxima.getDate() + 7); else proxima.setMonth(proxima.getMonth() + 1);
        const dados = {
            amount: a.principal, principalAmount: a.principal, remainingAmount: a.principal, dailyInstallmentAmount: a.diaria || null, totalInstallments: a.quantidade, installmentsCount: a.quantidade,
            firstPaymentDate: new Date(a.primeiroPagamento), pixReceiptUrl: a.pixReceiptUrl, interestRate: fracao > 0 ? Math.round(fracao * 1e8) / 1e6 : null, paymentFrequency: a.frequencia, dueDay: a.dia || null,
            adminNotes: a.notas || null, status: 'ACTIVE', nextPaymentDate: proxima,
        };
        const novas = (loanId: string) => datas.map(dueDate => ({ loanId, dueDate, amount: valor, status: 'OPEN' }));
        let loan: any;
        if (existente) {
            // Pré-criado na aprovação, ainda não liberado. A saída de caixa dele já foi lançada lá.
            const ids = existente.installments.map((i: any) => i.id), cobrancas = await tx.paymentCharge.findMany({ where: { loanId: existente.id } });
            const comDinheiro = existente.installments.some((i: any) => i.status !== 'OPEN') || cobrancas.some((k: any) => k.paidAmountCents != null || k.transactionNsu || k.webhookPayload || ['PAID', 'NEEDS_REVIEW', 'CONFIRMING'].includes(k.status)) || (await tx.paymentReceipt.count({ where: { installmentId: { in: ids } } })) > 0;
            if (comDinheiro) throw new ContratacaoRecusada(409, 'Este contrato já tem pagamento ou comprovante. Confira o contrato antes de ativar.');
            // Link gerado antes da liberação e nunca pago sai de uso com as recorrências antigas.
            await tx.paymentCharge.updateMany({ where: { loanId: existente.id, status: { in: ['PENDING', 'PAYMENT_LINK_CREATED', 'EXPIRED'] } }, data: { status: 'CANCELLED' } });
            const diferenca = Math.round((a.principal - Number(existente.amount)) * 100) / 100;
            if (diferenca) {
                const saida = await tx.transaction.findFirst({ where: { type: 'OUT', category: 'LOAN', amount: existente.amount, description: `Empréstimo aprovado - ${request.clientName}`, createdAt: { gte: new Date(new Date(existente.createdAt).getTime() - 60000) } }, orderBy: { createdAt: 'asc' } });
                if (saida) await tx.transaction.update({ where: { id: saida.id }, data: { amount: a.principal } });
                await tx.customer.update({ where: { id: request.customerId }, data: { totalDebt: { increment: diferenca } } });
            }
            loan = await tx.loan.update({ where: { id: existente.id }, data: dados });
            await tx.installment.deleteMany({ where: { loanId: loan.id } });
        } else {
            loan = await tx.loan.create({ data: { ...dados, customerId: request.customerId, requestId: id, startDate: new Date(), isService: perfil === 'LIMPA_NOME', isInvestment: perfil === 'INVESTIDOR', isLoan: ['CLT', 'AUTONOMO', 'MOTO', 'GARANTIA'].includes(perfil) } });
            await tx.customer.update({ where: { id: request.customerId }, data: { activeLoansCount: { increment: 1 }, totalDebt: { increment: a.principal } } });
            await tx.transaction.create({ data: { type: 'OUT', description: `Empréstimo ativado - ${request.clientName}`, amount: a.principal, category: 'LOAN', date: new Date() } });
        }
        await tx.installment.createMany({ data: novas(loan.id) });
        await tx.partnerCommission.updateMany({ where: { loanRequestId: id, contractId: null }, data: { contractId: loan.id } });
        await tx.loanRequest.update({ where: { id }, data: { status: 'ACTIVE' } });
        return { repetido: false, loan, request };
    }, { timeout: 20000, maxWait: 20000 });
}
