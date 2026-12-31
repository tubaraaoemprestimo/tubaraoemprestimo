import { prisma } from '../prisma';
import { historicoCadastral } from '../conta/cadastro';
import { situacaoDoContrato } from '../conta/contratos';
import { comprovantesDaConta } from '../conta/documentos';
import { pagamentosDaConta } from '../conta/extrato';
import { STATUS, TIPO } from '../conta/protocolos';
import type { Capacidades } from './capacidades';
import { ErroOperacao } from './erro';
import { centavos, nomeProduto } from './financeiro';
import { instancias } from './identidade';
import { dataBR, dataValida, diaDoInstante } from './tempo';

/** Linha do tempo do cadastro. Só consulta. Cada fato vem da tabela que o registra e entra uma vez: recibo gerado pela cobrança online não aparece de novo como comprovante enviado. */
export const TIPOS = ['CADASTRO', 'DOCUMENTO', 'CONTRATO', 'PAGAMENTO', 'PROMESSA', 'COMPROVANTE', 'PROTOCOLO', 'ATENDIMENTO'] as const;
type TipoEvento = typeof TIPOS[number];
type Destino = { tipo: 'contrato' | 'pedido' | 'comprovante' | 'protocolo' | 'conversa' | 'promessa' | 'celular'; id: string } | null;
export type Evento = { id: string; tipo: TipoEvento; em: Date; titulo: string; detalhe: string | null; situacao: string | null; origem: string; valorCentavos: number | null; destino: Destino };
const PAGINA = 25;
const PROMESSA: Record<string, string> = { OPEN: 'Em aberto', FULFILLED: 'Cumprida', BROKEN: 'Não cumprida', CANCELLED: 'Cancelada', REPLACED: 'Reagendada' };
const PEDIDO: Record<string, string> = { PENDING: 'Em análise', RETURNING_PENDING: 'Em análise', WAITING_DOCS: 'Aguardando documento', PENDING_ACCEPTANCE: 'Aguardando aceite', APPROVED: 'Aprovada', ACTIVE: 'Contrato ativo', COMPLETED: 'Concluída', PAID: 'Concluída', REJECTED: 'Recusada', CANCELLED: 'Cancelada', EXPIRED: 'Expirada', PAUSED: 'Pausada' };
const CONTRATO: Record<string, string> = { ATIVO: 'Ativo', AGUARDANDO_LIBERACAO: 'Aguardando liberação', QUITADO: 'Quitado', CANCELADO: 'Cancelado', OUTRO: 'Em conferência' };

