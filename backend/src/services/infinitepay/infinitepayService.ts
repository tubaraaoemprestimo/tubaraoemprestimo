import { cadastroDaConta } from '../vinculo';
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
    createInfinitePayClient,
    getInfinitePayConfig,
    InfinitePayClient,
    InfinitePayError,
    isInfinitePayConfigured,
} from './infinitepayClient';
import { BaixaRecusada, centavosValidos, conferirValor, emReais, reaisParaCentavos, recusarPedido, SEM_PROVA } from '../valorExato';

/**
 * Cobrança online via InfinitePay (Checkout Integrado).
 *
 * Fluxo: o cliente pede para pagar (só juros ou quitação) → o valor vem de
 * computeLoanPaymentQuote, a mesma fonte de verdade do botão "Gerar cobrança"
 * existente → cria PaymentCharge (id = order_nsu) → InfinitePay devolve a URL
 * do checkout (Pix/cartão) → webhook avisa → confirmamos com payment_check →
 * a baixa passa por applyApprovedPayment, exatamente como uma aprovação manual
 * de comprovante pelo admin.
 *
 * Regras de segurança:
 *  - Nada é marcado como pago por chamada do frontend nem pelo redirect.
 *    O webhook não tem assinatura, então TODA confirmação passa por
 *    payment_check na API oficial antes de dar baixa.
 *  - Valor exato: devido na cotação = cobrado = amount = paid_amount, em
 *    centavos. Um centavo de diferença vai para conferência, sem baixa.
 *  - A cotação é a própria cobrança: valor, titular, contrato, recorrência,
 *    finalidade, momento (createdAt) e validade (expiresAt) não mudam depois.
 *  - Idempotência: contrato travado durante a baixa, "claim" condicionado ao
 *    status, transactionNsu UNIQUE e recibo com o mesmo id da cobrança.
 */

export const CHARGE_STATUS = {
    PENDING: 'PENDING',
    LINK_CREATED: 'PAYMENT_LINK_CREATED',
    CONFIRMING: 'CONFIRMING',
    PAID: 'PAID',
    FAILED: 'FAILED',
    CANCELLED: 'CANCELLED',
    EXPIRED: 'EXPIRED',
    // Dinheiro recebido mas a baixa automática não foi aplicada (parcela já
    // quitada por outro meio, erro ao aplicar). Exige ação do admin.
    NEEDS_REVIEW: 'NEEDS_REVIEW',
} as const;

// Um pagamento pode chegar mesmo para cobrança substituída/expirada (o cliente
// pagou um link antigo): o dinheiro entrou, então ele é registrado. A baixa só
// sai se o pagamento aconteceu enquanto a cotação valia.
const CLAIMABLE = [CHARGE_STATUS.PENDING, CHARGE_STATUS.LINK_CREATED, CHARGE_STATUS.CANCELLED, CHARGE_STATUS.EXPIRED];
const SETTLED = [CHARGE_STATUS.PAID, CHARGE_STATUS.NEEDS_REVIEW, CHARGE_STATUS.CONFIRMING];

// ponytail: link reaproveitado por 24h; se a InfinitePay expirar antes, trocar
// para a validade oficial do link.
const CHARGE_TTL_MS = 24 * 60 * 60 * 1000;
// Intervalo mínimo entre payment_check da mesma cobrança (tela de retorno).
const RECHECK_INTERVAL_MS = 20 * 1000;
// Nova consulta de avisos que ficaram sem confirmação: poucos por vez, por três dias.
const RECONFERIR = { janelaMs: 72 * 60 * 60 * 1000, porRodada: 20 };
// Link em criação: o segundo clique espera o primeiro em vez de pedir outro.
const CRIACAO = { esperaMs: 250, limiteMs: 20 * 1000, abandonoMs: 60 * 1000 };
const MAX_SINAIS = 20;
const TX = { timeout: 20000, maxWait: 10000 };
const FALHA_AO_APLICAR = 'erro ao aplicar a baixa automática';
// As colunas guardam UTC sem fuso; como texto, a comparação não depende do fuso da sessão.
const utc = (d: Date) => d.toISOString().slice(0, 23).replace('T', ' ');

export type ChargeType = 'interest_only' | 'full';

export class ChargeError extends Error {
    constructor(
        message: string,
        public readonly code:
            | 'NOT_CONFIGURED'
            | 'NOT_FOUND'
            | 'FORBIDDEN'
            | 'NOTHING_DUE'
            | 'IN_PROGRESS'
            | 'ALREADY_PAID'
            | 'PROVIDER_ERROR'
            | 'QUOTE_REVIEW'
            | 'PRICE_CHANGED'
            | 'FIELD_NOT_ALLOWED'
    ) {
        super(message);
        this.name = 'ChargeError';
    }
}

/** Reais (Float, 2 casas — padrão do sistema) → centavos inteiros. */
export function reaisToCents(value: number): number {
    if (!Number.isFinite(value)) throw new Error('Valor monetário inválido');
    // Os valores do sistema já chegam arredondados em 2 casas; Math.round
    // absorve o erro binário (ex.: 1.15 * 100 = 114.99999999999999).
    return Math.round(value * 100);
}

/** Telefone BR para o formato internacional; omite se não for um número válido. */
export function toInternationalPhone(phone?: string | null): string | undefined {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10 || digits.length === 11) return `+55${digits}`;
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) return `+${digits}`;
    return undefined;
}

export function buildRedirectUrl(baseRedirectUrl: string, chargeId: string): string {
    const sep = baseRedirectUrl.includes('?') ? '&' : '?';
    return `${baseRedirectUrl}${sep}charge=${encodeURIComponent(chargeId)}`;
}

export interface WebhookBody {
    invoice_slug?: string;
    amount?: number;
    paid_amount?: number;
    installments?: number;
    capture_method?: string;
    transaction_nsu?: string;
    order_nsu?: string;
    receipt_url?: string;
}

