import { devolverAoRobo } from '../services/voltaDoRobo';
import express, { Router } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { handlePilotEvent } from '../services/pilotInbound';
import { pilotInstance as inst } from '../services/pilotDto';
import { applyStatusUpdate, health } from '../services/inbox';
import { parseIncoming, type BotEvent } from '../services/waCard';
import { botSender, handleBotMessage, viaCep } from '../services/waBot';
import { aiAnswer, aiEnabledFor, inboxSender, recordInbound } from '../services/waBotInbox';
import { alertFromMessage } from '../services/waAlert';
import { evoButtonsDownloadMedia, evoButtonsInstance, evoButtonsInstanceKey } from '../services/evoButtons';
import { automatedSignal, directChatPhone, inboundVerdict, markReplied } from '../services/waInboundGuard';
import { nextStep } from '../services/waBotSteps';
import { selectionOf } from '../services/pilotInbound';
import { atendimentoAtivo } from '../services/atendimento/estado';
import { atender, completarFicha } from '../services/atendimento/atender';
import { entender } from '../services/atendimento/entender';

/**
 * Webhook da instância Evolution V2 de botões (tubarao-tecnico-v2).
 * Autenticação: cabeçalho privado x-pilot-secret (>= 32 caracteres), comparado em tempo constante, ANTES de ler o corpo.
 * - Conversa presa no compositor técnico manual (wa_pilot_configs.provider='evolution'): tratada só como teste técnico.
 * - Demais conversas: executa o autoatendimento oficial completo da Tubarão (waBot: botões/listas, empréstimo, Pix, comprovante, PIN admin).
 */
const digest = (s: string) => createHash('sha256').update(s).digest();
export function authorized(header: unknown, secret = process.env.EVO_PILOT_WEBHOOK_SECRET) {
    return typeof header === 'string' && !!secret && secret.length >= 32 && timingSafeEqual(digest(header), digest(secret));
}

export async function ownedByPilot(phone: string) {
    const r = await prisma.$queryRaw<unknown[]>`SELECT 1 FROM wa_pilot_configs p JOIN wa_conversations c ON c.id = p.conversation_id WHERE p.provider = 'evolution' AND p.technical AND p.instance = ${inst} AND c.phone = ${phone} LIMIT 1`;
    return r.length > 0;
}

// Um processo PM2: ordenar por remetente antes de qualquer consulta assíncrona.
// A próxima mensagem (inclusive «Pronto») precisa ler o rascunho após o upload anterior.
const pendingByPhone = new Map<string, Promise<void>>();
export async function dispatchEvoButtonsInbound(body: any) {
    const d = body?.data || {}, k = d.key || {};
    if (body?.event !== 'messages.upsert' || body.instance !== evoButtonsInstance() || k.fromMe !== false) return;
    const phone = directChatPhone(k);
    if (!phone) return;
    const previous = pendingByPhone.get(phone) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(() => processInbound(d, phone));
    pendingByPhone.set(phone, current);
    try { await current; }
    finally { if (pendingByPhone.get(phone) === current) pendingByPhone.delete(phone); }
}

/** Espera terminar o que já chegou deste número. Usado pelos testes para ler o resultado sem adivinhar tempo. */
export const ociosa = async (phone?: string) => { while (phone && pendingByPhone.has(phone)) await pendingByPhone.get(phone)!.catch(() => {}); };

