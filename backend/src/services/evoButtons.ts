import axios from 'axios';
import { prisma } from './prisma';
import { whaileysEnabled, whaileysInstanceKey, whaileysSend, type Card, type WhaileysStatus } from './whaileys';

/**
 * Motor de WhatsApp por botões via Evolution V2 customizada (sendButtons / sendList / sendText).
 * Usa a instância configurada em EVO_PILOT_URL / EVO_PILOT_INSTANCE / EVO_PILOT_TOKEN / EVO_PILOT_WEBHOOK_SECRET.
 * Convive com o Whaileys: cada número conectado responde na própria conversa, e o painel escolhe qual é o motor oficial
 * para disparos proativos (cobranças, lembretes, avisos e campanhas).
 */
export type ButtonsEngine = 'whaileys' | 'evolution';
const ENGINE_KEY = 'wa_buttons_engine';
const MAX_BODY = 980; // Evolution V2 aceita até 1024 caracteres no corpo interativo

export function evoButtonsInstance(env: NodeJS.ProcessEnv = process.env): string {
    return (env.EVO_PILOT_INSTANCE || 'tubarao-tecnico-v2').trim();
}

export function evoButtonsInstanceKey(env: NodeJS.ProcessEnv = process.env): string {
    return `evo:${evoButtonsInstance(env)}`;
}

export function evoButtonsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
    try {
        const u = new URL(env.EVO_PILOT_URL || '');
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
        if (!(u.protocol === 'https:' || (local && u.protocol === 'http:')) || u.username || u.password) return false;
        return Boolean(env.EVO_PILOT_INSTANCE?.trim() && env.EVO_PILOT_TOKEN?.trim() && (env.EVO_PILOT_WEBHOOK_SECRET || '').length >= 32);
    } catch { return false; }
}

export function isButtonsInstance(instance: string): boolean {
    return instance === whaileysInstanceKey() || instance === evoButtonsInstanceKey();
}

function client(env: NodeJS.ProcessEnv = process.env) {
    if (!evoButtonsEnabled(env)) throw new Error('Evolution V2 de botões não configurada no servidor');
    return {
        inst: encodeURIComponent(evoButtonsInstance(env)),
        rawInst: evoButtonsInstance(env),
        http: axios.create({
            baseURL: String(env.EVO_PILOT_URL).replace(/\/+$/, ''),
            headers: { apikey: String(env.EVO_PILOT_TOKEN), 'content-type': 'application/json' },
            timeout: 25000,
            maxRedirects: 0,
        }),
    };
}

function normalizeTo(to: string): string {
    const base = String(to || '').split('@')[0].split(':')[0].replace(/\D/g, '');
    if (base.length === 10 || base.length === 11) return `55${base}`;
    return base;
}

/** Divide textos longos (> 980 chars) para respeitar o limite de 1024 chars dos cards interativos V2. */
export function splitInteractiveBody(text: string, max = MAX_BODY): [string | null, string] {
    const clean = String(text || '').trim() || 'Selecione uma opção:';
    if (clean.length <= max) return [null, clean];
    const cut = clean.length - max;
    const nl = clean.indexOf('\n', cut);
    if (nl > 0 && nl < clean.length - 20) {
        const head = clean.slice(0, nl).trim();
        const tail = clean.slice(nl + 1).trim();
        if (head && tail && tail.length <= max) return [head, tail];
    }
    return [clean.slice(0, clean.length - max).trim(), clean.slice(-max).trim()];
}

function uniqueLabels(titles: string[]): string[] {
    const seen = new Set<string>();
    return titles.map((raw, idx) => {
        let label = (raw || `Opção ${idx + 1}`).trim().slice(0, 20) || `Opção ${idx + 1}`;
        if (seen.has(label.toLowerCase())) {
            const suffix = ` ${idx + 1}`;
            label = `${label.slice(0, 20 - suffix.length).trim()}${suffix}`;
        }
        seen.add(label.toLowerCase());
        return label;
    });
}

function extractId(data: any): string {
    const id = data?.key?.id;
    if (typeof id !== 'string' || !id) throw new Error('Evolution V2 não retornou ID da mensagem');
    return id;
}