export interface InfinitePayDeps {
    prisma: any;
    client: InfinitePayClient;
    config: ReturnType<typeof getInfinitePayConfig>;
    computeQuote: (loan: any, customer: any, type: ChargeType, quando?: { referencia?: Date; db?: any }) => Promise<{ paymentAmount: number; paymentDescription: string; targetInstallment?: any; impedimento?: string | null }>;
    /** Baixa dentro da transação recebida. Sem recorrência, devolve null ou 'INSTALLMENT_NOT_FOUND'. */
    applyApprovedPayment: (receipt: any, opts: { isDischarge?: boolean; isInterestOnly?: boolean }, tx: any) => Promise<any>;
    /** Recibo ou declaração e avisos, depois do commit. Pode ser repetido sem duplicar. */
    entregarDocumentos?: (chargeId: string) => Promise<void>;
    notifyAdmins: (title: string, body: string) => Promise<void>;
    now: () => Date;
    checkoutSecret: string;
}

function defaultDeps(): InfinitePayDeps {
    // require tardio: evita carregar rotas/serviços pesados só por importar
    // este módulo (e permite testar com dependências falsas).
    const { prisma } = require('../prisma');
    const { computeLoanPaymentQuote } = require('../../routes/loans');
    const { applyPaymentInTransaction, entregarDocumentosDaCobranca } = require('../paymentConfirmationService');
    const { sendPushToRole } = require('../../routes/push');
    const config = getInfinitePayConfig();
    return {
        prisma,
        client: createInfinitePayClient(config),
        config,
        computeQuote: computeLoanPaymentQuote,
        applyApprovedPayment: (receipt, opts, tx) => applyPaymentInTransaction(tx, receipt, opts),
        entregarDocumentos: entregarDocumentosDaCobranca,
        notifyAdmins: (title, body) => sendPushToRole('ADMIN', title, body).catch(() => {}),
        now: () => new Date(),
        checkoutSecret: process.env.INFINITEPAY_LINK_SECRET || process.env.JWT_SECRET || '',
    };
}

