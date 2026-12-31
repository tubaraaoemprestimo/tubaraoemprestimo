import { createHash, randomUUID } from 'crypto';
import { prisma } from '../prisma';
import { cpfReal } from '../conta/titular';
import { mascararEmail } from '../googleIdentidade';
import { vinculoDaConta } from '../vinculo';
import { ErroOperacao } from './erro';
import { mascararCpf, mascararTelefone } from './identidade';
import { lerChave, nomesDe } from './notas';
import type { Ator } from './promessas';

/**
 * Conta com mais de um cadastro: a equipe vê os fatos mascarados e registra a decisão. Nada é unido, apagado ou transferido e
 * customers.user_id não muda: a decisão só diz quais cadastros a conta pode ver. Desfazer devolve o estado anterior.
 */
const recusar = (s: number, c: string, m: string, extra?: any) => new ErroOperacao(s, c, m, extra);
const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, ''), igual = (a: unknown, b: unknown) => !!a && String(a).trim().toLowerCase() === String(b || '').trim().toLowerCase();
const PROVA: Record<string, string> = { CONFIRMADO: 'Confirmado pela equipe', NASCEU_COM_A_CONTA: 'Criado junto com a conta', ATIVACAO: 'Convite de ativação usado', RECUSADO: 'Recusado pela equipe' };
const TROCADA = 'Trocada por uma decisão nova';
const lerMotivo = (v: unknown) => { const s = String(v || '').replace(/\u0000/g, '').trim(); if (s.length < 10 || s.length > 500) throw recusar(422, 'MOTIVO_OBRIGATORIO', 'Escreva o motivo, com pelo menos 10 letras.'); return s; };

async function contaDe(clienteId: string) {
    const c = await prisma.customer.findUnique({ where: { id: clienteId }, select: { userId: true } });
    if (!c) throw recusar(404, 'CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
    return c.userId as string | null;
}

export async function lerVinculos(clienteId: string) {
    const userId = await contaDe(clienteId), v = userId ? await vinculoDaConta(userId) : null;
    if (!userId || !v || (v.provas.size <= 1 && ![...v.provas.values()].includes('RECUSADO'))) return { aplica: false as const, itens: [] };
    const ids = [...v.provas.keys()], [conta, fichas, historico] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, email: true, phone: true, name: true } }),
        prisma.customer.findMany({ where: { id: { in: ids } }, orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }], select: { id: true, name: true, cpf: true, email: true, phone: true, joinedAt: true, source: true, isLegacy: true, loans: { where: { isInvestment: false }, select: { status: true } }, loanRequests: { select: { userId: true, cpf: true } } } }),
        prisma.accountLinkReview.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
    ]);
    const nomes = await nomesDe(historico.flatMap((h: any) => [h.authorId, h.revokedBy])), cpfs = (c: any) => [...new Set([c.cpf, ...c.loanRequests.map((r: any) => r.cpf)].filter(cpfReal).map(digitos))];
    const itens = fichas.map((c: any) => {
        const meus = cpfs(c), outros = fichas.filter((o: any) => o.id !== c.id).flatMap(cpfs), viva = (s: string) => ['ACTIVE', 'APPROVED', 'DEFAULT', 'PAUSED'].includes(s);
        return {
            id: c.id, nome: c.name, cpf: meus.length ? mascararCpf(meus[0]) : null, telefone: mascararTelefone(c.phone), email: mascararEmail(c.email) || null, desde: c.joinedAt, origem: c.source, antigo: c.isLegacy, atual: c.id === clienteId,
            principal: v.principal?.id === c.id, prova: v.provas.get(c.id) || null, provaRotulo: PROVA[v.provas.get(c.id) || ''] || 'Sem prova: a conta não vê este cadastro',
            contratos: { vigentes: c.loans.filter((l: any) => viva(l.status)).length, cancelados: c.loans.filter((l: any) => l.status === 'CANCELLED').length, concluidos: c.loans.filter((l: any) => ['PAID', 'COMPLETED'].includes(l.status)).length },
            fatos: [
                `Criado ${Math.abs(+c.joinedAt - +conta!.createdAt) <= 5 * 60_000 ? 'no mesmo momento que a conta' : `${Math.round(Math.abs(+c.joinedAt - +conta!.createdAt) / 3_600_000)} hora(s) ${+c.joinedAt > +conta!.createdAt ? 'depois' : 'antes'} da conta`}`,
                igual(c.email, conta!.email) ? 'Mesmo e-mail da conta' : 'E-mail diferente do da conta', digitos(c.phone).slice(-8) && digitos(c.phone).slice(-8) === digitos(conta!.phone).slice(-8) ? 'Mesmo telefone da conta' : 'Telefone diferente do da conta',
                igual(c.name, conta!.name) ? 'Mesmo nome da conta' : 'Nome diferente do da conta', !meus.length ? 'Sem CPF informado' : meus.length > 1 ? 'Mais de um CPF informado neste cadastro' : outros.length && !outros.includes(meus[0]) ? 'CPF diferente do outro cadastro' : outros.length ? 'Mesmo CPF do outro cadastro' : 'CPF só neste cadastro',
                `${c.loanRequests.filter((r: any) => r.userId === userId).length} de ${c.loanRequests.length} solicitação(ões) feita(s) por esta conta`,
            ],
        };
    });
    const marca = createHash('sha256').update(JSON.stringify([fichas.map((c: any) => [c.id, c.name, digitos(c.cpf), digitos(c.phone), c.email, cpfs(c), c.loans.map((l: any) => l.status)]), historico.filter((h: any) => !h.revokedAt).map((h: any) => h.id)])).digest('hex');
    return {
        aplica: true as const, marca, aConferir: v.aConferir.length, itens,
        historico: historico.map((h: any) => ({ id: h.id, cadastroId: h.customerId, decisao: h.decision, principal: h.isPrimary, motivo: h.reason, por: nomes.get(h.authorId) || 'Equipe', em: h.createdAt, desfeita: h.revokedAt ? { em: h.revokedAt, por: nomes.get(h.revokedBy!) || 'Equipe', motivo: h.revokeReason } : null })),
    };
}

