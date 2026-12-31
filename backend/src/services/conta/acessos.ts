import type { Request } from 'express';
import { prisma } from '../prisma';

/** Histórico de entradas. Só o servidor grava, e só depois que a sessão foi criada. Renovar token ou reabrir a página não passa por aqui. */
export type Metodo = 'SENHA' | 'GOOGLE' | 'APARELHO';
/** Antes deste dia o sistema não guardava a entrada concluída. */
export const INICIO_DO_REGISTRO = '2026-12-30';
/** O registro entrou no ar na noite daquele dia: conta criada antes disto pode ter entrado sem deixar marca. */
const REGISTRO_COMPLETO = Date.parse('2026-12-31T03:00:00Z');

/** "Chrome no Android". Nada que identifique o aparelho: nem IP, nem versão, nem modelo. */
export function aparelhoDoNavegador(ua: unknown): string | null {
    const s = String(ua || ''); if (!s) return null;
    const so = /iPhone|iPod/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /Linux|CrOS/.test(s) ? 'Linux' : null;
    const nav = /Edg(e|A|iOS)?\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /SamsungBrowser/.test(s) ? 'Samsung Internet' : /Firefox|FxiOS/.test(s) ? 'Firefox' : /Chrome|CriOS/.test(s) ? 'Chrome' : /Safari/.test(s) ? 'Safari' : null;
    return nav && so ? `${nav} no ${so}` : nav || so;
}

/** Falha aqui não impede a pessoa de entrar. */
export async function registrarEntrada(req: Request, user: { id: string; role?: string | null }, method: Metodo) {
    if ((user.role || '').toUpperCase() !== 'CLIENT') return;
    try { await prisma.accessLog.create({ data: { userId: user.id, method, device: aparelhoDoNavegador(req.headers['user-agent']), createdAt: new Date() } }); }
    catch (e: any) { console.error('[Acessos] entrada sem registro:', e?.code || e?.name); }
}

export const ROTULO_METODO: Record<string, string> = { SENHA: 'E-mail e senha', GOOGLE: 'Conta Google', APARELHO: 'Acesso rápido do aparelho' };

export async function listarAcessos(userId: string, pagina = 1) {
    const p = Math.max(1, Math.trunc(pagina) || 1), TAM = 20;
    const rows = await prisma.accessLog.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (p - 1) * TAM, take: TAM + 1 });
    return { inicioDoRegistro: INICIO_DO_REGISTRO, haMais: rows.length > TAM, itens: rows.slice(0, TAM).map((r: any) => ({ id: r.id, em: r.createdAt, metodo: ROTULO_METODO[r.method] || r.method, aparelho: r.device })) };
}

export type UltimoAcesso = { situacao: 'ACESSOU' | 'NUNCA' | 'SEM_HISTORICO' | 'SEM_CONTA'; em: Date | null };
/** Conta criada depois do início do registro e sem entrada: nunca entrou. Mais antiga: não há como saber. */
export const situacaoDoAcesso = (conta: { createdAt: Date } | null | undefined, em: Date | null | undefined): UltimoAcesso =>
    em ? { situacao: 'ACESSOU', em } : !conta ? { situacao: 'SEM_CONTA', em: null } : { situacao: +conta.createdAt >= REGISTRO_COMPLETO ? 'NUNCA' : 'SEM_HISTORICO', em: null };

/** Último acesso de várias contas em uma consulta. */
export async function ultimosAcessos(userIds?: string[]): Promise<Map<string, Date>> {
    const g = await prisma.accessLog.groupBy({ by: ['userId'], ...(userIds ? { where: { userId: { in: userIds } } } : {}), _max: { createdAt: true } });
    return new Map(g.map((x: any) => [x.userId, x._max.createdAt]));
}
