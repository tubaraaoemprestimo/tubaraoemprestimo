import webpush from 'web-push';
import { prisma } from './prisma';

/** Transporte único do Web Push. Endereço, chaves e conteúdo não vão para o log. */
const chaves = () => ({ publica: process.env.VAPID_PUBLIC_KEY || '', privada: process.env.VAPID_PRIVATE_KEY || '' });
export const pushLigado = () => !!chaves().publica && !!chaves().privada;
let configurada = '';
function configurar() {
    const { publica, privada } = chaves();
    if (configurada === publica + privada) return;
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@tubarao.com', publica, privada); configurada = publica + privada;
}

export type Inscricao = { id: string; userId?: string; endpoint: string; p256dh: string; auth: string };
export type ResultadoPush = { resultado: 'ACEITO' | 'EXPIRADA' | 'FALHOU' | 'INDETERMINADO'; codigo: string | null };

/** O site usa rota com #. Endereço antigo sem # abriria uma página que não existe. */
export const rotaDoApp = (v: unknown) => { const s = typeof v === 'string' ? v : ''; return /^\/(client|admin|wizard|partner)(\/|\?|$)/.test(s) ? `/#${s}` : s; };
const dados = (d: any) => { const s = { ...(d || {}) }; for (const k of ['link', 'url']) if (s[k]) s[k] = rotaDoApp(s[k]); return s; };

export async function enviarWebPush(i: Inscricao, p: { title: string; body: string; data?: Record<string, any>; image?: string }, opcoes: { ttl?: number } = {}): Promise<ResultadoPush> {
    if (!pushLigado()) return { resultado: 'FALHOU', codigo: 'PUSH_DESLIGADO' };
    // Registro antigo do Firebase não tem as chaves do Web Push: não é um destino válido.
    if (!i.p256dh || !i.auth || !/^https:\/\//.test(i.endpoint)) return { resultado: 'FALHOU', codigo: 'INSCRICAO_INVALIDA' };
    try {
        configurar();
        await webpush.sendNotification({ endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } },
            JSON.stringify({ title: p.title, body: p.body, icon: '/icon-192.png', badge: '/badge-72.png', ...(p.image ? { image: p.image } : {}), data: dados(p.data), timestamp: Date.now() }), { TTL: opcoes.ttl ?? 3600, urgency: 'high', timeout: 15_000 });
        return { resultado: 'ACEITO', codigo: null };
    } catch (e: any) {
        const s = Number(e?.statusCode) || 0;
        if (s === 404 || s === 410) return { resultado: 'EXPIRADA', codigo: `HTTP_${s}` };
        if (s >= 400 && s < 500) return { resultado: 'FALHOU', codigo: `HTTP_${s}` };
        // Sem resposta clara do provedor: pode ter saído.
        if (s || /timeout|socket|ECONN|ETIMEDOUT/i.test(`${e?.code || ''} ${e?.message || ''}`)) return { resultado: /ECONNREFUSED|ENOTFOUND/.test(e?.code || '') ? 'FALHOU' : 'INDETERMINADO', codigo: s ? `HTTP_${s}` : 'SEM_RESPOSTA' };
        return { resultado: 'FALHOU', codigo: 'INSCRICAO_INVALIDA' };
    }
}

/**
 * Inscrições que podem receber o aviso destas contas. O mesmo navegador pode ter ficado ligado a mais de uma conta:
 * vale só o vínculo mais recente, para o aviso de uma pessoa não aparecer no aparelho de outra.
 */
export async function inscricoesDe(where: any, db: any = prisma): Promise<(Inscricao & { userId: string })[]> {
    const campos = { id: true, userId: true, endpoint: true, p256dh: true, auth: true }, minhas = await db.pushSubscription.findMany({ where: { ...where, p256dh: { not: '' }, auth: { not: '' } }, select: campos });
    if (!minhas.length) return [];
    const todas = await db.pushSubscription.findMany({ where: { endpoint: { in: [...new Set(minhas.map((s: any) => s.endpoint))] } }, select: { id: true, endpoint: true, createdAt: true }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    const dono = new Map<string, string>(); for (const s of todas) if (!dono.has(s.endpoint)) dono.set(s.endpoint, s.id);
    return minhas.filter((s: any) => dono.get(s.endpoint) === s.id);
}

export async function enviarParaInscricoes(where: any, p: { title: string; body: string; data?: Record<string, any> }) {
    const r = { sent: 0, failed: 0, expired: 0, total: 0 }, vencidas: string[] = [], subs = await inscricoesDe(where); r.total = subs.length;
    for (const s of subs) { const x = await enviarWebPush(s, p); if (x.resultado === 'ACEITO') r.sent++; else { r.failed++; if (x.resultado === 'EXPIRADA') vencidas.push(s.id); } }
    if (vencidas.length) { await prisma.pushSubscription.deleteMany({ where: { id: { in: vencidas } } }); r.expired = vencidas.length; }
    return r;
}

/** O navegador passa a valer só para a conta que está usando agora. As chaves precisam ser as mesmas: saber o endereço não basta. */
export async function registrarInscricao(userId: string, i: { endpoint: string; p256dh: string; auth: string; userAgent: string | null }) {
    return prisma.$transaction(async (tx: any) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`push:${i.endpoint}`}))`;
        await tx.pushSubscription.deleteMany({ where: { endpoint: i.endpoint, p256dh: i.p256dh, auth: i.auth, userId: { not: userId } } });
        const minhas = await tx.pushSubscription.findMany({ where: { userId, endpoint: i.endpoint }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true } });
        const dados = { p256dh: i.p256dh, auth: i.auth, userAgent: i.userAgent };
        if (!minhas.length) return { id: (await tx.pushSubscription.create({ data: { userId, endpoint: i.endpoint, ...dados } })).id as string, nova: true };
        await tx.pushSubscription.update({ where: { id: minhas[0].id }, data: dados });
        if (minhas.length > 1) await tx.pushSubscription.deleteMany({ where: { id: { in: minhas.slice(1).map((m: any) => m.id) } } });
        return { id: minhas[0].id as string, nova: false };
    });
}
