import { randomInt } from 'crypto';
import type { Request } from 'express';
import { prisma } from '../prisma';
import { sendPushToUser } from '../../routes/push';
import { chaveDe, podeLer } from '../documentosPrivados';
import { noPiloto } from '../operacao360/capacidades';
import { acompanharTransferencia } from '../operacao360/retornos';
import { mascararEmail } from '../googleIdentidade';
import { ErroConta, Titular } from './titular';
import { CAMPOS, mudancasProtegidas, registrarCadastro } from './cadastro';
import { podeEnviarOpcional } from './preferencias';

/**
 * Protocolos do cliente. A conversa pública e os avisos ficam aqui; nota da equipe fica em customer_notes e nenhuma função deste arquivo a lê.
 * Abrir, responder ou resolver um protocolo não cobra, não envia WhatsApp, não dá baixa e não muda contrato.
 */
export type TipoProtocolo = 'AJUDA' | 'CADASTRO' | 'APARELHO' | 'SEGURANCA';
export const STATUS: Record<string, string> = { ABERTO: 'Aberto', EM_ATENDIMENTO: 'Em atendimento', AGUARDANDO_CLIENTE: 'Aguardando você', RESOLVIDO: 'Resolvido' };
export const TIPO: Record<string, string> = { AJUDA: 'Ajuda', CADASTRO: 'Alteração de cadastro', APARELHO: 'Remoção de aparelho', SEGURANCA: 'Segurança da conta' };
export const lerTexto = (v: unknown, min: number, max: number, nome: string) => { const s = typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : ''; if (s.length < min) throw new ErroConta(422, 'TEXTO_CURTO', `Escreva ${nome} com pelo menos ${min} letras.`); if (s.length > max) throw new ErroConta(422, 'TEXTO_LONGO', `${nome[0].toUpperCase()}${nome.slice(1)}: use até ${max} letras.`); return s; };
export const lerChave = (v: unknown) => { const k = String(v || ''); if (!/^[\w-]{8,80}$/.test(k)) throw new ErroConta(400, 'CHAVE_OBRIGATORIA', 'Atualize a tela e tente de novo.'); return k; };

/** Anexo: arquivo que esta pessoa enviou pelo canal de envio do aplicativo. Endereço de fora ou de outra conta é recusado. */
async function lerAnexos(v: unknown, user: { id: string; role: string }) {
    const lista = Array.isArray(v) ? v : []; if (lista.length > 5) throw new ErroConta(422, 'MUITOS_ANEXOS', 'Envie até 5 arquivos por mensagem.');
    const saida: { url: string; nome: string }[] = [];
    for (const a of lista) {
        const url = String(a?.url || ''), chave = chaveDe(url), local = process.env.NODE_ENV !== 'production' && /^\/uploads\/[\w./-]+$/.test(url);
        if (!local && (!chave || !chave.startsWith(`solicitacoes/${user.id}/`) || !(await podeLer(user, chave)))) throw new ErroConta(422, 'ANEXO_INVALIDO', 'Não foi possível usar um dos arquivos. Envie de novo.');
        saida.push({ url, nome: String(a?.nome || 'arquivo').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 80) || 'arquivo' });
    }
    return saida.length ? saida : undefined;
}

const ALFABETO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const novoProtocolo = (agora = new Date()) => `TB${agora.toISOString().slice(2, 10).replace(/-/g, '')}-${Array.from({ length: 5 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('')}`;
const P2002 = (e: any) => e?.code === 'P2002';

