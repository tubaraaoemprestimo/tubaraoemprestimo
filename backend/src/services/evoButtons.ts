import axios from 'axios';
import { createHash } from 'node:crypto';
import { type Card, type ButtonsStatus } from './waCard';

/**
 * Motor de WhatsApp por botões via Evolution V2 customizada (sendButtons / sendList / sendText).
 * Usa a instância configurada em EVO_PILOT_URL / EVO_PILOT_INSTANCE / EVO_PILOT_TOKEN / EVO_PILOT_WEBHOOK_SECRET.
 * É o único motor do WhatsApp por botões: autoatendimento, Central e disparos (cobranças, lembretes, avisos, campanhas).
 */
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
    return instance === evoButtonsInstanceKey();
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
    if (typeof id !== 'string' || !id) throw Object.assign(new Error('Evolution V2 não retornou ID da mensagem'), { semResposta: true });
    return id;
}

/** O pedido pode ter sido aceito, mas não houve confirmação (tempo esgotado, conexão caiu ou veio sem ID). */
export const envioSemResposta = (e: any): boolean => !!e?.semResposta || (!e?.response && ['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET'].includes(e?.code));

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
        const raw = e?.response?.data?.response?.message ?? e?.response?.data?.message ?? e?.message ?? 'rede';
        const msg = Array.isArray(raw) ? raw[0] : raw;
        throw Object.assign(new Error(`Evolution V2 indisponível (${typeof msg === 'string' ? msg : e?.response?.status || 'erro'})`), { semResposta: envioSemResposta(e) });
    }
}

