import { prisma as padrao } from './prisma';
import { isInfinitePayConfigured } from './infinitepay/infinitepayClient';

/**
 * Para onde vai um Pix manual. Única fonte: a configuração gravada pela administração (chave, tipo e recebedor, os três).
 * Não há chave de reserva no código: sem configuração válida não sai chave, QR, copia e cola nem e-mail, e a equipe é avisada.
 * Com a cobrança online ligada nenhuma chave solta é entregue: ela aceitaria qualquer valor.
 */
export type MotivoSemPix = 'AUTOMATICO' | 'AUSENTE' | 'INVALIDA' | 'DIVERGENTE' | 'INDISPONIVEL';
export type RecebedorPix = { ok: boolean; chave?: string; tipo?: string; recebedor?: string; motivo?: MotivoSemPix };
export const SEM_PIX = { error: 'O pagamento por Pix manual está indisponível agora. Fale com a equipe pelo atendimento. Nada foi cobrado.', code: 'PIX_INDISPONIVEL' };

const TIPOS: Record<string, string> = { CPF: 'CPF', CNPJ: 'CNPJ', EMAIL: 'EMAIL', 'E-MAIL': 'EMAIL', TELEFONE: 'TELEFONE', PHONE: 'TELEFONE', CELULAR: 'TELEFONE', ALEATORIA: 'ALEATORIA', 'ALEATÓRIA': 'ALEATORIA', RANDOM: 'ALEATORIA', EVP: 'ALEATORIA' };
const dv = (d: string, pesos: number[]) => { const s = pesos.reduce((t, p, i) => t + p * Number(d[i]), 0) % 11; return s < 2 ? 0 : 11 - s; };
export function documentoValido(d: string): boolean {
    if (/^(\d)\1+$/.test(d)) return false;
    if (d.length === 11) return dv(d, [10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[9]) && dv(d, [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[10]);
    if (d.length === 14) return dv(d, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[12]) && dv(d, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]) === Number(d[13]);
    return false;
}
/** Forma única da chave para comparar; null se não combina com o tipo. */
export function chaveNormal(chave: string, tipo: string): string | null {
    const t = TIPOS[String(tipo || '').trim().toUpperCase()], c = String(chave || '').trim(), d = c.replace(/\D/g, '');
    if (t === 'CPF') return d.length === 11 && documentoValido(d) ? d : null;
    if (t === 'CNPJ') return d.length === 14 && documentoValido(d) ? d : null;
    if (t === 'EMAIL') return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(c) && c.length <= 77 ? c.toLowerCase() : null;
    if (t === 'TELEFONE') { const n = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d; return /^[1-9]\d9?\d{8}$/.test(n) ? n : null; }
    if (t === 'ALEATORIA') return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c) ? c.toLowerCase() : null;
    return null;
}

export async function recebedorPix(db: any = padrao): Promise<RecebedorPix> { return isInfinitePayConfigured() ? { ok: false, motivo: 'AUTOMATICO' } : recebedorConfigurado(db); }
/** Só a configuração, sem olhar o modo de cobrança. Usada no texto do contrato, que já trazia estes dados. */
export async function recebedorConfigurado(db: any = padrao): Promise<RecebedorPix> {
    let m: Record<string, string>;
    try { m = Object.fromEntries((await db.systemSetting.findMany({ where: { key: { in: ['pixKey', 'pixKeyType', 'pixReceiverName', 'pix_key', 'pix_key_type'] } } })).map((s: any) => [s.key, String(s.value ?? '').trim()])); }
    catch (e: any) { console.error('[Pix] configuração indisponível:', e?.code || e?.name); return { ok: false, motivo: 'INDISPONIVEL' }; }
    const { pixKey: nova = '', pixKeyType: tipoNovo = '', pixReceiverName: recebedor = '', pix_key: antiga = '', pix_key_type: tipoAntigo = '' } = m;
    if (!nova && !antiga) return { ok: false, motivo: 'AUSENTE' };
    const chave = nova || antiga, tipo = (nova ? tipoNovo : tipoAntigo) || tipoNovo || tipoAntigo, normal = chaveNormal(chave, tipo);
    if (!tipo || !recebedor) return { ok: false, motivo: 'AUSENTE' };
    if (!normal) return { ok: false, motivo: 'INVALIDA' };
    // Duas chaves gravadas em lugares diferentes do sistema: não se adivinha qual vale.
    if (nova && antiga && chaveNormal(antiga, tipoAntigo || tipoNovo) !== normal) return { ok: false, motivo: 'DIVERGENTE' };
    return { ok: true, chave, tipo: TIPOS[tipo.toUpperCase()], recebedor };
}

/** Para textos: a chave ou vazio. Quem monta a mensagem omite a linha quando vem vazio. */
export const chavePixParaTexto = async (db: any = padrao): Promise<string> => { const r = await recebedorPix(db); if (!r.ok) await avisarSemPix(r.motivo, db); return r.ok ? r.chave : ''; };

const TEXTO: Partial<Record<MotivoSemPix, string>> = { AUSENTE: 'falta chave, tipo ou recebedor', INVALIDA: 'a chave não combina com o tipo', DIVERGENTE: 'há duas chaves diferentes gravadas', INDISPONIVEL: 'a configuração não respondeu' };
/** Aviso só no painel, um por dia, sem a chave. */
export async function avisarSemPix(motivo: MotivoSemPix, db: any = padrao): Promise<void> {
    if (!TEXTO[motivo]) return;
    try {
        const title = 'Pix manual parado: confira a configuração';
        if (await db.notification.findFirst({ where: { title, customerEmail: null, createdAt: { gte: new Date(Date.now() - 864e5) } }, select: { id: true } })) return;
        await db.notification.create({ data: { title, message: `Nenhuma chave foi enviada ao cliente: ${TEXTO[motivo]}. Abra Configurações, Financeiro.`, type: 'WARNING', createdAt: new Date() } });
    } catch { /* o bloqueio já aconteceu; o aviso é complemento */ }
}
