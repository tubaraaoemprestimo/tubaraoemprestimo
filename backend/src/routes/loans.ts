import { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { sendWhatsAppMessage } from '../services/whatsapp';
import { sendClientWhatsApp } from '../services/communication';
import { computeCharge, resolveMonthlyRate } from '../services/interestEngine';
import { applyPaymentWaterfall, getLoanPayoffBalance } from '../services/loanPayoffService';

export const loansRouter = Router();
loansRouter.use(authenticate);

/**
 * Normaliza uma taxa que pode estar em percentual (ex.: 30 = 30%) ou já em
 * fração (ex.: 0.30). Mesma semântica usada em `collectionAutomationService`
 * para garantir convergência da cascata de taxa entre o cron e esta rota:
 *  - null/NaN/<= 0 → null (cascata cai para a próxima fonte/default 0.30)
 *  - valor  > 1    → percentual → /100 (30 → 0.30)
 *  - valor <= 1    → já é fração (0.30 → 0.30)
 */
function normalizeRate(value: number | null | undefined): number | null {
    if (value == null || !Number.isFinite(value) || value <= 0) return null;
    return value > 1 ? value / 100 : value;
}

async function getSystemSettingMonthlyRate(): Promise<number | null> {
    const interestSetting = await prisma.systemSettings.findFirst({ where: { key: 'monthlyInterestRate' } });
    return normalizeRate(interestSetting?.value != null ? Number(interestSetting.value) : null);
}

async function withInstallmentTotals<T extends { installments?: any[]; loanRequest?: any; customer?: any; interestRate?: number; principalAmount?: number; amount?: number }>(loan: T, systemSettingRateOverride?: number | null): Promise<T> {
    const profileType = loan.loanRequest?.profileType || '';
    const systemSettingRate = systemSettingRateOverride !== undefined ? systemSettingRateOverride : await getSystemSettingMonthlyRate();
    const monthlyRate = resolveMonthlyRate({
        contractRate: normalizeRate(loan.interestRate),
        customerRate: normalizeRate(loan.customer?.lateInterestMonthly ?? loan.customer?.monthlyInterestRate),
        systemSettingRate,
    });
    const today = new Date();

    return {
        ...loan,
        installments: (loan.installments || []).map((inst) => {
            const amount = Number(inst.amount || 0);
            const persistedFee = Number(inst.lateFeeAmount || inst.fineAccumulated || 0);
            const dueDate = inst.dueDate ? new Date(inst.dueDate) : null;
            const daysOverdue = dueDate && ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'].includes(inst.status)
                ? Math.max(0, Math.floor((today.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24)))
                : 0;

            if (daysOverdue <= 0) {
                return {
                    ...inst,
                    baseAmount: amount,
                    lateFeeAmount: persistedFee,
                    dynamicLateFeeAmount: persistedFee,
                    totalAmount: amount + persistedFee,
                    daysOverdue: Number(inst.daysOverdue || 0),
                };
            }

            const charge = computeCharge({
                profileType,
                principal: Number(loan.principalAmount ?? loan.amount ?? amount),
                loanAmount: Number(loan.amount ?? loan.principalAmount ?? amount),
                daysOverdue,
                base: amount,
                dueDate: inst.dueDate,
                today,
                monthlyRate,
            });
            const totalAmount = Number(charge.total.toFixed(2));
            const dynamicFee = Number(Math.max(0, totalAmount - amount).toFixed(2));

            return {
                ...inst,
                baseAmount: amount,
                lateFeeAmount: dynamicFee,
                fineAccumulated: dynamicFee,
                dynamicLateFeeAmount: dynamicFee,
                totalAmount,
                daysOverdue,
                chargeBreakdown: charge.breakdown,
            };
        }),
    };
}

async function withInstallmentTotalsList<T extends { installments?: any[]; loanRequest?: any; customer?: any; interestRate?: number; principalAmount?: number; amount?: number }>(loans: T[]): Promise<T[]> {
    const systemSettingRate = await getSystemSettingMonthlyRate();
    return Promise.all(loans.map((loan) => withInstallmentTotals(loan, systemSettingRate)));
}

/**
 * Valor que o cliente deve pagar para "só juros" ou "quitação total".
 *
 * Extraído sem alteração de POST /:loanId/generate-payment para ser a única
 * fonte de verdade também da cobrança online (InfinitePay): mesma cascata de
 * taxa, mesmo engine (computeCharge) e mesma parcela-alvo que o cron de
 * cobrança usa. `loan` precisa vir com `installments` e `loanRequest.profileType`.
 */
export async function computeLoanPaymentQuote(loan: any, customer: any, type: 'interest_only' | 'full') {
        // 2. Resolver parâmetros do engine de juros — MESMA forma do cron
        //    `collectionAutomationService.buildOverdueCharge`, garantindo
        //    convergência EXATA entre este caminho e o cron (req 2.7).
        const profileType = loan.loanRequest?.profileType || '';

        // Parcela-alvo = próxima cobrança em aberto (menor dueDate). Define o D
        // (dias de atraso) e a base, exatamente como o cron faz por parcela.
        const targetInstallment = (loan.installments || [])
            .filter((i: any) => ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'].includes(i.status))
            .sort((a: any, b: any) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];

        // principal = base dos 30% (juros do mês). loanAmount = base dos 7%.
        const principal = Number(loan.principalAmount ?? loan.amount ?? targetInstallment?.amount ?? 0);
        const loanAmount = Number(loan.amount ?? principal);

        // daysOverdue: mesma fórmula do cron — floor((now - dueDate)/86400000), min 0.
        const daysOverdue = targetInstallment
            ? Math.max(0, Math.floor((Date.now() - new Date(targetInstallment.dueDate).getTime()) / (1000 * 60 * 60 * 24)))
            : 0;

        // Cascata de taxa (req 2.1): contrato → cliente → SystemSetting → 0.30.
        const interestSetting = await prisma.systemSettings.findFirst({
            where: { key: 'monthlyInterestRate' }
        });
        const systemSettingRate = normalizeRate(interestSetting?.value != null ? Number(interestSetting.value) : null);
        const monthlyRate = resolveMonthlyRate({
            contractRate: normalizeRate(loan.interestRate),
            customerRate: normalizeRate(customer.lateInterestMonthly ?? customer.monthlyInterestRate),
            systemSettingRate,
        });

        // 3. Calcular via engine (única fonte de verdade; converge com o cron).
        const charge = computeCharge({
            profileType,
            principal,
            loanAmount,
            daysOverdue,
            base: targetInstallment ? Number(targetInstallment.amount) : principal,
            dueDate: targetInstallment?.dueDate,
            today: new Date(), // AUTONOMO: exclusão de domingos da contagem de juros
            monthlyRate,
        });

        const originalAmount = loanAmount;            // Valor emprestado original (base dos 7%)
        const remainingAmount = loan.remainingAmount; // Saldo devedor restante
        const interestAmount = parseFloat(charge.jurosMes.toFixed(2)); // Juros do mês (componente de exibição)
        const lateFeeAmount = parseFloat((charge.multa7 + charge.multaDiaria).toFixed(2));
        const baseChargeAmount = parseFloat((charge.base || 0).toFixed(2));

        let paymentAmount = 0;
        let paymentDescription = '';

        if (type === 'interest_only') {
            // Cobrança do juros do mês (com 7% + R$20/dia quando em atraso) —
            // idêntico ao valor_com_juros que o cron enviaria para a mesma parcela.
            paymentAmount = parseFloat(charge.total.toFixed(2));
            paymentDescription = `Pagamento de Juros Mensal (${(monthlyRate * 100).toFixed(0)}% sobre R$ ${principal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`;
        } else {
            // Full: saldo devedor restante + cobrança do mês (juros + multas).
            paymentAmount = parseFloat((remainingAmount + charge.total).toFixed(2));
            paymentDescription = `Quitação Total (Saldo R$ ${remainingAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} + Juros R$ ${interestAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })})`;
        }

        return {
            profileType, targetInstallment, principal, loanAmount, daysOverdue, monthlyRate,
            originalAmount, remainingAmount, interestAmount, lateFeeAmount, baseChargeAmount,
            paymentAmount, paymentDescription,
        };
}

function getPublicBaseUrl(req: Request): string {
    const envBase = process.env.PUBLIC_BASE_URL || process.env.API_PUBLIC_URL || process.env.BACKEND_URL;
    if (envBase) return envBase.replace(/\/$/, '');
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
    return host ? `${proto}://${host}` : '';
}

export function publicMediaUrl(url: unknown, req: Request): string {
    const value = String(url || '').trim();
    if (!value || value.startsWith('data:') || /^https?:\/\//i.test(value)) return value;
    const baseUrl = getPublicBaseUrl(req);
    if (!baseUrl) return value;
    if (value.startsWith('//')) return `${String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim()}:${value}`;
    return `${baseUrl}/${value.replace(/^\/+/, '')}`;
}

type AdminLoanListSummary = {
    paidCount: number;
    totalCount: number;
    hasOverdueDebt: boolean;
    interestState: 'EM_DIA' | 'EM_ABERTO' | 'ATRASADO';
    maxDaysOverdue: number;
};

function getAdminListSummary(loan: any, installments: any[]): AdminLoanListSummary {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const open = installments.filter((i) => ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'].includes(i.status));
    const maxDaysOverdue = open.reduce((max, inst) => {
        const due = new Date(inst.dueDate);
        due.setHours(0, 0, 0, 0);
        const computed = due < today ? Math.floor((today.getTime() - due.getTime()) / (1000 * 60 * 60 * 24)) : 0;
        return Math.max(max, Number(inst.daysOverdue || 0), computed);
    }, Number(loan.daysOverdue || 0));

    const hasOverdueDebt = !['COMPLETED', 'CANCELLED', 'PAID'].includes(String(loan.status || '').toUpperCase()) && open.some((inst) => {
        const due = new Date(inst.dueDate);
        due.setHours(0, 0, 0, 0);
        return inst.status === 'LATE'
            || due < today
            || Number(inst.daysOverdue || 0) > 0
            || Number(inst.lateFeeAmount || 0) > 0
            || Number(inst.fineAccumulated || 0) > 0;
    });

    const interestState = open.length === 0
        ? 'EM_DIA'
        : hasOverdueDebt
            ? 'ATRASADO'
            : 'EM_ABERTO';

    return {
        paidCount: installments.filter((i) => i.status === 'PAID' && !i.isInterestPayment).length,
        totalCount: Number(loan.totalInstallments || loan.installmentsCount || installments.length || 0),
        hasOverdueDebt,
        interestState,
        maxDaysOverdue,
    };
}

// GET /api/loans/admin/all — Admin: listar todos os contratos com filtros
loansRouter.get('/admin/all', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { status, type, search: rawSearch, modality } = req.query as Record<string, string>;
        const search = rawSearch?.trim() || '';
        const page = Math.max(1, Number(req.query.page || 1));
        const limit = Math.min(50, Math.max(1, Number(req.query.limit || 50)));
        const skip = (page - 1) * limit;
        console.log(`[Loans] admin/all search="${search}" status="${status}" type="${type}" modality="${modality}" page=${page} limit=${limit}`);

        const where: any = {};
        const and: any[] = [];
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (status && status !== 'ALL' && status !== 'DEFAULT') where.status = status;
        if (status === 'DEFAULT') {
            and.push({
                status: { notIn: ['COMPLETED', 'CANCELLED', 'PAID'] },
                OR: [
                    { daysOverdue: { gt: 0 } },
                    { installments: { some: { status: 'LATE' } } },
                    { installments: { some: { status: { in: ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'] }, dueDate: { lt: today } } } },
                    { installments: { some: { status: { in: ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'] }, daysOverdue: { gt: 0 } } } },
                    { installments: { some: { status: { in: ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'] }, lateFeeAmount: { gt: 0 } } } },
                    { installments: { some: { status: { in: ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'] }, fineAccumulated: { gt: 0 } } } },
                ]
            });
        }
        if (type === 'LOAN') where.isLoan = true;
        if (type === 'SERVICE') where.isService = true;
        if (type === 'INVESTMENT') where.isInvestment = true;
        if (modality && modality !== 'ALL') {
            where.loanRequest = modality === 'GARANTIA'
                ? { profileType: { in: ['GARANTIA', 'GARANTIA_VEICULO'] } }
                : { profileType: modality };
        }

        if (search) {
            const normalize = (value?: string | null) => (value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
            const normalizedSearch = normalize(search);
            const digitsOnly = search.replace(/\D/g, '');
            const customers = await prisma.customer.findMany({
                select: { id: true, name: true, cpf: true, phone: true }
            });
            const customerIds = customers
                .filter((c) =>
                    normalize(c.name).includes(normalizedSearch) ||
                    (digitsOnly.length > 0 && (c.cpf || '').includes(digitsOnly)) ||
                    (digitsOnly.length > 0 && (c.phone || '').replace(/\D/g, '').includes(digitsOnly))
                )
                .map((c) => c.id);
            and.push(customerIds.length > 0 ? { customerId: { in: customerIds } } : { id: '00000000-0000-0000-0000-000000000000' });
        }

        if (and.length > 0) where.AND = and;

        const [loans, total] = await Promise.all([
            prisma.loan.findMany({
                where,
                select: {
                    id: true,
                    amount: true,
                    principalAmount: true,
                    remainingAmount: true,
                    installmentsCount: true,
                    totalInstallments: true,
                    dailyInstallmentAmount: true,
                    status: true,
                    startDate: true,
                    createdAt: true,
                    daysOverdue: true,
                    nextPaymentDate: true,
                    lastPaymentDate: true,
                    paymentFrequency: true,
                    interestRate: true,
                    adminNotes: true,
                    isService: true,
                    isInvestment: true,
                    isLoan: true,
                    pixReceiptUrl: true,
                    customer: { select: { id: true, name: true, cpf: true, phone: true } },
                    loanRequest: { select: { profileType: true, monthlyRate: true, contractMonths: true } }
                },
                orderBy: { createdAt: 'desc' },
                skip,
                take: limit,
            }),
            prisma.loan.count({ where })
        ]);

        const loanIds = loans.map((loan) => loan.id);
        const installments = loanIds.length
            ? await prisma.installment.findMany({
                where: { loanId: { in: loanIds } },
                select: {
                    id: true,
                    loanId: true,
                    dueDate: true,
                    status: true,
                    paidAt: true,
                    isInterestPayment: true,
                    daysOverdue: true,
                    lateFeeAmount: true,
                    fineAccumulated: true,
                },
                orderBy: { dueDate: 'asc' }
            })
            : [];
        const installmentsByLoan = new Map<string, any[]>();
        for (const inst of installments) {
            const list = installmentsByLoan.get(inst.loanId) || [];
            list.push(inst);
            installmentsByLoan.set(inst.loanId, list);
        }

        const items = loans.map((loan) => {
            const summary = getAdminListSummary(loan, installmentsByLoan.get(loan.id) || []);
            return {
                ...loan,
                daysOverdue: summary.maxDaysOverdue,
                installmentsSummary: summary,
            };
        });

        res.json({
            items,
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        });
    } catch (err) {
        console.error('[Loans] admin/all error:', err);
        res.status(500).json({ error: 'Erro ao listar contratos' });
    }
});

// GET /api/loans/:loanId/admin-details — Detalhes completos de um contrato (admin)
loansRouter.get('/:loanId/admin-details', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { loanId } = req.params;
        const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            select: {
                id: true,
                amount: true,
                principalAmount: true,
                remainingAmount: true,
                installmentsCount: true,
                totalInstallments: true,
                dailyInstallmentAmount: true,
                status: true,
                startDate: true,
                createdAt: true,
                daysOverdue: true,
                nextPaymentDate: true,
                lastPaymentDate: true,
                paymentFrequency: true,
                interestRate: true,
                adminNotes: true,
                isService: true,
                isInvestment: true,
                isLoan: true,
                pixReceiptUrl: true,
                customer: {
                    select: {
                        id: true,
                        name: true,
                        cpf: true,
                        phone: true,
                        email: true,
                        address: true,
                        neighborhood: true,
                        city: true,
                        state: true,
                        zipCode: true,
                        monthlyInterestRate: true,
                        lateInterestMonthly: true,
                    }
                },
                installments: {
                    select: {
                        id: true,
                        dueDate: true,
                        amount: true,
                        status: true,
                        paidAt: true,
                        proofUrl: true,
                        isInterestPayment: true,
                        lateFeeAmount: true,
                        fineAccumulated: true,
                        daysOverdue: true,
                    },
                    orderBy: { dueDate: 'asc' }
                },
                loanRequest: { select: { profileType: true, monthlyRate: true, contractMonths: true } }
            }
        });
        if (!loan) { res.status(404).json({ error: 'Contrato não encontrado' }); return; }

        const installmentIds = (loan.installments || []).map((i: any) => i.id);
        const paymentReceipts = installmentIds.length
            ? await prisma.paymentReceipt.findMany({
                where: { installmentId: { in: installmentIds } },
                orderBy: { createdAt: 'desc' }
            })
            : [];

        const detailedLoan = await withInstallmentTotals({
            ...loan,
            installments: (loan.installments || []).map((inst: any) => ({
                ...inst,
                proofUrl: publicMediaUrl(inst.proofUrl, req),
            }))
        });

        res.json({
            ...detailedLoan,
            paymentReceipts: paymentReceipts.map((r: any) => ({
                ...r,
                loanId,
                receiptUrl: publicMediaUrl(r.receiptUrl, req),
                proofUrl: publicMediaUrl(r.proofUrl, req),
                url: publicMediaUrl(r.receiptUrl || r.proofUrl || r.url, req),
            }))
        });
    } catch (err) {
        console.error('[Loans] admin-details error:', err);
        res.status(500).json({ error: 'Erro ao buscar detalhes' });
    }
});

// PUT /api/loans/:loanId/admin-edit — Editar contrato (admin)
loansRouter.put('/:loanId/admin-edit', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { loanId } = req.params;
        const { adminNotes, dailyInstallmentAmount, nextPaymentDate } = req.body;

        const data: Record<string, any> = {};
        if (adminNotes !== undefined) data.adminNotes = adminNotes;
        if (dailyInstallmentAmount !== undefined && dailyInstallmentAmount !== '') {
            const v = parseFloat(dailyInstallmentAmount);
            if (!Number.isFinite(v) || v < 0) { res.status(400).json({ error: 'Valor da recorrência inválido' }); return; }
            data.dailyInstallmentAmount = v;
        }
        if (nextPaymentDate) {
            const d = new Date(nextPaymentDate);
            if (Number.isNaN(d.getTime())) { res.status(400).json({ error: 'Data de vencimento inválida' }); return; }
            data.nextPaymentDate = d;
        }

        const before = await prisma.loan.findUnique({ where: { id: loanId }, select: { adminNotes: true, dailyInstallmentAmount: true, nextPaymentDate: true } });
        if (!before) { res.status(404).json({ error: 'Contrato não encontrado' }); return; }
        const changes = Object.keys(data).filter(k => String((before as any)[k] ?? '') !== String(data[k] ?? ''))
            .map(k => ({ field: k, from: (before as any)[k] ?? null, to: data[k] }));

        // Edição + auditoria juntas: sem registro de auditoria, sem alteração.
        const [updated] = await prisma.$transaction([
            prisma.loan.update({ where: { id: loanId }, data }),
            ...(changes.length ? [prisma.auditLog.create({
                data: {
                    userId: req.user!.id, userName: req.user!.name, action: 'LOAN_ADMIN_EDIT', entity: 'LOAN', entityId: loanId,
                    details: JSON.stringify(changes), ipAddress: req.ip,
                }
            })] : []),
        ]);

        res.json({ success: true, loan: updated, changes });
    } catch (err) {
        console.error('[Loans] admin-edit error:', err);
        res.status(500).json({ error: 'Erro ao editar contrato' });
    }
});

// GET /api/loans/:loanId/payoff-balance — Saldo devedor transitório (admin)
loansRouter.get('/:loanId/payoff-balance', requireAdmin, async (req: Request, res: Response) => {
    try {
        const balance = await getLoanPayoffBalance(String(req.params.loanId));
        res.json({ success: true, balance });
    } catch (err: any) {
        console.error('[Loans] payoff-balance error:', err);
        res.status(500).json({ error: err.message || 'Erro ao calcular saldo devedor' });
    }
});

// POST /api/loans/:loanId/partial-payment — Pagamento avulso com waterfall (multa -> juros -> principal)
loansRouter.post('/:loanId/partial-payment', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { loanId } = req.params;
        const { amount, paymentMethod, receiptUrl, notes } = req.body;
        const paymentAmount = Number(amount);
        if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
            res.status(400).json({ error: 'amount deve ser maior que zero' });
            return;
        }

        const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            include: { customer: true, loanRequest: { select: { profileType: true } } }
        });
        if (!loan) { res.status(404).json({ error: 'Contrato não encontrado' }); return; }

        const balance = await getLoanPayoffBalance(String(loanId));
        const waterfall = applyPaymentWaterfall({
            paymentAmount,
            principalBalance: balance.principalBalance,
            interestBalance: balance.interestBalance,
            feeBalance: balance.feeBalance,
        });

        const profileType = loan.loanRequest?.profileType || '';
        const isRolloverProfile = ['CLT', 'GARANTIA', 'GARANTIA_VEICULO'].includes(profileType);
        const now = new Date();

        await prisma.$transaction(async (tx: any) => {
            let remainingFeeReduction = waterfall.appliedToFees;
            let remainingInterestReduction = waterfall.appliedToInterest;
            const pendingInstallments = await tx.installment.findMany({
                where: { id: { in: balance.pendingInstallmentIds } },
                orderBy: { dueDate: 'asc' },
            });

            for (const installment of pendingInstallments) {
                const currentFee = Number(installment.lateFeeAmount || installment.fineAccumulated || 0);
                const feeApplied = Math.min(remainingFeeReduction, currentFee);
                remainingFeeReduction = +(remainingFeeReduction - feeApplied).toFixed(2);
                const nextFee = +(currentFee - feeApplied).toFixed(2);

                const isInterestInstallment = isRolloverProfile || installment.isInterestPayment;
                const interestApplied = isInterestInstallment ? Math.min(remainingInterestReduction, Number(installment.amount || 0)) : 0;
                remainingInterestReduction = +(remainingInterestReduction - interestApplied).toFixed(2);
                const nextAmount = isInterestInstallment
                    ? +(Number(installment.amount || 0) - interestApplied).toFixed(2)
                    : Number(installment.amount || 0);

                const shouldClose = isInterestInstallment && nextFee <= 0 && nextAmount <= 0;
                await tx.installment.update({
                    where: { id: installment.id },
                    data: {
                        lateFeeAmount: nextFee,
                        fineAccumulated: nextFee,
                        ...(isInterestInstallment && { amount: nextAmount }),
                        ...(receiptUrl && { proofUrl: receiptUrl }),
                        ...(shouldClose && { status: 'PAID', paidAt: now }),
                    }
                });
            }

            await tx.loan.update({
                where: { id: loanId },
                data: {
                    remainingAmount: waterfall.remainingPrincipalBalance,
                    lastPaymentDate: now,
                    status: waterfall.remainingTotalBalance <= 0 ? 'COMPLETED' : loan.status,
                    daysOverdue: waterfall.remainingTotalBalance <= 0 ? 0 : loan.daysOverdue,
                }
            });

            await tx.transaction.create({
                data: {
                    type: 'IN',
                    description: `Pagamento parcial contrato:${loanId} method:${paymentMethod || 'NA'} fees:${waterfall.appliedToFees} interest:${waterfall.appliedToInterest} principal:${waterfall.appliedToPrincipal}${notes ? ' | ' + notes : ''}`,
                    amount: paymentAmount,
                    category: 'PAYMENT',
                    date: now
                }
            });
        });

        res.json({ success: true, balanceBefore: balance, waterfall });
    } catch (err: any) {
        console.error('[Loans] partial-payment error:', err);
        res.status(500).json({ error: err.message || 'Erro ao registrar pagamento parcial' });
    }
});

// POST /api/loans/:loanId/manual-payment — Registrar pagamento manual (admin)
loansRouter.post('/:loanId/manual-payment', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { loanId } = req.params;
        const { installmentId, amount, paymentMethod, receiptUrl, notes } = req.body;

        if (!installmentId || !amount) {
            res.status(400).json({ error: 'installmentId e amount são obrigatórios' });
            return;
        }

        const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            include: { customer: true }
        });
        if (!loan) { res.status(404).json({ error: 'Contrato não encontrado' }); return; }

        // Buscar profileType para decidir se é pagamento de juros (CLT/Garantia) ou amortização (Comércio)
        const loanRequest = await prisma.loanRequest.findUnique({
            where: { id: loan.requestId },
            select: { profileType: true }
        });
        const profileType = (loanRequest as any)?.profileType || '';
        const isInterestOnlyProfile = ['CLT', 'GARANTIA', 'GARANTIA_VEICULO'].includes(profileType);

        const targetInstallment = await prisma.installment.findFirst({
            where: {
                loanId,
                status: { in: ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'] }
            },
            orderBy: { dueDate: 'asc' }
        });

        // Sempre baixa a parcela em aberto mais antiga para não deixar atraso antigo escondido.
        const paidInstallment = await prisma.installment.update({
            where: { id: targetInstallment?.id || installmentId },
            data: {
                status: 'PAID',
                paidAt: new Date(),
                ...(receiptUrl && { proofUrl: receiptUrl })
            }
        });

        if (isInterestOnlyProfile) {
            // CLT / Garantia: pagamento de JUROS — principal NÃO é abatido
            await prisma.loan.update({
                where: { id: loanId },
                data: {
                    lastPaymentDate: new Date(),
                    daysOverdue: 0
                    // remainingAmount NÃO muda — juros não amortiza o principal
                }
            });

            // Marca o registro pago como pagamento de juros de rolagem (não é amortização)
            await prisma.installment.update({
                where: { id: paidInstallment.id },
                data: { isInterestPayment: true }
            });

            // Gerar próxima parcela de juros para o mês seguinte
            const interestRate = Number(loan.interestRate || 30) / 100;
            const nextInterestAmount = Number(loan.principalAmount) * interestRate;
            const nextDueDate = new Date();
            nextDueDate.setMonth(nextDueDate.getMonth() + 1);
            if (paidInstallment.dueDate) {
                nextDueDate.setDate(new Date(paidInstallment.dueDate).getDate());
            }
            await prisma.installment.create({
                data: {
                    loanId: loan.id,
                    amount: nextInterestAmount,
                    dueDate: nextDueDate,
                    status: 'OPEN',
                    isInterestPayment: true
                }
            });
            console.log(`[Loans] 💰 manual-payment JUROS - Loan ${loanId}: R$ ${amount} juros pago, principal mantido R$ ${Number(loan.remainingAmount).toFixed(2)}, nova parcela R$ ${nextInterestAmount.toFixed(2)} vence ${nextDueDate.toLocaleDateString('pt-BR')}`);
        } else {
            // AUTONOMO / MOTO / outros: AMORTIZAÇÃO — abate do principal
            const newRemaining = Math.max(0, loan.remainingAmount - parseFloat(amount));
            await prisma.loan.update({
                where: { id: loanId },
                data: {
                    remainingAmount: newRemaining,
                    lastPaymentDate: new Date(),
                    status: newRemaining <= 0 ? 'PAID' : loan.status,
                    daysOverdue: 0
                }
            });
            console.log(`[Loans] 💰 manual-payment AMORTIZAÇÃO - Loan ${loanId}: R$ ${amount} abatido, restante R$ ${newRemaining.toFixed(2)}`);
        }

        // Criar transação
        await prisma.transaction.create({
            data: {
                type: 'IN',
                description: `Pagamento manual - ${loan.customer?.name || String(loanId).substring(0, 8)} ${notes ? '| ' + notes : ''}`,
                amount: parseFloat(amount),
                category: 'PAYMENT',
                date: new Date()
            }
        });

        res.json({ success: true });
    } catch (err) {
        console.error('[Loans] manual-payment error:', err);
        res.status(500).json({ error: 'Erro ao registrar pagamento' });
    }
});

// POST /api/loans/:loanId/settle-all — Quitação total (admin)
loansRouter.post('/:loanId/settle-all', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { loanId } = req.params;

        const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            include: { customer: true, installments: true }
        });
        if (!loan) { res.status(404).json({ error: 'Contrato não encontrado' }); return; }

        const pendingInstallments = loan.installments.filter(
            i => i.status === 'OPEN' || i.status === 'LATE' || i.status === 'AWAITING_CONFIRMATION'
        );

        if (pendingInstallments.length === 0 && Number(loan.remainingAmount) <= 0) {
            res.status(400).json({ error: 'Contrato já está quitado' });
            return;
        }

        // Confirmação no servidor (a tela pede digitar QUITAR); evita quitação por chamada acidental.
        if (String(req.body?.confirm || '').trim().toUpperCase() !== 'QUITAR') {
            res.status(400).json({ error: 'Confirmação obrigatória: envie confirm="QUITAR"', code: 'CONFIRM_REQUIRED' });
            return;
        }

        const now = new Date();
        const totalPaid = pendingInstallments.length > 0
            ? pendingInstallments.reduce((sum, i) => sum + i.amount, 0)
            : Number(loan.remainingAmount);

        // Tudo numa transação; o update condicional do contrato barra o segundo clique/pedido simultâneo.
        const settled = await prisma.$transaction(async (tx) => {
            const claim = await tx.loan.updateMany({
                where: { id: loanId, status: loan.status, remainingAmount: loan.remainingAmount },
                data: { remainingAmount: 0, lastPaymentDate: now, status: 'COMPLETED', daysOverdue: 0 }
            });
            if (claim.count !== 1) return false;
            await tx.installment.updateMany({
                where: { id: { in: pendingInstallments.map(i => i.id) } },
                data: { status: 'PAID', paidAt: now }
            });
            await tx.loanRequest.update({ where: { id: loan.requestId }, data: { status: 'COMPLETED' } });
            await tx.transaction.create({
                data: {
                    type: 'IN',
                    description: `Quitação total — ${loan.customer?.name || String(loanId).substring(0, 8)} (${pendingInstallments.length} recorrências)`,
                    amount: totalPaid,
                    category: 'PAYMENT',
                    date: now
                }
            });
            await tx.auditLog.create({
                data: {
                    userId: req.user!.id, userName: req.user!.name, action: 'LOAN_SETTLE_ALL', entity: 'LOAN', entityId: loanId, ipAddress: req.ip,
                    details: JSON.stringify({ before: { status: loan.status, remainingAmount: loan.remainingAmount }, installmentsSettled: pendingInstallments.map(i => i.id), totalPaid })
                }
            });
            return true;
        });
        if (!settled) { res.status(409).json({ error: 'O contrato mudou ou já foi quitado. Atualize a tela.' }); return; }

        // Notificar cliente via WhatsApp
        if (loan.customer?.id) {
            // Respeita preferências/pausa na hora do envio; falha não bloqueia a quitação.
            await sendClientWhatsApp(loan.customer.id, 'SETTLED',
                `✅ *Contrato Quitado!*\n\nOlá ${loan.customer.name.split(' ')[0]}, seu contrato foi totalmente quitado.\n\nObrigado por confiar na Tubarão Empréstimos! 🦈`
            ).catch(() => {});
        }

        res.json({ success: true, installmentsSettled: pendingInstallments.length, totalPaid });
    } catch (err) {
        console.error('[Loans] settle-all error:', err);
        res.status(500).json({ error: 'Erro ao quitar contrato' });
    }
});

// GET /api/loans — Empréstimos do cliente ou todos (admin)
loansRouter.get('/', async (req: Request, res: Response) => {
    try {
        let loans;
        if (req.user!.role === 'ADMIN') {
            loans = await prisma.loan.findMany({
                include: { customer: true, installments: true, loanRequest: { select: { profileType: true, monthlyRate: true, contractMonths: true } } },
                orderBy: { createdAt: 'desc' }
            });
        } else {
            // Busca customer do user
            const customer = await prisma.customer.findFirst({
                where: { userId: req.user!.id }
            });
            if (!customer) { res.json([]); return; }

            loans = await prisma.loan.findMany({
                where: { customerId: customer.id },
                include: {
                    customer: true,
                    installments: true,
                    loanRequest: { select: { profileType: true, monthlyRate: true, contractMonths: true } }
                },
                orderBy: { createdAt: 'desc' }
            });
        }
        res.json(await withInstallmentTotalsList(loans));
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar empréstimos' });
    }
});

// PUT /api/loans/:loanId/installments/:installmentId/proof — Upload comprovante
// Só admin: marca a parcela como PAGA sem conferência. Cliente envia comprovante por /payment-receipts (fica PENDING).
loansRouter.put('/:loanId/installments/:installmentId/proof', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { proofUrl } = req.body;
        const installment = await prisma.installment.update({
            where: { id: req.params.installmentId as string },
            data: {
                proofUrl,
                status: 'PAID',
                paidAt: new Date()
            }
        });

        // Atualiza remaining_amount do loan
        const loan = await prisma.loan.findUnique({
            where: { id: req.params.loanId as string },
            include: { loanRequest: { select: { profileType: true } } }
        } as any);
        if (loan) {
            const profileType = (loan as any).loanRequest?.profileType || '';
            const isInterestOnly = ['CLT', 'GARANTIA', 'GARANTIA_VEICULO'].includes(profileType);
            const newRemaining = isInterestOnly ? loan.remainingAmount : loan.remainingAmount - installment.amount;

            // Rolagem (CLT/Garantia): marca o registro pago como pagamento de juros (não amortiza)
            if (isInterestOnly) {
                await prisma.installment.update({
                    where: { id: installment.id },
                    data: { isInterestPayment: true }
                });
            }

            await prisma.loan.update({
                where: { id: loan.id },
                data: {
                    remainingAmount: Math.max(0, newRemaining),
                    status: newRemaining <= 0 ? 'PAID' : loan.status
                }
            });

            // Cria transação
            await prisma.transaction.create({
                data: {
                    type: 'IN',
                    description: `Pagamento da recorrência - ${loan.id.substring(0, 8)}`,
                    amount: installment.amount,
                    category: 'PAYMENT',
                    date: new Date()
                }
            });

            // Notifica admins via WhatsApp sobre pagamento recebido
            if (loan.customerId) {
                const customer = await prisma.customer.findUnique({ where: { id: loan.customerId } });
                if (customer) {
                    const admins = await prisma.user.findMany({ where: { role: 'ADMIN' } });
                    for (const admin of admins) {
                        if (admin.phone) {
                            await sendWhatsAppMessage(admin.phone,
                                `💰 *Pagamento Recebido!*\n\nCliente: ${customer.name}\nValor: R$ ${installment.amount.toFixed(2)}\nParcela: ${installment.id.substring(0, 8)}\n\nVerifique e confirme no painel admin.`
                            );
                        }
                    }
                }
            }

            // ====== GATILHO DE LIBERAÇÃO DE COMISSÃO (40/30/30) ======
            try {
                // Verificar se este loan veio de uma indicação de parceiro
                const loanRequest = await prisma.loanRequest.findUnique({
                    where: { id: loan.requestId }
                });

                if (loanRequest?.isPartnerReferral && loanRequest?.partnerId) {
                    // Buscar comissão pendente para este contrato
                    const commission = await prisma.partnerCommission.findFirst({
                        where: {
                            contractId: loan.id,
                            status: { in: ['PENDING', 'PARTIAL'] }
                        }
                    });

                    if (commission) {
                        // Contar parcelas pagas do empréstimo (apenas amortizadoras).
                        // Pagamentos de juros de rolagem (CLT/GARANTIA) NÃO disparam a
                        // liberação 40/30/30 — só amortizadoras (req. 3.6 / task 3.8).
                        const paidInstallments = await prisma.installment.count({
                            where: {
                                loanId: loan.id,
                                status: 'PAID',
                                isInterestPayment: false
                            }
                        });

                        const totalComm = commission.totalCommission;
                        let updateData: any = {};

                        if (paidInstallments === 1 && commission.installmentsReleased < 1) {
                            // 1ª parcela paga: libera 40%
                            const release = totalComm * 0.40;
                            updateData = {
                                installmentsReleased: 1,
                                releasedPercent: 40,
                                commissionAmount: release,
                                release1Amount: release,
                                release1At: new Date(),
                                status: 'PARTIAL'
                            };
                            console.log(`[Loans] Partner commission: Released 40% (R$ ${release.toFixed(2)}) for partner ${loanRequest.partnerId}`);
                        } else if (paidInstallments === 2 && commission.installmentsReleased < 2) {
                            // 2ª parcela paga: libera +30% (total 70%)
                            const release = totalComm * 0.30;
                            updateData = {
                                installmentsReleased: 2,
                                releasedPercent: 70,
                                commissionAmount: (commission.release1Amount || 0) + release,
                                release2Amount: release,
                                release2At: new Date(),
                                status: 'PARTIAL'
                            };
                            console.log(`[Loans] Partner commission: Released +30% (R$ ${release.toFixed(2)}) for partner ${loanRequest.partnerId}`);
                        } else if (paidInstallments >= 3 && commission.installmentsReleased < 3) {
                            // 3ª parcela paga: libera +30% (total 100%)
                            const release = totalComm * 0.30;
                            updateData = {
                                installmentsReleased: 3,
                                releasedPercent: 100,
                                commissionAmount: totalComm,
                                release3Amount: release,
                                release3At: new Date(),
                                status: 'PAID',
                                paidAt: new Date()
                            };
                            console.log(`[Loans] Partner commission: Released final 30% (R$ ${release.toFixed(2)}) - FULLY PAID for partner ${loanRequest.partnerId}`);
                        }

                        if (Object.keys(updateData).length > 0) {
                            await prisma.partnerCommission.update({
                                where: { id: commission.id },
                                data: updateData
                            });

                            // Atualizar partnerScore (total liberado)
                            const totalReleased = await prisma.partnerCommission.aggregate({
                                where: {
                                    partnerId: loanRequest.partnerId,
                                    status: { in: ['PARTIAL', 'PAID'] }
                                },
                                _sum: { commissionAmount: true }
                            });

                            await prisma.user.update({
                                where: { id: loanRequest.partnerId },
                                data: { partnerScore: totalReleased._sum.commissionAmount || 0 }
                            });
                        }
                    }
                }
            } catch (commErr) {
                console.error('[Loans] Commission release error:', commErr);
            }
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao registrar pagamento' });
    }
});