export async function evoButtonsStatus(env: NodeJS.ProcessEnv = process.env): Promise<ButtonsStatus> {
    const { http, inst, rawInst } = client(env);
    const { data } = await http.get(`/instance/connectionState/${inst}`);
    const raw = data?.instance?.state;
    const state: ButtonsStatus['state'] = raw === 'open' ? 'open' : raw === 'connecting' ? 'connecting' : 'closed';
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

// Em connecting, a Evolution devolve o pedido em andamento e ignora um novo número.
// Não exibir um código de outra tentativa. A sessão WhatsApp nunca é encerrada aqui.
const pairingPhones = new Map<string, string>();
const pairingBusy = new Set<string>();
export async function evoButtonsConnect(phone?: string, env: NodeJS.ProcessEnv = process.env): Promise<ButtonsStatus> {
    const { http, inst } = client(env);
    if (phone && !/^55\d{10,11}$/.test(phone)) throw new Error('Número inválido');
    if (pairingBusy.has(inst)) throw new Error('Pareamento em andamento');
    pairingBusy.add(inst);
    try {
        const cur = await evoButtonsStatus(env);
        if (cur.state === 'open') { pairingPhones.delete(inst); return cur; }
        if (cur.state === 'closed') { pairingPhones.delete(inst); if (phone) pairingPhones.set(inst,phone); }
        const q = phone ? `?number=${encodeURIComponent(phone)}` : '';
        const { data } = await http.get(`/instance/connect/${inst}${q}`);
        if (!data || data.error) throw new Error('Pareamento indisponível');
        if (data.instance?.state === 'open') { pairingPhones.delete(inst); return {state:'open',qr:null,pairingCode:null,me:null}; }
        const pair = data.qrcode || data;
        const qr = typeof pair.base64 === 'string' && /^data:image\/png;base64,/.test(pair.base64) ? pair.base64 : null;
        const pairingCode = phone && pairingPhones.get(inst) === phone && typeof pair.pairingCode === 'string' && /^[a-zA-Z0-9]{8}$/.test(pair.pairingCode) ? pair.pairingCode : null;
        return { state:'connecting', qr, pairingCode, me:null };
    } finally { pairingBusy.delete(inst); }
}

export async function evoButtonsLogout(env: NodeJS.ProcessEnv = process.env): Promise<{ ok: boolean }> {
    const { http, inst } = client(env);
    await http.delete(`/instance/logout/${inst}`);
    return { ok: true };
}

const MAX_DOWNLOAD = 30 * 1024 * 1024;

// No webhook os bytes podem vir como base64, Uint8Array serializado ou Buffer JSON.
function mediaBytes(value: any): Buffer | undefined {
    if (typeof value === 'string') return Buffer.from(value, 'base64');
    if (!value || typeof value !== 'object') return undefined;
    const bytes = value.type === 'Buffer' ? value.data : Object.values(value);
    if (Array.isArray(bytes) && bytes.length === 32 && bytes.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) return Buffer.from(bytes);
}

export async function evoButtonsDownloadMedia(key: any, convertToMp4 = false, env: NodeJS.ProcessEnv = process.env, raw?: any): Promise<{ mimetype: string; data: string } | undefined> {
    if (!key?.id) return undefined;
    try {
        const m = raw?.ephemeralMessage?.message ?? raw?.viewOnceMessage?.message ?? raw?.viewOnceMessageV2?.message ?? raw?.documentWithCaptionMessage?.message ?? raw;
        const kind = ['imageMessage', 'documentMessage', 'videoMessage', 'audioMessage'].find(k => m?.[k]);
        const media = kind && m[kind];
        if (raw && !media) return undefined;
        const length = Number(media?.fileLength);
        if (length > MAX_DOWNLOAD) return undefined;
        let b64 = raw?.base64 || m?.base64 || media?.base64;
        let mime = media?.mimetype;
        if (!b64) {
            const { http, inst } = client(env);
            // A Evolution não persiste as mensagens: só a chave resulta em HTTP 400.
            // Não reenviar cabeçalhos, mensagens citadas, segredos do webhook nem miniaturas.
            const message: any = { key };
            if (kind) {
                const bytes = mediaBytes(media.mediaKey);
                if (bytes?.length !== 32) return undefined;
                const directPath = typeof media.directPath === 'string' && /^\/(?!\/)/.test(media.directPath) ? media.directPath : undefined;
                const url = typeof media.url === 'string' && media.url.startsWith('https://mmg.whatsapp.net/') ? media.url : undefined;
                if (!url && !directPath) return undefined;
                message.message = { [kind]: { mimetype: mime, mediaKey: Array.from(bytes), directPath, url, fileLength: media.fileLength } };
            }
            const { data } = await http.post(`/chat/getBase64FromMediaMessage/${inst}`, { message, convertToMp4 }, { timeout: 45000, maxContentLength: MAX_DOWNLOAD * 4 / 3 + 1024 * 1024 });
            b64 = data?.base64 || data?.media?.data;
            mime = data?.mimetype || data?.media?.mimetype || mime;
        }
        if (typeof b64 !== 'string') return undefined;
        const encoded = b64.replace(/^data:[^,]+;base64,/i, '').replace(/\s/g, '');
        if (!encoded || encoded.length > MAX_DOWNLOAD * 4 / 3 || /[^A-Za-z0-9+/=]/.test(encoded)) return undefined;
        const buf = Buffer.from(encoded, 'base64');
        if (!buf.length || buf.toString('base64').replace(/=+$/, '') !== encoded.replace(/=+$/, '')) return undefined;
        if (length > 0 && buf.length !== length) return undefined;
        if (media?.fileSha256 && !createHash('sha256').update(buf).digest().equals(mediaBytes(media.fileSha256) ?? Buffer.alloc(0))) return undefined;
        const mimetype = String(mime || 'application/octet-stream').split(';')[0].trim().toLowerCase().replace(/^image\/jpg$/, 'image/jpeg');
        if (kind === 'imageMessage' || mimetype.startsWith('image/')) {
            const valid = mimetype === 'image/jpeg' ? buf.subarray(0,3).equals(Buffer.from([255,216,255]))
                : mimetype === 'image/png' ? buf.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
                : mimetype === 'image/webp' ? buf.toString('ascii',0,4) === 'RIFF' && buf.toString('ascii',8,12) === 'WEBP'
                : /^image\/(heic|heif)$/.test(mimetype) && buf.toString('ascii',4,8) === 'ftyp';
            if (!valid) return undefined;
        }
        if (mimetype === 'application/pdf' && buf.toString('ascii',0,5) !== '%PDF-') return undefined;
        return { mimetype, data: encoded };
    } catch (e: any) {
        console.error('[EvoButtons] falha ao baixar mídia:', e?.response?.status || e?.code || 'indisponível');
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

/** Envio de cartões do sistema (alertas e painel admin pelo WhatsApp). */
export const activeButtonsSend = (to: string, card: Card) => evoButtonsSend(to, card);
