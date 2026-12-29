import { prisma } from './prisma';
import { isInfinitePayConfigured } from './infinitepay/infinitepayClient';
import type { Button } from './waCard';

/**
 * Assuntos do atendimento por botões, na ordem do que mais se pergunta no WhatsApp
 * (análise de 26/11/2026 sobre ~7.300 mensagens): novo empréstimo 486, andamento 163,
 * comprovante 142, app/senha 87, pix 80, falar com atendente 67, quitação 58, documentos 58,
 * atraso/renegociação 29, horário 26, saldo 22, contrato 22, limpa nome 12, cobrança indevida 10.
 * Sem IA: respostas fixas + ações do próprio sistema; o que não se resolve vai para a fila humana.
 */
export type Topic = { id: string; title: string; description: string };
export const TOPICS: Topic[] = [
    { id: 'help:payment', title: '💸 Pagamento e Pix', description: 'Chave Pix, link, já paguei' },
    { id: 'help:request', title: '📋 Minha solicitação', description: 'Andamento, documentos' },
    { id: 'help:debt', title: '🧮 Dívida e quitação', description: 'Quanto devo, quitar, atraso' },
    { id: 'help:app', title: '📱 App, senha e cadastro', description: 'Acesso ao aplicativo' },
    { id: 'help:contract', title: '📄 Contrato e extrato', description: 'Contrato, recibos' },
    { id: 'help:dispute', title: '⚖️ Cobrança indevida', description: 'Não reconheço / já paguei' },
    { id: 'help:info', title: '🕘 Horário e contato', description: 'Atendimento e endereço' },
    { id: 'help:human', title: '👤 Falar com atendente', description: 'Pessoa da equipe' },
];

export const HUMAN_TOPICS: Button[] = [
    { id: 'hum:Solicitação', title: '📋 Solicitações' },
    { id: 'hum:Dívida', title: '🧮 Cálculo da dívida' },
    { id: 'hum:Quitação', title: '✅ Quitação' },
    { id: 'hum:Renegociação', title: '🤝 Renegociar/atraso' },
    { id: 'hum:Pagamento', title: '💸 Pagamento/comprovante' },
    { id: 'hum:Cobrança indevida', title: '⚖️ Cobrança indevida' },
    { id: 'hum:App', title: '📱 App/senha' },
    { id: 'hum:Outro', title: '💬 Outro assunto' },
];

export const APP_URL = (process.env.APP_PUBLIC_URL || 'https://www.tubaraoemprestimo.com.br').replace(/\/+$/, '');

/** Com a cobrança online ligada não se passa chave solta: ela aceita qualquer valor. O caminho é o link, de valor fechado. */
export async function pixKey(db: any = prisma): Promise<string | null> {
    if (isInfinitePayConfigured()) return null;
    const row = await db.systemSetting.findUnique({ where: { key: 'pix_key' } }).catch(() => null);
    return row?.value || null;
}

