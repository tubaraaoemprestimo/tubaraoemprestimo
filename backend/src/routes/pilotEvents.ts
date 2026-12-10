import express, { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { handlePilotEvent } from '../services/pilotInbound';
import { pilotInstance as inst } from '../services/pilotDto';

/**
 * Webhook da instância técnica Evolution (tubarao-tecnico-v2).
 * Autenticação: cabeçalho privado x-pilot-secret (>= 32 caracteres), comparado em tempo constante, ANTES de ler o corpo.
 */
const digest = (s: string) => createHash('sha256').update(s).digest();
export function authorized(header: unknown, secret = process.env.EVO_PILOT_WEBHOOK_SECRET) {
    return typeof header === 'string' && !!secret && secret.length >= 32 && timingSafeEqual(digest(header), digest(secret));
}

/** Conversa com rota Evolution ativa: o webhook do Whaileys não aciona bot/IA para esse telefone. */
export async function ownedByPilot(phone: string) {
    const r = await prisma.$queryRaw<unknown[]>`SELECT 1 FROM wa_pilot_configs p JOIN wa_conversations c ON c.id = p.conversation_id WHERE p.provider = 'evolution' AND p.technical AND p.instance = ${inst} AND c.phone = ${phone} LIMIT 1`;
    return r.length > 0;
}

export const pilotHooks = Router();
pilotHooks.post('/', (req, res, next) => {
    if (!authorized(req.get('x-pilot-secret'))) { res.sendStatus(403); return; }
    next();
}, express.json({ limit: '2mb' }), async (req, res) => {
    if (req.body?.instance !== inst || process.env.EVO_PILOT_INSTANCE !== inst) { res.sendStatus(403); return; }
    try { await handlePilotEvent(req.body); res.sendStatus(204); }
    catch (e: any) { console.error('[Piloto] webhook:', e?.message); res.sendStatus(503); }
});

/** Histórico técnico da conversa (eventos sanitizados: resumo, sem payload do provedor). */
export const pilotHistory = Router();
pilotHistory.get('/:id', authenticate, requireAdmin, async (req, res) => {
    try {
        const id = String(req.params.id);
        const items = await prisma.$queryRaw`SELECT e.event_type, e.payload->>'summary' AS summary, e.payload->>'correlation' AS correlation, e.received_at FROM wa_pilot_events e WHERE e.instance = ${inst} AND e.payload->>'conversationId' = ${id} ORDER BY e.received_at DESC LIMIT 30`;
        res.set('Cache-Control', 'no-store').json({ items });
    } catch { res.sendStatus(503); }
});