async function processInbound(d: any, phone: string) {
    const k = d.key;
    // Usar o horário original do WhatsApp, nunca a data de entrega do webhook.
    // A fila reconectada também pode trazer confirmações financeiras e comandos de admin.
    const stamp = d.messageTimestamp;
    const seconds = typeof stamp === 'number' ? stamp : typeof stamp === 'string' && /^\d{10}$/.test(stamp) ? Number(stamp) : NaN;
    const age = Date.now() - seconds * 1000;
    if (!Number.isSafeInteger(seconds) || age < -60_000) return;
    // Mensagem entregue com atraso (fila da reconexão): aparece na Central para a equipe, mas não aciona robô, IA nem aviso.
    const late = age > 600_000 || seconds < Number(process.env.WA_RX_NOT_BEFORE || 0);
    const id = typeof k.id === 'string' ? k.id.slice(0, 110) : '';
    if (!id || !/^[A-Za-z0-9._:-]{4,110}$/.test(id) || k.fromMe !== false) return;
    try { await prisma.waBotInbound.create({ data: { id: `evo:${id}`, phone } }); }
    catch { return; }

    const session = late ? null : await prisma.waBotSession.findUnique({ where: { phone }, select: { options: true, step: true, verified: true, data: true } });
    const opts = Array.isArray(session?.options) ? (session!.options as any) : [];
    const selectedId = typeof d.interaction?.selectedId === 'string' ? d.interaction.selectedId.trim() : '';
    const ev: BotEvent = selectedId ? { kind: 'action', id: selectedId.slice(0, 120) } : parseIncoming(d.message, opts);
    if (ev.kind === 'ignored') return;

    const isAdmin = await prisma.waAdminPhone.findUnique({ where: { phone }, select: { active: true } }).catch(() => null);
    if (late) {
        if (!isAdmin?.active) await recordInbound(phone, id, ev, typeof d.pushName === 'string' ? d.pushName.slice(0, 120) : null, 'evolution', new Date(seconds * 1000)).catch((e: any) => console.error('[EvoBot] central (atrasada):', e?.message));
        return;
    }
    const download = () => ev.kind === 'media' ? evoButtonsDownloadMedia(k, false, process.env, d.message) : undefined;
    if (isAdmin?.active) {
        const media = await download();
        await handleBotMessage(ev, { phone, messageId: id, media, send: botSender(phone, 'evolution'), cep: viaCep, channel: 'evolution' });
        return;
    }
    const pushName = typeof d.pushName === 'string' ? d.pushName.slice(0, 120) : null;
    let conv = await recordInbound(phone, id, ev, pushName, 'evolution').catch((e: any) => { console.error('[EvoBot] central:', e?.message); return null; });
    // Pediu uma pessoa e ninguém assumiu em 24 horas: o robô volta nesta conversa e já responde esta mensagem.
    if (conv) conv = await devolverAoRobo(conv).catch((e: any) => { console.error('[EvoBot] volta do robô:', e?.message); return null; }) || conv;
    // Outro robô/IA, eco ou rajada: fica na Central, sem resposta automática e sem aviso.
    const form = session?.data as any;
    const requestedUpload = ev.kind === 'media' && session?.verified === true && (
        session.step === 'PORTAL_SUPP' || session.step === 'RECEIPT' ||
        (session.step === 'FLOW' && !!form?.profile && nextStep(form.profile, form)?.kind === 'file')
    );
    // Se a equipe ligou a IA nesta conversa pela Central, vale a escolha dela: o fluxo de hoje continua dono.
    const novo = !!conv && atendimentoAtivo({ phone, convId: conv.id }) && !(await aiEnabledFor(conv.id));
    const verdict = await inboundVerdict(phone, d.message, ev.kind, ev.kind === 'text' ? ev.text : '', Date.now(), prisma, requestedUpload);
    // Pedido de pessoa não se perde por ter vindo colado em outra mensagem, nem porque a pessoa repetiu a frase e o portão
    // a tomou por robô. Texto com cara de atendimento automático continua barrado.
    const pedePessoa = novo && verdict !== 'reply' && ev.kind === 'text' && ev.text.length <= 120 && !automatedSignal(d.message) && entender(ev.text).intencao === 'PESSOA';
    if (verdict !== 'reply' && !pedePessoa) return;
    void alertFromMessage(ev, phone, undefined, undefined, { pushName });
    if (conv && (conv.mode === 'HUMAN_ACTIVE' || conv.mode === 'WAITING_HUMAN')) {
        if (novo && conv.mode === 'WAITING_HUMAN' && ev.kind === 'text') await completarFicha(prisma, conv.id, ev.text).catch((e: any) => console.error('[Atendimento] ficha:', e?.message));
        return;
    }
    markReplied(phone);
    if (novo && conv) {
        // Atendimento com quatro assuntos (desligado por padrão). Dono único desta conversa: o fluxo antigo não responde junto.
        const sel = selectionOf(d);
        await atender({ phone, messageId: id, mensagem: d.message, conv, selecao: sel && { id: sel.id, quoted: sel.quoted }, enviar: inboxSender(phone, 'AUTOMACAO', 'evolution'), baixar: async () => download(), cep: viaCep });
        markReplied(phone);
        return;
    }
    if (conv && conv.mode === 'AI_ACTIVE' && ev.kind === 'text' && await aiEnabledFor(conv.id)) {
        if (await aiAnswer(conv.id, phone, ev.text, prisma, 'evolution')) return;
    }
    const media = requestedUpload ? await download() : undefined;
    await handleBotMessage(ev, { phone, messageId: id, media, send: inboxSender(phone, 'AUTOMACAO', 'evolution'), cep: viaCep, channel: 'evolution' });
    markReplied(phone);
}

export const pilotHooks = Router();
pilotHooks.post('/', (req, res, next) => {
    if (!authorized(req.get('x-pilot-secret'))) { res.sendStatus(403); return; }
    next();
}, express.json({ limit: '15mb' }), async (req, res) => {
    const expected = evoButtonsInstance();
    if (req.body?.instance !== expected || process.env.EVO_PILOT_INSTANCE !== expected) { res.sendStatus(403); return; }
    health.lastWebhookAt = new Date();
    try {
        const result = await handlePilotEvent(req.body);
        res.sendStatus(204);
        if (req.body?.event === 'messages.update') {
            applyStatusUpdate(req.body.data, evoButtonsInstanceKey()).catch(() => {});
        } else if (req.body?.event === 'messages.upsert' && result === 'pending') {
            dispatchEvoButtonsInbound(req.body).catch((e: any) => console.error('[EvoBot] erro ao processar:', e?.message));
            if (Math.random() < 0.01) {
                const cutoff = new Date(Date.now() - 7 * 86400000);
                prisma.waBotInbound.deleteMany({ where: { createdAt: { lt: cutoff } } }).catch(() => {});
                prisma.$executeRaw`DELETE FROM wa_pilot_events WHERE payload = '{}'::jsonb AND received_at < ${cutoff}`.catch(() => {});
            }
        }
    } catch (e: any) {
        console.error('[Piloto] webhook:', e?.message);
        if (!res.headersSent) res.sendStatus(503);
    }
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