export async function decidirVinculo(ator: Ator, clienteId: string, b: any, chave: unknown) {
    const k = lerChave(chave), decisao = String(b?.decisao || ''), motivo = lerMotivo(b?.motivo), cadastroId = String(b?.cadastroId || ''), principal = decisao === 'CONFIRMADO' && b?.principal === true;
    if (!['CONFIRMADO', 'RECUSADO'].includes(decisao)) throw recusar(422, 'DECISAO_INVALIDA', 'Escolha uma decisão.');
    const userId = await contaDe(clienteId), repetida = await prisma.accountLinkReview.findUnique({ where: { authorId_clientRequestId: { authorId: ator.id, clientRequestId: k } } });
    if (repetida) return lerVinculos(clienteId);
    const agora = await lerVinculos(clienteId);
    if (!userId || !agora.aplica || !agora.itens.some((i: any) => i.id === cadastroId)) throw recusar(404, 'CADASTRO_NAO_ENCONTRADO', 'Este cadastro não está ligado à mesma conta.');
    if (agora.marca !== b?.marca) throw recusar(409, 'DADOS_MUDARAM', 'Os dados mudaram. Confira de novo antes de decidir.');
    await prisma.$transaction(async (tx: any) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vinculo:${userId}`}))`;
        const valendo = await tx.accountLinkReview.findMany({ where: { userId, revokedAt: null } }), esperado = agora.historico.filter((h: any) => !h.desfeita).map((h: any) => h.id).sort().join();
        if (valendo.map((x: any) => x.id).sort().join() !== esperado) throw recusar(409, 'DADOS_MUDARAM', 'Outra pessoa decidiu agora. Confira de novo.');
        const quando = new Date(), trocar = valendo.filter((x: any) => x.customerId === cadastroId || (principal && x.isPrimary));
        if (trocar.length) await tx.accountLinkReview.updateMany({ where: { id: { in: trocar.map((x: any) => x.id) } }, data: { revokedAt: quando, revokedBy: ator.id, revokeReason: TROCADA } });
        // Quem perdeu a marca de principal continua confirmado.
        for (const x of trocar.filter((y: any) => y.customerId !== cadastroId)) await tx.accountLinkReview.create({ data: { userId, customerId: x.customerId, decision: 'CONFIRMADO', isPrimary: false, reason: x.reason, evidence: x.evidence, evidenceHash: x.evidenceHash, authorId: x.authorId, clientRequestId: `troca-${randomUUID()}`, createdAt: quando } });
        const item = agora.itens.find((i: any) => i.id === cadastroId)!;
        await tx.accountLinkReview.create({ data: { userId, customerId: cadastroId, decision: decisao, isPrimary: principal, reason: motivo, evidence: { fatos: item.fatos, contratos: item.contratos, provaAnterior: item.prova }, evidenceHash: agora.marca, authorId: ator.id, clientRequestId: k, createdAt: quando } });
        await tx.auditLog.create({ data: { userId: ator.id, userName: ator.name, action: 'VINCULO_DECIDIDO', entity: 'CUSTOMER', entityId: cadastroId, details: JSON.stringify({ decisao, principal, motivo, fatos: item.fatos }) } });
    });
    return lerVinculos(clienteId);
}

export async function desfazerVinculo(ator: Ator, clienteId: string, b: any) {
    const motivo = lerMotivo(b?.motivo), userId = await contaDe(clienteId), id = String(b?.decisaoId || '');
    await prisma.$transaction(async (tx: any) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vinculo:${userId}`}))`;
        const r = await tx.accountLinkReview.updateMany({ where: { id, userId: userId || '', revokedAt: null }, data: { revokedAt: new Date(), revokedBy: ator.id, revokeReason: motivo } });
        if (r.count !== 1) throw recusar(409, 'JA_DESFEITA', 'Esta decisão já não vale mais.');
        const d = await tx.accountLinkReview.findUnique({ where: { id } }), agora = new Date();
        // Volta o que esta decisão trocou, com o autor e o motivo originais.
        for (const t of await tx.accountLinkReview.findMany({ where: { userId, revokedAt: d.createdAt, revokeReason: TROCADA } })) {
            const viva = await tx.accountLinkReview.findFirst({ where: { userId, customerId: t.customerId, revokedAt: null } }), temPrincipal = await tx.accountLinkReview.count({ where: { userId, revokedAt: null, isPrimary: true } }), isPrimary = t.isPrimary && !temPrincipal;
            if (viva && viva.decision === 'CONFIRMADO' && isPrimary) await tx.accountLinkReview.update({ where: { id: viva.id }, data: { isPrimary } });
            else if (!viva) await tx.accountLinkReview.create({ data: { userId, customerId: t.customerId, decision: t.decision, isPrimary, reason: t.reason, evidence: t.evidence, evidenceHash: t.evidenceHash, authorId: t.authorId, clientRequestId: `volta-${randomUUID()}`, createdAt: agora } });
        }
        await tx.auditLog.create({ data: { userId: ator.id, userName: ator.name, action: 'VINCULO_DESFEITO', entity: 'CUSTOMER', entityId: d.customerId, details: JSON.stringify({ decisao: d.decision, motivo }) } });
    });
    return lerVinculos(clienteId);
}
