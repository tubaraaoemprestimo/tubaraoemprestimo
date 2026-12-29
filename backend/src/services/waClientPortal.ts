import { recurrenceCount, recurrenceText } from './recurrence';
import { supplementalUpload } from './supplementalReview';
import { randomBytes } from 'node:crypto';
import { saveBufferToStorage } from './storageService';
import { APP_URL } from './waHelp';
import { chaveDe, leituraPrivada, linkDoContrato } from './documentosPrivados';
import type { BotEvent, Button, Card } from './waCard';

/**
 * Portal completo do cliente no WhatsApp (Evolution V2) + isolamento estrito de titularidade.
 * Regra de segurança: toda consulta ou ação exige sessão autenticada por (Número do WhatsApp + E-mail + Token enviado ao e-mail),
 * revalidada contra o banco a cada operação para garantir que o cliente só veja e movimente o que é exclusivamente dele.
 */
export const SESSION_TTL_MS = Math.max(15 * 60_000, Number(process.env.WA_BOT_SESSION_HOURS || 12) * 3600_000);
const brl = (n: any) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dt = (d: any) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const maskEmail = (e: string) => e.replace(/^(.{2}).*(@.*)$/, '$1***$2');
const maskCpf = (c?: string | null) => {
    const d = String(c || '').replace(/\D/g, '');
    return d.length === 11 ? `***.***.${d.slice(6, 9)}-${d.slice(9)}` : 'não informado';
};

export type VerifiedOwner = {
    user: { id: string; email: string; name: string; role: string; phone?: string | null };
    customer: any | null;
};

/** Extrai (ddd, últimos 8 dígitos, comprimento nacional 10|11) de um telefone BR. */
export function parseBrPhone(raw: unknown): { ddd: string; tail8: string; nat: string } | null {
    if (typeof raw !== 'string') return null;
    let d = raw.split('@')[0].split(':')[0].replace(/\D/g, '');
    while (d.startsWith('0')) d = d.slice(1);
    if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
    if (d.length !== 10 && d.length !== 11) return null;
    if (d.length === 11 && d[2] !== '9') return null;
    return { ddd: d.slice(0, 2), tail8: d.slice(-8), nat: d };
}

/**
 * Compara o número real do remetente no WhatsApp com o telefone gravado no cadastro.
 * Aceita equivalência do 9º dígito móvel no mesmo DDD, mas nunca aceita outro número ou outro DDD.
 */
export function phonesMatch(waPhone: unknown, dbPhone: unknown): boolean {
    const a = parseBrPhone(waPhone), b = parseBrPhone(dbPhone);
    if (!a || !b) return false;
    if (a.ddd !== b.ddd || a.tail8 !== b.tail8) return false;
    if (a.nat.length === 11 && b.nat.length === 11) return a.nat === b.nat;
    return true;
}

async function findCustomerByUser(db: any, userId: string) {
    if (typeof db.customer?.findFirst !== 'function') return null;
    return db.customer.findFirst({ where: { userId } });
}

async function findCustomerByEmail(db: any, email: string) {
    if (typeof db.customer?.findFirst !== 'function') return null;
    try { return await db.customer.findFirst({ where: { email } }); } catch { return null; }
}

async function findPhoneConflictEmail(db: any, waPhone: string, targetEmail: string): Promise<string | null> {
    const normEmail = targetEmail.trim().toLowerCase();
    const p = parseBrPhone(waPhone);
    if (!p) return null;
    const candidates = [`55${p.nat}`, p.nat, `${p.ddd}9${p.tail8}`, `${p.ddd}${p.tail8}`];
    if (typeof db.user?.findFirst === 'function') {
        try {
            const u = await db.user.findFirst({ where: { phone: { in: candidates } }, select: { email: true, phone: true, role: true } });
            if (u && u.role === 'CLIENT' && u.email && u.email.toLowerCase() !== normEmail && phonesMatch(waPhone, u.phone)) return u.email;
        } catch { /* mock simples */ }
    }
    if (typeof db.customer?.findMany === 'function') {
        try {
            const rows = await db.customer.findMany({ where: { phone: { not: null } }, take: 50, select: { email: true, phone: true } });
            const hit = (rows || []).find((r: any) => r?.email && r.email.toLowerCase() !== normEmail && phonesMatch(waPhone, r.phone));
            if (hit?.email) return hit.email;
        } catch { /* mock simples */ }
    }
    return null;
}

/**
 * Antes de enviar o token por e-mail, valida se (WhatsApp remetente + e-mail informado) pertencem ao mesmo titular.
 */
