import { createHash } from 'node:crypto';
import { prisma } from './prisma';
import { ingestMessage } from './inbox';
import { pilotInstance as inst } from './pilotDto';

/**
 * Eventos da instância técnica Evolution (tubarao-tecnico-v2).
 * Nada aqui aciona bot, IA, cobrança ou regra financeira: só reconcilia status, registra a seleção e espelha na Central.
 */
type Db = any;
const rank: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
const waStatus: Record<string, [string, number]> = { delivered: ['DELIVERED', 3], read: ['READ', 4] };
const clip = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
const phoneOf = (j: unknown) => (typeof j === 'string' && /^\d{8,15}@s\.whatsapp\.net$/.test(j) ? j.split('@')[0] : null);
const eventKey = (...parts: unknown[]) => createHash('sha256').update(JSON.stringify([inst, ...parts])).digest('hex');
export const mirrorId = (externalId: string) => `evo-pilot:${externalId}`;

export function ackState(status: unknown): 'delivered' | 'read' | null {
    if (['READ', 'PLAYED', 4, 5].includes(status as any)) return 'read';
    if (['DELIVERY_ACK', 3].includes(status as any)) return 'delivered';
    return null;
}

/** Seleção de botão/lista: metadado `interaction` da candidata V2 ou, na falta dele, os campos nativos do WhatsApp. */
export function selectionOf(d: any): { id: string; quoted: string; label: string } | null {
    const i = d?.interaction;
    if (i && typeof i.selectedId === 'string' && i.selectedId) return { id: clip(i.selectedId, 256), quoted: clip(i.quotedMessageId, 160), label: clip(i.displayText, 60) };
    const m = d?.message || {};
    const quoted = (x: any) => clip(x?.contextInfo?.stanzaId, 160) || clip(d?.contextInfo?.stanzaId, 160);
    const b = m.buttonsResponseMessage, l = m.listResponseMessage, t = m.templateButtonReplyMessage, f = m.interactiveResponseMessage;
    if (b?.selectedButtonId) return { id: clip(b.selectedButtonId, 256), quoted: quoted(b), label: clip(b.selectedDisplayText, 60) };
    if (l?.singleSelectReply?.selectedRowId) return { id: clip(l.singleSelectReply.selectedRowId, 256), quoted: quoted(l), label: clip(l.title, 60) };
    if (t?.selectedId) return { id: clip(t.selectedId, 256), quoted: quoted(t), label: clip(t.selectedDisplayText, 60) };
    try {
        const id = JSON.parse(f?.nativeFlowResponseMessage?.paramsJson || 'null')?.id;
        if (typeof id === 'string' && id) return { id: clip(id, 256), quoted: quoted(f), label: '' };
    } catch { /* paramsJson inválido: tratar como texto comum */ }
    return null;
}

/**
 * Aplica ACKs pendentes de um ID. Também é chamado logo depois de gravar external_id,
 * porque o ACK pode chegar antes da resposta HTTP do envio. Retorna false se a operação ainda não é conhecida.
 */
export async function applyAcks(db: Db, externalId: string): Promise<boolean> {
    const op = (await db.$queryRaw`SELECT o.status, o.conversation_id AS "conversationId", c.instance FROM wa_pilot_operations o JOIN wa_conversations c ON c.id = o.conversation_id WHERE o.instance = ${inst} AND o.provider = 'evolution' AND o.external_id = ${externalId} FOR UPDATE OF o`)[0];
    if (!op) return false;
    const pending: { state: string }[] = await db.$queryRaw`SELECT payload->>'state' AS state FROM wa_pilot_events WHERE instance = ${inst} AND event_type = 'messages.update' AND external_id = ${externalId} AND processed_at IS NULL`;
    const best = pending.map(p => p.state).filter(s => rank[s]).sort((a, b) => rank[b] - rank[a])[0];
    // Só avança a partir de sent/delivered; failed/unknown não recebem ACK porque não têm ID.
    if (best && rank[op.status] && rank[best] > rank[op.status]) {
        await db.$executeRaw`UPDATE wa_pilot_operations SET status = ${best}, updated_at = now() WHERE instance = ${inst} AND external_id = ${externalId} AND provider = 'evolution'`;
        const [status, r] = waStatus[best];
        await db.$executeRaw`UPDATE wa_messages SET status = ${status}, status_rank = ${r} WHERE instance = ${op.instance} AND external_id = ${mirrorId(externalId)} AND status_rank < ${r}`;
    }
    if (pending.length) await db.$executeRaw`UPDATE wa_pilot_events SET processed_at = now(), payload = payload || jsonb_build_object('conversationId', ${op.conversationId}::text) WHERE instance = ${inst} AND event_type = 'messages.update' AND external_id = ${externalId} AND processed_at IS NULL`;
    return true;
}

