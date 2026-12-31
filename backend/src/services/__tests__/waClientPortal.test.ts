import { beforeEach, describe, expect, it, vi } from 'vitest';

const mails: { to: string; subject: string; html: string }[] = [];
vi.mock('../email', () => ({
    emailService: {
        send: vi.fn(async (to: string, subject: string, html: string) => {
            mails.push({ to, subject, html });
            return true;
        }),
        sendPasswordReset: vi.fn(async () => true),
    },
}));
vi.mock('../storageService', () => ({
    saveBufferToStorage: vi.fn(async (_b: Buffer, _m: string, folder: string, name: string) => `https://r2.test/${folder}/${name}.pdf`),
}));
vi.mock('../../routes/push', () => ({ sendPushToRole: vi.fn(async () => {}) }));
vi.mock('../../routes/loanRequests', async (orig) => ({ ...(await orig<any>()), submitLoanRequest: vi.fn() }));
vi.mock('../prisma', () => ({ prisma: {} }));

import { handleBotMessage } from '../waBot';
import { parseIncoming } from '../waCard';
import { phonesMatch } from '../waClientPortal';

function makePortalDb() {
    const sessions = new Map<string, any>();
    const users = new Map<string, any>([
        ['ana@x.com', { id: 'u-ana', email: 'ana@x.com', name: 'Ana Silva', role: 'CLIENT', phone: '5511988887777' }],
        ['beto@x.com', { id: 'u-beto', email: 'beto@x.com', name: 'Beto Souza', role: 'CLIENT', phone: '5511977776666' }],
    ]);
    const customers = new Map<string, any>([
        ['c-ana', { id: 'c-ana', userId: 'u-ana', email: 'ana@x.com', name: 'Ana Silva', cpf: '12345678901', phone: '(11) 98888-7777', preApprovedAmount: 2500, referralCode: null, referralPoints: 150 }],
        ['c-beto', { id: 'c-beto', userId: 'u-beto', email: 'beto@x.com', name: 'Beto Souza', cpf: '98765432100', phone: '11977776666', preApprovedAmount: 9000, referralCode: 'TUB-BETO', referralPoints: 999 }],
    ]);
    const loanRequests: any[] = [
        { id: 'req-ana-1', userId: 'u-ana', customerId: 'c-ana', clientName: 'Ana Silva', profileType: 'CLT', status: 'PENDING_ACCEPTANCE', amount: 2000, approvedAmount: 1500, installments: 3, monthlyRate: 0.3, counterOfferAccepted: false, createdAt: new Date('2026-12-09T12:00:00Z'), contractPdfUrl: 'https://r2.test/contrato-ana.pdf' },
        { id: 'req-ana-2', userId: 'u-ana', customerId: 'c-ana', clientName: 'Ana Silva', profileType: 'GARANTIA', status: 'WAITING_DOCS', amount: 3000, supplementalDescription: 'Holerite atualizado de novembro', createdAt: new Date('2026-12-10T12:00:00Z'), contractPdfUrl: null },
        { id: 'req-beto-1', userId: 'u-beto', customerId: 'c-beto', clientName: 'Beto Secret', profileType: 'MOTO', status: 'APPROVED', amount: 15000, createdAt: new Date('2026-12-08T12:00:00Z'), contractPdfUrl: 'https://r2.test/contrato-beto-secreto.pdf' },
    ];
    const paid12 = Array.from({ length: 12 }, (_, i) => ({
        id: `inst-paid-${i}`,
        loanId: 'loan-ana-1',
        amount: 300,
        status: 'PAID',
        dueDate: new Date(2025, i, 15),
        paidAt: new Date(2025, i, 14),
    }));
    const loans: any[] = [
        { id: 'loan-ana-1', customerId: 'c-ana', amount: 1000, remainingAmount: 1000, installmentsCount: 13, status: 'APPROVED', nivelOuroUtilizado: false, installments: [...paid12, { id: 'inst-open-1', loanId: 'loan-ana-1', amount: 300, status: 'OPEN', dueDate: new Date('2026-12-20T12:00:00Z') }] },
        { id: 'loan-beto-1', customerId: 'c-beto', amount: 50000, remainingAmount: 50000, installmentsCount: 10, status: 'APPROVED', nivelOuroUtilizado: false, installments: [] },
    ];
    const receipts: any[] = [
        { id: 'rec-ana', customerId: 'c-ana', amount: 300, status: 'APPROVED', createdAt: new Date('2026-11-14T12:00:00Z') },
        { id: 'rec-beto', customerId: 'c-beto', amount: 9999, status: 'APPROVED', createdAt: new Date('2026-11-14T12:00:00Z') },
    ];
    const referrals: any[] = [
        { id: 'ref-1', referrerCustomerId: 'c-ana', referredName: 'Carlos Amigo', status: 'REWARDED', bonusAmount: 50, createdAt: new Date('2026-11-01T12:00:00Z') },
        { id: 'ref-2', referrerCustomerId: 'c-beto', referredName: 'Segredo do Beto', status: 'REWARDED', bonusAmount: 500, createdAt: new Date('2026-11-01T12:00:00Z') },
    ];
    const notifications: any[] = [
        { title: 'Parcela confirmada', message: 'Seu pagamento de R$ 300 foi confirmado.', customerEmail: 'ana@x.com', createdAt: new Date('2026-12-01T12:00:00Z') },
        { title: 'Aviso privado do Beto', message: 'Segredo financeiro do Beto.', customerEmail: 'beto@x.com', createdAt: new Date('2026-12-01T12:00:00Z') },
    ];
    const createdInstallments: any[] = [];
    const byId = (id: string) => [...users.values()].find(u => u.id === id) || null;

    return {
        sessions, users, customers, loanRequests, loans, createdInstallments,
        waBotSession: {
            upsert: async ({ where, create }: any) => {
                if (!sessions.has(where.phone)) sessions.set(where.phone, { step: 'MENU', data: {}, options: [], verified: false, userId: null, otpHash: null, otpTries: 0, otpExpires: null, ...create });
                return structuredClone(sessions.get(where.phone));
            },
            update: async ({ where, data }: any) => { sessions.set(where.phone, { ...sessions.get(where.phone), ...structuredClone(data) }); },
            updateMany: async ({ where, data }: any) => {
                const s = sessions.get(where.phone);
                if (!s) return { count: 0 };
                Object.assign(s, data);
                return { count: 1 };
            },
        },
        user: {
            findUnique: async ({ where }: any) => (where.email ? users.get(where.email) : byId(where.id)) || null,
            findFirst: async ({ where }: any) => {
                const list: string[] = where?.phone?.in || [];
                return [...users.values()].find(u => list.includes(u.phone)) || null;
            },
            create: async ({ data }: any) => { const u = { id: `u-${users.size + 1}`, ...data }; users.set(data.email, u); return u; },
            update: async ({ where, data }: any) => { const u = byId(where.id); if (u) Object.assign(u, data); return u; },
        },
        customer: {
            findFirst: async ({ where }: any) => [...customers.values()].find(c => (where.userId && c.userId === where.userId) || (where.email && c.email === where.email)) || null,
            findMany: async ({ where }: any = {}) => [...customers.values()].filter(c => !where?.userId || c.userId === where.userId),
            update: async ({ where, data }: any) => {
                const c = customers.get(where.id);
                if (c) {
                    if (typeof data.referralCode === 'string') c.referralCode = data.referralCode;
                }
                return c;
            },
        },
        loanRequest: {
            findMany: async ({ where }: any) => loanRequests.filter(r => r.userId === where.userId && (!where.contractPdfUrl || r.contractPdfUrl)),
            findUnique: async ({ where }: any) => loanRequests.find(r => r.id === where.id) || null,
            updateMany: async ({ where, data }: any) => {
                const r = loanRequests.find(x => x.id === where.id && x.userId === where.userId && x.status === where.status && x.counterOfferAccepted === where.counterOfferAccepted);
                if (!r) return { count: 0 };
                Object.assign(r, data);
                return { count: 1 };
            },
            update: async ({ where, data }: any) => { const r = loanRequests.find(x => x.id === where.id); Object.assign(r, data); return r; },
        },
        loan: {
            findMany: async ({ where }: any) => loans.filter(l => l.customerId === where.customerId && (!where.status || (typeof where.status === 'string' ? l.status === where.status : where.status.in.includes(l.status)))),
            findUnique: async ({ where }: any) => loans.find(l => l.id === where.id) || null,
            create: async ({ data }: any) => { const l = { id: `loan-new-${loans.length + 1}`, ...data, installments: [] }; loans.push(l); return l; },
            update: async ({ where, data }: any) => { const l = loans.find(x => x.id === where.id); Object.assign(l, data); return l; },
        },
        installment: {
            findMany: async ({ where }: any) => loans.filter(l => l.customerId === where.loan?.customerId).flatMap(l => l.installments).filter((i: any) => !where.status || i.status === where.status),
            createMany: async ({ data }: any) => { createdInstallments.push(...data); return { count: data.length }; },
            updateMany: async () => ({ count: 1 }),
            create: async ({ data }: any) => { createdInstallments.push(data); return data; },
        },
        paymentReceipt: {
            findMany: async ({ where }: any) => receipts.filter(r => r.customerId === where.customerId),
        },
        referral: {
            findMany: async ({ where }: any) => referrals.filter(r => r.referrerCustomerId === where.referrerCustomerId),
        },
        notification: {
            findMany: async ({ where }: any) => notifications.filter(n => n.customerEmail === where.customerEmail),
            create: async () => ({}),
        },
        transaction: { create: async () => ({}) },
        auditLog: { create: async () => ({}) },
        async $transaction(fn: any) { return fn({ ...(this as any), $queryRaw: async () => [] }); },
    };
}

