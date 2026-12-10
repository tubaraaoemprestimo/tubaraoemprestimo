import axios from 'axios';
import { whaileysEnabled, whaileysSend, whaileysInstanceKey, type Button } from './whaileys';
import { evoButtonsEnabled, evoButtonsInstanceKey, evoButtonsSend, getButtonsEngine, type ButtonsEngine } from './evoButtons';

/**
 * Envio de WhatsApp do sistema: notificações, cobranças, lembretes, avisos a admin e campanhas saem pelo número
 * de botões (motor Whaileys). Exceção: resposta a quem escreveu no número principal (Evolution) sai pelo próprio
 * número principal (sendViaEvolution), para a pessoa receber a resposta na mesma conversa.
 *
 * Cadência anti-bloqueio: uma fila única, com intervalo aleatório entre envios (padrão 3–8 s,
 * WA_SEND_MIN_GAP_MS / WA_SEND_MAX_GAP_MS). Rajadas (campanha, cobrança em lote) viram uma fila
 * espaçada em vez de dezenas de mensagens no mesmo segundo.
 *
 * O motor Whaileys envia só texto, botões e listas. Mídia vira texto com o link (o cliente abre no app).
 */

/** Normaliza telefone BR para formato internacional (55DDXXXXXXXXX). */
export function normalizePhoneBR(phone: string): string {
    if (!phone) return '';
    let number = phone.replace(/\D/g, '');
    while (number.startsWith('0')) number = number.substring(1);
    if (!number.startsWith('55')) {
        if (number.length === 13) number = number.slice(-11);
        else if (number.length === 12) number = number.slice(-10);
        if (number.length >= 10 && number.length <= 11) number = '55' + number;
    }
    return number;
}

const MIN_GAP = () => Math.max(0, Number(process.env.WA_SEND_MIN_GAP_MS ?? 3000));
const MAX_GAP = () => Math.max(MIN_GAP(), Number(process.env.WA_SEND_MAX_GAP_MS ?? 8000));
const jitter = () => MIN_GAP() + Math.floor(Math.random() * (MAX_GAP() - MIN_GAP() + 1));

// Fila única: cada envio espera o anterior terminar + intervalo aleatório.
let queue: Promise<unknown> = Promise.resolve();
let lastSentAt = 0;
let pending = 0;
const MAX_PENDING = 2000; // proteção de memória se o motor ficar fora do ar com muita coisa na fila

function enqueue<T>(job: () => Promise<T>): Promise<T> {
    pending++;
    const run = queue.then(async () => {
        const wait = lastSentAt ? Math.max(0, lastSentAt + jitter() - Date.now()) : 0;
        if (wait) await new Promise(r => setTimeout(r, wait));
        try { return await job(); } finally { lastSentAt = Date.now(); pending--; }
    });
    queue = run.catch(() => undefined);
    return run;
}

/** Só para testes. */
export function __resetSendQueue() { queue = Promise.resolve(); lastSentAt = 0; pending = 0; }

type Origin = 'AUTOMACAO' | 'IA';

async function record(number: string, text: string, messageId: string, origin: Origin, engine: ButtonsEngine = 'whaileys') {
    // Central WhatsApp: a mensagem automática aparece no histórico da conversa do número de botões ativo.
    const { ingestMessage } = await import('./inbox');
    await ingestMessage({
        externalId: String(messageId), remoteJid: `${number}@s.whatsapp.net`, phone: number, fromMe: true, pushName: null,
        type: 'text', text: text.slice(0, 8000), mediaMime: null, mediaName: null, quotedExternalId: null,
        timestamp: new Date(), source: 'api', statusRaw: 'SENT',
    }, { instance: engine === 'evolution' ? evoButtonsInstanceKey() : whaileysInstanceKey(), origin });
}

/**
 * Envia texto (com botões opcionais) pelo motor oficial de botões configurado (Whaileys ou Evolution V2).
 * Retorna false sem lançar erro: quem chama segue o fluxo (e-mail, push etc.).
 */