export async function checkEmailPhoneEligibility(
    waPhone: string,
    rawEmail: string,
    db: any,
): Promise<{ ok: true; user: any | null; customer: any | null } | { ok: false; reason: 'role' | 'phone_mismatch' | 'phone_bound_other'; maskedHint?: string }> {
    const email = rawEmail.trim().toLowerCase();
    const user = await db.user.findUnique({ where: { email }, select: { id: true, email: true, name: true, role: true, phone: true } });
    if (user && user.role !== 'CLIENT') return { ok: false, reason: 'role' };

    const linkedCustomer = user ? await findCustomerByUser(db, user.id) : null;
    const emailCustomer = linkedCustomer || await findCustomerByEmail(db, email);
    const registeredPhones = [user?.phone, linkedCustomer?.phone, emailCustomer?.phone].filter(
        (v): v is string => typeof v === 'string' && v.replace(/\D/g, '').length >= 10,
    );

    // Se a conta já possui telefone válido cadastrado, o WhatsApp remetente PRECISA bater com ele.
    if (registeredPhones.length > 0 && !registeredPhones.some(p => phonesMatch(waPhone, p))) {
        return { ok: false, reason: 'phone_mismatch' };
    }

    // Impede que um WhatsApp já vinculado a outro cliente crie ou acesse um segundo e-mail.
    const otherEmail = await findPhoneConflictEmail(db, waPhone, email);
    if (otherEmail) {
        return { ok: false, reason: 'phone_bound_other', maskedHint: maskEmail(otherEmail) };
    }

    return { ok: true, user, customer: emailCustomer };
}

/**
 * Revalida a sessão autenticada a cada acesso a dados pessoais:
 * - confere validade temporal do token,
 * - confere usuário ativo com role CLIENT,
 * - confere correspondência entre o número do WhatsApp atual e o telefone do cadastro.
 */
export async function verifySessionOwner(waPhone: string, s: any, db: any, now = new Date()): Promise<VerifiedOwner | null> {
    if (!s?.verified || !s?.userId) return null;
    if (s.data?.__verifiedAt) {
        const at = new Date(s.data.__verifiedAt).getTime();
        if (!Number.isFinite(at) || now.getTime() - at > SESSION_TTL_MS) {
            revokeSession(s);
            return null;
        }
    }
    const user = await db.user?.findUnique?.({ where: { id: s.userId }, select: { id: true, email: true, name: true, role: true, phone: true } });
    if (!user || user.role !== 'CLIENT') {
        revokeSession(s);
        return null;
    }
    const customer = await findCustomerByUser(db, user.id);
    const registeredPhones = [user.phone, customer?.phone].filter(
        (v): v is string => typeof v === 'string' && v.replace(/\D/g, '').length >= 10,
    );
    if (registeredPhones.length > 0 && !registeredPhones.some(p => phonesMatch(waPhone, p))) {
        revokeSession(s);
        await db.auditLog?.create?.({
            data: { userId: user.id, userName: user.name || 'WhatsApp', action: 'WA_BOT_SESSION_PHONE_REVOKED', entity: 'USER', entityId: user.id, details: `wa=***${waPhone.slice(-4)}` },
        }).catch(() => {});
        return null;
    }
    return { user, customer };
}

export function revokeSession(s: any) {
    s.verified = false;
    s.userId = null;
    s.otpHash = null;
    s.otpTries = 0;
    s.otpExpires = null;
    if (s.data) {
        delete s.data.__verifiedAt;
        delete s.data.__verifiedEmail;
    }
}

type AskFn = (text: string, opts?: Button[], listTitle?: string) => Promise<unknown>;
type SendFn = (card: Card) => Promise<unknown>;

