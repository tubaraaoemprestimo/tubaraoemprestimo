import type { Request } from 'express';
import { prisma } from '../prisma';
import { ErroConta, Titular } from './titular';
import { abrirProtocolo, lerChave } from './protocolos';

/** Aparelhos da conta: os confirmados pela segurança e os que têm acesso rápido. Só nome, plataforma e datas; a pessoa pede a remoção e a equipe executa. */
export type Aparelho = { id: string; origem: 'CONFIRMADO' | 'ACESSO_RAPIDO'; nome: string; plataforma: string | null; desde: Date; ultimoUso: Date | null; este: boolean; pedido: { id: string; protocolo: string; status: string } | null };
export async function listarAparelhos(userId: string, marca: { impressao?: unknown; credencial?: unknown } = {}): Promise<Aparelho[]> {
    const [confiaveis, rapidos, pedidos] = await Promise.all([
        prisma.trustedDevice.findMany({ where: { userId }, orderBy: { lastSeenAt: 'desc' }, select: { id: true, deviceName: true, platform: true, browser: true, deviceFingerprint: true, firstSeenAt: true, lastSeenAt: true } }),
        prisma.webAuthnCredential.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, select: { id: true, credentialId: true, deviceName: true, createdAt: true, lastUsedAt: true } }),
        prisma.serviceTicket.findMany({ where: { userId, kind: 'APARELHO', status: { not: 'RESOLVIDO' } }, select: { id: true, protocol: true, status: true, payload: true } }),
    ]);
    const pedido = (id: string) => { const p: any = pedidos.find((x: any) => x.payload?.aparelhoId === id); return p ? { id: p.id, protocolo: p.protocol, status: p.status } : null; };
    // A tela manda a marca do próprio aparelho só para comparar aqui; ela não volta na resposta.
    return [
        ...confiaveis.map((d: any) => ({ id: d.id, origem: 'CONFIRMADO' as const, nome: d.deviceName || 'Aparelho', plataforma: [d.browser, d.platform].filter(Boolean).join(' em ') || null, desde: d.firstSeenAt, ultimoUso: d.lastSeenAt, este: !!marca.impressao && d.deviceFingerprint === marca.impressao, pedido: pedido(d.id) })),
        ...rapidos.map((c: any) => ({ id: c.id, origem: 'ACESSO_RAPIDO' as const, nome: c.deviceName || 'Aparelho com acesso rápido', plataforma: null, desde: c.createdAt, ultimoUso: c.lastUsedAt, este: !!marca.credencial && c.credentialId === marca.credencial, pedido: pedido(c.id) })),
    ];
}

export async function pedirRemocao(req: Request, t: Titular, b: any) {
    const chave = lerChave(b?.chave), a = (await listarAparelhos(t.conta.id)).find(x => x.id === b?.aparelhoId);
    if (!a) throw new ErroConta(404, 'APARELHO_NAO_ENCONTRADO', 'Aparelho não encontrado nesta conta.');
    if (a.pedido) throw new ErroConta(409, 'JA_PEDIDO', `Já existe um pedido para este aparelho: protocolo ${a.pedido.protocolo}.`);
    return abrirProtocolo(req, t, { kind: 'APARELHO', chave, subject: `Remover ${a.nome}`.slice(0, 120), body: 'Pedido de remoção deste aparelho pela tela Meus dispositivos.', payload: { aparelhoId: a.id, origem: a.origem, nome: a.nome } });
}
export async function naoReconheco(req: Request, t: Titular, b: any) {
    const chave = lerChave(b?.chave), x = await prisma.accessLog.findFirst({ where: { id: String(b?.acessoId || ''), userId: t.conta.id } });
    if (!x) throw new ErroConta(404, 'ACESSO_NAO_ENCONTRADO', 'Acesso não encontrado nesta conta.');
    const aberto = (await prisma.serviceTicket.findMany({ where: { userId: t.conta.id, kind: 'SEGURANCA', status: { not: 'RESOLVIDO' } }, select: { protocol: true, payload: true } })).find((p: any) => p.payload?.acessoId === x.id);
    if (aberto) throw new ErroConta(409, 'JA_PEDIDO', `Este acesso já está em análise: protocolo ${aberto.protocol}.`);
    return abrirProtocolo(req, t, { kind: 'SEGURANCA', chave, subject: 'Não reconheço um acesso', body: `Não reconheço o acesso de ${x.createdAt.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}${x.device ? `, ${x.device}` : ''}.`, payload: { acessoId: x.id } });
}
