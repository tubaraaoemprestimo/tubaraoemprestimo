import { type BotEvent } from './waCard';
import { activeButtonsSend } from './evoButtons';
import { phonesMatch } from './waClientPortal';

const reasons = {
    human: 'Pedido de atendimento humano', card: 'Menção a carteirinha',
    certificate: 'Menção a atestado', pix: 'Pedido ou menção a Pix',
};
type Reason = keyof typeof reasons;
const cooldown = 30 * 60_000;
// ponytail: um processo PM2; reiniciar zera o intervalo. Em cluster, usar armazenamento compartilhado.
const recent = new Map<string, number>();

function classify(ev: BotEvent): Reason[] {
    if (ev.kind === 'action') {
        if (ev.id === 'help:human' || ev.id.startsWith('hum:')) return ['human'];
        if (ev.id === 'pay:key' || ev.id === 'svc:LOANS') return ['pix'];
        return [];
    }
    const raw = ev.kind === 'text' ? ev.text : ev.kind === 'media' ? ev.caption : null;
    if (typeof raw !== 'string') return [];
    const text = raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const result: Reason[] = [];
    if (/\batendentes?\b|\batendimento humano\b|\bfalar com (?:um |uma |o |a )?(?:humano|pessoa|alguem)\b/.test(text)) result.push('human');
    if (/\bcartei?rinha(?:s)?\b/.test(text)) result.push('card');
    if (/\batestados?\b/.test(text)) result.push('certificate');
    if (/\bpix\b/.test(text)) result.push('pix');
    return result;
}

/** Nome do cliente pelo cadastro (telefone equivalente); senão o nome do perfil do WhatsApp. */
async function whoIs(phone: string, pushName: string | null | undefined, db: any): Promise<string> {
    try {
        const rows = await db.customer.findMany({ where: { phone: { contains: phone.slice(-4) } }, select: { name: true, phone: true }, take: 50 });
        const hit = (rows || []).find((r: any) => r?.name && phonesMatch(phone, r.phone));
        if (hit) return `*${String(hit.name).slice(0, 80)}* (cliente cadastrado)`;
    } catch { /* sem cadastro: usa o nome do WhatsApp */ }
    return pushName ? `*${pushName.slice(0, 80)}* (nome no WhatsApp, sem cadastro encontrado)` : 'não identificado (sem cadastro)';
}

export async function alertFromMessage(
    ev: BotEvent, phone: string,
    send: (to: string, card: { text: string }) => Promise<unknown> = activeButtonsSend,
    now = Date.now(),
    who: { pushName?: string | null; db?: any } = {},
) {
    const to = process.env.WA_OWNER_ALERT_PHONE ?? process.env.WA_BOT_ALERT_PHONE ?? '';
    if (!/^55\d{10,11}$/.test(to) || to === phone) return;
    const fresh = classify(ev).filter(k => (recent.get(`${phone}:${k}`) ?? 0) <= now);
    if (!fresh.length) return;
    if (recent.size >= 5000) for (const [key, expiry] of recent) if (expiry <= now) recent.delete(key);
    for (const k of fresh) recent.set(`${phone}:${k}`, now + cooldown);
    const central = 'Central: https://www.tubaraoemprestimo.com.br/#/admin/ai-hub?tab=conversations';
    const motivo = fresh.map(k => reasons[k]).join('; ');
    // Nunca transcreve a mensagem, chave Pix, documento ou informação de saúde.
    // Pedido de atendente: o dono precisa saber QUEM chamou (nome + número para responder).
    // Demais motivos: só o final do número.
    const text = fresh.includes('human')
        ? [
            '👤 *Cliente quer falar com atendente*', motivo,
            `• Cliente: ${await whoIs(phone, who.pushName, who.db ?? (await import('./prisma')).prisma)}`,
            `• WhatsApp: +${phone} — https://wa.me/${phone}`, central,
        ].join('\n')
        : ['Atendimento pelo WhatsApp de botões', motivo, `Cliente: final ${phone.slice(-4)}`, central].join('\n');
    try { await send(to, { text }); }
    catch { for (const k of fresh) recent.delete(`${phone}:${k}`); console.error('[WaAlert] Falha no envio pela instância de botões.'); }
}