// ───────── 1. Solicitações + Aceite de Contraproposta + Envio de Documento Adicional ─────────
export async function portalRequests(
    owner: VerifiedOwner,
    s: any,
    db: any,
    send: SendFn,
    ask: AskFn,
    profileLabels: Record<string, string>,
    thenMenuFn?: () => Promise<unknown>,
) {
    const rows = await db.loanRequest.findMany({
        where: { userId: owner.user.id },
        orderBy: { createdAt: 'desc' },
        take: 6,
    });
    const label: Record<string, string> = {
        PENDING: '⏳ Em análise',
        WAITING_DOCS: '📎 Aguardando documento adicional',
        PENDING_ACCEPTANCE: '✍️ Proposta aprovada aguardando seu aceite',
        APPROVED: '✅ Aprovada',
        REJECTED: '❌ Não aprovada',
        CANCELLED: 'Cancelada',
        PAUSED: '⏸️ Pausada',
    };

    if (!rows.length) {
        await send({ text: '📋 *Suas solicitações*\n\nVocê ainda não tem solicitações registradas neste cadastro.' });
        if (thenMenuFn) return thenMenuFn();
        return;
    }

    const lines = rows.map((r: any, idx: number) => {
        const title = profileLabels[r.profileType] || r.profileType || 'Solicitação';
        const st = label[r.status] || r.status;
        const val = r.approvedAmount ? `${brl(r.approvedAmount)} (solicitado ${brl(r.amount)})` : r.amount ? brl(r.amount) : '';
        const inst = r.installments ? ` · ${recurrenceCount(r.installments)}` : '';
        const prompt = r.supplementalPrompt || r.supplementalDescription;
        const extra = r.status === 'WAITING_DOCS' && r.supplementalReviewStatus === 'REJECTED'
            ? '\n   Documentos reprovados. Consulte o motivo e reenvie pelo aplicativo.'
            : r.status === 'WAITING_DOCS' && prompt && !/^\s*[\[{]/.test(prompt)
            ? `\n   📌 Pedido da análise: _${String(prompt).slice(0, 180)}_`
            : r.status === 'PENDING_ACCEPTANCE' && r.approvedAmount
                ? `\n   💰 Proposta liberada: *${brl(r.approvedAmount)}*${inst} — toque abaixo para aceitar`
                : '';
        return `*${idx + 1}.* ${title}${val ? ` — ${val}` : ''}\n   ${st} (${dt(r.createdAt)})${extra}`;
    });

    const actions: Button[] = [];
    const pendingAccept = rows.find((r: any) => r.status === 'PENDING_ACCEPTANCE' && !r.counterOfferAccepted);
    const waitingDocs = rows.find((r: any) => r.status === 'WAITING_DOCS');

    if (pendingAccept) {
        s.data.counterOfferReqId = pendingAccept.id;
        actions.push({ id: 'req:accept', title: '✅ Aceitar proposta' });
    }
    if (waitingDocs) {
        s.data.suppReqId = waitingDocs.id;
        actions.push({ id: 'req:supp', title: '📎 Enviar documento' });
    }

    if (actions.length) {
        s.step = 'PORTAL_REQ';
        actions.push({ id: 'help:menu', title: '🏠 Menu principal' });
        return ask(`📋 *Suas solicitações*\n\n${lines.join('\n\n')}`, actions.slice(0, 3));
    }

    await send({ text: `📋 *Suas solicitações*\n\n${lines.join('\n\n')}\n\nDetalhes e contratos: ${APP_URL}` });
    if (thenMenuFn) return thenMenuFn();
}

export async function acceptCounterofferFromBot(owner: VerifiedOwner, requestId: string, db: any, send: SendFn, menuFn: () => Promise<unknown>) {
    const request = await db.loanRequest.findUnique({ where: { id: requestId } });
    if (!request || request.userId !== owner.user.id) {
        await send({ text: '🔒 Solicitação não encontrada no seu cadastro.' });
        return menuFn();
    }
    if (request.status !== 'PENDING_ACCEPTANCE' || request.counterOfferAccepted) {
        await send({ text: 'ℹ️ Esta proposta já foi processada ou não está mais aguardando aceite.' });
        return menuFn();
    }
    const approvedAmount = Number(request.approvedAmount || request.amount || 0);
    // Trava atômica por status + titular para impedir criação duplicada de contrato
    if (typeof db.loanRequest.updateMany === 'function') {
        const lock = await db.loanRequest.updateMany({
            where: { id: request.id, userId: owner.user.id, status: 'PENDING_ACCEPTANCE', counterOfferAccepted: false },
            data: { counterOfferAccepted: true, counterOfferAcceptedAt: new Date(), status: 'APPROVED', amount: approvedAmount },
        });
        if (!lock.count) {
            await send({ text: 'ℹ️ Proposta já aceita anteriormente.' });
            return menuFn();
        }
    } else {
        await db.loanRequest.update({
            where: { id: request.id },
            data: { counterOfferAccepted: true, counterOfferAcceptedAt: new Date(), status: 'APPROVED', amount: approvedAmount },
        });
    }

    const customerId = request.customerId || owner.customer?.id;
    const installmentsCount = Math.max(1, Number(request.installments || 1));
    if (customerId && approvedAmount > 0 && typeof db.loan?.create === 'function') {
        const loan = await db.loan.create({
            data: {
                customerId,
                requestId: request.id,
                amount: approvedAmount,
                principalAmount: approvedAmount,
                installmentsCount,
                totalInstallments: installmentsCount,
                remainingAmount: approvedAmount,
                status: 'APPROVED',
                startDate: new Date(),
                isService: request.profileType === 'LIMPA_NOME',
                isInvestment: request.profileType === 'INVESTIDOR',
                isLoan: ['CLT', 'AUTONOMO', 'MOTO', 'GARANTIA'].includes(request.profileType || ''),
                billingType: request.billingType || (request.profileType === 'AUTONOMO' ? 'DAILY' : 'MONTHLY'),
            },
        });
        const interestRate = Number(request.monthlyRate || 0);
        const totalWithInterest = interestRate > 0 ? approvedAmount * (1 + interestRate) : approvedAmount;
        const installmentAmount = totalWithInterest / installmentsCount;
        const installments = Array.from({ length: installmentsCount }, (_, i) => {
            const dueDate = new Date();
            dueDate.setMonth(dueDate.getMonth() + i + 1);
            if (request.preferredDueDay) dueDate.setDate(request.preferredDueDay);
            return { loanId: loan.id, dueDate, amount: installmentAmount, status: 'OPEN' };
        });
        await db.installment?.createMany?.({ data: installments });
        await db.customer?.update?.({
            where: { id: customerId },
            data: { activeLoansCount: { increment: 1 }, totalDebt: { increment: approvedAmount } },
        }).catch(() => {});
        await db.transaction?.create?.({
            data: {
                type: 'OUT',
                description: `Empréstimo aprovado (contraproposta aceita via WhatsApp) - ${request.clientName || owner.user.name}`,
                amount: approvedAmount,
                category: 'LOAN',
                date: new Date(),
            },
        }).catch(() => {});
    }
    await db.notification?.create?.({
        data: {
            title: '✅ Proposta Aceita no WhatsApp',
            message: `${request.clientName || owner.user.name} aceitou a proposta de ${brl(approvedAmount)}.`,
            type: 'SUCCESS',
            requestId: request.id,
        },
    }).catch(() => {});
    await db.auditLog?.create?.({
        data: { userId: owner.user.id, userName: owner.user.name, action: 'WA_BOT_COUNTEROFFER_ACCEPTED', entity: 'LOAN_REQUEST', entityId: request.id, details: `valor=${approvedAmount}` },
    }).catch(() => {});

    await send({ text: `🎉 *Proposta aceita com sucesso!*\n\nValor aprovado: *${brl(approvedAmount)}* (${recurrenceCount(installmentsCount)}).\nSeu contrato foi ativado e nossa equipe dará sequência à liberação.` });
    return menuFn();
}

export async function uploadSupplementalFromBot(
    owner: VerifiedOwner,
    requestId: string,
    ev: BotEvent,
    media: { mimetype: string; data: string } | undefined,
    db: any,
    send: SendFn,
    ask: AskFn,
    menuFn: () => Promise<unknown>,
) {
    if (ev.kind !== 'media' || !['image', 'document'].includes(ev.media)) {
        return ask('📎 Envie agora a *foto* ou o *PDF* do documento adicional solicitado pela análise.', [{ id: 'help:menu', title: '⬅️ Voltar ao menu' }]);
    }
    if (!media?.data) return send({ text: 'Não consegui baixar o arquivo. Envie novamente, por favor.' });
    const mime = String(media.mimetype || '').split(';')[0].toLowerCase();
    if (!/^(image\/(jpeg|png|webp|heic)|application\/pdf)$/.test(mime)) {
        return send({ text: 'Formato não aceito. Envie foto (JPG/PNG) ou PDF.' });
    }
    const reqRow = await db.loanRequest.findUnique({ where: { id: requestId } });
    if (!reqRow || reqRow.userId !== owner.user.id || reqRow.status !== 'WAITING_DOCS') {
        await send({ text: 'ℹ️ Esta solicitação não está mais aguardando documento adicional.' });
        return menuFn();
    }
    const url = await saveBufferToStorage(Buffer.from(media.data, 'base64'), mime, `solicitacoes/${owner.user.id}`, 'whatsapp-suplementar');
    const saved = await db.loanRequest.updateMany({
        where: { id: reqRow.id, userId: owner.user.id, status: 'WAITING_DOCS', updatedAt: reqRow.updatedAt },
        data: supplementalUpload(url),
    });
    if (saved.count !== 1) return send({text:'O pedido mudou. Consulte Minhas solicitações antes de reenviar.'});
    await db.notification?.create?.({
        data: { title: '📄 Documento Adicional Recebido', message: `${reqRow.clientName || owner.user.name} enviou o documento solicitado via WhatsApp.`, type: 'DOCS_UPLOADED', requestId: reqRow.id },
    }).catch(() => {});
    await db.auditLog?.create?.({
        data: { userId: owner.user.id, userName: owner.user.name, action: 'WA_BOT_SUPPLEMENTAL_UPLOADED', entity: 'LOAN_REQUEST', entityId: reqRow.id, details: mime },
    }).catch(() => {});
    try { const { sendPushToRole } = await import('../routes/push'); await sendPushToRole('ADMIN', '📄 Documento Adicional', `${reqRow.clientName || owner.user.name} enviou documento pelo WhatsApp`); } catch { /* ok */ }

    await send({ text: '✅ *Documento recebido!* Sua solicitação voltou para análise da equipe. Você será avisado por aqui assim que for concluída.' });
    return menuFn();
}

// ───────── 2. Extrato Pessoal, Comprovantes, Contratos e Documentos Emitidos ─────────
export async function portalStatementAndDocs(owner: VerifiedOwner, s: any, db: any, send: SendFn, ask: AskFn) {
    const custId = owner.customer?.id;
    const [loans, paidInsts, receipts, reqContracts, genDocs] = await Promise.all([
        custId && db.loan?.findMany ? db.loan.findMany({ where: { customerId: custId }, orderBy: { createdAt: 'desc' }, take: 6, include: { installments: { select: { status: true } } } }).catch(() => []) : [],
        custId && db.installment?.findMany ? db.installment.findMany({ where: { loan: { customerId: custId }, status: 'PAID' }, orderBy: { paidAt: 'desc' }, take: 6 }).catch(() => []) : [],
        custId && db.paymentReceipt?.findMany ? db.paymentReceipt.findMany({ where: { customerId: custId }, orderBy: { createdAt: 'desc' }, take: 5 }).catch(() => []) : [],
        db.loanRequest?.findMany ? db.loanRequest.findMany({ where: { userId: owner.user.id, contractPdfUrl: { not: null } }, orderBy: { createdAt: 'desc' }, take: 4, select: { id: true, profileType: true, contractPdfUrl: true, createdAt: true } }).catch(() => []) : [],
        custId && typeof db.$queryRaw === 'function'
            ? db.$queryRaw`SELECT id, type, title, amount, created_at FROM generated_documents WHERE customer_id = ${custId} ORDER BY created_at DESC LIMIT 5`.catch(() => [])
            : [],
    ]);

    const blocks: string[] = ['📊 *Seu extrato, contratos e documentos*'];

    if (loans.length) {
        const stMap: Record<string, string> = { ACTIVE: 'Ativo', APPROVED: 'Ativo', PAID: 'Quitado ✅', DEFAULT: 'Em atraso ⚠️', PAUSED: 'Pausado' };
        blocks.push('*Contratos:*\n' + loans.map((l: any, i: number) => {
            const paid = (l.installments || []).filter((x: any) => x.status === 'PAID').length;
            const total = l.installmentsCount || (l.installments || []).length || 0;
            return `• #${i + 1} ${brl(l.amount)} — saldo ${brl(l.remainingAmount)} (${stMap[l.status] || l.status}${total ? `, ${paid}/${total} pagas` : ''})`;
        }).join('\n'));
    } else {
        blocks.push('Você ainda não possui contratos ativos ou quitados.');
    }

    if (paidInsts.length) {
        blocks.push('*Últimos pagamentos confirmados:*\n' + paidInsts.map((p: any) => `• ${dt(p.paidAt || p.dueDate)} — *${brl(p.amount)}* ✅`).join('\n'));
    }

    if (receipts.length) {
        const rMap: Record<string, string> = { PENDING: '⏳ Em conferência', APPROVED: '✅ Aprovado', REJECTED: '❌ Recusado' };
        blocks.push('*Seus comprovantes enviados:*\n' + receipts.map((r: any) => `• ${dt(r.createdAt || new Date())} — ${r.amount == null ? 'valor em conferência' : brl(r.amount)} (${rMap[r.status] || r.status})`).join('\n'));
    }

    const docLines: string[] = [];
    for (const c of reqContracts) {
        if (typeof c.contractPdfUrl === 'string' && /^https:\/\//i.test(c.contractPdfUrl)) {
            docLines.push(`• Contrato (${dt(c.createdAt)}): ${leituraPrivada() && chaveDe(c.contractPdfUrl) ? linkDoContrato(c.id) : c.contractPdfUrl}`);
        }
    }
    for (const d of (genDocs as any[])) {
        docLines.push(`• ${d.title || d.type} (${dt(d.created_at)})${d.amount ? ` — ${brl(d.amount)}` : ''}`);
    }
    if (docLines.length) {
        blocks.push('*Documentos e contratos:*\n' + docLines.join('\n') + `\n_Visualização completa também em ${APP_URL}/#/client/documents_`);
    }

    await send({ text: blocks.join('\n\n') });
    s.step = 'MENU';
    return ask('Deseja fazer algum pagamento ou voltar ao menu?', [
        { id: 'svc:LOANS', title: '💳 Pagar com Pix' },
        { id: 'pay:receipt', title: '📎 Enviar comprovante' },
        { id: 'help:menu', title: '🏠 Menu principal' },
    ]);
}

// ───────── 3. Ofertas, Pré-Aprovação, Cupons e Nível Ouro (parcelamento 5x) ─────────
export async function portalOffersAndGold(owner: VerifiedOwner, s: any, db: any, send: SendFn, ask: AskFn) {
    const cust = owner.customer;
    const blocks: string[] = ['🎁 *Suas ofertas, cupons e Nível Ouro*'];
    const actions: Button[] = [];

    if (Number(cust?.preApprovedAmount) > 0) {
        blocks.push(`✨ *Crédito pré-aprovado disponível:* *${brl(cust.preApprovedAmount)}*`);
        actions.push({ id: 'req:new', title: '📝 Usar pré-aprovado' });
    }
    if (cust?.installmentOffer && typeof cust.installmentOffer === 'object') {
        const io: any = cust.installmentOffer;
        if (io.amount || io.description) {
            blocks.push(`💳 *Oferta especial:* ${io.description || brl(io.amount)}`);
        }
    }

    // Cupons exclusivos do cliente ou gerais ativos
    if (typeof db.$queryRaw === 'function') {
        const coupons: any[] = await db.$queryRaw`
            SELECT code, discount, description, expires_at
            FROM coupons
            WHERE active = true
              AND (customer_email = ${owner.user.email} OR customer_email IS NULL)
              AND (expires_at IS NULL OR expires_at > now())
            ORDER BY created_at DESC
            LIMIT 4
        `.catch(() => []);
        if (coupons.length) {
            blocks.push('*Cupons ativos:*\n' + coupons.map(c => `• *${c.code}*${c.discount ? ` (${c.discount}% OFF)` : ''}${c.description ? ` — ${c.description}` : ''}`).join('\n'));
        }
    }

    // Elegibilidade Nível Ouro (12 pagamentos em dia no contrato ativo)
    let goldLoan: any = null;
    if (cust?.id && typeof db.loan?.findMany === 'function') {
        const activeLoans = await db.loan.findMany({
            where: { customerId: cust.id, status: 'APPROVED' },
            include: { installments: { orderBy: { dueDate: 'asc' } } },
        }).catch(() => []);

        for (const loan of activeLoans) {
            const insts = loan.installments || [];
            const overdue = insts.some((i: any) => i.status === 'LATE' || i.status === 'OVERDUE');
            const paid = insts.filter((i: any) => i.status === 'PAID');
            const first12OnTime = paid.length >= 12 && !paid.slice(0, 12).some((i: any) => !i.paidAt || new Date(i.paidAt) > new Date(i.dueDate));
            if (!loan.nivelOuroUtilizado && !overdue && first12OnTime) {
                goldLoan = loan;
                break;
            }
        }
        if (goldLoan) {
            const rateRow = await Promise.resolve(db.systemSettings?.findFirst?.({ where: { key: 'monthlyInterestRate' } }) ?? db.systemSetting?.findUnique?.({ where: { key: 'monthlyInterestRate' } })).catch(() => null);
            const monthlyInterest = parseFloat(rateRow?.value || '300');
            const newInst = monthlyInterest + Number(goldLoan.amount) / 5;
            s.data.goldLoanId = goldLoan.id;
            blocks.push(`🟢 *Nível Ouro Tubarão liberado!*\nVocê completou 12 pagamentos em dia e pode quitar seu contrato de ${brl(goldLoan.amount)} em *5 recorrências fixas de ${brl(newInst)}*.`);
            actions.unshift({ id: 'gold:ask', title: '🟢 Ativar Nível Ouro' });
        } else if (activeLoans.length) {
            const paidCount = (activeLoans[0].installments || []).filter((i: any) => i.status === 'PAID').length;
            blocks.push(`🏅 *Nível Ouro Tubarão:* ${activeLoans[0].nivelOuroUtilizado ? 'já utilizado neste contrato' : `${Math.min(paidCount, 12)}/12 pagamentos em dia concluídos para liberar o parcelamento em 5x`}.`);
        }
    }

    if (blocks.length === 1) {
        blocks.push('No momento não há novas ofertas ou cupons disponíveis para o seu cadastro.');
    }

    s.step = 'PORTAL_OFFERS';
    actions.push({ id: 'help:menu', title: '🏠 Menu principal' });
    await send({ text: blocks.join('\n\n') });
    return ask('O que deseja fazer?', actions.slice(0, 3));
}

export async function activateGoldFromBot(owner: VerifiedOwner, loanId: string, db: any, send: SendFn, menuFn: () => Promise<unknown>) {
    if (!owner.customer?.id || !loanId) return menuFn();
    const loan = await db.loan.findUnique({ where: { id: loanId }, include: { installments: { orderBy: { dueDate: 'asc' } } } });
    if (!loan || loan.customerId !== owner.customer.id) {
        await send({ text: '🔒 Contrato não encontrado no seu cadastro.' });
        return menuFn();
    }
    const insts = loan.installments || [];
    const overdue = insts.some((i: any) => i.status === 'LATE' || i.status === 'OVERDUE');
    const paid = insts.filter((i: any) => i.status === 'PAID');
    const onTime = paid.length >= 12 && !paid.slice(0, 12).some((i: any) => !i.paidAt || new Date(i.paidAt) > new Date(i.dueDate));
    if (loan.nivelOuroUtilizado || loan.status !== 'APPROVED' || overdue || !onTime) {
        await send({ text: '⚠️ Este contrato não cumpre os requisitos ativos para ativação do Nível Ouro.' });
        return menuFn();
    }

    const rateRow = await Promise.resolve(db.systemSettings?.findFirst?.({ where: { key: 'monthlyInterestRate' } }) ?? db.systemSetting?.findUnique?.({ where: { key: 'monthlyInterestRate' } })).catch(() => null);
    const monthlyInterest = parseFloat(rateRow?.value || '300');
    const newInstallmentValue = parseFloat((monthlyInterest + Number(loan.amount) / 5).toFixed(2));
    const totalAmount = parseFloat((newInstallmentValue * 5).toFixed(2));

    await db.installment.updateMany({ where: { loanId: loan.id, status: { in: ['OPEN', 'PENDING'] } }, data: { status: 'CANCELLED' } });
    const today = new Date();
    for (let i = 1; i <= 5; i++) {
        const dueDate = new Date(today);
        dueDate.setMonth(dueDate.getMonth() + i);
        await db.installment.create({ data: { loanId: loan.id, amount: newInstallmentValue, dueDate, status: 'OPEN' } });
    }
    await db.loan.update({
        where: { id: loan.id },
        data: { nivelOuroUtilizado: true, dataAtivacaoNivelOuro: new Date(), installmentsCount: 5, remainingAmount: totalAmount },
    });
    await db.notification?.create?.({
        data: { title: `🟢 Nível Ouro Ativado — ${owner.customer.name}`, message: `${owner.customer.name} ativou o Nível Ouro pelo WhatsApp: 5x de ${brl(newInstallmentValue)}.`, type: 'SUCCESS', customerId: owner.customer.id, customerEmail: owner.user.email },
    }).catch(() => {});
    await db.auditLog?.create?.({
        data: { userId: owner.user.id, userName: owner.user.name, action: 'WA_BOT_NIVEL_OURO_ACTIVATED', entity: 'LOAN', entityId: loan.id, details: `5x ${newInstallmentValue}` },
    }).catch(() => {});

    await send({ text: `🟢 *Nível Ouro Tubarão ativado!*\n\nNovo plano do contrato: *5 recorrências de ${brl(newInstallmentValue)}* (total ${brl(totalAmount)}).\nVocê já pode acompanhar e pagar pelo menu *Quanto devo?* ou *Pagar com Pix*.` });
    return menuFn();
}

// ───────── 4. Indique e Ganhe (código exclusivo, pontos, bônus e indicados) ─────────
export async function portalReferrals(owner: VerifiedOwner, s: any, db: any, send: SendFn, ask: AskFn) {
    const cust = owner.customer;
    if (!cust?.id) {
        await send({ text: '🤝 *Indique e Ganhe*\n\nSeu código de indicação é liberado assim que sua primeira ficha de cliente estiver ativa.' });
        s.step = 'MENU';
        return ask('Deseja fazer uma solicitação agora?', [{ id: 'req:new', title: '📝 Nova solicitação' }, { id: 'help:menu', title: '🏠 Menu principal' }]);
    }

    let code = cust.referralCode;
    if (!code && typeof db.customer?.update === 'function') {
        code = `TUB-${randomBytes(3).toString('hex').toUpperCase()}`;
        await db.customer.update({ where: { id: cust.id }, data: { referralCode: code } }).catch(() => {});
    }

    const list = typeof db.referral?.findMany === 'function'
        ? await db.referral.findMany({ where: { referrerCustomerId: cust.id }, orderBy: { createdAt: 'desc' }, take: 8 }).catch(() => [])
        : [];
    const totalBonus = list.reduce((acc: number, r: any) => acc + Number(r.bonusAmount || 0), 0);
    const stMap: Record<string, string> = { PENDING: '⏳ Em análise', APPROVED: '✅ Aprovado', REWARDED: '💰 Bônus pago', REJECTED: '❌ Não aprovado' };

    const lines = [
        '🤝 *Indique e Ganhe — Tubarão Empréstimos*',
        '',
        `🎟️ Seu código exclusivo: *${code || 'indisponível'}*`,
        `🔗 Link para enviar aos amigos:\n${APP_URL}/#/register?ref=${encodeURIComponent(code || '')}`,
        '',
        `⭐ Pontos acumulados: *${Number(cust.referralPoints || 0)}*`,
        `💰 Bônus total: *${brl(totalBonus)}*`,
    ];
    if (list.length) {
        lines.push('', '*Suas últimas indicações:*', ...list.map((r: any) => `• ${r.referredName || 'Indicado'} — ${stMap[r.status] || r.status}${r.bonusAmount ? ` (${brl(r.bonusAmount)})` : ''}`));
    } else {
        lines.push('', '_Você ainda não tem indicações registradas. Compartilhe seu código acima!_');
    }

    await send({ text: lines.join('\n') });
    s.step = 'MENU';
    return ask('Precisa de mais alguma coisa?', [{ id: 'help:menu', title: '🏠 Menu principal' }, { id: 'help:human', title: '👤 Falar com atendente' }]);
}

// ───────── 5. Minha Conta, Notificações Pessoais e Encerramento Seguro de Sessão ─────────
export async function portalAccount(owner: VerifiedOwner, waPhone: string, s: any, db: any, send: SendFn, ask: AskFn) {
    const cust = owner.customer;
    let notifs: any[] = [];
    if (typeof db.$queryRaw === 'function') {
        notifs = await db.$queryRaw`
            SELECT title, message, created_at
            FROM notifications
            WHERE customer_email = ${owner.user.email}
               OR (${cust?.id || null}::text IS NOT NULL AND customer_id = ${cust?.id || null})
            ORDER BY created_at DESC
            LIMIT 5
        `.catch(() => []);
    } else if (typeof db.notification?.findMany === 'function') {
        notifs = await db.notification.findMany({ where: { customerEmail: owner.user.email }, orderBy: { createdAt: 'desc' }, take: 5 }).catch(() => []);
    }

    const lines = [
        '👤 *Sua conta verificada*',
        '',
        `• Titular: *${cust?.name || owner.user.name}*`,
        `• E-mail: *${maskEmail(owner.user.email)}*`,
        `• CPF: *${maskCpf(cust?.cpf)}*`,
        `• WhatsApp validado: ****${waPhone.slice(-4)}*`,
    ];

    if (notifs.length) {
        lines.push('', '🔔 *Últimos avisos da sua conta:*', ...notifs.map((n: any) => `• (${dt(n.created_at || n.createdAt || new Date())}) *${recurrenceText(n.title)}*: ${recurrenceText(String(n.message || '')).slice(0, 140)}`));
    } else {
        lines.push('', '🔔 Nenhum aviso pendente na sua conta.');
    }

    s.step = 'PORTAL_ACCOUNT';
    await send({ text: lines.join('\n') });
    return ask('Opções de segurança e atendimento da sua conta:', [
        { id: 'pwd:reset', title: '🔑 Redefinir senha' },
        { id: 'acct:logout', title: '🔒 Encerrar sessão' },
        { id: 'help:topics', title: '💬 Mais opções' },
    ]);
}