async function eventos(clienteId: string, caps: Capacidades): Promise<Evento[]> {
    const c = await prisma.customer.findUnique({ where: { id: clienteId }, select: { joinedAt: true, isLegacy: true, user: { select: { createdAt: true } } } });
    if (!c) throw new ErroOperacao(404, 'CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
    const [pedidos, loans, vendas, pagos, comprovantes, promessas, protocolos, conversas, cadastro] = await Promise.all([
        prisma.loanRequest.findMany({ where: { customerId: clienteId }, select: { id: true, createdAt: true, status: true, profileType: true, amount: true, supplementalRequestedAt: true, supplementalUploadedAt: true, supplementalReviewedAt: true, supplementalReviewStatus: true } }),
        prisma.loan.findMany({ where: { customerId: clienteId, isInvestment: false }, select: { id: true, createdAt: true, updatedAt: true, status: true, amount: true, loanRequest: { select: { profileType: true } }, installments: { where: { status: 'PAID' }, select: { paidAt: true } } } }),
        prisma.phoneSale.findMany({ where: { customerId: clienteId }, select: { id: true, createdAt: true, status: true, paidOffAt: true, totalCents: true } }),
        pagamentosDaConta([clienteId]), comprovantesDaConta([clienteId]),
        caps.promessas ? prisma.paymentPromise.findMany({ where: { customerId: clienteId }, select: { id: true, createdAt: true, status: true, amountCents: true, promisedDate: true } }) : [],
        prisma.serviceTicket.findMany({ where: { customerId: clienteId }, select: { id: true, protocol: true, kind: true, subject: true, status: true, createdAt: true, resolvedAt: true } }),
        prisma.waConversation.findMany({ where: { customerId: clienteId, instance: { in: await instancias() }, lastMessageAt: { not: null } }, select: { id: true, lastMessageAt: true, mode: true } }),
        historicoCadastral(clienteId, false, 1, 1000),
    ]);
    const ev: Evento[] = [];
    const por = (id: string, tipo: TipoEvento, em: Date | null | undefined, titulo: string, detalhe: string | null, situacao: string | null, origem: string, destino: Destino, valorCentavos: number | null = null) => { if (em) ev.push({ id, tipo, em: new Date(em), titulo, detalhe, situacao, origem, valorCentavos, destino }); };
    por('cad', 'CADASTRO', c.joinedAt, c.isLegacy ? 'Cadastro feito pela equipe' : 'Cadastro criado', null, null, 'Cadastro', null);
    por('conta', 'CADASTRO', c.user?.createdAt, 'Conta criada no aplicativo', null, null, 'Cadastro', null);
    for (const h of cadastro.itens) por(`aud:${h.id}`, 'CADASTRO', h.em, h.acao, h.mudancas.map(m => m.campo).join(', ') || null, null, `${h.origem}, ${h.autor}`, null);
    for (const p of pedidos as any[]) {
        const d = { tipo: 'pedido' as const, id: p.id }, produto = nomeProduto(p.profileType);
        por(`ped:${p.id}`, 'DOCUMENTO', p.createdAt, 'Solicitação enviada', produto, PEDIDO[p.status] || p.status, 'Solicitações', d, centavos(p.amount) || null);
        por(`pd1:${p.id}`, 'DOCUMENTO', p.supplementalRequestedAt, 'Documento solicitado pela equipe', produto, null, 'Solicitações', d);
        por(`pd2:${p.id}`, 'DOCUMENTO', p.supplementalUploadedAt, 'Documento enviado pelo cliente', produto, null, 'Solicitações', d);
        por(`pd3:${p.id}`, 'DOCUMENTO', p.supplementalReviewedAt, 'Documento conferido', produto, p.supplementalReviewStatus === 'APPROVED' ? 'Aprovado' : 'Recusado', 'Solicitações', d);
    }
    const contrato = (id: string, produto: string, inicio: Date, status: string, fim: Date | null, valor: number, destino: Destino) => {
        const s = situacaoDoContrato(status), nome = `${produto}, final ${id.slice(-4)}`;
        por(`con:${id}`, 'CONTRATO', inicio, 'Contrato registrado', nome, CONTRATO[s], 'Contratos', destino, valor);
        if (s === 'QUITADO') por(`qui:${id}`, 'CONTRATO', fim, 'Contrato concluído', nome, 'Quitado', 'Contratos', destino);
    };
    for (const l of loans as any[]) contrato(l.id, nomeProduto(l.loanRequest?.profileType), l.createdAt, l.status, l.installments.reduce((m: Date | null, i: any) => (i.paidAt && (!m || i.paidAt > m) ? i.paidAt : m), null) || l.updatedAt, centavos(l.amount), { tipo: 'contrato', id: l.id });
    for (const v of vendas as any[]) contrato(v.id, nomeProduto('CELULAR'), v.createdAt, v.status, v.paidOffAt, v.totalCents, { tipo: 'celular', id: v.id });
    for (const p of pagos) por(`pag:${p.id}`, 'PAGAMENTO', p.em, p.descricao, `${p.produto}, final ${p.contratoFinal}`, 'Confirmado', 'Baixas do financeiro', { tipo: vendas.some((v: any) => v.id === p.contratoId) ? 'celular' : 'contrato', id: p.contratoId }, p.valorCentavos);
    for (const r of comprovantes) por(`com:${r.id}`, 'COMPROVANTE', r.em, 'Comprovante enviado', `Vencimento em ${dataBR(r.vencimento)}, contrato final ${r.contratoFinal}`, r.situacao, 'Comprovantes', { tipo: 'comprovante', id: r.id }, r.valorCentavos);
    for (const p of promessas as any[]) por(`pro:${p.id}`, 'PROMESSA', p.createdAt, 'Promessa registrada', `Para ${dataBR(p.promisedDate.toISOString().slice(0, 10))}. Não é pagamento.`, PROMESSA[p.status] || p.status, 'Promessas', { tipo: 'promessa', id: p.id }, p.amountCents);
    for (const t of protocolos as any[]) {
        por(`pt1:${t.id}`, 'PROTOCOLO', t.createdAt, `Protocolo ${t.protocol} aberto`, `${TIPO[t.kind]}: ${t.subject}`, t.status === 'AGUARDANDO_CLIENTE' ? 'Aguardando o cliente' : STATUS[t.status], 'Protocolos', { tipo: 'protocolo', id: t.id });
        por(`pt2:${t.id}`, 'PROTOCOLO', t.resolvedAt, `Protocolo ${t.protocol} resolvido`, t.subject, 'Resolvido', 'Protocolos', { tipo: 'protocolo', id: t.id });
    }
    for (const v of conversas as any[]) por(`wa:${v.id}`, 'ATENDIMENTO', v.lastMessageAt, 'Última mensagem no WhatsApp', null, v.mode === 'HUMAN_ACTIVE' ? 'Com atendente' : v.mode === 'WAITING_HUMAN' ? 'Aguardando atendente' : 'Com o robô', 'Central WhatsApp', { tipo: 'conversa', id: v.id });
    return ev.sort((a, b) => +b.em - +a.em || (a.id < b.id ? -1 : 1));
}

/** O cursor é o último evento visto: fato novo no topo não repete nem pula item na página seguinte. */
export async function linhaDoTempo(clienteId: string, caps: Capacidades, b: any) {
    const tipos = Array.isArray(b?.tipos) ? b.tipos.filter((t: any) => TIPOS.includes(t)) : [];
    const dia = (v: unknown) => { if (!v) return null; if (!dataValida(v)) throw new ErroOperacao(400, 'DATA_INVALIDA', 'Data inválida.'); return v; };
    const de = dia(b?.de), ate = dia(b?.ate), [cEm, cId] = String(b?.depois || '').split('|');
    const todos = (await eventos(clienteId, caps)).filter(e => (!tipos.length || tipos.includes(e.tipo)) && (!de || diaDoInstante(e.em) >= de) && (!ate || diaDoInstante(e.em) <= ate));
    const resto = cId ? todos.filter(e => +e.em < Number(cEm) || (+e.em === Number(cEm) && e.id > cId)) : todos, itens = resto.slice(0, PAGINA), ult = itens[itens.length - 1];
    return { clienteId, total: todos.length, itens, depois: resto.length > PAGINA ? `${+ult.em}|${ult.id}` : null };
}