type Novo = { kind: TipoProtocolo; subject: string; body: string; chave: string; loanId?: string | null; payload?: any; anexos?: any };
/** Mesma chave da mesma conta devolve o mesmo protocolo: toque duplo, tentativa repetida e recarga não abrem outro. */
export async function abrirProtocolo(req: Request, t: Titular, n: Novo) {
    const userId = t.conta.id, achar = () => prisma.serviceTicket.findUnique({ where: { userId_clientRequestId: { userId, clientRequestId: n.chave } }, select: { id: true } });
    let id = (await achar())?.id;
    for (let i = 0; !id && i < 4; i++) try {
        const agora = new Date();
        id = (await prisma.serviceTicket.create({ data: { protocol: novoProtocolo(agora), kind: n.kind, userId, customerId: t.cliente?.id || null, subject: n.subject, loanId: n.loanId || null, payload: n.payload, clientRequestId: n.chave, createdAt: agora, updatedAt: agora, messages: { create: { authorId: userId, authorRole: 'CLIENTE', body: n.body, attachments: n.anexos, clientRequestId: n.chave, createdAt: agora } } }, select: { id: true } })).id;
        // Aviso só no painel: abrir protocolo não manda WhatsApp nem e-mail a ninguém.
        await prisma.notification.create({ data: { title: 'Novo protocolo', message: `${TIPO[n.kind]}: ${n.subject}`.slice(0, 200), type: 'INFO' } }).catch(() => {});
    } catch (e) { if (!P2002(e)) throw e; id = (await achar())?.id; }
    if (!id) throw new ErroConta(503, 'TENTE_DE_NOVO', 'Não foi possível abrir agora. Tente de novo.');
    return detalheDoCliente(userId, id);
}

export async function abrirAjuda(req: Request, t: Titular, b: any) {
    const chave = lerChave(b?.chave), subject = lerTexto(b?.assunto, 4, 120, 'o assunto'), body = lerTexto(b?.descricao, 10, 4000, 'a descrição');
    const loanId = b?.contratoId ? String(b.contratoId).slice(0, 80) : null;
    if (loanId && !(t.cliente && (await prisma.loan.count({ where: { id: loanId, customerId: t.cliente.id } })) + (await prisma.phoneSale.count({ where: { id: loanId, customerId: t.cliente.id } })))) throw new ErroConta(404, 'CONTRATO_NAO_ENCONTRADO', 'Contrato não encontrado nesta conta.');
    return abrirProtocolo(req, t, { kind: 'AJUDA', subject, body, chave, loanId, anexos: await lerAnexos(b?.anexos, { id: t.conta.id, role: 'CLIENT' }) });
}

const publica = (m: any) => ({ id: m.id, de: m.authorRole, texto: m.body, em: m.createdAt, anexos: (m.attachments as any[]) || [] });
const paraCliente = (x: any) => ({ id: x.id, protocolo: x.protocol, tipo: x.kind, tipoRotulo: TIPO[x.kind], assunto: x.subject, status: x.status, statusRotulo: STATUS[x.status], desfecho: x.outcome, contratoId: x.loanId, abertoEm: x.createdAt, atualizadoEm: x.updatedAt, resolvidoEm: x.resolvedAt });
export async function listarDoCliente(userId: string) { return (await prisma.serviceTicket.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 100 })).map(paraCliente); }
export async function detalheDoCliente(userId: string, id: string) {
    const x = await prisma.serviceTicket.findFirst({ where: { id, userId }, include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } } });
    if (!x) throw new ErroConta(404, 'PROTOCOLO_NAO_ENCONTRADO', 'Protocolo não encontrado nesta conta.');
    return { ...paraCliente(x), mensagens: x.messages.map(publica) };
}
/** Trava a linha do protocolo: complemento do cliente e resposta da equipe ao mesmo tempo entram em ordem, sem perder nenhum. */
const travar = (tx: any, id: string) => tx.$queryRaw`SELECT id FROM service_tickets WHERE id = ${id} FOR UPDATE`;