export async function sendWhatsAppMessage(to: string, message: string, opts: { origin?: Origin; buttons?: Button[] } = {}): Promise<boolean> {
    if (!to || !message) { console.log('[WhatsApp] Telefone ou mensagem vazia, ignorando'); return false; }
    const engine = await getButtonsEngine();
    const ready = engine === 'evolution' ? evoButtonsEnabled() : whaileysEnabled();
    if (!ready) { console.log(`[WhatsApp] Motor de botões (${engine}) não configurado`); return false; }
    const number = normalizePhoneBR(to);
    if (number.length < 12) { console.log(`[WhatsApp] Número inválido após normalizar (final ${String(to).replace(/\D/g, '').slice(-4)})`); return false; }
    if (pending >= MAX_PENDING) { console.error('[WhatsApp] Fila cheia, envio descartado'); return false; }
    try {
        const text = message.slice(0, 4000);
        const buttons = opts.buttons?.slice(0, 3);
        const send = engine === 'evolution' ? evoButtonsSend : whaileysSend;
        const r = await enqueue(() => send(number, buttons?.length ? { text, buttons } : { text }));
        console.log(`[WhatsApp] ✅ Enviado via ${engine} (final ${number.slice(-4)})`);
        record(number, text, r.messageId, opts.origin || 'AUTOMACAO', engine).catch((e: any) => console.error('[WhatsApp] falha ao gravar na Central:', e?.message));
        return true;
    } catch (error: any) {
        console.error(`[WhatsApp] ❌ Falha ao enviar via ${engine} (final ${number.slice(-4)}): ${error?.message}`);
        return false;
    }
}

/**
 * Resposta pelo número principal (Evolution), na mesma fila espaçada. Sem fallback para o Whaileys:
 * falha ou timeout não gera segundo envio por outro número.
 */
export async function sendViaEvolution(cfg: { apiUrl: string; apiKey: string; instanceName: string }, to: string, message: string, origin: Origin = 'IA'): Promise<boolean> {
    const number = normalizePhoneBR(to);
    if (!message || number.length < 12 || !cfg?.apiUrl || !cfg.apiKey || !cfg.instanceName) return false;
    if (pending >= MAX_PENDING) { console.error('[WhatsApp] Fila cheia, envio descartado'); return false; }
    const text = message.slice(0, 4000);
    try {
        const resp = await enqueue(() => axios.post(`${cfg.apiUrl.replace(/\/+$/, '')}/message/sendText/${encodeURIComponent(cfg.instanceName)}`,
            { number, text, options: { delay: 1200, presence: 'composing', linkPreview: false } }, { headers: { apikey: cfg.apiKey }, timeout: 20000 }));
        console.log(`[WhatsApp] ✅ Enviado pelo número principal (final ${number.slice(-4)})`);
        const { recordOutgoing } = await import('./inbox');
        await recordOutgoing({ to: number, text, origin, response: resp.data });
        return true;
    } catch (error: any) {
        console.error(`[WhatsApp] ❌ Falha no número principal (final ${number.slice(-4)}): ${error?.response?.status || error?.message}`);
        return false;
    }
}

const LINK_LABEL: Record<string, string> = { document: '📄 Documento', image: '🖼️ Imagem' };

/**
 * O número de botões não envia arquivo: manda a legenda + link para abrir.
 * Link base64 (data:) não serve fora do app: nesse caso manda só a legenda e retorna false
 * (o chamador já tem o aviso "disponível no app" como alternativa).
 */
export async function sendWhatsAppMedia(to: string, mediaUrl: string, caption: string): Promise<boolean> {
    if (!to || !mediaUrl) return false;
    if (!/^https:\/\//i.test(mediaUrl)) return false;
    const kind = /\.pdf(\?|$)/i.test(mediaUrl) ? 'document' : 'image';
    const text = `${caption ? caption + '\n\n' : ''}${LINK_LABEL[kind]}: ${mediaUrl}`;
    return sendWhatsAppMessage(to, text);
}

export async function sendWhatsAppImage(to: string, imageUrl: string, caption: string): Promise<boolean> {
    return sendWhatsAppMedia(to, imageUrl, caption);
}
