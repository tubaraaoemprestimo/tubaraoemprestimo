/**
 * Portão de entrada do robô do WhatsApp: decide se uma mensagem recebida pode ser respondida.
 *
 * Regras (pedido do proprietário, 17/12/2026):
 *  - Só responde conversa individual iniciada pela pessoa. Nunca grupo, Status (status@broadcast),
 *    lista de transmissão, canal (newsletter) ou qualquer outro tipo de chat.
 *  - Não conversa com outro robô/IA: mensagem com botões/lista/template, texto típico de atendimento
 *    automático, resposta instantânea repetida ou o mesmo texto repetido → silencia o número por 24 h.
 *  - Rajada (álbum de fotos, várias mensagens no mesmo segundo) recebe no máximo uma resposta.
 * Silenciado não perde nada: a mensagem continua registrada na Central para a equipe.
 */
import { prisma } from './prisma';

const pn = (j: unknown) => (typeof j === 'string' && /^\d{10,15}@s\.whatsapp\.net$/.test(j) ? j.split('@')[0] : null);

/** Número do remetente SOMENTE quando o chat é individual (s.whatsapp.net ou @lid). */
export function directChatPhone(k: any): string | null {
    const jid = typeof k?.remoteJid === 'string' ? k.remoteJid : '';
    if (jid.endsWith('@s.whatsapp.net')) return pn(jid);
    if (jid.endsWith('@lid')) return pn(k.remoteJidAlt) || pn(k.senderPn);
    return null; // @g.us, status@broadcast, @broadcast, @newsletter, @call…
}

const unwrap = (m: any): any => m?.ephemeralMessage?.message ?? m?.viewOnceMessage?.message ?? m?.viewOnceMessageV2?.message ?? m?.documentWithCaptionMessage?.message ?? m;
// Pessoas não mandam estes formatos pelo app comum: vêm de sistemas automáticos.
const AUTOMATED_TYPES = ['buttonsMessage', 'listMessage', 'templateMessage', 'interactiveMessage', 'pollCreationMessage', 'pollCreationMessageV2', 'pollCreationMessageV3', 'productMessage', 'orderMessage'];
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const BOT_TEXT = [
    /\b(mensagem|resposta|atendimento) (automatica|automatico|automatizad[oa])\b/,
    /\bassistente virtual\b|\bchat ?bot\b|\binteligencia artificial\b/,
    /\bsou (um|uma|o|a) (robo|bot|ia|assistente)\b/,
    /\b(digite|responda|envie|escolha) (com )?(o numero|apenas o numero|a opcao|uma das opcoes|uma opcao)\b/,
    /\b(selecione|escolha) (uma|a) (das )?opc(ao|oes)\b/,
    /\bopcao invalida\b|\bnao entendi sua (mensagem|resposta)\b/,
];

/** Sinal de que quem escreveu é um sistema automático (outro robô/IA). Retorna o motivo ou null. */
export function automatedSignal(message: unknown): string | null {
    const m = unwrap(message);
    if (!m || typeof m !== 'object') return null;
    const t = AUTOMATED_TYPES.find(k => (m as any)[k]);
    if (t) return `formato automático (${t})`;
    const raw = String((m as any).conversation ?? (m as any).extendedTextMessage?.text ?? (m as any).imageMessage?.caption ?? '');
    if (!raw) return null;
    const text = norm(raw);
    if (BOT_TEXT.some(r => r.test(text))) return 'texto de atendimento automático';
    // Menu numerado (3+ linhas "1." "2 -" "3️⃣"): típico de outro robô.
    if ((raw.match(/^\s*(\d{1,2}\s*[.)\-–:]|\d️?⃣)/gm) || []).length >= 3) return 'menu numerado de outro robô';
    return null;
}

// ponytail: um processo PM2; reinício zera só o controle de rajada/eco. O silêncio de 24 h fica no banco.
const lastReply = new Map<string, number>();
const fastEchoes = new Map<string, number>();
const recentTexts = new Map<string, { text: string; at: number }[]>();
const muted = new Map<string, number>();
const MUTE_MS = 24 * 3600_000, BURST_MS = 5_000, TEXT_BURST_MS = 1_500, ECHO_MS = 2_500, ECHO_LIMIT = 3, REPEAT_LIMIT = 3, REPEAT_WINDOW = 10 * 60_000;
const muteKey = (phone: string) => `wa_mute:${phone}`;