export async function complementar(t: Titular, id: string, b: any) {
    const userId = t.conta.id, chave = lerChave(b?.chave), body = lerTexto(b?.texto, 2, 4000, 'a mensagem'), anexos = await lerAnexos(b?.anexos, { id: userId, role: 'CLIENT' });
    await detalheDoCliente(userId, id);
    await prisma.$transaction(async (tx: any) => {
        await travar(tx, id);
        if (await tx.serviceTicketMessage.count({ where: { ticketId: id, clientRequestId: chave } })) return;
        const x = await tx.serviceTicket.findUnique({ where: { id } }), agora = new Date();
        if (x.status === 'RESOLVIDO') throw new ErroConta(409, 'RESOLVIDO', 'Este protocolo já foi resolvido. Abra outro se precisar.');
        await tx.serviceTicketMessage.create({ data: { ticketId: id, authorId: userId, authorRole: 'CLIENTE', body, attachments: anexos, clientRequestId: chave, createdAt: agora } });
        await tx.serviceTicket.update({ where: { id }, data: { status: x.status === 'AGUARDANDO_CLIENTE' ? 'EM_ATENDIMENTO' : x.status, version: { increment: 1 }, updatedAt: agora } });
    });
    return detalheDoCliente(userId, id);
}

// ───────── Equipe ─────────
const pedidoLegivel = (x: any) => {
    const p = x.payload || {};
    if (x.kind === 'CADASTRO') return { rotulo: `${CAMPOS[p.campo] || 'Cadastro'}: pedido de alteração`, campo: p.campo, novo: p.novo };
    if (x.kind === 'APARELHO') return { rotulo: `Remover ${p.nome || 'aparelho'}`, nome: p.nome, origem: p.origem };
    return null;
};
export async function detalheDaEquipe(id: string) {
    const x = await prisma.serviceTicket.findUnique({ where: { id }, include: { messages: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }, customer: { select: { id: true, name: true } }, user: { select: { name: true, email: true } } } });
    if (!x) throw new ErroConta(404, 'PROTOCOLO_NAO_ENCONTRADO', 'Protocolo não encontrado.');
    const autores = [...new Set([x.assignedTo, ...x.messages.filter((m: any) => m.authorRole === 'EQUIPE').map((m: any) => m.authorId)].filter(Boolean))] as string[];
    const nomes = new Map((autores.length ? await prisma.user.findMany({ where: { id: { in: autores } }, select: { id: true, name: true } }) : []).map((u: any) => [u.id, u.name]));
    const conversa = x.customerId ? await prisma.waConversation.findFirst({ where: { customerId: x.customerId, archived: false }, orderBy: { lastMessageAt: 'desc' }, select: { id: true } }) : null;
    return {
        ...paraCliente(x), versao: x.version, clienteId: x.customerId, cliente: x.customer?.name || x.user.name, contaSemCadastro: !x.customerId, contato: mascararEmail(x.user.email), pedido: pedidoLegivel(x), conversaId: x.conversationId || conversa?.id || null,
        responsavel: x.assignedTo ? { id: x.assignedTo, nome: nomes.get(x.assignedTo) || null } : null, mensagens: x.messages.map((m: any) => ({ ...publica(m), autor: m.authorRole === 'EQUIPE' ? nomes.get(m.authorId) || 'Equipe' : null })),
    };
}