// GET /api/loans/pre-approval — Pré-aprovação do cliente
loansRouter.get('/pre-approval', async (req: Request, res: Response) => {
    try {
        const customer = await prisma.customer.findFirst({
            where: { userId: req.user!.id },
            select: { preApprovedAmount: true }
        });
        res.json({ amount: customer?.preApprovedAmount || null });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// GET /api/loans/installment-offer — Oferta de parcelamento do cliente
loansRouter.get('/installment-offer', async (req: Request, res: Response) => {
    try {
        const customer = await prisma.customer.findFirst({
            where: { userId: req.user!.id },
            select: { installmentOffer: true }
        });
        res.json({ offer: customer?.installmentOffer || null });
    } catch (error) {
        res.status(500).json({ error: 'Erro' });
    }
});

// POST /api/loans/:loanId/generate-payment — Gerar cobrança (só juros ou quitação total)
loansRouter.post('/:loanId/generate-payment', authenticate, async (req: Request, res: Response) => {
    try {
        const { loanId } = req.params;
        const { type } = req.body; // 'interest_only' | 'full'

        if (!type || !['interest_only', 'full'].includes(type)) {
            res.status(400).json({ error: 'Tipo inválido. Use: interest_only ou full' });
            return;
        }

        // 1. Buscar o empréstimo (inclui profileType para o engine de juros)
        const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            include: {
                installments: true,
                loanRequest: { select: { profileType: true } }
            }
        });

        if (!loan) {
            res.status(404).json({ error: 'Empréstimo não encontrado' });
            return;
        }

        // Verificar se pertence ao usuário
        const customer = await prisma.customer.findFirst({
            where: { userId: req.user!.id }
        });
        if (!customer || customer.id !== loan.customerId) {
            res.status(403).json({ error: 'Sem permissão' });
            return;
        }

        // 2-3. Valor via computeLoanPaymentQuote (mesmo cálculo de sempre,
        //      agora compartilhado com a cobrança online da InfinitePay).
        const {
            profileType, targetInstallment, principal, loanAmount, daysOverdue, monthlyRate,
            originalAmount, remainingAmount, interestAmount, lateFeeAmount, baseChargeAmount,
            paymentAmount, paymentDescription,
        } = await computeLoanPaymentQuote(loan, customer, type);

        // 4. Buscar PIX da empresa
        const pixKeySetting = await prisma.systemSettings.findFirst({ where: { key: 'pixKey' } });
        const pixKeyTypeSetting = await prisma.systemSettings.findFirst({ where: { key: 'pixKeyType' } });
        const pixReceiverSetting = await prisma.systemSettings.findFirst({ where: { key: 'pixReceiverName' } });

        const pixKey = pixKeySetting?.value || '61.086.937/0001-16';
        const pixKeyType = pixKeyTypeSetting?.value || 'CNPJ';
        const pixReceiver = pixReceiverSetting?.value || 'TUBARÃO EMPRÉSTIMOS LTDA';

        // 5. Criar notificação para admin
        await prisma.notification.create({
            data: {
                title: type === 'interest_only'
                    ? `💰 Pagamento de Juros — ${customer.name}`
                    : `✅ Quitação Total — ${customer.name}`,
                message: `${customer.name} (${customer.cpf}) solicitou ${type === 'interest_only' ? 'pagamento de juros' : 'quitação total'} do contrato #${loanId.slice(-6)}.
Valor: R$ ${paymentAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
Empréstimo original: R$ ${originalAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
Saldo devedor: R$ ${remainingAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
                type: 'ALERT',
                customerId: customer.id,
                customerEmail: customer.email
            }
        });

        // 6. Enviar email para o cliente
        try {
            const { emailService } = require('../services/email');
            const emailHtml = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #000; color: #fff; padding: 30px; border-radius: 12px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #D4AF37; font-size: 24px;">🦈 Tubarão Empréstimos</h1>
                </div>
                <h2 style="color: #D4AF37; margin-bottom: 15px;">${type === 'interest_only' ? '💰 Pagamento de Juros' : '✅ Quitação Total'}</h2>
                <div style="background: #111; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
                    <p style="color: #aaa; margin: 5px 0;">Contrato: <strong style="color: #fff;">#${loanId.slice(-6)}</strong></p>
                    <p style="color: #aaa; margin: 5px 0;">Valor Original: <strong style="color: #fff;">R$ ${originalAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong></p>
                    <p style="color: #aaa; margin: 5px 0;">Saldo Devedor: <strong style="color: #fff;">R$ ${remainingAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong></p>
                    <p style="color: #aaa; margin: 5px 0;">Juros (${(monthlyRate * 100).toFixed(0)}% a.m.): <strong style="color: #D4AF37;">R$ ${interestAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</strong></p>
                    <hr style="border-color: #333; margin: 15px 0;" />
                    <p style="color: #D4AF37; font-size: 22px; font-weight: bold; margin: 10px 0; text-align: center;">
                        VALOR A PAGAR: R$ ${paymentAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </p>
                </div>
                <div style="background: #1a1a00; border: 1px solid #D4AF37; border-radius: 8px; padding: 15px; text-align: center;">
                    <p style="color: #D4AF37; font-weight: bold; margin-bottom: 10px;">🔑 Chave PIX para Pagamento</p>
                    <p style="color: #fff; font-size: 18px; font-weight: bold;">${pixKey}</p>
                    <p style="color: #aaa; font-size: 12px;">${pixKeyType} — ${pixReceiver}</p>
                </div>
                <p style="color: #666; font-size: 11px; text-align: center; margin-top: 20px;">
                    Após o pagamento, envie o comprovante pelo app para confirmação.<br/>
                    Tubarão Empréstimos — Plataforma de Crédito Premium
                </p>
            </div>`;
            await emailService.send(customer.email,
                type === 'interest_only' ? '💰 Pagamento de Juros — Tubarão Empréstimos' : '✅ Quitação Total — Tubarão Empréstimos',
                emailHtml
            );
        } catch (emailErr) {
            console.error('[Loans] Email error:', emailErr);
        }

        // 7. Notificar admins via Push
        try {
            const { sendPushToRole } = require('./push');
            sendPushToRole('ADMIN',
                type === 'interest_only' ? '💰 Pagamento de Juros' : '✅ Quitação Total',
                `${customer.name}: R$ ${paymentAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
            ).catch(() => { });
        } catch { }

        // 8. Retornar dados para o frontend
        res.json({
            success: true,
            payment: {
                type,
                amount: paymentAmount,
                description: paymentDescription,
                originalAmount,
                remainingAmount,
                interestAmount,
                lateFeeAmount,
                baseChargeAmount,
                daysOverdue,
                interestRate: monthlyRate * 100,
                pixKey,
                pixKeyType,
                pixReceiver,
                contractId: loanId.slice(-6),
            }
        });

    } catch (error: any) {
        console.error('[Loans] Generate payment error:', error);
        res.status(500).json({ error: 'Erro ao gerar cobrança' });
    }
});

// POST /api/loans/:loanId/nivel-ouro — Ativar Nível Ouro Tubarão
loansRouter.post('/:loanId/nivel-ouro', authenticate, async (req: Request, res: Response) => {
    try {
        const { loanId } = req.params;

        // 1. Buscar o empréstimo
        const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            include: {
                installments: {
                    orderBy: { dueDate: 'asc' }
                },
                customer: true
            }
        });

        if (!loan) {
            res.status(404).json({ error: 'Empréstimo não encontrado' });
            return;
        }

        // Verificar se pertence ao usuário
        const customer = await prisma.customer.findFirst({
            where: { userId: req.user!.id }
        });
        if (!customer || customer.id !== loan.customerId) {
            res.status(403).json({ error: 'Sem permissão' });
            return;
        }

        // 2. VALIDAÇÕES DE ELEGIBILIDADE

        // 2.1. Verificar se já foi utilizado
        if (loan.nivelOuroUtilizado) {
            res.status(400).json({
                error: 'Nível Ouro já utilizado',
                message: 'Você já utilizou o Nível Ouro Tubarão neste contrato.'
            });
            return;
        }

        // 2.2. Verificar se contrato está ativo
        if (loan.status !== 'APPROVED') {
            res.status(400).json({
                error: 'Contrato inativo',
                message: 'O contrato precisa estar ativo para usar o Nível Ouro Tubarão.'
            });
            return;
        }

        // 2.3. Verificar se tem parcelas em atraso
        const overdueInstallments = loan.installments.filter(i =>
            i.status === 'LATE' || i.status === 'OVERDUE'
        );
        if (overdueInstallments.length > 0) {
            res.status(400).json({
                error: 'Recorrências em atraso',
                message: 'Você possui recorrências em atraso. Regularize sua situação para acessar o Nível Ouro Tubarão.'
            });
            return;
        }

        // 2.4. Verificar 12 pagamentos consecutivos em dia
        const paidInstallments = loan.installments.filter(i => i.status === 'PAID');
        if (paidInstallments.length < 12) {
            res.status(400).json({
                error: 'Pagamentos insuficientes',
                message: `Você precisa de 12 pagamentos consecutivos em dia. Você tem ${paidInstallments.length} pagamentos confirmados.`
            });
            return;
        }

        // 2.5. Verificar se os 12 pagamentos foram em dia (sem atrasos)
        const first12Paid = paidInstallments.slice(0, 12);
        const hasDelays = first12Paid.some(inst => {
            if (!inst.paidAt) return true;
            const dueDate = new Date(inst.dueDate);
            const paidDate = new Date(inst.paidAt);
            return paidDate > dueDate; // Pagou após vencimento
        });

        if (hasDelays) {
            res.status(400).json({
                error: 'Pagamentos com atraso',
                message: 'Os 12 pagamentos precisam ter sido feitos em dia, sem atrasos.'
            });
            return;
        }

        // 3. CALCULAR NOVO PLANO (5 PARCELAS)

        // Buscar taxa de juros mensal do sistema
        const interestSetting = await prisma.systemSettings.findFirst({
            where: { key: 'monthlyInterestRate' }
        });
        const monthlyInterestAmount = parseFloat(interestSetting?.value || '300'); // R$ 300 padrão

        // Valor do empréstimo original
        const loanAmount = loan.amount;

        // Nova parcela = Juros mensal (R$ 300) + (Valor empréstimo ÷ 5)
        const principalPerInstallment = loanAmount / 5;
        const newInstallmentValue = monthlyInterestAmount + principalPerInstallment;
        const totalAmount = newInstallmentValue * 5;

        // 4. CRIAR AS 5 NOVAS PARCELAS

        // Cancelar parcelas abertas antigas
        await prisma.installment.updateMany({
            where: {
                loanId: loan.id,
                status: { in: ['OPEN', 'PENDING'] }
            },
            data: {
                status: 'CANCELLED'
            }
        });

        // Criar 5 novas parcelas
        const today = new Date();
        const newInstallments = [];

        for (let i = 1; i <= 5; i++) {
            const dueDate = new Date(today);
            dueDate.setMonth(dueDate.getMonth() + i);

            const installment = await prisma.installment.create({
                data: {
                    loanId: loan.id,
                    amount: parseFloat(newInstallmentValue.toFixed(2)),
                    dueDate: dueDate,
                    status: 'OPEN'
                }
            });
            newInstallments.push(installment);
        }

        // 5. ATUALIZAR O EMPRÉSTIMO
        await prisma.loan.update({
            where: { id: loan.id },
            data: {
                nivelOuroUtilizado: true,
                dataAtivacaoNivelOuro: new Date(),
                installmentsCount: 5,
                remainingAmount: totalAmount
            }
        });

        // 6. CRIAR NOTIFICAÇÃO PARA ADMIN
        await prisma.notification.create({
            data: {
                title: `🟢 Nível Ouro Ativado — ${customer.name}`,
                message: `${customer.name} (${customer.cpf}) ativou o Nível Ouro Tubarão!
Contrato: #${loanId.slice(-6)}
Novo plano: 5x de R$ ${newInstallmentValue.toFixed(2)}
Total: R$ ${totalAmount.toFixed(2)}`,
                type: 'SUCCESS',
                customerId: customer.id,
                customerEmail: customer.email
            }
        });

        // 7. ENVIAR EMAIL PARA O CLIENTE
        try {
            const { emailService } = require('../services/email');
            const emailHtml = `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #000; color: #fff; padding: 30px; border-radius: 12px;">
                <div style="text-align: center; margin-bottom: 20px;">
                    <h1 style="color: #D4AF37; font-size: 24px;">🦈 Tubarão Empréstimos</h1>
                </div>
                <div style="background: linear-gradient(135deg, #D4AF37 0%, #FFD700 100%); padding: 20px; border-radius: 12px; text-align: center; margin-bottom: 20px;">
                    <h2 style="color: #000; margin: 0; font-size: 28px;">🟢 NÍVEL OURO ATIVADO!</h2>
                    <p style="color: #000; margin: 10px 0 0 0; font-size: 14px;">Parabéns pela disciplina!</p>
                </div>
                <div style="background: #111; padding: 20px; border-radius: 8px; margin-bottom: 20px;">
                    <p style="color: #D4AF37; font-weight: bold; margin-bottom: 15px;">Seu Novo Plano:</p>
                    <p style="color: #aaa; margin: 5px 0;">Recorrências: <strong style="color: #fff;">5x de R$ ${newInstallmentValue.toFixed(2)}</strong></p>
                    <p style="color: #aaa; margin: 5px 0;">Total: <strong style="color: #fff;">R$ ${totalAmount.toFixed(2)}</strong></p>
                    <p style="color: #aaa; margin: 5px 0;">Primeira recorrência: <strong style="color: #fff;">${newInstallments[0].dueDate.toLocaleDateString('pt-BR')}</strong></p>
                </div>
                <div style="background: #1a1a00; border: 1px solid #D4AF37; border-radius: 8px; padding: 15px;">
                    <p style="color: #D4AF37; font-weight: bold; margin-bottom: 10px;">✨ Benefícios do Nível Ouro:</p>
                    <ul style="color: #fff; margin: 0; padding-left: 20px;">
                        <li>Apenas 5 recorrências para quitar</li>
                        <li>Condições especiais de pagamento</li>
                        <li>Reconhecimento pela sua disciplina</li>
                    </ul>
                </div>
                <p style="color: #666; font-size: 11px; text-align: center; margin-top: 20px;">
                    Continue pagando em dia para manter seus benefícios!<br/>
                    Tubarão Empréstimos — Plataforma de Crédito Premium
                </p>
            </div>`;
            await emailService.send(
                customer.email,
                '🟢 Nível Ouro Tubarão Ativado — Parabéns!',
                emailHtml
            );
        } catch (emailErr) {
            console.error('[Loans] Email error:', emailErr);
        }

        // 8. NOTIFICAR ADMINS VIA WHATSAPP
        try {
            const admins = await prisma.user.findMany({ where: { role: 'ADMIN' } });
            for (const admin of admins) {
                if (admin.phone) {
                    await sendWhatsAppMessage(admin.phone,
                        `🟢 *NÍVEL OURO ATIVADO!*\n\nCliente: ${customer.name}\nCPF: ${customer.cpf}\nContrato: #${loanId.slice(-6)}\n\nNovo plano: 5x de R$ ${newInstallmentValue.toFixed(2)}\nTotal: R$ ${totalAmount.toFixed(2)}\n\nCliente completou 12 pagamentos consecutivos em dia! 🎉`
                    );
                }
            }
        } catch (whatsappErr) {
            console.error('[Loans] WhatsApp error:', whatsappErr);
        }

        // 9. RETORNAR SUCESSO
        res.json({
            success: true,
            message: 'Nível Ouro Tubarão ativado com sucesso!',
            plan: {
                installments: 5,
                installmentValue: parseFloat(newInstallmentValue.toFixed(2)),
                totalAmount: parseFloat(totalAmount.toFixed(2)),
                firstDueDate: newInstallments[0].dueDate,
                newInstallments: newInstallments.map(i => ({
                    id: i.id,
                    amount: i.amount,
                    dueDate: i.dueDate,
                    status: i.status
                }))
            }
        });

    } catch (error: any) {
        console.error('[Loans] Nivel Ouro error:', error);
        res.status(500).json({ error: 'Erro ao ativar Nível Ouro Tubarão' });
    }
});

// GET /api/loans/:loanId/nivel-ouro/eligibility — Verificar elegibilidade para Nível Ouro
loansRouter.get('/:loanId/nivel-ouro/eligibility', authenticate, async (req: Request, res: Response) => {
    try {
        const { loanId } = req.params;

        const loan = await prisma.loan.findUnique({
            where: { id: loanId },
            include: {
                installments: {
                    orderBy: { dueDate: 'asc' }
                }
            }
        });

        if (!loan) {
            res.status(404).json({ error: 'Empréstimo não encontrado' });
            return;
        }

        // Verificar se pertence ao usuário
        const customer = await prisma.customer.findFirst({
            where: { userId: req.user!.id }
        });
        if (!customer || customer.id !== loan.customerId) {
            res.status(403).json({ error: 'Sem permissão' });
            return;
        }

        // Verificar elegibilidade
        const alreadyUsed = loan.nivelOuroUtilizado;
        const isActive = loan.status === 'APPROVED';
        const overdueInstallments = loan.installments.filter(i =>
            i.status === 'LATE' || i.status === 'OVERDUE'
        );
        const hasOverdue = overdueInstallments.length > 0;
        const paidInstallments = loan.installments.filter(i => i.status === 'PAID');
        const paidCount = paidInstallments.length;
        const has12Payments = paidCount >= 12;

        // Verificar se os pagamentos foram em dia
        let allOnTime = true;
        if (has12Payments) {
            const first12Paid = paidInstallments.slice(0, 12);
            allOnTime = !first12Paid.some(inst => {
                if (!inst.paidAt) return true;
                const dueDate = new Date(inst.dueDate);
                const paidDate = new Date(inst.paidAt);
                return paidDate > dueDate;
            });
        }

        const isEligible = !alreadyUsed && isActive && !hasOverdue && has12Payments && allOnTime;

        let reason = '';
        if (alreadyUsed) reason = 'Nível Ouro já foi utilizado neste contrato';
        else if (!isActive) reason = 'Contrato não está ativo';
        else if (hasOverdue) reason = 'Existem recorrências em atraso';
        else if (!has12Payments) reason = `Você tem ${paidCount} pagamentos. Precisa de 12 pagamentos consecutivos`;
        else if (!allOnTime) reason = 'Os 12 pagamentos precisam ter sido feitos em dia';

        res.json({
            eligible: isEligible,
            reason: isEligible ? 'Você está elegível para o Nível Ouro Tubarão!' : reason,
            details: {
                alreadyUsed,
                isActive,
                hasOverdue,
                paidCount,
                has12Payments,
                allOnTime
            }
        });

    } catch (error: any) {
        console.error('[Loans] Eligibility check error:', error);
        res.status(500).json({ error: 'Erro ao verificar elegibilidade' });
    }
});