export function __resetInboundGuard() { lastReply.clear(); fastEchoes.clear(); recentTexts.clear(); muted.clear(); }

export async function isMuted(phone: string, now = Date.now(), db: any = prisma): Promise<boolean> {
    const mem = muted.get(phone);
    if (mem && mem > now) return true;
    const row = await Promise.resolve(db.systemSetting?.findUnique?.({ where: { key: muteKey(phone) } })).catch(() => null);
    const until = row?.value ? Date.parse(row.value) : NaN;
    if (Number.isFinite(until) && until > now) { muted.set(phone, until); return true; }
    return false;
}

export async function mute(phone: string, reason: string, now = Date.now(), db: any = prisma) {
    const until = new Date(now + MUTE_MS).toISOString();
    muted.set(phone, now + MUTE_MS);
    await Promise.resolve(db.systemSetting?.upsert?.({ where: { key: muteKey(phone) }, update: { value: until }, create: { key: muteKey(phone), value: until } })).catch(() => {});
    console.warn(`[EvoBot] robô silenciado 24h para final ${phone.slice(-4)}: ${reason}`);
}

/**
 * Antes de responder. `kind` = tipo do evento já interpretado (action = botão/opção). Retorna:
 *  - 'reply'  → pode responder;
 *  - 'skip'   → só registra (rajada: álbum/várias mídias logo após a resposta);
 *  - 'muted'  → silenciado (outro robô/IA ou eco).
 */
export async function inboundVerdict(phone: string, message: unknown, kind: string, text: string, now = Date.now(), db: any = prisma, requestedUpload = false): Promise<'reply' | 'skip' | 'muted'> {
    if (await isMuted(phone, now, db)) return 'muted';
    if (kind !== 'action') {
        const sig = automatedSignal(message);
        if (sig) { await mute(phone, sig, now, db); return 'muted'; }
        // Fotos pedidas pelo formulário não são eco, mesmo quando chegam em álbum.
        if (requestedUpload && kind === 'media') { fastEchoes.delete(phone); return 'reply'; }
        // Eco: respostas instantâneas repetidas depois da nossa = máquina conversando com máquina.
        const last = lastReply.get(phone) ?? 0;
        const echoes = last && now - last < ECHO_MS ? (fastEchoes.get(phone) ?? 0) + 1 : 0;
        fastEchoes.set(phone, echoes);
        if (echoes >= ECHO_LIMIT) { await mute(phone, 'respostas instantâneas repetidas', now, db); return 'muted'; }
        // Mesmo texto repetido em sequência.
        // (Mesmo texto repetido em sequência; só textos longos — "menu", "oi" repetidos são de pessoas.)
        const t = norm(text).trim();
        if (t.length >= 15) {
            const list = (recentTexts.get(phone) ?? []).filter(x => now - x.at < REPEAT_WINDOW);
            list.push({ text: t, at: now });
            recentTexts.set(phone, list.slice(-10));
            if (list.filter(x => x.text === t).length >= REPEAT_LIMIT) { await mute(phone, 'mesma mensagem repetida', now, db); return 'muted'; }
        }
        // Rajada: fotos/vídeos em sequência logo após a resposta não geram um menu por arquivo.
        // Textos colados no mesmo segundo também: ninguém lê e responde em 1,5 s.
        if (last && now - last < (kind === 'media' ? BURST_MS : TEXT_BURST_MS)) return 'skip';
    }
    if (lastReply.size > 5000) for (const [k, v] of lastReply) if (now - v > REPEAT_WINDOW) { lastReply.delete(k); fastEchoes.delete(k); recentTexts.delete(k); }
    return 'reply';
}

/** Marca que o robô respondeu agora (base do controle de rajada e de eco). */
export function markReplied(phone: string, now = Date.now()) { lastReply.set(phone, now); }