/** Efeito do pedido aprovado. Cadastro: só o campo pedido. Aparelho: o mesmo apagamento que o painel de segurança já faz. */
async function aplicarPedido(tx: any, req: Request, x: any) {
    const p = x.payload || {};
    if (x.kind === 'CADASTRO') {
        const c = x.customerId && await tx.customer.findUnique({ where: { id: x.customerId } }); if (!c) throw new ErroConta(409, 'SEM_VINCULO', 'Este protocolo não tem cadastro ligado.');
        const dados = p.campo === 'nome' ? { name: p.novo } : p.campo === 'telefone' ? { phone: p.novo } : { email: p.novo };
        if (p.campo === 'email') {
            const ocupado = await tx.user.count({ where: { email: { equals: p.novo, mode: 'insensitive' }, id: { not: x.userId } } }) + await tx.customer.count({ where: { email: { equals: p.novo, mode: 'insensitive' }, id: { not: c.id } } });
            if (ocupado) throw new ErroConta(409, 'EMAIL_EM_USO', 'Este e-mail já está em outro cadastro. Recuse o pedido ou confira as duas contas.');
            const u = await tx.user.findUnique({ where: { id: x.userId }, select: { email: true } });
            await tx.notification.updateMany({ where: { customerEmail: u.email }, data: { customerEmail: p.novo } }); // os avisos da pessoa continuam com ela
            await tx.coupon.updateMany({ where: { customerEmail: u.email }, data: { customerEmail: p.novo } });
            // Pedido ainda em andamento avisa pelo e-mail gravado nele. Pedido concluído fica como foi assinado.
            await tx.loanRequest.updateMany({ where: { userId: x.userId, email: { equals: u.email, mode: 'insensitive' }, status: { in: ['PENDING', 'RETURNING_PENDING', 'WAITING_DOCS', 'PENDING_ACCEPTANCE'] } }, data: { email: p.novo } });
        }
        await tx.customer.update({ where: { id: c.id }, data: dados }); await tx.user.update({ where: { id: x.userId }, data: dados });
        await registrarCadastro(tx, req, c.id, 'EQUIPE', mudancasProtegidas(c, dados), { origem: 'SOLICITACAO', protocolo: x.protocol });
    }
    if (x.kind === 'APARELHO') {
        const alvo = { id: String(p.aparelhoId || ''), userId: x.userId };
        const n = p.origem === 'ACESSO_RAPIDO' ? await tx.webAuthnCredential.deleteMany({ where: alvo }) : await tx.trustedDevice.deleteMany({ where: alvo });
        await tx.auditLog.create({ data: { userId: req.user!.id, userName: req.user!.name, action: 'APARELHO_REMOVIDO', entity: 'CUSTOMER', entityId: x.customerId, details: JSON.stringify({ origem: 'SOLICITACAO', protocolo: x.protocol, jaNaoExistia: n.count === 0 }) } });
    }
}

