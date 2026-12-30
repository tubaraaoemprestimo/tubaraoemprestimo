import { prisma } from './prisma';
import { publish } from './inbox';
import { aoMudarAtendimento } from './atendimento/estado';

/**
 * Quem pede uma pessoa espera a equipe, e o robô se cala só naquela conversa. Se ninguém assumir em 24 horas, o robô volta
 * a atender ali. Não manda mensagem: responde quando o cliente escrever. Conversa que alguém assumiu nunca é devolvida.
 */
export const ESPERA_MS = 24 * 60 * 60_000;
const ROBO = { id: 'system', name: 'Robô' };

export const esperaVencida = (c: { mode: string; waitingSince: Date | null }, agora = Date.now()) => c.mode === 'WAITING_HUMAN' && !!c.waitingSince && agora - +c.waitingSince >= ESPERA_MS;

/** Devolve uma conversa vencida e retorna como ela ficou. `null`: não venceu, ou alguém da equipe agiu no mesmo instante. */
export async function devolverAoRobo(conv: any, db: any = prisma, agora = Date.now()): Promise<any | null> {
    if (!esperaVencida(conv, agora)) return null;
    const r = await db.waConversation.updateMany({ where: { id: conv.id, version: conv.version, mode: 'WAITING_HUMAN', assignedTo: null }, data: { mode: 'AI_ACTIVE', assignedAt: null, waitingSince: null, version: { increment: 1 } } });
    if (r.count !== 1) return null;
    // O robô também guarda que a pessoa espera atendente: recomeça do menu, como na devolução feita pela equipe.
    if (conv.phone) await db.waBotSession.updateMany({ where: { phone: conv.phone, step: { startsWith: 'HUMAN_' } }, data: { step: 'MENU', data: {} } });
    await db.auditLog.create({ data: { userId: ROBO.id, userName: ROBO.name, action: 'WA_BOT_RETURN_24H', entity: 'WA_CONVERSATION', entityId: conv.id, details: JSON.stringify({ esperavaDesde: conv.waitingSince }) } }).catch(() => { /* a trilha não impede o atendimento */ });
    await aoMudarAtendimento(db, conv.id, 'WA_RETURN_TO_AI', ROBO.id).catch((e: any) => console.error('[Robô] painel:', e?.message));
    const nova = await db.waConversation.findUnique({ where: { id: conv.id } });
    publish('conversation.updated', { conversation: nova });
    return nova;
}

let varrendo = false;
/** Passa na fila inteira para o painel mostrar só quem ainda espera dentro do prazo. */
export async function varrerFila(db: any = prisma, agora = Date.now()): Promise<number> {
    if (varrendo) return 0; varrendo = true;
    try {
        const vencidas = await db.waConversation.findMany({ where: { mode: 'WAITING_HUMAN', assignedTo: null, waitingSince: { lte: new Date(agora - ESPERA_MS) } }, orderBy: { waitingSince: 'asc' }, take: 200 });
        let n = 0; for (const c of vencidas) if (await devolverAoRobo(c, db, agora)) n++;
        if (n) console.log(`[Robô] ${n} conversa(s) sem atendente há 24 horas voltaram para o robô`);
        return n;
    } finally { varrendo = false; }
}