describe('Segurança (número + e-mail + token) e Portal Completo do Cliente no WhatsApp', () => {
    let db: ReturnType<typeof makePortalDb>;
    let out: any[];
    const ANA_PHONE = '5511988887777';
    const INTRUDER_PHONE = '5511911112222';
    let clock: Date;

    const sendFrom = async (phone: string, msg: any, media?: any) => {
        const opts = db.sessions.get(phone)?.options || [];
        await handleBotMessage(parseIncoming(msg, opts), {
            phone,
            messageId: `m-${Math.random()}`,
            media,
            send: async (c: any) => { out.push(c); },
            db,
            now: clock,
        });
    };
    const allText = () => out.map(o => o.text).join('\n');
    const lastText = () => out[out.length - 1]?.text as string;
    const latestOtp = () => mails[mails.length - 1].html.match(/código: (\d{6})/)![1];

    beforeEach(() => {
        db = makePortalDb();
        out = [];
        mails.length = 0;
        clock = new Date('2026-12-11T12:00:00Z');
    });

    it('phonesMatch aceita equivalência móvel no mesmo DDD e rejeita qualquer outro número ou DDD', () => {
        expect(phonesMatch('5511988887777', '(11) 98888-7777')).toBe(true);
        expect(phonesMatch('5511988887777', '1188887777')).toBe(true);
        expect(phonesMatch('5511988887777', '5511977776666')).toBe(false);
        expect(phonesMatch('5521988887777', '5511988887777')).toBe(false);
    });

    it('BLOQUEIA invasor de outro WhatsApp que tenta informar o e-mail de Ana (nem envia OTP) e impede Ana de informar o e-mail de Beto', async () => {
        // Invasor tenta usar e-mail da Ana
        await sendFrom(INTRUDER_PHONE, { conversation: 'oi' });
        await sendFrom(INTRUDER_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:STATEMENT' } } });
        await sendFrom(INTRUDER_PHONE, { buttonsResponseMessage: { selectedButtonId: 'id:have' } });
        await sendFrom(INTRUDER_PHONE, { conversation: 'ana@x.com' });

        expect(lastText()).toMatch(/não corresponde ao telefone cadastrado/);
        expect(mails).toHaveLength(0);
        expect(db.sessions.get(INTRUDER_PHONE)?.verified).toBe(false);

        // WhatsApp da Ana tenta informar o e-mail do Beto
        await sendFrom(ANA_PHONE, { conversation: 'oi' });
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:STATEMENT' } } });
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'id:have' } });
        await sendFrom(ANA_PHONE, { conversation: 'beto@x.com' });

        expect(lastText()).toMatch(/não corresponde ao telefone cadastrado/);
        expect(mails).toHaveLength(0);
    });

    it('expira sessão após 12h e permite encerrar sessão manualmente, exigindo novo token por e-mail', async () => {
        await sendFrom(ANA_PHONE, { conversation: 'oi' });
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:ACCOUNT' } } });
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'id:have' } });
        await sendFrom(ANA_PHONE, { conversation: 'ana@x.com' });
        await sendFrom(ANA_PHONE, { conversation: latestOtp() });

        expect(allText()).toContain('Ana Silva');
        expect(allText()).toContain('Recorrência confirmada');
        expect(allText()).not.toContain('Beto');

        // Encerrar sessão pelo botão
        out = [];
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'acct:logout' } });
        expect(allText()).toMatch(/Sessão encerrada com segurança/);
        expect(db.sessions.get(ANA_PHONE).verified).toBe(false);

        // Nova consulta exige token novamente
        out = [];
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:STATEMENT' } } });
        expect(lastText()).toMatch(/número e e-mail com token/);

        // Autentica de novo e avança relógio 13 horas -> expira automaticamente
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'id:have' } });
        await sendFrom(ANA_PHONE, { conversation: 'ana@x.com' });
        await sendFrom(ANA_PHONE, { conversation: latestOtp() });
        expect(db.sessions.get(ANA_PHONE).verified).toBe(true);

        clock = new Date('2026-12-12T02:00:00Z'); // +14h
        out = [];
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:STATEMENT' } } });
        expect(lastText()).toMatch(/número e e-mail com token/);
        expect(db.sessions.get(ANA_PHONE).verified).toBe(false);
    });

    it('executa todas as ações do app (extrato/contratos, aceite de contraproposta, doc suplementar, Indique e Ganhe e Nível Ouro) isolando 100% os dados de Ana dos de Beto', async () => {
        // 1. Autenticação completa de Ana (número + e-mail + token) e Extrato/Contratos
        await sendFrom(ANA_PHONE, { conversation: 'oi' });
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:STATEMENT' } } });
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'id:have' } });
        await sendFrom(ANA_PHONE, { conversation: 'ana@x.com' });
        await sendFrom(ANA_PHONE, { conversation: latestOtp() });

        expect(allText()).toContain('contrato-ana.pdf');
        expect(allText()).not.toContain('contrato-beto-secreto.pdf');
        expect(allText()).not.toContain('9.999');

        // 2. Minhas solicitações -> Aceitar contraproposta (grava só o aceite; o contrato nasce na ativação pela equipe)
        out = [];
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:STATUS' } } });
        expect(lastText()).toContain('Holerite atualizado de novembro');
        expect(lastText()).toContain('Aceitar proposta');
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'req:accept' } });
        expect(allText()).toMatch(/Aceite recebido/); expect(allText()).toMatch(/Aguarde a liberação/);
        expect(db.loanRequests.find(r => r.id === 'req-ana-1')).toMatchObject({ counterOfferAccepted: true, status: 'APPROVED', amount: 1500 });
        expect(db.loans.filter(l => l.customerId === 'c-ana')).toHaveLength(1);
        expect(db.createdInstallments).toHaveLength(0);

        // 3. Enviar documento suplementar (WAITING_DOCS -> PENDING)
        out = [];
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:STATUS' } } });
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'req:supp' } });
        await sendFrom(ANA_PHONE, { documentMessage: { mimetype: 'application/pdf' } }, { mimetype: 'application/pdf', data: Buffer.from('%PDF-1.4').toString('base64') });
        expect(allText()).toMatch(/Documento recebido/);
        expect(db.loanRequests.find(r => r.id === 'req-ana-2')?.status).toBe('PENDING');

        // 4. Indique e Ganhe (gera código exclusivo e mostra só indicados de Ana)
        out = [];
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:REFERRALS' } } });
        expect(allText()).toMatch(/TUB-[0-9A-F]{6}/);
        expect(allText()).toContain('Carlos Amigo');
        expect(allText()).not.toContain('Segredo do Beto');

        // 5. Ofertas e Nível Ouro (pré-aprovado de Ana + ativação 5x no contrato com 12 pagas em dia)
        out = [];
        await sendFrom(ANA_PHONE, { listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:OFFERS' } } });
        expect(allText()).toContain('2.500,00');
        expect(allText()).not.toContain('9.000,00');
        expect(allText()).toMatch(/Nível Ouro Tubarão liberado/);
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'gold:ask' } });
        await sendFrom(ANA_PHONE, { buttonsResponseMessage: { selectedButtonId: 'gold:confirm' } });
        expect(allText()).toMatch(/Nível Ouro Tubarão ativado/);
        expect(db.loans.find(l => l.id === 'loan-ana-1')?.nivelOuroUtilizado).toBe(true);
    });
});
