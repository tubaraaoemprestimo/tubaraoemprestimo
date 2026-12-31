import { idsDaConta } from '../services/vinculo';
import { recurrenceText } from '../services/recurrence';
import { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, negar, requireAdmin } from '../middleware/auth';
import { publicar } from '../services/documentosPrivados';

export const notificationsRouter = Router();
notificationsRouter.use(authenticate);

const isAdminUser = (req: Request) => (req.user?.role || '').toUpperCase() === 'ADMIN';

/** De quem são as notificações deste pedido. Cliente: sempre as da própria conta, o que vier no pedido é ignorado. Administração: as gerais, ou as do e-mail informado. */
function escopo(req: Request, padraoAdmin: string | null) {
    if (!isAdminUser(req)) return { customerEmail: req.user!.email };
    const pedido = (k: string) => String(req.body?.[k] || req.query[k] || ''), email = pedido('email') || padraoAdmin;
    return { customerEmail: pedido('forRole').toUpperCase() === 'ADMIN' || !email ? null : email };
}

// ============ STATIC ROUTES FIRST (before /:id) ============

// GET /api/notifications/count
notificationsRouter.get('/count', async (req: Request, res: Response) => {
    try {
        const unreadOnly = String(req.query.unread || 'true').toLowerCase() === 'true';
        res.json({ count: await prisma.notification.count({ where: { ...escopo(req, req.user!.email), ...(unreadOnly && { isRead: false }) } }) });
    } catch {
        res.json({ count: 0 });
    }
});

// PUT /api/notifications/read-all  — MUST come before /:id/read
notificationsRouter.put('/read-all', async (req: Request, res: Response) => {
    try {
        await prisma.notification.updateMany({ where: escopo(req, null), data: { isRead: true } });
        res.json({ success: true });
    } catch (e: any) {
        console.error('[Notifications] read-all error:', e.message);
        res.json({ success: false });
    }
});

// DELETE /api/notifications/clear-all  — MUST come before /:id
notificationsRouter.delete('/clear-all', async (req: Request, res: Response) => {
    try {
        await prisma.notification.deleteMany({ where: escopo(req, null) });
        res.json({ success: true });
    } catch (e: any) {
        console.error('[Notifications] clear-all error:', e.message);
        res.json({ success: false });
    }
});

// ============ PARAMETERIZED ROUTES (after static) ============

// GET /api/notifications
notificationsRouter.get('/', async (req: Request, res: Response) => {
    try {
        const pedido = Number(req.query.limit || 50), limit = Number.isFinite(pedido) ? Math.min(Math.max(pedido, 1), 200) : 50;
        const unreadOnly = String(req.query.unread || '').toLowerCase() === 'true';
        const rows = await prisma.notification.findMany({ where: { ...escopo(req, req.user!.email), ...(unreadOnly && { isRead: false }) }, orderBy: { createdAt: 'desc' }, take: limit });

        res.json(rows.map((n: any) => ({
            id: n.id,
            title: recurrenceText(n.title),
            message: recurrenceText(n.message),
            type: n.type,
            is_read: n.isRead,
            isRead: n.isRead,
            read: n.isRead,
            created_at: n.createdAt,
            createdAt: n.createdAt,
            customer_email: n.customerEmail,
            requestId: n.requestId,
            for_role: n.customerEmail ? 'CLIENT' : 'ADMIN'
        })));
    } catch {
        res.json([]);
    }
});

// GET /api/notifications/admin - Notificações específicas para admin
notificationsRouter.get('/admin', requireAdmin, async (req: Request, res: Response) => {
    try {
        const limit = Math.min(Number(req.query.limit || 50), 200);
        // Busca notificações sem customer_email (são as notificações globais de admin)
        const rows: any[] = await prisma.$queryRawUnsafe(
            `SELECT id, title, message, type, is_read, created_at, customer_email, request_id
             FROM notifications
             WHERE customer_email IS NULL
             ORDER BY created_at DESC
             LIMIT ${Number.isFinite(limit) ? limit : 50}`
        );
        const notifications = (rows || []).map((n: any) => ({
            id: n.id,
            title: recurrenceText(n.title),
            message: recurrenceText(n.message),
            type: n.type,
            isRead: n.is_read,
            is_read: n.is_read,
            createdAt: n.created_at,
            created_at: n.created_at,
            requestId: n.request_id,
        }));
        res.json(notifications);
    } catch (error) {
        console.error('Erro ao buscar notificações admin:', error);
        res.json([]);
    }
});