export function createInfinitePayService(deps: InfinitePayDeps) {
    const { prisma, client, config } = deps;

    /** Trilha de auditoria. Nunca grava segredo nem dado pessoal. */
    const audit = (action: string, chargeId: string | null, details: Record<string, any> = {}) =>
        prisma.auditLog
            .create({
                data: {
                    userId: 'infinitepay',
                    userName: 'InfinitePay',
                    action,
                    entity: 'PaymentCharge',
                    entityId: chargeId,
                    details: JSON.stringify(details),
                },
            })
            .catch(() => {});

    // O link compartilhado nunca é o checkout permanente da adquirente. A assinatura
    // autoriza somente abrir a cobrança original, sem consultar outros dados do cliente.
    const signLink = (id: string) => createHmac('sha256', deps.checkoutSecret).update(`infinitepay:open:v1:${id}`).digest('base64url');
    const canIssue = () => isInfinitePayConfigured(config) && deps.checkoutSecret.length >= 32 && /^https:\/\//i.test(config.webhookUrl);
    const guardedUrl = (id: string) => new URL(`/api/payments/infinitepay/open/${encodeURIComponent(id)}/${signLink(id)}`, config.webhookUrl).href;
    const underReview = (loanId: string, installmentId: string, db: any = prisma) => db.paymentCharge.findFirst({
        where: { loanId, installmentId, status: { in: [CHARGE_STATUS.CONFIRMING, CHARGE_STATUS.NEEDS_REVIEW] } },
    });

    const travar = (tx: any, tabela: 'loans' | 'payment_charges', id: string) => tabela === 'loans'
        ? tx.$queryRaw`SELECT id FROM loans WHERE id = ${id} FOR UPDATE`
        : tx.$queryRaw`SELECT id FROM payment_charges WHERE id = ${id} FOR UPDATE`;

    /** Quanto a obrigação desta cobrança vale na data. null = contrato, titular, recorrência ou preço não corresponde mais. */
    async function devidoEm(charge: any, referencia: Date, db: any = prisma): Promise<number | null> {
        if (!charge.installmentId || !['FULL','INTEREST_ONLY'].includes(charge.chargeType)) return null;
        const loan = await db.loan.findUnique({
            where: { id: charge.loanId },
            include: { customer: true, installments: true, loanRequest: { select: { profileType: true } } },
        });
        if (!loan || loan.customerId !== charge.customerId || loan.customer?.id !== charge.customerId ||
            !['ACTIVE','APPROVED','DEFAULT','PAUSED'].includes(loan.status)) return null;
        const quote = await deps.computeQuote(loan, loan.customer, charge.chargeType === 'FULL' ? 'full' : 'interest_only', { referencia, db });
        if (quote.impedimento || quote.targetInstallment?.id !== charge.installmentId) return null;
        return reaisParaCentavos(quote.paymentAmount) || null;
    }

    const publicView = (charge: any) => ({
        id: charge.id,
        status: charge.status,
        chargeType: charge.chargeType,
        description: charge.description,
        amount: charge.amountCents / 100,
        checkoutUrl: charge.status === CHARGE_STATUS.LINK_CREATED && charge.checkoutUrl && canIssue() ? guardedUrl(charge.id) : null,
        paymentMethod: charge.paymentMethod,
        receiptUrl: charge.receiptUrl,
        paidAt: charge.paidAt,
        loanId: charge.loanId,
        installmentId: charge.installmentId,
        // Dinheiro confirmado em valor diferente do cobrado: a tela pede para não pagar de novo.
        divergent: charge.status === CHARGE_STATUS.NEEDS_REVIEW && charge.paidAmountCents != null && charge.paidAmountCents !== charge.amountCents,
    });

    type Pista = { transactionNsu?: string; slug?: string; receiptUrl?: string; captureMethod?: string; installments?: number };
    type Origem = 'webhook' | 'status' | 'nova_consulta' | 'painel';
    type Situacao = 'CONFIRMED' | 'DUPLICATE' | 'NEEDS_REVIEW' | 'SECOND_TRANSACTION' | 'CHECK_FAILED' | 'NOT_PAID' | 'INCOMPLETE' | 'AMOUNT_MISMATCH';

    /**
     * Guarda o aviso antes de qualquer resposta ao provedor. O conteúdo é só uma
     * pista: serve para consultar de novo e para saber desde quando se conhece a
     * transação. Repetição do mesmo aviso conta, não duplica.
     */
    async function registrarSinal(id: string, origem: 'webhook' | 'retorno', pista: Pista, corpo?: any) {
        await prisma.$transaction(async (tx: any) => {
            await travar(tx, 'payment_charges', id);
            const c = await tx.paymentCharge.findUnique({ where: { id } });
            const antes = c?.webhookPayload && typeof c.webhookPayload === 'object' && !Array.isArray(c.webhookPayload) ? c.webhookPayload : {};
            const eventos: any[] = Array.isArray(antes.eventos) ? [...antes.eventos] : [];
            const em = deps.now().toISOString(), nsu = pista.transactionNsu || null;
            const i = eventos.findIndex(e => e.origem === origem && e.nsu === nsu);
            if (i >= 0) eventos[i] = { ...eventos[i], vezes: (eventos[i].vezes || 1) + 1, ultimoEm: em };
            else if (eventos.length < MAX_SINAIS) eventos.push({ origem, nsu, slug: pista.slug || null, recibo: pista.receiptUrl || null, recebidoEm: em, vezes: 1 });
            await tx.paymentCharge.update({ where: { id }, data: { webhookPayload: { ...antes, ...(corpo || {}), eventos } } });
        }, TX);
    }

    /** Desde quando esta transação é conhecida aqui. O pagamento aconteceu até esse instante. */
    function conhecidaDesde(charge: any, nsu: string | undefined, agora: Date): Date {
        const datas = ((charge.webhookPayload as any)?.eventos || [])
            .filter((e: any) => nsu && e.nsu === nsu).map((e: any) => new Date(e.recebidoEm).getTime()).filter((t: number) => Number.isFinite(t));
        return new Date(Math.min(agora.getTime(), ...datas));
    }

    const avisarRevisao = async (charge: any, motivo: string, origem: Origem, extra: Record<string, any> = {}) => {
        await audit('payment_needs_review', charge.id, { reason: motivo, source: origem, finalidade: charge.chargeType, cotadoEm: charge.createdAt, ...extra });
        await deps.notifyAdmins(
            '⚠️ Pagamento online requer revisão',
            `Cobrança ${charge.id.slice(0, 8)} de ${emReais(charge.amountCents)} foi paga, mas não teve baixa automática: ${motivo}`
        );
    };

    const entregar = async (id: string) => {
        try { await deps.entregarDocumentos?.(id); } catch (err: any) {
            await audit('document_pending', id, { error: err?.message });
            console.error('[InfinitePay] Documento pendente, será refeito:', err?.message);
        }
    };

    /**
     * Baixa (ou conferência) de um pagamento que o provedor acabou de confirmar.
     * O contrato fica travado do começo ao fim: painel, aviso, retorno e nova
     * consulta entram um por vez e cada transação do provedor vale uma única vez.
     */
    async function aplicar(id: string, check: any, pista: Pista, origem: Origem): Promise<Situacao> {
        const agora = deps.now();
        const recebido = centavosValidos(check.paid_amount);
        const gravar = {
            invoiceSlug: pista.slug || undefined,
            receiptUrl: pista.receiptUrl || undefined,
            paymentMethod: check.capture_method || pista.captureMethod || undefined,
            installments: check.installments ?? pista.installments ?? undefined,
            paidAmountCents: recebido,
        };
        const transacao = async (tx: any): Promise<{ situacao: Situacao; depois: () => Promise<any> }> => {
            const lida = await tx.paymentCharge.findUnique({ where: { id } });
            await travar(tx, 'loans', lida.loanId);
            const charge = await tx.paymentCharge.findUnique({ where: { id } });
            const nsu = pista.transactionNsu || charge.transactionNsu || undefined;

            // Só volta da conferência o que já tinha entrado no valor certo (ex.: falha ao gravar a baixa).
            const retomar = (origem === 'painel' || origem === 'nova_consulta') && charge.status === CHARGE_STATUS.NEEDS_REVIEW && charge.paidAmountCents === charge.amountCents;
            const claimed = await tx.paymentCharge.updateMany({
                where: { id, status: { in: retomar ? [CHARGE_STATUS.NEEDS_REVIEW] : CLAIMABLE } },
                data: { status: CHARGE_STATUS.CONFIRMING, ...(nsu && { transactionNsu: nsu }), ...gravar, paidAt: charge.paidAt || agora },
            });
            if (!claimed || claimed.count !== 1) {
                // Outro aviso resolveu o pedido entre a consulta e a trava. Transação diferente é outro dinheiro, não repetição.
                if (outraTransacao(charge, pista)) return { situacao: 'SECOND_TRANSACTION', depois: () => registrarSegunda(charge, check, pista, origem) };
                if (nsu && !charge.transactionNsu && SETTLED.includes(charge.status)) await tx.paymentCharge.update({ where: { id }, data: { transactionNsu: nsu } });
                return { situacao: 'DUPLICATE', depois: () => audit('payment_duplicate', id, { transactionNsu: nsu, source: origem }) };
            }

            const paraConferencia = async (motivo: string, extra: Record<string, any> = {}) => {
                await tx.paymentCharge.update({ where: { id }, data: { status: CHARGE_STATUS.NEEDS_REVIEW, errorMessage: motivo } });
                return { situacao: 'NEEDS_REVIEW' as const, depois: async () => { if (!retomar) await avisarRevisao(charge, motivo, origem, extra); } };
            };

            const installment = charge.installmentId ? await tx.installment.findUnique({ where: { id: charge.installmentId } }) : null;
            if (!installment) return paraConferencia('recorrência da cobrança não encontrada', { recebido });
            // Ex.: a mesma recorrência já foi paga por outro link. Aplicar de novo duplicaria a baixa.
            if (['PAID', 'CANCELLED'].includes(installment.status)) return paraConferencia('recorrência já estava quitada (possível pagamento em duplicidade)', { esperado: 0, recebido });

            // O preço é o do momento da cotação. O relógio do aviso não recalcula juros nem multa.
            const cotadoEm = new Date(charge.createdAt), devido = await devidoEm(charge, cotadoEm, tx);
            const valor = conferirValor({ devido, cobrado: charge.amountCents, amount: centavosValidos(check.amount), paidAmount: recebido, confirmado: true });
            const conhecida = retomar ? new Date(charge.paidAt) : conhecidaDesde(charge, nsu, agora);
            // Cotação seguinte do mesmo tipo: a partir dela, esta deixou de valer.
            const seguinte = await tx.paymentCharge.findFirst({
                where: { loanId: charge.loanId, chargeType: charge.chargeType, checkoutUrl: { not: null }, createdAt: { gt: cotadoEm } }, orderBy: { createdAt: 'asc' },
            });
            const motivos = [
                valor.desfecho !== 'APLICAR' && valor.motivo,
                charge.expiresAt && conhecida.getTime() > new Date(charge.expiresAt).getTime() && 'pagamento identificado depois da validade da cotação',
                (seguinte ? new Date(seguinte.createdAt).getTime() <= conhecida.getTime() : charge.status === CHARGE_STATUS.CANCELLED) && 'cotação já substituída por outra',
            ].filter(Boolean);
            if (motivos.length) {
                const esperado = devido ?? charge.amountCents, diferenca = (recebido ?? 0) - esperado;
                return paraConferencia(`${motivos.join('; ')}. Diferença a conferir: ${emReais(diferenca)}. Não cobrar novamente antes de conciliar.`,
                    { esperado, cobrado: charge.amountCents, nominal: check.amount ?? null, recebido, diferenca, transactionNsu: nsu });
            }

            const receipt = await tx.paymentReceipt.create({
                data: {
                    id: charge.id, // um recibo por cobrança, garantido pela chave primária
                    installmentId: charge.installmentId,
                    customerId: charge.customerId,
                    receiptUrl: pista.receiptUrl || charge.checkoutUrl || 'infinitepay',
                    amount: charge.amountCents / 100,
                    status: 'APPROVED',
                    reviewedBy: 'INFINITEPAY',
                    reviewedAt: agora,
                    notes: `InfinitePay ${gravar.paymentMethod || ''} | order_nsu ${charge.id} | transaction_nsu ${nsu || '-'}`,
                },
            });
            const result = await deps.applyApprovedPayment(receipt, { isDischarge: charge.chargeType === 'FULL' }, tx);
            if (!result || result === 'INSTALLMENT_NOT_FOUND') throw new BaixaRecusada('recorrência não encontrada ao aplicar a baixa', 'OBRIGACAO_MUDOU');
            await tx.paymentCharge.update({ where: { id }, data: { status: CHARGE_STATUS.PAID, errorMessage: null } });
            return {
                situacao: 'CONFIRMED',
                depois: async () => {
                    await audit('payment_confirmed', id, { source: origem, method: gravar.paymentMethod, amountCents: charge.amountCents, paidAmountCents: recebido, transactionNsu: nsu, finalidade: charge.chargeType, cotadoEm: charge.createdAt });
                    await deps.notifyAdmins(
                        '💳 Pagamento online confirmado',
                        `${emReais(charge.amountCents)} via ${gravar.paymentMethod === 'pix' ? 'Pix' : gravar.paymentMethod === 'credit_card' ? 'cartão' : 'InfinitePay'}`
                    );
                    await entregar(id);
                },
            };
        };

        for (let tentativa = 1; ; tentativa++) {
            try {
                const r = await prisma.$transaction(transacao, TX);
                const fim = await r.depois();
                return r.situacao === 'SECOND_TRANSACTION' ? fim : r.situacao;
            } catch (err: any) {
                // P2002: esta transação do provedor já pertence a outra cobrança. Nada é movido de lá.
                if (err?.code === 'P2002') {
                    await audit('payment_duplicate_transaction', id, { transactionNsu: pista.transactionNsu, source: origem });
                    return 'DUPLICATE';
                }
                if (!(err instanceof BaixaRecusada) && tentativa < 3) { await new Promise(ok => setTimeout(ok, 50 * tentativa)); continue; }
                console.error('[InfinitePay] Erro ao aplicar baixa:', err?.message);
                // A transação desfez tudo. O dinheiro existe: fica registrado para conferência ou nova tentativa.
                const motivo = err instanceof BaixaRecusada ? err.message : FALHA_AO_APLICAR;
                const marcada = await prisma.paymentCharge.updateMany({
                    where: { id, status: { in: CLAIMABLE } },
                    data: { status: CHARGE_STATUS.NEEDS_REVIEW, errorMessage: motivo, ...(pista.transactionNsu && { transactionNsu: pista.transactionNsu }), ...gravar, paidAt: agora },
                });
                if (marcada.count === 1) await avisarRevisao(await prisma.paymentCharge.findUnique({ where: { id } }), motivo, origem, { recebido, ...(motivo === FALHA_AO_APLICAR && { erro: String(err?.message).slice(-200) }) });
                return 'NEEDS_REVIEW';
            }
        }
    }

    const outraTransacao = (charge: any, pista: Pista) => SETTLED.includes(charge.status) && !!charge.transactionNsu && !!pista.transactionNsu && charge.transactionNsu !== pista.transactionNsu;

    /** Segunda transação de verdade no mesmo pedido: dinheiro pendente, nunca uma nova baixa. */
    async function registrarSegunda(charge: any, check: any, pista: Pista, origem: Origem): Promise<Situacao> {
        const recebido = centavosValidos(check.paid_amount);
        if (!pista.transactionNsu || !recebido) return 'INCOMPLETE';
        try {
            await prisma.paymentCharge.create({
                data: {
                    provider: charge.provider, customerId: charge.customerId, loanId: charge.loanId, installmentId: charge.installmentId, chargeType: charge.chargeType,
                    description: `Segunda transação do pedido ${charge.id}`, amountCents: charge.amountCents, status: CHARGE_STATUS.NEEDS_REVIEW,
                    transactionNsu: pista.transactionNsu, invoiceSlug: pista.slug || null, receiptUrl: pista.receiptUrl || null, paymentMethod: check.capture_method || null,
                    paidAmountCents: recebido, paidAt: deps.now(), createdAt: deps.now(), errorMessage: 'segunda transação no mesmo pedido; dinheiro pendente de conciliação',
                },
            });
        } catch (err: any) {
            if (err?.code === 'P2002') return 'DUPLICATE';
            throw err;
        }
        await audit('webhook_second_transaction', charge.id, { transactionNsu: pista.transactionNsu, existing: charge.transactionNsu, recebido, source: origem });
        await deps.notifyAdmins('⚠️ Pagamento em duplicidade', `A cobrança ${charge.id.slice(0, 8)} recebeu uma segunda transação de ${emReais(recebido)}. Ela está pendente de conciliação.`);
        return 'SECOND_TRANSACTION';
    }

    /** Consulta o provedor e decide. Tudo que chega de fora (aviso, retorno, painel) passa por aqui. */
    async function verificar(charge: any, pista: Pista, origem: Origem, informado?: unknown): Promise<Situacao> {
        const nsu = pista.transactionNsu || charge.transactionNsu || undefined;
        let check;
        try {
            check = await client.paymentCheck({ orderNsu: charge.id, transactionNsu: nsu, slug: pista.slug || charge.invoiceSlug || undefined });
        } catch (err: any) {
            // Continua pendente: a tela de retorno e a nova consulta tentam de novo.
            await audit('payment_check_error', charge.id, { error: err?.message, source: origem });
            return 'CHECK_FAILED';
        }
        await audit('payment_check', charge.id, { paid: check.paid, amount: check.amount, paidAmount: check.paid_amount, source: origem });
        if (!check.paid || check.success === false) return 'NOT_PAID';
        if (centavosValidos(check.paid_amount) === null) {
            await audit('payment_check_incomplete', charge.id, { expected: charge.amountCents, nominal: check.amount, received: check.paid_amount, source: origem });
            return check.amount !== undefined && check.amount !== charge.amountCents ? 'AMOUNT_MISMATCH' : 'INCOMPLETE';
        }
        // Outra transação em pedido já resolvido.
        if (outraTransacao(charge, pista)) return registrarSegunda(charge, check, pista, origem);
        // O aviso contradiz o provedor, que confirma o valor certo: este aviso não vale como gatilho; a próxima consulta resolve.
        if (informado !== undefined && Number(informado) !== charge.amountCents && check.amount === charge.amountCents && check.paid_amount === charge.amountCents) {
            await audit('webhook_amount_mismatch', charge.id, { expected: charge.amountCents, received: informado });
            return 'AMOUNT_MISMATCH';
        }
        return aplicar(charge.id, check, pista, origem);
    }

    /** Espera o link que outro clique já está criando. */
    const criada = async (id: string) => {
        for (let t = 0; t < CRIACAO.limiteMs; t += CRIACAO.esperaMs) {
            const c = await prisma.paymentCharge.findUnique({ where: { id } });
            if (c?.status !== CHARGE_STATUS.PENDING) return c;
            await new Promise(ok => setTimeout(ok, CRIACAO.esperaMs));
        }
        return null;
    };

    const incluirContrato = { installments: true, loanRequest: { select: { profileType: true } } };

    /** Preço fechado da opção pedida, ou o motivo de não haver cobrança. */
    async function cotar(customer: any, loanId: string, type: ChargeType, now: Date) {
        const loan = await prisma.loan.findUnique({ where: { id: loanId }, include: incluirContrato });
        if (!loan) throw new ChargeError('Empréstimo não encontrado', 'NOT_FOUND');
        if (!customer || customer.id !== loan.customerId) throw new ChargeError('Sem permissão', 'FORBIDDEN');
        if (loan.status === 'APPROVED') throw new ChargeError('Este contrato ainda não foi liberado. Não há valor a pagar.', 'NOTHING_DUE');
        const quote = await deps.computeQuote(loan, customer, type, { referencia: now });
        const target = quote.targetInstallment;
        if (!target || !(quote.paymentAmount > 0)) throw new ChargeError('Não há valor em aberto para este contrato', 'NOTHING_DUE');
        const amountCents = reaisParaCentavos(quote.paymentAmount);
        if (quote.impedimento || amountCents === null) {
            throw Object.assign(new ChargeError('O valor desta cobrança precisa ser conferido pela equipe antes do pagamento. Fale com o atendimento.', 'QUOTE_REVIEW'), { impedimento: quote.impedimento || 'valor com fração de centavo' });
        }
        // Piso da InfinitePay: R$ 1,00. O valor não é elevado para caber.
        if (amountCents < 100) throw new ChargeError('Valor abaixo do mínimo para pagamento online (R$ 1,00). Fale com o atendimento.', 'NOTHING_DUE');
        return { quote, target, amountCents };
    }

    return {
        isEnabled: canIssue,

        async resolveCheckout(id: string, signature: string): Promise<string | null> {
            if (!canIssue() || !/^[A-Za-z0-9-]{1,80}$/.test(id) || !/^[\w-]{43}$/.test(signature) ||
                !timingSafeEqual(Buffer.from(signLink(id)), Buffer.from(signature))) return null;
            const charge = await prisma.paymentCharge.findUnique({ where: { id } });
            if (!charge || charge.provider !== 'INFINITEPAY' || charge.status !== CHARGE_STATUS.LINK_CREATED || !charge.checkoutUrl ||
                !(new Date(charge.expiresAt).getTime() > deps.now().getTime())) return null;
            const url = new URL(charge.checkoutUrl);
            if (url.origin !== 'https://checkout.infinitepay.io' || url.username || url.password) return null;
            if (await underReview(charge.loanId, charge.installmentId)) return null;
            return await devidoEm(charge, deps.now()) === charge.amountCents ? url.href : null;
        },

        /** Cria (ou reaproveita) a cobrança e devolve a URL do checkout. */
        async createCharge(userId: string, loanId: string, type: ChargeType, pedido: Record<string, unknown> = {}) {
            const contrato = await prisma.loan.findUnique({ where: { id: loanId }, select: { customerId: true } });
            const customer = contrato && await cadastroDaConta(userId, prisma, contrato.customerId);
            return this.createChargeForCustomer(customer, loanId, type, pedido);
        },

        /**
         * O que este contrato aceita pagar agora, com o preço fechado. A tela só
         * mostra; o valor é calculado de novo quando o link é pedido.
         */
        async getOptions(userId: string, isAdmin: boolean, loanId: string) {
            const now = deps.now();
            const base = await prisma.loan.findUnique({ where: { id: loanId }, include: { customer: true, ...incluirContrato } });
            const dono = isAdmin || !base ? base?.customer : await cadastroDaConta(userId, prisma, base.customerId);
            if (!base || !dono || dono.id !== base.customerId) throw new ChargeError('Empréstimo não encontrado', 'NOT_FOUND');
            const abertas = base.installments.filter((i: any) => ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'].includes(i.status)).map((i: any) => i.id);
            const revisao = await prisma.paymentCharge.findFirst({
                where: { loanId, installmentId: { in: abertas }, status: { in: [CHARGE_STATUS.CONFIRMING, CHARGE_STATUS.NEEDS_REVIEW] } }, orderBy: { createdAt: 'desc' },
            });
            const rolagem = ['CLT', 'GARANTIA', 'GARANTIA_VEICULO'].includes(base.loanRequest?.profileType || '');
            const options: any[] = [];
            for (const type of ['interest_only', 'full'] as const) {
                const kind = type === 'full' ? 'QUITACAO' : rolagem ? 'JUROS' : 'PARCELA';
                try {
                    const { target, amountCents } = await cotar(dono, loanId, type, now);
                    options.push({ type, kind, available: !revisao && canIssue(), amount: amountCents / 100, installmentId: target.id, dueDate: target.dueDate ?? null, reason: null });
                } catch (err: any) {
                    if (!(err instanceof ChargeError)) throw err;
                    options.push({ type, kind, available: false, amount: null, installmentId: null, dueDate: null, reason: err.code, ...(isAdmin && { detail: (err as any).impedimento || err.message }) });
                }
            }
            return { loanId, enabled: canIssue(), review: revisao ? { chargeId: revisao.id, divergent: publicView(revisao).divergent } : null, options };
        },

        /**
         * Mesmo que createCharge, mas para quem já tem o cliente em mãos — a
         * régua de cobrança (cron) usa isto para mandar o link de pagamento
         * real no WhatsApp/e-mail/push. As mesmas regras valem: valor
         * recalculado pelo servidor, link reaproveitado se nada mudou.
         */
        async createChargeForCustomer(customer: any, loanId: string, type: ChargeType, pedido: Record<string, unknown> = {}) {
            if (!canIssue()) {
                throw new ChargeError('Pagamento online indisponível no momento', 'NOT_CONFIGURED');
            }
            const now = deps.now();
            const { quote, target, amountCents } = await cotar(customer, loanId, type, now);
            const recusa = recusarPedido(pedido, amountCents, target.id);
            if (recusa) {
                await audit('price_override_refused', null, { loanId, type, codigo: recusa.codigo, campos: Object.keys(pedido).slice(0, 20), esperado: amountCents });
                throw new ChargeError(recusa.mensagem, recusa.codigo);
            }
            const chargeType = type === 'full' ? 'FULL' : 'INTEREST_ONLY';

            // Contrato travado só para decidir: cliques simultâneos caem no mesmo pedido. A chamada ao provedor fica fora.
            const decisao = await prisma.$transaction(async (tx: any) => {
                await travar(tx, 'loans', loanId);
                const inFlight = await tx.paymentCharge.findFirst({ where: { loanId, status: CHARGE_STATUS.CONFIRMING } });
                if (inFlight || await underReview(loanId, target.id, tx)) throw new ChargeError('Pagamento em conferência. Não pague novamente; fale com a equipe.', 'IN_PROGRESS');

                // Reaproveita o link se nada mudou (mesmo tipo, parcela e valor) e
                // ainda está no prazo — múltiplos cliques não geram vários links.
                const open = await tx.paymentCharge.findMany({
                    where: { loanId, chargeType, status: { in: [CHARGE_STATUS.LINK_CREATED, CHARGE_STATUS.PENDING] } },
                    orderBy: { createdAt: 'desc' },
                });
                const reusable = open.find(
                    (c: any) =>
                        c.amountCents === amountCents &&
                        c.installmentId === target.id &&
                        c.expiresAt && new Date(c.expiresAt).getTime() > now.getTime() &&
                        (c.status === CHARGE_STATUS.LINK_CREATED ? c.checkoutUrl : now.getTime() - new Date(c.createdAt).getTime() < CRIACAO.abandonoMs)
                );
                if (reusable) return { charge: reusable, nova: false };
                // Valor/parcela mudou (multa diária) ou expirou: os links antigos
                // saem de uso. Se o cliente ainda pagar um deles, o dinheiro é
                // registrado e vai para conferência.
                if (open.length > 0) {
                    await tx.paymentCharge.updateMany({
                        where: { id: { in: open.map((c: any) => c.id) }, status: { in: [CHARGE_STATUS.LINK_CREATED, CHARGE_STATUS.PENDING] } },
                        data: { status: CHARGE_STATUS.CANCELLED },
                    });
                }
                const charge = await tx.paymentCharge.create({
                    data: {
                        provider: 'INFINITEPAY',
                        customerId: customer.id,
                        loanId,
                        installmentId: target.id,
                        chargeType,
                        description: quote.paymentDescription,
                        amountCents,
                        status: CHARGE_STATUS.PENDING,
                        createdAt: now, // momento da cotação
                        expiresAt: new Date(now.getTime() + CHARGE_TTL_MS),
                    },
                });
                return { charge, nova: true };
            }, TX);

            const charge = decisao.charge;
            if (!decisao.nova) {
                const pronta = charge.status === CHARGE_STATUS.LINK_CREATED ? charge : await criada(charge.id);
                if (pronta?.status !== CHARGE_STATUS.LINK_CREATED) throw new ChargeError('O link ainda está sendo criado. Tente novamente em instantes.', 'PROVIDER_ERROR');
                await audit('checkout_reused', pronta.id, { amountCents });
                return publicView(pronta);
            }
            await audit('charge_created', charge.id, { loanId, chargeType, amountCents });

            try {
                const { url } = await client.createCheckoutLink({
                    orderNsu: charge.id,
                    amountCents,
                    description: `Tubarão Empréstimos - ${quote.paymentDescription}`,
                    redirectUrl: buildRedirectUrl(config.redirectUrl, charge.id),
                    customer: {
                        name: customer.name || undefined,
                        email: customer.email || undefined,
                        phone_number: toInternationalPhone(customer.phone),
                    },
                });

                const gravada = await prisma.paymentCharge.updateMany({
                    where: { id: charge.id, status: CHARGE_STATUS.PENDING },
                    data: { status: CHARGE_STATUS.LINK_CREATED, checkoutUrl: url },
                });
                if (gravada.count !== 1) {
                    // Outra cotação entrou no lugar enquanto o provedor respondia: guarda a referência, não entrega o link.
                    await prisma.paymentCharge.update({ where: { id: charge.id }, data: { checkoutUrl: url } });
                    throw new ChargeError('O valor desta cobrança acabou de mudar. Atualize e tente novamente.', 'PRICE_CHANGED');
                }
                await audit('checkout_created', charge.id, { amountCents, itens: [{ quantity: 1, price: amountCents }] });
                return publicView(await prisma.paymentCharge.findUnique({ where: { id: charge.id } }));
            } catch (err: any) {
                if (err instanceof ChargeError) throw err;
                const message = err instanceof InfinitePayError ? err.message : 'erro inesperado';
                await prisma.paymentCharge.update({
                    where: { id: charge.id },
                    data: { status: CHARGE_STATUS.FAILED, errorMessage: message },
                });
                await audit('checkout_error', charge.id, { error: message });
                console.error('[InfinitePay] Falha ao criar checkout:', message);
                let userMsg = 'Não foi possível gerar o pagamento agora. Tente novamente em instantes.';
                if (err instanceof InfinitePayError && err.status === 422) {
                    userMsg = `InfinitePay: ${err.message}`;
                }
                throw new ChargeError(userMsg, 'PROVIDER_ERROR');
            }
        },

        /**
         * Processa o webhook. Só dá baixa depois de confirmar na API oficial
         * (payment_check). Lança apenas se não conseguir guardar o aviso: aí o
         * chamador responde erro e o provedor manda de novo.
         */
        async processWebhook(body: WebhookBody): Promise<string> {
            const texto = (v: unknown) => (typeof v === 'string' && v && v.length <= 500 ? v : undefined);
            const orderNsu = texto(body?.order_nsu) || '', transactionNsu = texto(body?.transaction_nsu);
            const pista: Pista = { transactionNsu, slug: texto(body?.invoice_slug), receiptUrl: texto(body?.receipt_url), captureMethod: texto(body?.capture_method), installments: body?.installments };

            const charge = orderNsu ? await prisma.paymentCharge.findUnique({ where: { id: orderNsu } }) : null;
            await audit('webhook_received', charge ? charge.id : null, {
                orderNsu,
                transactionNsu,
                method: body?.capture_method,
                amount: body?.amount,
            });
            if (!charge) return 'UNKNOWN_ORDER';
            await registrarSinal(charge.id, 'webhook', pista, body);

            // Estorno já registrado: uma confirmação antiga não reaplica nada.
            if (charge.status === 'REFUNDED') { await audit('webhook_after_refund', charge.id, { transactionNsu }); return 'DUPLICATE'; }
            if (SETTLED.includes(charge.status) && (!charge.transactionNsu || !transactionNsu || charge.transactionNsu === transactionNsu)) {
                // Reenvio do mesmo pagamento (ou webhook atrasado de uma
                // cobrança já confirmada pelo payment_check): nada a baixar.
                if (!charge.transactionNsu && transactionNsu) {
                    await prisma.paymentCharge
                        .update({ where: { id: charge.id }, data: { transactionNsu } })
                        .catch(() => {});
                }
                await audit('webhook_duplicate', charge.id, { transactionNsu });
                if (charge.status === CHARGE_STATUS.PAID) await entregar(charge.id);
                return 'DUPLICATE';
            }
            return verificar(await prisma.paymentCharge.findUnique({ where: { id: charge.id } }), pista, 'webhook', body.amount);
        },

        /**
         * Pedido do painel (comprovante, "Quitar", "Baixa"). Procura o pagamento
         * na InfinitePay e aplica se for exato. Não recebe valor nem motivo:
         * sem confirmação do provedor, lança BaixaRecusada e nada muda.
         */
        async baixarPeloPainel(alvo: { loanId: string; installmentId?: string | null; quitacao: boolean }, ator: { id: string; name?: string | null }, contexto: Record<string, any> = {}) {
            const candidatas = isInfinitePayConfigured(config) ? await prisma.paymentCharge.findMany({
                where: {
                    loanId: alvo.loanId, provider: 'INFINITEPAY', chargeType: alvo.quitacao ? 'FULL' : 'INTEREST_ONLY',
                    ...(alvo.installmentId && !alvo.quitacao && { installmentId: alvo.installmentId }),
                    status: { in: [CHARGE_STATUS.LINK_CREATED, CHARGE_STATUS.CANCELLED, CHARGE_STATUS.EXPIRED, CHARGE_STATUS.NEEDS_REVIEW] },
                },
                orderBy: { createdAt: 'desc' }, take: 3,
            }) : [];
            for (const c of candidatas) {
                if (c.paidAmountCents != null && c.paidAmountCents !== c.amountCents) continue;
                if (await verificar(c, {}, 'painel') === 'CONFIRMED') {
                    await audit('panel_settled', c.id, { ator: ator.id, ...contexto });
                    return { chargeId: c.id as string, amount: c.amountCents / 100 };
                }
            }
            const pendente = await prisma.paymentCharge.findFirst({ where: { loanId: alvo.loanId, status: CHARGE_STATUS.NEEDS_REVIEW }, orderBy: { createdAt: 'desc' } });
            await prisma.auditLog.create({
                data: {
                    userId: ator.id, userName: ator.name || 'Painel', action: 'BAIXA_RECUSADA_SEM_PROVA', entity: 'LOAN', entityId: alvo.loanId,
                    details: JSON.stringify({ quitacao: alvo.quitacao, installmentId: alvo.installmentId || null, consultadas: candidatas.length, emConferencia: pendente?.id || null, ...contexto }),
                },
            });
            throw new BaixaRecusada(pendente ? 'Há um pagamento deste contrato em conferência (valor, prazo ou duplicidade). Ele não pode ser usado para dar baixa. Nada foi alterado.' : SEM_PROVA, pendente ? 'VALOR_DIVERGENTE' : 'SEM_PROVA');
        },

        /** Nova consulta dos avisos sem confirmação e dos documentos que faltaram. Poucos por rodada, cada vez mais espaçados. */
        async reconferir(): Promise<{ consultadas: number; aplicadas: number; documentos: number }> {
            const agora = utc(deps.now()), desde = utc(new Date(deps.now().getTime() - RECONFERIR.janelaMs));
            const r = { consultadas: 0, aplicadas: 0, documentos: 0 };
            if (!isInfinitePayConfigured(config)) return r;
            const pendentes: any[] = await prisma.$queryRaw`
                SELECT id FROM (
                    SELECT id, status, paid_amount_cents, amount_cents, error_message, last_checked_at, transaction_nsu, webhook_payload->'eventos' AS eventos,
                           (webhook_payload->'eventos'->-1->>'recebidoEm')::timestamptz AT TIME ZONE 'UTC' AS avisado
                    FROM payment_charges WHERE provider = 'INFINITEPAY' AND webhook_payload->'eventos'->-1 IS NOT NULL
                ) c
                WHERE avisado >= (${desde}::text)::timestamp
                  AND (status IN ('PAYMENT_LINK_CREATED','CANCELLED','EXPIRED') OR (status = 'NEEDS_REVIEW' AND paid_amount_cents = amount_cents AND error_message = ${FALHA_AO_APLICAR})
                    -- Pedido resolvido que recebeu aviso de outra transação ainda sem registro.
                    OR (status IN ('PAID','NEEDS_REVIEW') AND EXISTS (
                        SELECT 1 FROM jsonb_array_elements(eventos) e WHERE e->>'nsu' <> transaction_nsu AND NOT EXISTS (SELECT 1 FROM payment_charges o WHERE o.transaction_nsu = e->>'nsu'))))
                  AND (last_checked_at IS NULL OR last_checked_at <= (${agora}::text)::timestamp - greatest(interval '4 minutes', ((${agora}::text)::timestamp - avisado) / 6))
                ORDER BY last_checked_at NULLS FIRST LIMIT ${RECONFERIR.porRodada}`;
            for (const { id } of pendentes) {
                await prisma.paymentCharge.update({ where: { id }, data: { lastCheckedAt: deps.now() } });
                const c = await prisma.paymentCharge.findUnique({ where: { id } });
                const avisos: any[] = [...((c.webhookPayload as any)?.eventos || [])].reverse().filter((x: any) => x.nsu);
                const resolvida = SETTLED.includes(c.status) && !!c.transactionNsu;
                const refazer = c.status !== CHARGE_STATUS.PAID && (!resolvida || c.errorMessage === FALHA_AO_APLICAR);
                const alvos: any[] = refazer ? [avisos.find(x => !resolvida || x.nsu === c.transactionNsu)] : [];
                if (resolvida) {
                    const conhecidas = new Set((await prisma.paymentCharge.findMany({ where: { transactionNsu: { in: avisos.map(x => x.nsu) } }, select: { transactionNsu: true } })).map((x: any) => x.transactionNsu));
                    alvos.push(...avisos.filter((x, i) => !conhecidas.has(x.nsu) && avisos.findIndex(y => y.nsu === x.nsu) === i));
                }
                r.consultadas++;
                for (const e of alvos) {
                    const atual = await prisma.paymentCharge.findUnique({ where: { id } });
                    if (await verificar(atual, { transactionNsu: e?.nsu || undefined, slug: e?.slug || undefined, receiptUrl: e?.recibo || undefined }, 'nova_consulta') === 'CONFIRMED') r.aplicadas++;
                }
            }
            const semDocumento: any[] = await prisma.$queryRaw`
                SELECT c.id FROM payment_charges c JOIN payment_receipts p ON p.id = c.id
                WHERE c.status = 'PAID' AND c.paid_at >= (${desde}::text)::timestamp AND NOT EXISTS (SELECT 1 FROM generated_documents g WHERE g.id = 'pagamento-' || c.id)
                ORDER BY c.paid_at LIMIT ${RECONFERIR.porRodada}`;
            for (const { id } of semDocumento) { await entregar(id); r.documentos++; }
            return r;
        },

        /**
         * Status para o app do cliente. Se ainda pendente, reconcilia com
         * payment_check (no máximo a cada 20s) — cobre webhook perdido. Os
         * parâmetros vindos do redirect são só dicas para a consulta oficial;
         * nunca são tratados como prova de pagamento.
         */
        async getChargeStatus(userId: string, isAdmin: boolean, chargeId: string, hints: { transactionNsu?: string; slug?: string } = {}) {
            let charge = await prisma.paymentCharge.findUnique({ where: { id: chargeId } });
            if (!charge) throw new ChargeError('Cobrança não encontrada', 'NOT_FOUND');

            if (!isAdmin) {
                if (!(await cadastroDaConta(userId, prisma, charge.customerId))) throw new ChargeError('Cobrança não encontrada', 'NOT_FOUND');
            }

            const now = deps.now();
            const canCheck =
                CLAIMABLE.includes(charge.status) &&
                charge.status !== CHARGE_STATUS.PENDING &&
                (!charge.lastCheckedAt || now.getTime() - new Date(charge.lastCheckedAt).getTime() >= RECHECK_INTERVAL_MS);

            if (canCheck && isInfinitePayConfigured(config)) {
                await prisma.paymentCharge.update({ where: { id: charge.id }, data: { lastCheckedAt: now } });
                // O endereço de retorno é só uma pista, mas prova desde quando a transação é conhecida.
                if (hints.transactionNsu) await registrarSinal(charge.id, 'retorno', { transactionNsu: hints.transactionNsu, slug: hints.slug });
                await verificar(await prisma.paymentCharge.findUnique({ where: { id: charge.id } }), hints, 'status');
                charge = await prisma.paymentCharge.findUnique({ where: { id: chargeId } });
            }

            if (
                charge.status === CHARGE_STATUS.LINK_CREATED &&
                charge.expiresAt &&
                new Date(charge.expiresAt).getTime() < now.getTime()
            ) {
                await prisma.paymentCharge.updateMany({
                    where: { id: charge.id, status: CHARGE_STATUS.LINK_CREATED },
                    data: { status: CHARGE_STATUS.EXPIRED },
                });
                charge = await prisma.paymentCharge.findUnique({ where: { id: charge.id } });
            }

            return publicView(charge);
        },
    };
}

let singleton: ReturnType<typeof createInfinitePayService> | null = null;
export function getInfinitePayService() {
    if (!singleton) singleton = createInfinitePayService(defaultDeps());
    return singleton;
}