const ACOES = ['assumir', 'transferir', 'responder', 'pedir', 'resolver', 'recusar'] as const;
export type AcaoProtocolo = typeof ACOES[number];
export const ehAcao = (a: string): a is AcaoProtocolo => (ACOES as readonly string[]).includes(a);
/** Uma ação da equipe. A versão evita que duas pessoas decidam sobre a tela antiga; a chave evita resposta duplicada. */
export async function agirNoProtocolo(req: Request, id: string, acao: AcaoProtocolo, b: any) {
    const ator = req.user!, chave = lerChave(b?.chave), publico = acao === 'responder' || acao === 'pedir' || acao === 'resolver' || acao === 'recusar' ? lerTexto(b?.texto, 2, 4000, acao === 'recusar' ? 'o motivo para o cliente' : 'a resposta') : null;
    let avisar: { userId: string; protocolo: string; texto: string } | null = null;
    await prisma.$transaction(async (tx: any) => {
        await travar(tx, id);
        const x = await tx.serviceTicket.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
        if (!x) throw new ErroConta(404, 'PROTOCOLO_NAO_ENCONTRADO', 'Protocolo não encontrado.');
        if (await tx.serviceTicketMessage.count({ where: { ticketId: id, clientRequestId: chave } })) return;
        if (x.status === 'RESOLVIDO') throw new ErroConta(409, 'RESOLVIDO', 'Este protocolo já foi resolvido.');
        if (b?.versao !== undefined && Number(b.versao) !== x.version) throw new ErroConta(409, 'VERSAO_ANTIGA', 'O protocolo mudou enquanto você olhava. Confira de novo antes de agir.');
        const agora = new Date(), dados: any = { version: { increment: 1 }, updatedAt: agora }; let sistema = '';
        if (acao === 'assumir') { dados.assignedTo = ator.id; dados.status = x.status === 'ABERTO' ? 'EM_ATENDIMENTO' : x.status; sistema = 'Atendimento iniciado.'; }
        if (acao === 'transferir') {
            const alvo = String(b?.responsavelId || ''); if (!noPiloto(alvo) || !(await tx.user.count({ where: { id: alvo, role: 'ADMIN' } }))) throw new ErroConta(422, 'RESPONSAVEL_INVALIDO', 'Escolha uma pessoa da equipe com acesso.');
            dados.assignedTo = alvo; dados.status = x.status === 'ABERTO' ? 'EM_ATENDIMENTO' : x.status; await acompanharTransferencia(tx, id, alvo, ator); sistema = 'Atendimento encaminhado dentro da equipe.';
        }
        if (acao === 'responder') { dados.status = 'EM_ATENDIMENTO'; dados.assignedTo = x.assignedTo || ator.id; }
        if (acao === 'pedir') { dados.status = 'AGUARDANDO_CLIENTE'; dados.assignedTo = x.assignedTo || ator.id; }
        if (acao === 'resolver' || acao === 'recusar') {
            const muda = x.kind === 'CADASTRO' || x.kind === 'APARELHO'; if (acao === 'recusar' && !muda) throw new ErroConta(409, 'ACAO_INVALIDA', 'Só pedido de alteração pode ser recusado. Use Resolver.');
            if (acao === 'resolver') await aplicarPedido(tx, req, x);
            else if (x.customerId) await tx.auditLog.create({ data: { userId: ator.id, userName: ator.name, action: 'CADASTRO_RECUSADO', entity: 'CUSTOMER', entityId: x.customerId, details: JSON.stringify({ origem: 'EQUIPE', protocolo: x.protocol }) } });
            Object.assign(dados, { status: 'RESOLVIDO', resolvedAt: agora, assignedTo: x.assignedTo || ator.id, outcome: muda ? (acao === 'resolver' ? 'ATENDIDO' : 'RECUSADO') : null });
        }
        await tx.serviceTicketMessage.create({ data: { ticketId: id, authorId: ator.id, authorRole: publico ? 'EQUIPE' : 'SISTEMA', body: publico || sistema, clientRequestId: chave, createdAt: agora } });
        await tx.serviceTicket.update({ where: { id }, data: dados });
        if (publico) {
            const email = x.kind === 'CADASTRO' && x.payload?.campo === 'email' && acao === 'resolver' ? x.payload.novo : x.user.email;
            await tx.notification.create({ data: { customerId: x.customerId, customerEmail: email, title: acao === 'pedir' ? 'A equipe pediu uma informação' : dados.status === 'RESOLVIDO' ? 'Protocolo resolvido' : 'Nova resposta da equipe', message: `Protocolo ${x.protocol}. Abra Ajuda para ler.`, type: acao === 'pedir' ? 'WARNING' : 'INFO', requestId: null } });
            avisar = { userId: x.userId, protocolo: x.protocol, texto: acao === 'pedir' ? 'A equipe pediu uma informação.' : 'Há uma resposta da equipe.' };
        }
    });
    const a = avisar as { userId: string; protocolo: string; texto: string } | null;
    if (a) podeEnviarOpcional(a.userId, 'PUSH', 'ATENDIMENTO').then(ok => { if (ok) return sendPushToUser(a.userId, 'Atendimento', `${a.texto} Protocolo ${a.protocolo}.`, { url: '/client/help' }); }).catch(() => {});
    return detalheDaEquipe(id);
}
export async function protocolosDoCadastro(clienteId: string) {
    const rows = await prisma.serviceTicket.findMany({ where: { customerId: clienteId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 50 });
    return rows.map((x: any) => ({ ...paraCliente(x), pedido: pedidoLegivel(x)?.rotulo || null, responsavelId: x.assignedTo }));
}
