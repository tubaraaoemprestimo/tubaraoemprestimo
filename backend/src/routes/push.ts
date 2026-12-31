import { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { allowRequest } from '../services/passwordReset';
import { ErroOperacao } from '../services/operacao360/erro';
import { registrarEvento, testarNesteAparelho, ultimosTestes } from '../services/testePush';
import { enviarParaInscricoes, pushLigado, registrarInscricao } from '../services/webPush';

export const pushRouter = Router();

// ============ Web Push Configuration ============

// Envio, chaves e escolha do aparelho ficam em services/webPush.
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY || '';

// ============ PUBLIC ENDPOINTS (before authentication) ============

// GET /api/push/vapid-key - Public endpoint to get VAPID public key
pushRouter.get('/vapid-key', async (_req: Request, res: Response) => {
    try {
        if (!vapidPublicKey) {
            res.json({ publicKey: null, message: 'VAPID keys não configuradas' });
            return;
        }
        res.json({ publicKey: vapidPublicKey });
    } catch {
        res.status(500).json({ error: 'Erro ao buscar VAPID key' });
    }
});

// POST /api/push/teste/:id/evento — o Service Worker avisa que o teste interno chegou, apareceu ou foi aberto.
pushRouter.post('/teste/:id/evento', async (req: Request, res: Response) => {
    try { res.status(allowRequest(`teste-push:${req.ip}`, 30) && await registrarEvento(String(req.params.id), req.body) ? 204 : 404).end(); }
    catch { res.status(503).end(); }
});

// ============ AUTHENTICATED ENDPOINTS ============

// Apply authentication to all routes below
pushRouter.use(authenticate);

// ============ Envios internos ============

const enviar = async (rotulo: string, where: any, title: string, body: string, data?: Record<string, any>) => {
    if (!pushLigado()) return;
    try { await enviarParaInscricoes(where, { title, body, data }); } catch (e: any) { console.error(`[Push] ${rotulo}:`, e?.code || e?.name); }
};
export const sendPushToUser = (userId: string, title: string, body: string, data?: Record<string, any>) => enviar('sendPushToUser', { userId }, title, body, data);
export const sendPushToAll = (title: string, body: string, data?: Record<string, any>) => enviar('sendPushToAll', {}, title, body, data);
export const sendPushToRole = (role: string, title: string, body: string, data?: Record<string, any>) => enviar('sendPushToRole', { user: { role } }, title, body, data);

// ============ ROUTES ============

// POST /api/push/subscriptions - Registrar FCM token (Firebase)
pushRouter.post('/subscriptions', async (req: Request, res: Response) => {
    try {
        const { fcm_token, user_email, device_type, device_info, is_active, last_used_at } = req.body;

        if (!fcm_token) {
            res.status(400).json({ error: 'Campo obrigatório: fcm_token' });
            return;
        }

        const userId = req.user!.id;

        // Verifica se já existe subscription com esse token
        const existing = await prisma.pushSubscription.findFirst({
            where: {
                userId,
                endpoint: fcm_token // Reutilizamos campo endpoint para FCM token
            }
        });

        if (existing) {
            // Atualiza subscription existente
            await prisma.pushSubscription.update({
                where: { id: existing.id },
                data: {
                    userAgent: device_info ? JSON.stringify(device_info) : req.headers['user-agent'] || null
                }
            });
            console.log(`[Push] FCM token atualizado para user ${userId}`);
            res.json({ success: true, message: 'Token atualizado', id: existing.id });
        } else {
            // Cria nova subscription
            const sub = await prisma.pushSubscription.create({
                data: {
                    userId,
                    endpoint: fcm_token, // FCM token no campo endpoint
                    p256dh: '', // Não usado para FCM
                    auth: '', // Não usado para FCM
                    userAgent: device_info ? JSON.stringify(device_info) : req.headers['user-agent'] || null
                }
            });
            console.log(`[Push] FCM token registrado para user ${userId}`);
            res.json({ success: true, message: 'Token registrado', id: sub.id });
        }
    } catch (error: any) {
        console.error('[Push] Erro ao registrar FCM token:', error);
        res.status(500).json({ error: 'Erro ao registrar token' });
    }
});

// POST /api/push/register - Registrar Web Push subscription (VAPID)
pushRouter.post('/register', async (req: Request, res: Response) => {
    try {
        const { endpoint, p256dh, auth, userAgent } = req.body;

        if (!endpoint || !p256dh || !auth) {
            res.status(400).json({ error: 'Campos obrigatórios: endpoint, p256dh, auth' });
            return;
        }

        const r = await registrarInscricao(req.user!.id, { endpoint: String(endpoint), p256dh: String(p256dh), auth: String(auth), userAgent: String(userAgent || req.headers['user-agent'] || '').slice(0, 400) || null });
        res.json({ success: true, message: r.nova ? 'Subscription registrada' : 'Subscription atualizada', id: r.id });
    } catch (error: any) {
        console.error('[Push] Erro ao registrar:', error?.code || error?.name);
        res.status(500).json({ error: 'Erro ao registrar subscription' });
    }
});

// POST /api/push/send - Enviar push notification (admin only)
pushRouter.post('/send', requireAdmin, async (req: Request, res: Response) => {
    try {
        const { to, title, body, data } = req.body;

        if (!title || !body) {
            res.status(400).json({ error: 'Campos obrigatórios: title, body' });
            return;
        }

        if (!pushLigado()) {
            res.status(500).json({ error: 'VAPID keys não configuradas. Defina VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY.' });
            return;
        }

        const alvo = to === 'admin' ? { user: { role: 'ADMIN' } } : to === 'all' ? {} : Array.isArray(to) ? { userId: { in: to.map(String) } } : null;
        if (!alvo) {
            res.status(400).json({ error: 'Campo "to" deve ser "admin", "all" ou array de user IDs' });
            return;
        }
        const { sent, failed, expired, total } = await enviarParaInscricoes(alvo, { title, body, data });
        if (!total) {
            res.json({ success: true, sent: 0, failed: 0, message: 'Nenhuma subscription encontrada' });
            return;
        }

        // Loga no NotificationLog
        await prisma.notificationLog.create({
            data: {
                type: 'PUSH',
                recipient: to === 'all' ? 'all' : to === 'admin' ? 'admin' : JSON.stringify(to),
                subject: title,
                content: body,
                status: sent > 0 ? 'SENT' : 'FAILED',
                errorMessage: failed > 0 ? `${failed} falha(s) de ${total}` : null,
                metadata: {
                    sent,
                    failed,
                    expiredRemoved: expired,
                    totalSubscriptions: total,
                    sentBy: req.user!.id,
                    data: data || null
                }
            }
        });

        console.log(`[Push] Enviado: ${sent} sucesso, ${failed} falha(s), ${expired} expiradas removidas`);
        res.json({ success: true, sent, failed, expiredRemoved: expired });
    } catch (error: any) {
        console.error('[Push] Erro ao enviar:', error);
        res.status(500).json({ error: 'Erro ao enviar push notifications' });
    }
});

// ============ Teste no próprio aparelho (administração) ============

const erroDoTeste = (res: Response, e: any) => {
    if (e instanceof ErroOperacao) { res.status(e.status).json({ error: e.message, codigo: e.codigo, ...e.extra }); return; }
    console.error('[Push] teste:', e?.code || e?.name);
    res.status(503).json({ error: 'Não foi possível fazer o teste agora.' });
};
/** Endereço da API visto pelo aparelho: é para lá que o Service Worker confirma as etapas. */
const enderecoDaApi = (req: Request) => (process.env.PUBLIC_BASE_URL || process.env.API_PUBLIC_URL || process.env.BACKEND_URL || `${String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0].trim()}://${String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim()}`).replace(/\/$/, '');
pushRouter.get('/teste', requireAdmin, async (req: Request, res: Response) => { try { res.set('Cache-Control', 'private, no-store'); res.json(await ultimosTestes(req.user!.id)); } catch (e) { erroDoTeste(res, e); } });
pushRouter.post('/teste', requireAdmin, async (req: Request, res: Response) => { try { res.json(await testarNesteAparelho(req.user!.id, req.body, `${enderecoDaApi(req)}/api/push/teste`)); } catch (e) { erroDoTeste(res, e); } });

// GET /api/push/subscriptions - Listar subscriptions do usuário atual
pushRouter.get('/subscriptions', async (req: Request, res: Response) => {
    try {
        const subscriptions = await prisma.pushSubscription.findMany({
            where: { userId: req.user!.id },
            orderBy: { createdAt: 'desc' }
        });
        res.json(subscriptions);
    } catch {
        res.status(500).json({ error: 'Erro ao buscar subscriptions' });
    }
});

// DELETE /api/push/subscriptions/:id - Remover subscription
pushRouter.delete('/subscriptions/:id', async (req: Request, res: Response) => {
    try {
        const subscription = await prisma.pushSubscription.findUnique({
            where: { id: req.params.id as string }
        });

        if (!subscription) {
            res.status(404).json({ error: 'Subscription não encontrada' });
            return;
        }

        // Usuário só pode deletar suas próprias subscriptions (admin pode deletar qualquer uma)
        if (subscription.userId !== req.user!.id && req.user!.role !== 'ADMIN') {
            res.status(403).json({ error: 'Sem permissão para remover esta subscription' });
            return;
        }

        await prisma.pushSubscription.delete({ where: { id: req.params.id as string } });
        res.json({ success: true });
    } catch {
        res.status(500).json({ error: 'Erro ao remover subscription' });
    }
});