/** Horário de atendimento humano: seg–sex 9h–18h, sáb 9h–13h (Brasília). */
export function inBusinessHours(now = new Date()) {
    const sp = new Date(now.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
    const d = sp.getDay(), h = sp.getHours() + sp.getMinutes() / 60;
    return (d >= 1 && d <= 5 && h >= 9 && h < 18) || (d === 6 && h >= 9 && h < 13);
}

export const INFO_TEXT = '🕘 *Atendimento humano*\nSegunda a sexta: 9h às 18h\nSábado: 9h às 13h\n\n🤖 Por aqui (botões) você é atendido *24 horas*: dívida, pagamento, solicitações e documentos.\n\n🌐 App: ' + APP_URL;

export const APP_TEXT = `📱 *App Tubarão*\n${APP_URL}\n\n• *Esqueci a senha*: toque em *🔑 Esqueci a senha* aqui embaixo e eu mando o link no seu e-mail (no app: "Esqueci minha senha" na tela de login).\n• *Primeiro acesso*: use o mesmo botão com o e-mail do cadastro para criar a sua senha.\n• Não lembra o e-mail? Toque em *Falar com atendente*.`;

export const OWNER_ALERT_PHONE = '5511915712203';

export async function resolveOwnerAlertPhone(db: any = prisma): Promise<string> {
    const raw = process.env.WA_OWNER_ALERT_PHONE
        || process.env.WA_BOT_ALERT_PHONE
        || (await Promise.resolve(db?.systemSetting?.findUnique?.({ where: { key: 'admin_phone' } })).catch(() => null))?.value
        || OWNER_ALERT_PHONE;
    let digits = String(raw || '').replace(/\D/g, '');
    if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
    return /^55\d{10,11}$/.test(digits) ? digits : OWNER_ALERT_PHONE;
}

export async function notifyOwnerAttendant(
    p: { phone: string; topic: string; detail?: string | null; name?: string | null },
    db: any = prisma,
) {
    try {
        const ownerPhone = await resolveOwnerAlertPhone(db);
        let clientPhone = String(p.phone || '').replace(/\D/g, '');
        if (clientPhone.length === 10 || clientPhone.length === 11) clientPhone = `55${clientPhone}`;
        if (!ownerPhone || ownerPhone === clientPhone) return;
        const { sendWhatsAppMessage } = await import('./whatsapp');
        const lines = [
            '👤 *Cliente pediu atendente no WhatsApp*',
            '',
            `• Cliente: *${(p.name || 'Cliente WhatsApp').slice(0, 80)}*`,
            `• WhatsApp: +${clientPhone} (https://wa.me/${clientPhone})`,
            `• Assunto: *${String(p.topic || 'Atendimento').slice(0, 60)}*`,
        ];
        if (p.detail) lines.push(`• Mensagem: _${String(p.detail).slice(0, 350)}_`);
        lines.push('', `🖥️ Central: ${APP_URL}/#/admin/ai-hub?tab=conversations`);
        await sendWhatsAppMessage(ownerPhone, lines.join('\n'), { origin: 'AUTOMACAO' });
    } catch (e: any) {
        console.error('[WaHelp] falha ao avisar proprietário:', e?.message);
    }
}

/**
 * Pedido de atendimento humano: fila + aviso aos admins e WhatsApp direto ao proprietário (5511915712203).
 * Fora do horário avisa quando será respondido.
 */
export async function requestAttendant(phone: string, topic: string, detail: string | null, who: { userId: string | null; name?: string | null }, db: any = prisma, now = new Date()) {
    const t = topic.slice(0, 40), d = (detail || '').slice(0, 500);
    await db.notification.create({ data: { title: `👤 Atendimento pedido: ${t}`, message: `${who.name || 'Cliente'} (WhatsApp ***${phone.slice(-4)})${d ? `: ${d}` : ''}`, type: 'WARNING' } }).catch(() => {});
    await db.auditLog.create({ data: { userId: who.userId || 'system', userName: who.name || 'WhatsApp', action: 'WA_BOT_HUMAN_REQUESTED', entity: 'WA_BOT', entityId: phone.slice(-4), details: `${t}${d ? ` — ${d}` : ''}` } }).catch(() => {});
    try { const { sendPushToRole } = await import('../routes/push'); await sendPushToRole('ADMIN', `👤 Atendente: ${t}`, `${who.name || 'Cliente'} pediu atendimento pelo WhatsApp`); } catch { /* push não bloqueia */ }
    // Fila humana da Central (o atendente vê e responde pelo painel).
    try { const { queueHuman } = await import('./waBotInbox'); await queueHuman(phone, t, db); } catch { /* central indisponível não bloqueia */ }
    // Aviso automático no WhatsApp do proprietário (5511915712203).
    await notifyOwnerAttendant({ phone, topic: t, detail: d, name: who.name }, db);
    return inBusinessHours(now);
}