/** Uma notificação só muda ou some pela mão do dono ou da administração. */
const daConta = (req: Request) => ({ id: String(req.params.id || ''), ...(!isAdminUser(req) && { customerEmail: req.user!.email }) });

// PUT /api/notifications/:id/read
notificationsRouter.put('/:id/read', async (req: Request, res: Response) => {
    try {
        await prisma.notification.updateMany({ where: daConta(req), data: { isRead: true } });
        res.json({ success: true });
    } catch {
        res.json({ success: false });
    }
});

// DELETE /api/notifications/:id
notificationsRouter.delete('/:id', async (req: Request, res: Response) => {
    try {
        await prisma.notification.deleteMany({ where: daConta(req) });
        res.json({ success: true });
    } catch {
        res.json({ success: false });
    }
});

// Aviso de antifraude que o aplicativo do cliente dispara. O texto é do servidor; nada do que o cliente escreve chega à equipe.
const AVISO_ANTIFRAUDE = /^(🚨 Alerta crítico|⚠️ Evento) de antifraude$/u;
const ultimoAviso = new Map<string, number>();

// POST /api/notifications — administração escreve; cliente só aciona o aviso fixo de antifraude
notificationsRouter.post('/', async (req: Request, res: Response) => {
    try {
        const body = req.body || {}, email = body.customerEmail || body.customer_email || null;
        if (!isAdminUser(req)) {
            if (email || !AVISO_ANTIFRAUDE.test(String(body.title || ''))) { negar(req, res, 'notificação institucional exige administrador'); return; }
            const agora = Date.now(), repetido = agora - (ultimoAviso.get(req.user!.id) || 0) < 10 * 60_000;
            if (ultimoAviso.size > 5000) ultimoAviso.clear();
            if (!repetido) { ultimoAviso.set(req.user!.id, agora); await prisma.notification.create({ data: { title: '⚠️ Evento de antifraude', message: `O aplicativo sinalizou a conta ${req.user!.id.slice(0, 8)}. Confira os detalhes no monitor.`, type: 'WARNING' } }); }
            res.json({ success: true }); return;
        }
        const n = await prisma.notification.create({ data: { title: String(body.title || 'Notificacao'), message: String(body.message || ''), type: String(body.type || 'INFO').toUpperCase(), isRead: Boolean(body.is_read || body.read || false), customerEmail: email ? String(email) : null } });
        res.json({ success: true, id: n.id });
    } catch {
        res.status(500).json({ error: 'Erro ao criar notificacao' });
    }
});

// ============ COUPONS ============

notificationsRouter.get('/coupons', async (req: Request, res: Response) => {
    try {
        const email = (isAdminUser(req) && (req.query.email as string)) || req.user!.email;
        const coupons = await prisma.coupon.findMany({
            where: {
                // Cupom com destinatário, por e-mail ou por cadastro, só aparece para ele.
                OR: [
                    { customerEmail: email },
                    { customerEmail: null, customerId: null },
                    { customerEmail: null, customerId: { in: await idsDaConta(req.user!.id) } }
                ],
                active: true,
                expiresAt: { gte: new Date() },
                usedAt: null
            },
            orderBy: { createdAt: 'desc' }
        });
        res.json(coupons);
    } catch {
        res.status(500).json({ error: 'Erro ao buscar cupons' });
    }
});

notificationsRouter.get('/coupons/all', requireAdmin, async (_req: Request, res: Response) => {
    try {
        const coupons = await prisma.coupon.findMany({ orderBy: { createdAt: 'desc' } });
        res.json(coupons);
    } catch {
        res.status(500).json({ error: 'Erro ao buscar cupons' });
    }
});

notificationsRouter.post('/coupons', requireAdmin, async (req: Request, res: Response) => {
    try {
        const data = req.body;
        if (data.expiresAt) data.expiresAt = new Date(data.expiresAt);
        for (const k of ['imageUrl', 'partnerLogo']) if (data[k]) data[k] = await publicar(data[k]);

        if (data.id) {
            await prisma.coupon.update({ where: { id: data.id }, data });
        } else {
            await prisma.coupon.create({ data });
        }
        res.json({ success: true });
    } catch {
        res.status(500).json({ error: 'Erro ao salvar cupom' });
    }
});

notificationsRouter.delete('/coupons/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
        await prisma.coupon.delete({ where: { id: req.params.id as string } });
        res.json({ success: true });
    } catch {
        res.status(500).json({ error: 'Erro ao deletar cupom' });
    }
});
