import { prisma as padrao } from './prisma';

/**
 * De quem são os cadastros de uma conta. Única regra do sistema para isso: início, contratos, extrato, documentos, pagamento e WhatsApp usam esta.
 * O vínculo é o gravado em customers.user_id. Conta com um cadastro só: é ele. Com mais de um, cada cadastro precisa de prova própria:
 *   1. a equipe confirmou (account_link_reviews); 2. nasceu junto com a conta, no mesmo cadastro; 3. veio de um convite de ativação usado.
 * Sem prova, o cadastro fica de fora até a equipe decidir. Ter contrato, nome, telefone, e-mail ou CPF parecido não é prova.
 * Recusado pela equipe fica de fora mesmo com as outras provas.
 */
export type Prova = 'UNICO' | 'CONFIRMADO' | 'NASCEU_COM_A_CONTA' | 'ATIVACAO';
export type Vinculo = { principal: any | null; ids: string[]; fichas: any[]; /** Ligados à conta, ainda sem prova. */ aConferir: string[]; provas: Map<string, Prova | 'RECUSADO' | null> };
export const JUNTO_MS = 5 * 60_000;

export async function vinculoDaConta(userId: string, db: any = padrao): Promise<Vinculo> {
    const lidas: any[] = await db.customer.findMany({ where: { userId }, orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }], include: { accountLinkReviews: { where: { revokedAt: null, decision: 'RECUSADO' }, select: { userId: true } } } });
    const recusado = (c: any) => (c.accountLinkReviews || []).some((r: any) => r.userId === userId), sozinhoRecusado = lidas.length === 1 && recusado(lidas[0]), todas = lidas.map(({ accountLinkReviews: _r, ...c }) => c);
    // O outro cadastro saiu do sistema, mas este já tinha sido recusado pela equipe: continua de fora.
    if (sozinhoRecusado) return { principal: null, ids: [], fichas: [], aConferir: [], provas: new Map([[todas[0].id, 'RECUSADO' as const]]) };
    if (todas.length <= 1) return { principal: todas[0] || null, ids: todas.map(c => c.id), fichas: todas, aConferir: [], provas: new Map(todas.map(c => [c.id, 'UNICO'])) };
    const ids = todas.map(c => c.id), [conta, decisoes, convites] = await Promise.all([
        db.user.findUnique({ where: { id: userId }, select: { createdAt: true } }),
        db.accountLinkReview.findMany({ where: { userId, revokedAt: null } }),
        db.activationInvite.findMany({ where: { customerId: { in: ids }, status: 'USED' }, select: { customerId: true } }),
    ]);
    const decisao = new Map<string, any>(decisoes.map((d: any) => [d.customerId, d])), ativado = new Set(convites.map((i: any) => i.customerId));
    const prova = (c: any): Prova | 'RECUSADO' | null => {
        const d = decisao.get(c.id); if (d) return d.decision === 'CONFIRMADO' ? 'CONFIRMADO' : 'RECUSADO';
        if (conta && Math.abs(+c.joinedAt - +conta.createdAt) <= JUNTO_MS) return 'NASCEU_COM_A_CONTA';
        return ativado.has(c.id) ? 'ATIVACAO' : null;
    };
    const provas = new Map(todas.map(c => [c.id, prova(c)])), fichas = todas.filter(c => provas.get(c.id) && provas.get(c.id) !== 'RECUSADO');
    // O principal é escolhido pela prova, nunca pelo contrato que o cadastro tem.
    const peso = (c: any) => (decisao.get(c.id)?.isPrimary ? 0 : provas.get(c.id) === 'NASCEU_COM_A_CONTA' ? 1 : provas.get(c.id) === 'ATIVACAO' ? 2 : 3);
    const principal = [...fichas].sort((a, b) => peso(a) - peso(b) || +a.joinedAt - +b.joinedAt || (a.id < b.id ? -1 : 1))[0] || null;
    return { principal, ids: fichas.map(c => c.id), fichas, aConferir: todas.filter(c => !provas.get(c.id)).map(c => c.id), provas };
}

/** Cadastro principal da conta ou, com `cadastroId`, aquele cadastro se for comprovadamente da conta. Senão, null. */
export async function cadastroDaConta(userId: string, db: any = padrao, cadastroId?: string | null): Promise<any | null> {
    const v = await vinculoDaConta(userId, db);
    return cadastroId === undefined ? v.principal : v.fichas.find(c => c.id === cadastroId) || null;
}
export const idsDaConta = async (userId: string, db: any = padrao): Promise<string[]> => (await vinculoDaConta(userId, db)).ids;
/** Equipe usa qualquer cadastro. Cliente, só os comprovadamente da própria conta. */
export const podeUsarCadastro = async (req: any, cadastroId: unknown): Promise<boolean> => !!req.user && (req.user.role === 'ADMIN' || (typeof cadastroId === 'string' && !!cadastroId && (await idsDaConta(req.user.id)).includes(cadastroId)));
