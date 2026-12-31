import { prisma } from '../prisma';
import { CONTRATO_VIVO, PENDENTES, VENDA_VIVA } from '../operacao360/financeiro';
import { diaDoInstante, diaDoVencimento, diasEntre } from '../operacao360/tempo';
import { INICIO_DO_REGISTRO, situacaoDoAcesso, UltimoAcesso, ultimosAcessos } from './acessos';
import { CAMPOS_DO_PEDIDO, faltasDoCadastro, faltasDoPedido } from './cadastro';
import { situacaoDoContrato } from './contratos';

/**
 * Situação de cada cadastro para a lista e a ficha, em um número fixo de consultas (não cresce com a quantidade de clientes).
 * Contrato vigente = a mesma lista de estados da ficha 360. O contador antigo active_loans_count só soma e não é usado nem corrigido.
 */
export type Contratos = { vigentes: number; emAtraso: number; quitados: number; cancelados: number; diasAtraso: number };
export type Ativacao = 'CONTA_ATIVA' | 'SEM_CONTA' | 'CONVITE_GERADO' | 'CONVITE_ENVIADO' | 'CONVITE_EXPIRADO' | 'CONVITE_REVOGADO';
export type Indicadores = { contratos: Contratos; acesso: UltimoAcesso; ativacao: Ativacao; faltas: string[] };
const ZERO: Contratos = { vigentes: 0, emAtraso: 0, quitados: 0, cancelados: 0, diasAtraso: 0 };
const ANALISE = ['PENDING', 'RETURNING_PENDING', 'WAITING_DOCS'];

export async function contratosPorCliente(clienteId?: string, agora = new Date()): Promise<Map<string, Contratos>> {
    const hoje = diaDoInstante(agora), dono = clienteId ? { customerId: clienteId } : {}, m = new Map<string, Contratos>();
    const [loans, vendas] = await Promise.all([
        prisma.loan.findMany({ where: { ...dono, isInvestment: false }, select: { customerId: true, status: true, installments: { where: { status: { in: PENDENTES } }, orderBy: { dueDate: 'asc' }, take: 1, select: { dueDate: true } } } }),
        prisma.phoneSale.findMany({ where: dono, select: { customerId: true, status: true, installments: { where: { status: { in: ['OPEN', 'PARTIAL'] } }, orderBy: { dueDate: 'asc' }, take: 1, select: { dueDate: true } } } }),
    ]);
    const somar = (c: any, vivo: boolean) => {
        const x = m.get(c.customerId) || { ...ZERO }, s = situacaoDoContrato(c.status), venc = c.installments[0]?.dueDate, dias = vivo && venc ? diasEntre(diaDoVencimento(venc), hoje) : 0;
        if (vivo) x.vigentes++; else if (s === 'QUITADO') x.quitados++; else if (s === 'CANCELADO') x.cancelados++;
        if (dias > 0) { x.emAtraso++; x.diasAtraso = Math.max(x.diasAtraso, dias); }
        m.set(c.customerId, x);
    };
    for (const l of loans) somar(l, CONTRATO_VIVO.includes(l.status));
    for (const v of vendas) somar(v, VENDA_VIVA.includes(v.status));
    return m;
}

/** Gerado não é enviado: só conta como enviado o convite com data de envio confirmada. */
export function situacaoDaAtivacao(temConta: boolean, convite: { status: string; expiresAt: Date; sentAt: Date | null } | null | undefined, agora = new Date()): Ativacao {
    if (temConta) return 'CONTA_ATIVA'; if (!convite) return 'SEM_CONTA';
    if (convite.status === 'REVOKED') return 'CONVITE_REVOGADO';
    if (convite.status === 'EXPIRED' || (convite.status === 'PENDING' && convite.expiresAt < agora)) return 'CONVITE_EXPIRADO';
    return convite.status === 'PENDING' ? (convite.sentAt ? 'CONVITE_ENVIADO' : 'CONVITE_GERADO') : 'SEM_CONTA';
}

type Ficha = { id: string; userId: string | null; name: string; phone: string };
/** Erro ao montar uma consulta vira recusa dela: as que já começaram continuam acompanhadas, sem recusa solta no processo. */
const consulta = async (f: () => any) => f();
export async function indicadoresDaLista(clienteId?: string, agora = new Date()): Promise<(c: Ficha) => Indicadores> {
    const dono = clienteId ? { customerId: clienteId } : {};
    const contas = clienteId ? await prisma.customer.findMany({ where: { id: clienteId, userId: { not: null } }, select: { userId: true } }) : null, ids = contas?.map((c: any) => c.userId as string);
    const [contratos, acessos, usuarios, convites, pedidos] = await Promise.all([
        contratosPorCliente(clienteId, agora), ultimosAcessos(ids), consulta(() => prisma.user.findMany({ where: { role: 'CLIENT', ...(ids ? { id: { in: ids } } : {}) }, select: { id: true, createdAt: true } })),
        consulta(() => prisma.activationInvite.findMany({ where: dono, orderBy: { createdAt: 'asc' }, select: { customerId: true, status: true, expiresAt: true, sentAt: true } })),
        consulta(() => prisma.loanRequest.findMany({ where: { ...dono, customerId: clienteId || { not: null }, status: { in: ANALISE } }, select: { customerId: true, supplementalReviewStatus: true, ...CAMPOS_DO_PEDIDO } })),
    ]);
    const conta = new Map(usuarios.map((u: any) => [u.id, u])), convite = new Map(convites.map((i: any) => [i.customerId, i])), doPedido = new Map<string, Set<string>>();
    for (const p of pedidos as any[]) { const s = doPedido.get(p.customerId) || new Set<string>(); faltasDoPedido(p).forEach(f => s.add(f.rotulo)); if (p.status === 'WAITING_DOCS') s.add(p.supplementalReviewStatus === 'REJECTED' ? 'documento recusado, aguardando reenvio' : 'documento solicitado'); doPedido.set(p.customerId, s); }
    return c => ({
        contratos: contratos.get(c.id) || ZERO, acesso: situacaoDoAcesso(c.userId ? (conta.get(c.userId) as any) || { createdAt: new Date(0) } : null, c.userId ? acessos.get(c.userId) : null),
        ativacao: situacaoDaAtivacao(!!c.userId, convite.get(c.id) as any, agora), faltas: [...faltasDoCadastro(c).map(f => f.rotulo), ...(doPedido.get(c.id) || [])],
    });
}
export { INICIO_DO_REGISTRO };