export type PilotEventResult = 'ignored' | 'duplicate' | 'pending' | 'applied';

/** Processa um evento já autenticado. Deduplicação durável pela PK (instance, event_key). */
export async function handlePilotEvent(body: any, db: Db = prisma): Promise<PilotEventResult> {
    const event = body?.event, d = body?.data || {}, k = d.key || {};
    if (event === 'messages.update') {
        const id = clip(d.keyId, 160), state = ackState(d.status);
        if (!id || d.fromMe !== true || !state) return 'ignored';
        return db.$transaction(async (tx: Db) => {
            const inserted = await tx.$executeRaw`INSERT INTO wa_pilot_events (instance, event_key, event_type, external_id, payload) VALUES (${inst}, ${eventKey(event, id, state)}, ${event}, ${id}, ${JSON.stringify({ state, summary: state })}::jsonb) ON CONFLICT DO NOTHING`;
            if (!inserted) return 'duplicate';
            return (await applyAcks(tx, id)) ? 'applied' : 'pending';
        });
    }
    if (event !== 'messages.upsert') return 'ignored';
    const id = clip(k.id, 160), phone = phoneOf(k.remoteJid) || phoneOf(k.remoteJidAlt) || phoneOf(k.senderPn);
    if (!id || k.fromMe !== false || !phone) return 'ignored';
    const sel = selectionOf(d);
    const content = clip(d.message?.conversation || d.message?.extendedTextMessage?.text, 1500);
    const out = await db.$transaction(async (tx: Db) => {
        const convs = await tx.$queryRaw`SELECT c.id, c.instance, c.remote_jid AS "remoteJid" FROM wa_pilot_configs p JOIN wa_conversations c ON c.id = p.conversation_id WHERE p.provider = 'evolution' AND p.technical AND p.instance = ${inst} AND c.mode = 'HUMAN_ACTIVE' AND c.phone = ${phone} LIMIT 2`;
        if (convs.length !== 1) {
            // Contato sem conversa técnica única: guarda só a marca do evento, sem conteúdo.
            const n = await tx.$executeRaw`INSERT INTO wa_pilot_events (instance, event_key, event_type, external_id, payload) VALUES (${inst}, ${eventKey(event, id)}, ${event}, ${id}, '{}'::jsonb) ON CONFLICT DO NOTHING`;
            return n ? 'pending' : 'duplicate';
        }
        const conv = convs[0];
        let summary = content || '[Mensagem recebida]', correlation: string | null = null;
        if (sel) {
            const ok = sel.quoted ? await tx.$queryRaw`SELECT 1 FROM wa_pilot_operations WHERE instance = ${inst} AND provider = 'evolution' AND conversation_id = ${conv.id} AND external_id = ${sel.quoted} AND ${sel.id} = ANY(option_ids) LIMIT 1` : [];
            correlation = ok.length ? 'matched' : 'unmatched';
            summary = ok.length ? `Opção confirmada: ${sel.label || sel.id}` : 'Seleção sem correspondência confirmada';
        }
        const payload = JSON.stringify({ conversationId: conv.id, summary, correlation, selectedId: sel?.id || null, quotedId: sel?.quoted || null });
        const n = await tx.$executeRaw`INSERT INTO wa_pilot_events (instance, event_key, event_type, external_id, payload, processed_at) VALUES (${inst}, ${eventKey(event, id)}, ${event}, ${id}, ${payload}::jsonb, now()) ON CONFLICT DO NOTHING`;
        return n ? { conv, summary } : 'duplicate';
    });
    if (typeof out === 'string') return out as PilotEventResult;
    // Espelho na Central (depois do commit): sem bot nem IA. Falha aqui não perde o evento, que fica no histórico técnico.
    await ingestMessage({
        externalId: mirrorId(id), remoteJid: out.conv.remoteJid, phone, fromMe: false, pushName: null, type: 'text', text: out.summary,
        mediaMime: null, mediaName: null, quotedExternalId: null, timestamp: new Date(), source: 'evolution-pilot', statusRaw: 'DELIVERED',
    }, { instance: out.conv.instance }).catch((e: any) => console.error('[Piloto] espelho na Central:', e?.message));
    return 'applied';
}