export async function evoButtonsSend(to: string, card: Card, env: NodeJS.ProcessEnv = process.env): Promise<{ messageId: string }> {
    const { http, inst } = client(env);
    const number = normalizeTo(to);
    if (number.length < 10) throw new Error('Número inválido para envio WhatsApp');
    try {
        if (card.buttons?.length) {
            const btns = card.buttons.slice(0, 3);
            const labels = uniqueLabels(btns.map(b => b.title));
            const [head, body] = splitInteractiveBody(card.text);
            if (head) await http.post(`/message/sendText/${inst}`, { number, text: head.slice(0, 4000) });
            const { data } = await http.post(`/message/sendButtons/${inst}`, {
                number,
                description: body,
                buttons: btns.map((b, i) => ({ type: 'reply', id: String(b.id).slice(0, 256), displayText: labels[i] })),
            });
            return { messageId: extractId(data) };
        }
        if (card.sections?.length) {
            const [head, body] = splitInteractiveBody(card.text);
            if (head) await http.post(`/message/sendText/${inst}`, { number, text: head.slice(0, 4000) });
            let remaining = 10;
            const seenIds = new Set<string>();
            const sections = card.sections.slice(0, 10).map((s, si) => {
                const rows = (s.rows || []).filter(r => {
                    if (remaining <= 0 || !r?.id || seenIds.has(r.id)) return false;
                    seenIds.add(r.id); remaining--; return true;
                }).map((r, ri) => ({
                    title: (r.title || `Opção ${ri + 1}`).trim().slice(0, 24) || `Opção ${ri + 1}`,
                    rowId: String(r.id).slice(0, 256),
                    ...(r.description?.trim() ? { description: r.description.trim().slice(0, 72) } : {}),
                }));
                return { title: (s.title || `Menu ${si + 1}`).trim().slice(0, 24) || `Menu ${si + 1}`, rows };
            }).filter(s => s.rows.length > 0);
            if (!sections.length) {
                const { data } = await http.post(`/message/sendText/${inst}`, { number, text: body.slice(0, 4000) });
                return { messageId: extractId(data) };
            }
            const { data } = await http.post(`/message/sendList/${inst}`, {
                number,
                title: 'Tubarão Empréstimos',
                description: body,
                footerText: 'Toque para escolher ou envie o número',
                buttonText: (card.buttonText || 'Ver opções').trim().slice(0, 20) || 'Ver opções',
                sections,
            });
            return { messageId: extractId(data) };
        }
        const { data } = await http.post(`/message/sendText/${inst}`, { number, text: String(card.text || '').slice(0, 4000) });
        return { messageId: extractId(data) };
    } catch (e: any) {
        const msg = e?.response?.data?.response?.message?.[0] || e?.response?.data?.message || e?.message || 'rede';
        throw new Error(`Evolution V2 indisponível (${typeof msg === 'string' ? msg : e?.response?.status || 'erro'})`);
    }
}

export async function evoButtonsStatus(env: NodeJS.ProcessEnv = process.env): Promise<WhaileysStatus> {
    const { http, inst, rawInst } = client(env);
    const { data } = await http.get(`/instance/connectionState/${inst}`);
    const raw = data?.instance?.state;
    const state: WhaileysStatus['state'] = raw === 'open' ? 'open' : raw === 'connecting' ? 'connecting' : 'closed';
    let owner: string | null = null;
    if (state === 'open') {
        try {
            const list = (await http.get(`/instance/fetchInstances?instanceName=${inst}`)).data;
            const row = Array.isArray(list) ? list.find((i: any) => (i?.name || i?.instance?.instanceName) === rawInst) : null;
            owner = row?.ownerJid || row?.instance?.owner || null;
        } catch { /* owner opcional */ }
    }
    return { state, qr: null, pairingCode: null, me: owner ? { id: String(owner), lid: null } : null };
}

export async function evoButtonsConnect(phone?: string, env: NodeJS.ProcessEnv = process.env): Promise<WhaileysStatus> {
    const { http, inst } = client(env);
    const cur = await evoButtonsStatus(env).catch(() => ({ state: 'closed' as const, qr: null, pairingCode: null, me: null }));
    if (cur.state === 'open') return cur;
    if (phone && cur.state === 'connecting') {
        await http.delete(`/instance/logout/${inst}`).catch(() => {});
    }
    const q = phone ? `?number=${encodeURIComponent(phone)}` : '';
    const { data } = await http.get(`/instance/connect/${inst}${q}`);
    const qr = typeof data?.base64 === 'string' && /^data:image\/png;base64,/.test(data.base64) ? data.base64 : null;
    const pairingCode = typeof data?.pairingCode === 'string' && data.pairingCode ? data.pairingCode : null;
    return { state: data?.instance?.state === 'open' ? 'open' : 'connecting', qr, pairingCode, me: null };
}

export async function evoButtonsLogout(env: NodeJS.ProcessEnv = process.env): Promise<{ ok: boolean }> {
    const { http, inst } = client(env);
    await http.delete(`/instance/logout/${inst}`);
    return { ok: true };
}

export async function evoButtonsDownloadMedia(key: any, convertToMp4 = false, env: NodeJS.ProcessEnv = process.env): Promise<{ mimetype: string; data: string } | undefined> {
    if (!key?.id) return undefined;
    try {
        const { http, inst } = client(env);
        const { data } = await http.post(`/chat/getBase64FromMediaMessage/${inst}`, { message: { key }, convertToMp4 }, { timeout: 45000 });
        const b64 = data?.base64 || data?.media?.data;
        const mimetype = String(data?.mimetype || data?.media?.mimetype || 'application/octet-stream');
        if (typeof b64 !== 'string' || !b64) return undefined;
        return { mimetype, data: b64 };
    } catch (e: any) {
        console.error('[EvoButtons] falha ao baixar mídia:', e?.response?.status || e?.message);
        return undefined;
    }
}

export async function evoButtonsSendMedia(
    to: string,
    media: { kind: 'image' | 'video' | 'audio' | 'document'; base64: string; mimetype: string; fileName?: string },
    text: string,
    quoted?: { id: string; remoteJid: string } | null,
    env: NodeJS.ProcessEnv = process.env,
): Promise<{ messageId: string }> {
    const { http, inst } = client(env);
    const number = normalizeTo(to);
    const quotedPayload = quoted ? { quoted: { key: quoted } } : {};
    const { data } = media.kind === 'audio'
        ? await http.post(`/message/sendWhatsAppAudio/${inst}`, { number, audio: media.base64, ...quotedPayload }, { timeout: 60000 })
        : await http.post(`/message/sendMedia/${inst}`, { number, mediatype: media.kind, mimetype: media.mimetype, media: media.base64, fileName: media.fileName || undefined, caption: text || undefined, ...quotedPayload }, { timeout: 60000 });
    return { messageId: extractId(data) };
}

// ───────── Seletor de motor oficial (cache curto + persistência em system_settings) ─────────
let cachedEngine: { value: ButtonsEngine; until: number } | null = null;
export function __resetButtonsEngineCache() { cachedEngine = null; }

export async function getButtonsEngine(db: any = prisma): Promise<ButtonsEngine> {
    const now = Date.now();
    if (cachedEngine && cachedEngine.until > now) return cachedEngine.value;
    let pref: string | null = null;
    try { pref = (await db.systemSetting?.findUnique?.({ where: { key: ENGINE_KEY } }))?.value || null; } catch { /* banco indisponível em testes unitários */ }
    let value: ButtonsEngine = 'whaileys';
    if (pref === 'evolution' && evoButtonsEnabled()) value = 'evolution';
    else if (pref === 'whaileys' && whaileysEnabled()) value = 'whaileys';
    else if (whaileysEnabled()) value = 'whaileys';
    else if (evoButtonsEnabled()) value = 'evolution';
    cachedEngine = { value, until: now + 10_000 };
    return value;
}

export async function setButtonsEngine(engine: ButtonsEngine, actor: { id: string; name: string }, db: any = prisma): Promise<ButtonsEngine> {
    if (engine !== 'evolution' && engine !== 'whaileys') throw new Error('Motor inválido');
    if (engine === 'evolution' && !evoButtonsEnabled()) throw new Error('Evolution V2 não está configurada no servidor');
    if (engine === 'whaileys' && !whaileysEnabled()) throw new Error('Whaileys não está configurado no servidor');
    await db.systemSetting.upsert({ where: { key: ENGINE_KEY }, update: { value: engine }, create: { key: ENGINE_KEY, value: engine } });
    cachedEngine = { value: engine, until: Date.now() + 10_000 };
    await db.auditLog.create({
        data: { userId: actor.id, userName: actor.name, action: 'WA_BUTTONS_ENGINE_CHANGED', entity: 'WHATSAPP', entityId: engine, details: `motor_oficial=${engine}` },
    }).catch(() => {});
    return engine;
}

export async function activeButtonsInstanceKey(force?: ButtonsEngine, db: any = prisma): Promise<string> {
    const eng = force || await getButtonsEngine(db);
    return eng === 'evolution' ? evoButtonsInstanceKey() : whaileysInstanceKey();
}

export async function activeButtonsSend(to: string, card: Card, force?: ButtonsEngine, db: any = prisma): Promise<{ messageId: string }> {
    const eng = force || await getButtonsEngine(db);
    return eng === 'evolution' ? evoButtonsSend(to, card) : whaileysSend(to, card);
}
