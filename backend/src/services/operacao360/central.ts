import { prisma } from '../prisma';
import type { Capacidades } from './capacidades';
import { ErroOperacao } from './erro';
import { centavos, CONTRATO_VIVO, ehJuros, nomeProduto, parcelaSelect, abertoDaParcela, pendenciasPorContrato, PENDENTES, refCurta, VENDA_VIVA } from './financeiro';
import { instancias } from './identidade';
import { montar } from './promessas';
import { montarRetornos, PRIORIDADE } from './retornos';
import { STATUS, TIPO } from '../conta/protocolos';
import { dataBR, dataValida, diaDoInstante, diaDoVencimento, diasEntre, horaDoInstante, intervalo, venceNoDia, venceuAntesDe } from './tempo';

/**
 * Filas do dia. Só consulta, sem gravação e sem rotina agendada. O cartão e a lista saem da mesma função,
 * então a contagem é sempre o tamanho da lista. Unidades diferentes (conversas, parcelas, contratos, promessas)
 * nunca são somadas. "ATUAL" = como está agora; "DIA" = recorte da data escolhida.
 */
export interface Filtro { data: string; escopo: 'minha' | 'equipe'; responsavel: string | null; produto: string | null; situacao: string | null; q: string }
export interface Item {
    id: string; clienteId: string | null; cliente: string; contratoRef: string | null; produto: string | null; obrigacao: string | null; valorCentavos: number | null;
    data: string | null; hora: string | null; ordem: number; responsavel: { id: string; nome: string | null } | null;
    situacao: string; proximaAcao: string; origem: string; destino: { tipo: 'conversa' | 'ficha' | 'promessa' | 'modulo' | 'protocolo' | 'retorno'; id: string }; promessa?: any; retorno?: any;
}
interface Fila {
    id: string; titulo: string; unidade: string; referencia: 'ATUAL' | 'DIA'; criterio: string; origem: string;
    /** false = a origem não guarda responsável; em "Minha fila" ela aparece como fila da equipe. */
    temResponsavel?: boolean; valor?: 'previsto' | 'recebido' | 'prometido'; requer?: keyof Capacidades;
    carregar?: (c: Contexto) => Promise<Item[]>; indisponivel?: string;
}
interface Contexto { f: Filtro; agora: Date; hoje: string; dono: string | null; pendencias: () => ReturnType<typeof pendenciasPorContrato> }
/** Teto de leitura por fila. Se bater, o cartão avisa que a contagem é parcial. */
const TETO = 5000;
export const PAGINA = 20;
const ord = (d: Date | string | null | undefined) => (d ? +new Date(d) : 0);

async function nomes(ids: (string | null)[]) {
    const u = [...new Set(ids.filter(Boolean))] as string[];
    return new Map<string, string>(u.length ? (await prisma.user.findMany({ where: { id: { in: u } }, select: { id: true, name: true } })).map((x: any) => [x.id, x.name]) : []);
}
async function clientes(ids: (string | null)[]) {
    const u = [...new Set(ids.filter(Boolean))] as string[];
    return new Map<string, string>(u.length ? (await prisma.customer.findMany({ where: { id: { in: u } }, select: { id: true, name: true } })).map((x: any) => [x.id, x.name]) : []);
}

const promessas = (where: (c: Contexto) => any, situacao: (p: any) => string, acao: (p: any) => string) => async (c: Contexto): Promise<Item[]> => {
    const rows = await prisma.paymentPromise.findMany({ where: { ...where(c), ...(c.dono ? { ownerId: c.dono } : {}) }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], take: TETO });
    return (await montar(rows)).map(p => ({
        id: p.id, clienteId: p.clienteId, cliente: p.cliente || 'Cliente não encontrado', contratoRef: p.contratoRef, produto: p.produto, obrigacao: p.obrigacao.rotulo, valorCentavos: p.valorCentavos,
        data: p.data, hora: p.hora, ordem: ord(p.prazoAte), responsavel: p.responsavel, situacao: situacao(p), proximaAcao: acao(p), origem: 'Promessas', destino: { tipo: 'promessa', id: p.id }, promessa: p,
    }));
};
const CONF: Record<string, string> = { SEM_PAGAMENTO: 'Sem pagamento confirmado', A_CONFERIR: 'A conferir', COMPATIVEL: 'Pagamento compatível', CONFIRMADA: 'Confirmada', REVISAR: 'Revisar' };
const ESTADO: Record<string, string> = { FULFILLED: 'Cumprida', BROKEN: 'Não cumprida' };

export const FILAS: Fila[] = [
    {
        id: 'conversas', titulo: 'Conversas aguardando atendimento', unidade: 'conversas', referencia: 'ATUAL', origem: 'Central WhatsApp', temResponsavel: true,
        criterio: 'Conversas na fila humana, ou com atendente, em que a última mensagem é do cliente. Não lida é outra coisa e não conta aqui.',
        async carregar({ dono }) {
            const rows = await prisma.waConversation.findMany({
                where: { instance: { in: await instancias() }, archived: false, OR: [{ mode: 'WAITING_HUMAN' }, { mode: 'HUMAN_ACTIVE', lastMessageFromMe: false }], ...(dono ? { assignedTo: dono } : {}) },
                select: { id: true, name: true, customerId: true, assignedTo: true, mode: true, waitingSince: true, lastMessageAt: true }, take: TETO, orderBy: { lastMessageAt: 'asc' },
            });
            const [cs, us] = await Promise.all([clientes(rows.map((r: any) => r.customerId)), nomes(rows.map((r: any) => r.assignedTo))]);
            return rows.map((r: any) => {
                const desde = r.mode === 'WAITING_HUMAN' ? r.waitingSince || r.lastMessageAt : r.lastMessageAt;
                return { id: r.id, clienteId: r.customerId, cliente: cs.get(r.customerId) || r.name || 'Contato sem cadastro', contratoRef: null, produto: null, obrigacao: null, valorCentavos: null, data: desde ? diaDoInstante(desde) : null, hora: desde ? horaDoInstante(desde) : null, ordem: ord(desde), responsavel: r.assignedTo ? { id: r.assignedTo, nome: us.get(r.assignedTo) || null } : null, situacao: r.mode === 'WAITING_HUMAN' ? 'Aguardando atendente' : 'Cliente aguardando resposta', proximaAcao: r.mode === 'WAITING_HUMAN' ? 'Abrir e assumir' : 'Abrir e responder', origem: 'Central WhatsApp', destino: { tipo: 'conversa', id: r.id } };
            });
        },
    },
    {
        id: 'retornos', titulo: 'Retornos agendados', unidade: 'retornos', referencia: 'ATUAL', origem: 'Retornos de atendimento', temResponsavel: true, requer: 'cliente',
        criterio: 'Retornos abertos, do mais atrasado para o mais distante. É lembrete interno: não é promessa de pagamento nem cobrança.',
        async carregar({ dono }) {
            const rows = await montarRetornos(await prisma.followUp.findMany({ where: { status: 'ABERTO', ...(dono ? { ownerId: dono } : {}) }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], take: TETO }));
            return rows.map(r => ({
                id: r.id, clienteId: r.clienteId, cliente: r.cliente || 'Cliente não encontrado', contratoRef: null, produto: null, obrigacao: r.assunto, valorCentavos: null, data: r.data, hora: r.hora, ordem: ord(r.prazoAte), responsavel: r.responsavel,
                situacao: r.prazo === 'PRAZO_PASSADO' ? 'Atrasado' : r.prazo === 'PARA_HOJE' ? 'Para hoje' : 'Próximo', proximaAcao: `Prioridade ${PRIORIDADE[r.prioridade].toLowerCase()}${r.protocolo ? `, protocolo ${r.protocolo}` : ''}`, origem: 'Retornos', destino: { tipo: 'retorno' as const, id: r.id }, retorno: r,
            }));
        },
    },
    {
        id: 'protocolos', titulo: 'Protocolos dos clientes', unidade: 'protocolos', referencia: 'ATUAL', origem: 'Protocolos', temResponsavel: true, requer: 'cliente',
        criterio: 'Protocolos abertos pelo aplicativo e ainda não resolvidos. Os de segurança da conta vêm primeiro.',
        async carregar({ dono }) {
            const rows = await prisma.serviceTicket.findMany({ where: { status: { not: 'RESOLVIDO' }, ...(dono ? { assignedTo: dono } : {}) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: TETO, include: { user: { select: { name: true } } } });
            const [cs, us] = await Promise.all([clientes(rows.map((r: any) => r.customerId)), nomes(rows.map((r: any) => r.assignedTo))]);
            return rows.map((r: any) => ({
                id: r.id, clienteId: r.customerId, cliente: cs.get(r.customerId) || r.user.name, contratoRef: r.protocol, produto: null, obrigacao: `${TIPO[r.kind]}: ${r.subject}`, valorCentavos: null, data: diaDoInstante(r.createdAt), hora: horaDoInstante(r.createdAt),
                ordem: (r.kind === 'SEGURANCA' ? 0 : 1e13) + ord(r.createdAt), responsavel: r.assignedTo ? { id: r.assignedTo, nome: us.get(r.assignedTo) || null } : null, situacao: r.status === 'AGUARDANDO_CLIENTE' ? 'Aguardando o cliente' : STATUS[r.status],
                proximaAcao: r.status === 'AGUARDANDO_CLIENTE' ? 'Aguardar a resposta do cliente' : r.assignedTo ? 'Responder ou resolver' : 'Assumir o atendimento', origem: 'Protocolos', destino: { tipo: 'protocolo' as const, id: r.id },
            }));
        },
    },
    {
        id: 'promessas_conferir', titulo: 'Prazos passados a conferir', unidade: 'promessas', referencia: 'ATUAL', origem: 'Promessas', temResponsavel: true, valor: 'prometido', requer: 'promessas',
        criterio: 'Promessas em aberto com prazo vencido. Sem horário, o prazo vai até o fim do dia. Nada é marcado como descumprido sozinho.',
        carregar: promessas(c => ({ status: 'OPEN', dueAt: { lte: c.agora } }), p => CONF[p.conferencia.situacao], p => (p.conferencia.situacao === 'COMPATIVEL' ? 'Revisar pagamento e confirmar' : 'Conferir e falar com o cliente')),
    },
    {
        id: 'promessas_dia', titulo: 'Promessas do dia', unidade: 'promessas', referencia: 'DIA', origem: 'Promessas', temResponsavel: true, valor: 'prometido', requer: 'promessas',
        criterio: 'Promessas em aberto ou já conferidas com data prometida neste dia. O valor é o combinado, não entra em previsto nem em recebido.',
        carregar: promessas(c => ({ promisedDate: new Date(`${c.f.data}T00:00:00Z`), status: { in: ['OPEN', 'FULFILLED', 'BROKEN'] } }), p => ESTADO[p.estado] || (p.prazo === 'PRAZO_PASSADO' ? 'Prazo passado' : CONF[p.conferencia.situacao]), p => (p.estado === 'OPEN' ? 'Acompanhar o combinado' : 'Consultar')),
    },
    {
        id: 'promessas_nao_cumpridas', titulo: 'Compromissos não cumpridos', unidade: 'promessas', referencia: 'ATUAL', origem: 'Promessas', temResponsavel: true, valor: 'prometido', requer: 'promessas',
        criterio: 'Promessas marcadas pela equipe como não cumpridas, sem outra promessa em aberto no contrato e com a obrigação ainda por pagar.',
        async carregar(c) {
            const itens = await promessas(() => ({ status: 'BROKEN' }), p => (p.conferencia.situacao === 'REVISAR' ? 'Revisar' : 'Não cumprida'), () => 'Retomar o contato')(c);
            const abertas = await prisma.paymentPromise.findMany({ where: { status: 'OPEN' }, select: { loanId: true, phoneSaleId: true } });
            const vivos = new Set(abertas.map((a: any) => a.loanId || a.phoneSaleId));
            // Obrigação já paga ou cancelada sai da fila, a menos que o pagamento permita confirmar a própria promessa.
            const encerrada = (p: any) => ['PAID', 'CANCELLED'].includes(p.obrigacao.situacao) && p.conferencia.situacao !== 'REVISAR';
            return itens.filter(i => !vivos.has(i.promessa.contratoId) && !encerrada(i.promessa));
        },
    },
    {
        id: 'vencendo', titulo: 'Parcelas vencendo no dia', unidade: 'parcelas', referencia: 'DIA', origem: 'Contratos e celulares',
        criterio: 'Recorrências ainda em aberto com vencimento neste dia. Em data passada, mostra o que vencia no dia e continua em aberto agora.',
        async carregar({ f }) {
            const [loans, cel] = await Promise.all([
                prisma.installment.findMany({ where: { ...venceNoDia(f.data), status: { in: PENDENTES }, loan: { status: { in: CONTRATO_VIVO }, isInvestment: false } }, select: { ...parcelaSelect, loan: { select: { id: true, customer: { select: { id: true, name: true } }, loanRequest: { select: { profileType: true } } } } }, take: TETO, orderBy: { id: 'asc' } }),
                prisma.phoneSaleInstallment.findMany({ where: { ...venceNoDia(f.data), status: { in: ['OPEN', 'PARTIAL'] }, sale: { status: { in: VENDA_VIVA } } }, select: { id: true, dueDate: true, amountCents: true, paidCents: true, number: true, sale: { select: { id: true, customerId: true } } }, take: TETO, orderBy: { id: 'asc' } }),
            ]);
            const cs = await clientes(cel.map((x: any) => x.sale.customerId));
            return [
                ...loans.map((i: any) => ({ id: i.id, clienteId: i.loan.customer?.id || null, cliente: i.loan.customer?.name || 'Cliente não encontrado', contratoRef: refCurta(i.loan.id), produto: nomeProduto(i.loan.loanRequest?.profileType), obrigacao: ehJuros(i.loan.loanRequest?.profileType, i) ? 'Juros do mês' : 'Recorrência', valorCentavos: abertoDaParcela(i), data: f.data, hora: null, ordem: 0, responsavel: null, situacao: i.status === 'AWAITING_CONFIRMATION' ? 'Em conferência' : 'Em aberto', proximaAcao: i.status === 'AWAITING_CONFIRMATION' ? 'Aguardar conferência' : 'Acompanhar vencimento', origem: 'Contratos', destino: { tipo: 'ficha' as const, id: i.loan.customer?.id || '' } })),
                ...cel.map((i: any) => ({ id: i.id, clienteId: i.sale.customerId, cliente: cs.get(i.sale.customerId) || 'Cliente não encontrado', contratoRef: refCurta(i.sale.id), produto: nomeProduto('CELULAR'), obrigacao: `Recorrência ${i.number}`, valorCentavos: i.amountCents - i.paidCents, data: f.data, hora: null, ordem: 0, responsavel: null, situacao: 'Em aberto', proximaAcao: 'Acompanhar vencimento', origem: 'Celulares', destino: { tipo: 'ficha' as const, id: i.sale.customerId } })),
            ];
        },
    },
    {
        id: 'atrasos', titulo: 'Atrasos em aberto', unidade: 'contratos', referencia: 'ATUAL', origem: 'Operação de hoje e celulares', valor: undefined,
        criterio: 'Contratos cuja pendência mais antiga já venceu, com o mesmo critério do cartão “Em Atraso” do painel, mais as vendas de celular vencidas.',
        async carregar({ hoje, pendencias }) {
            const [loans, cel] = await Promise.all([
                pendencias(),
                prisma.phoneSale.findMany({ where: { status: { in: VENDA_VIVA }, installments: { some: { status: { in: ['OPEN', 'PARTIAL'] }, ...venceuAntesDe(hoje) } } }, select: { id: true, customerId: true, installments: { where: { status: { in: ['OPEN', 'PARTIAL'] }, ...venceuAntesDe(hoje) }, orderBy: { dueDate: 'asc' }, select: { dueDate: true, amountCents: true, paidCents: true } } }, take: TETO, orderBy: { id: 'asc' } }),
            ]);
            const cs = await clientes(cel.map((x: any) => x.customerId));
            const dias = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'} de atraso`;
            return [
                ...loans.filter(p => !p.pagouHoje && p.vencimento < hoje).map(p => ({ id: p.loan.id, clienteId: p.loan.customer?.id || null, cliente: p.loan.customer?.name || 'Cliente não encontrado', contratoRef: refCurta(p.loan.id), produto: nomeProduto(p.loan.loanRequest?.profileType), obrigacao: dias(p.diasAtraso), valorCentavos: p.valorCentavos, data: p.vencimento, hora: null, ordem: Date.parse(p.vencimento), responsavel: null, situacao: p.parcela?.status === 'AWAITING_CONFIRMATION' ? 'Em conferência' : 'Em atraso', proximaAcao: 'Abrir a ficha', origem: 'Contratos', destino: { tipo: 'ficha' as const, id: p.loan.customer?.id || '' } })),
                ...cel.map((v: any) => { const venc = diaDoVencimento(v.installments[0].dueDate); return { id: v.id, clienteId: v.customerId, cliente: cs.get(v.customerId) || 'Cliente não encontrado', contratoRef: refCurta(v.id), produto: nomeProduto('CELULAR'), obrigacao: dias(diasEntre(venc, hoje)), valorCentavos: v.installments.reduce((s: number, i: any) => s + i.amountCents - i.paidCents, 0), data: venc, hora: null, ordem: Date.parse(venc), responsavel: null, situacao: 'Em atraso', proximaAcao: 'Abrir a ficha', origem: 'Celulares', destino: { tipo: 'ficha' as const, id: v.customerId } }; }),
            ];
        },
    },
    {
        id: 'comprovantes', titulo: 'Comprovantes pendentes', unidade: 'comprovantes', referencia: 'ATUAL', origem: 'Central Financeira',
        criterio: 'Comprovantes enviados pelos clientes e ainda não conferidos. Comprovante recebido não é pagamento confirmado.',
        async carregar() {
            const rows = await prisma.paymentReceipt.findMany({ where: { status: 'PENDING' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: TETO, select: { id: true, customerId: true, installmentId: true, amount: true, createdAt: true } });
            const [cs, is] = await Promise.all([clientes(rows.map((r: any) => r.customerId)), rows.length ? prisma.installment.findMany({ where: { id: { in: [...new Set(rows.map((r: any) => r.installmentId))] as string[] } }, select: { id: true, loan: { select: { id: true, loanRequest: { select: { profileType: true } } } } } }) : []]);
            const mi = new Map<string, any>(is.map((i: any) => [i.id, i.loan]));
            return rows.map((r: any) => { const l = mi.get(r.installmentId); return { id: r.id, clienteId: r.customerId, cliente: cs.get(r.customerId) || 'Cliente não encontrado', contratoRef: l ? refCurta(l.id) : null, produto: l ? nomeProduto(l.loanRequest?.profileType) : null, obrigacao: 'Comprovante enviado', valorCentavos: r.amount === null ? null : centavos(r.amount), data: diaDoInstante(r.createdAt), hora: horaDoInstante(r.createdAt), ordem: ord(r.createdAt), responsavel: null, situacao: 'Aguardando conferência', proximaAcao: 'Conferir na Central Financeira', origem: 'Comprovantes', destino: { tipo: 'modulo' as const, id: 'comprovantes' } }; });
        },
    },
    {
        id: 'solicitacoes', titulo: 'Solicitações aguardando análise', unidade: 'solicitações', referencia: 'ATUAL', origem: 'Solicitações e celulares',
        criterio: 'Pedidos novos, de clientes antigos ou com documento extra enviado para revisão, e propostas de celular em análise.',
        async carregar() {
            const [reqs, cel] = await Promise.all([
                prisma.loanRequest.findMany({ where: { OR: [{ status: { in: ['PENDING', 'RETURNING_PENDING'] } }, { status: 'WAITING_DOCS', supplementalUploadedAt: { not: null }, OR: [{ supplementalReviewStatus: null }, { supplementalReviewStatus: 'PENDING' }] }] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: TETO, select: { id: true, customerId: true, clientName: true, amount: true, profileType: true, status: true, isInvestment: true, createdAt: true } }),
                prisma.phoneFinancingApplication.findMany({ where: { status: { in: ['submitted', 'under_review'] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: TETO, select: { id: true, customerId: true, createdAt: true, status: true } }),
            ]);
            const cs = await clientes(cel.map((x: any) => x.customerId));
            const base = (r: any) => ({ data: diaDoInstante(r.createdAt), hora: horaDoInstante(r.createdAt), ordem: ord(r.createdAt), responsavel: null, contratoRef: refCurta(r.id), clienteId: r.customerId || null });
            return [
                ...reqs.map((r: any) => ({ ...base(r), id: r.id, cliente: r.clientName, produto: r.isInvestment ? 'Investimento' : nomeProduto(r.profileType), obrigacao: 'Valor solicitado', valorCentavos: centavos(r.amount), situacao: r.status === 'WAITING_DOCS' ? 'Documento enviado para revisão' : r.status === 'RETURNING_PENDING' ? 'Cliente antigo' : 'Pendente', proximaAcao: 'Analisar em Solicitações', origem: 'Solicitações', destino: { tipo: 'modulo' as const, id: r.isInvestment ? 'investimentos' : 'solicitacoes' } })),
                ...cel.map((r: any) => ({ ...base(r), id: r.id, cliente: cs.get(r.customerId) || 'Cliente não encontrado', produto: nomeProduto('CELULAR'), obrigacao: 'Proposta de celular', valorCentavos: null, situacao: r.status === 'under_review' ? 'Em análise' : 'Enviada', proximaAcao: 'Analisar em Financiamento de celulares', origem: 'Celulares', destino: { tipo: 'modulo' as const, id: 'celulares' } })),
            ];
        },
    },
    {
        id: 'renegociacoes', titulo: 'Renegociações pendentes', unidade: 'propostas', referencia: 'ATUAL', origem: 'Score e Renegociação', criterio: 'Propostas de renegociação ainda sem resposta.',
        indisponivel: 'As propostas de renegociação ficam guardadas só no navegador de quem as criou, então o servidor não consegue listar. Abra Score & Renegociação no computador de origem.',
    },
    {
        id: 'falhas', titulo: 'Falhas de comunicação', unidade: 'envios', referencia: 'DIA', origem: 'Central WhatsApp e régua',
        criterio: 'Mensagens da Central e avisos da régua que falharam neste dia. Abrir o item não reenvia nada.',
        async carregar({ f }) {
            const dia = intervalo(f.data);
            const [msgs, regua] = await Promise.all([
                prisma.waMessage.findMany({ where: { status: 'FAILED', timestamp: dia, instance: { in: await instancias() } }, orderBy: [{ timestamp: 'asc' }, { id: 'asc' }], take: TETO, select: { id: true, timestamp: true, senderUserId: true, conversation: { select: { id: true, name: true, customerId: true } } } }),
                prisma.collectionDispatch.findMany({ where: { status: 'FAILED', createdAt: dia }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: TETO, select: { id: true, customerId: true, loanId: true, createdAt: true } }),
            ]);
            const [cs, us] = await Promise.all([clientes([...msgs.map((m: any) => m.conversation.customerId), ...regua.map((r: any) => r.customerId)]), nomes(msgs.map((m: any) => m.senderUserId))]);
            return [
                ...msgs.map((m: any) => ({ id: m.id, clienteId: m.conversation.customerId, cliente: cs.get(m.conversation.customerId) || m.conversation.name || 'Contato sem cadastro', contratoRef: null, produto: null, obrigacao: 'Mensagem não enviada', valorCentavos: null, data: f.data, hora: horaDoInstante(m.timestamp), ordem: ord(m.timestamp), responsavel: m.senderUserId ? { id: m.senderUserId, nome: us.get(m.senderUserId) || null } : null, situacao: 'Falha no envio', proximaAcao: 'Abrir a conversa e decidir', origem: 'Central WhatsApp', destino: { tipo: 'conversa' as const, id: m.conversation.id } })),
                ...regua.map((r: any) => ({ id: r.id, clienteId: r.customerId, cliente: cs.get(r.customerId) || 'Cliente não encontrado', contratoRef: refCurta(r.loanId), produto: null, obrigacao: 'Aviso da régua', valorCentavos: null, data: f.data, hora: horaDoInstante(r.createdAt), ordem: ord(r.createdAt), responsavel: null, situacao: 'Falha no envio', proximaAcao: 'Conferir na régua', origem: 'Régua de cobrança', destino: { tipo: 'modulo' as const, id: 'regua' } })),
            ];
        },
    },
    {
        id: 'previsto', titulo: 'Previsto no financeiro', unidade: 'contratos', referencia: 'DIA', origem: 'Operação de hoje', valor: 'previsto',
        criterio: 'Mesmo cálculo de “Cobrança Hoje” do painel: contratos cuja pendência mais antiga vence neste dia, com juros e encargos já lançados. Não inclui celulares nem promessas.',
        async carregar({ f, hoje, pendencias }) {
            return (await pendencias()).filter(p => p.vencimento === f.data && !(f.data === hoje && p.pagouHoje)).map(p => ({ id: p.loan.id, clienteId: p.loan.customer?.id || null, cliente: p.loan.customer?.name || 'Cliente não encontrado', contratoRef: refCurta(p.loan.id), produto: nomeProduto(p.loan.loanRequest?.profileType), obrigacao: 'Cobrança do ciclo', valorCentavos: p.valorCentavos, data: p.vencimento, hora: null, ordem: 0, responsavel: null, situacao: 'Previsto', proximaAcao: 'Consultar a ficha', origem: 'Contratos', destino: { tipo: 'ficha' as const, id: p.loan.customer?.id || '' } }));
        },
    },
    {
        id: 'recebido', titulo: 'Recebido no financeiro', unidade: 'lançamentos', referencia: 'DIA', origem: 'Fluxo de caixa', valor: 'recebido',
        criterio: 'Entradas de pagamento lançadas no caixa neste dia, a mesma origem de “Recebido Hoje”. Recebimentos de celular ficam no módulo próprio.',
        async carregar({ f }) {
            const rows = await prisma.transaction.findMany({ where: { type: 'IN', category: 'PAYMENT', date: intervalo(f.data) }, orderBy: [{ date: 'asc' }, { id: 'asc' }], take: TETO, select: { id: true, amount: true, date: true } });
            return rows.map((t: any) => ({ id: t.id, clienteId: null, cliente: 'Lançamento do caixa', contratoRef: refCurta(t.id), produto: null, obrigacao: 'Entrada de pagamento', valorCentavos: centavos(t.amount), data: f.data, hora: horaDoInstante(t.date), ordem: ord(t.date), responsavel: null, situacao: 'Recebido', proximaAcao: 'Consultar o caixa', origem: 'Fluxo de caixa', destino: { tipo: 'modulo' as const, id: 'caixa' } }));
        },
    },
];

export function lerFiltro(q: Record<string, unknown>, agora = new Date()): Filtro {
    const s = (v: unknown, n = 80) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
    const data = s(q.data, 10) || diaDoInstante(agora);
    if (!dataValida(data) || Math.abs(diasEntre(data, diaDoInstante(agora))) > 732) throw new ErroOperacao(400, 'DATA_INVALIDA', 'Data inválida.');
    return { data, escopo: q.escopo === 'minha' ? 'minha' : 'equipe', responsavel: s(q.responsavel) || null, produto: s(q.produto) || null, situacao: s(q.situacao) || null, q: s(q.q, 60) };
}
function contexto(f: Filtro, operadorId: string): Contexto {
    const agora = new Date();
    let p: ReturnType<typeof pendenciasPorContrato> | null = null; // uma leitura por requisição para as filas que usam
    return { f, agora, hoje: diaDoInstante(agora), dono: f.escopo === 'minha' ? operadorId : f.responsavel, pendencias: () => (p ||= pendenciasPorContrato(agora)) };
}
const limpo = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
async function itensDa(fila: Fila, c: Contexto) {
    const brutos = await fila.carregar!(c), q = limpo(c.f.q);
    const itens = brutos.filter(i => (!c.dono || !fila.temResponsavel || i.responsavel?.id === c.dono) && (!c.f.produto || i.produto === c.f.produto) && (!q || limpo(`${i.cliente} ${i.contratoRef || ''}`).includes(q)));
    itens.sort((a, b) => a.ordem - b.ordem || (a.id < b.id ? -1 : 1));
    return { itens, parcial: brutos.length >= TETO };
}
const permitidas = (caps: Capacidades) => FILAS.filter(f => !f.requer || caps[f.requer]);
const cabecalho = ({ id, titulo, unidade, referencia, criterio, origem, valor, temResponsavel }: Fila) => ({ id, titulo, unidade, referencia, criterio, origem, valor: valor || null, temResponsavel: !!temResponsavel });

export async function resumo(f: Filtro, operadorId: string, caps: Capacidades) {
    const c = contexto(f, operadorId);
    const cartoes = await Promise.all(permitidas(caps).map(async fila => {
        const base = cabecalho(fila);
        if (!fila.carregar) return { ...base, estado: 'INDISPONIVEL' as const, motivo: fila.indisponivel };
        try {
            const { itens, parcial } = await itensDa(fila, c);
            return { ...base, estado: 'OK' as const, quantidade: itens.length, parcial, valorCentavos: fila.valor ? itens.reduce((s, i) => s + (i.valorCentavos || 0), 0) : null };
        } catch (e: any) { console.error('[Operacao360] fila indisponível:', fila.id, e?.code || e?.name); return { ...base, estado: 'ERRO' as const }; }
    }));
    return { data: f.data, dataBR: dataBR(f.data), hoje: c.hoje, momento: f.data === c.hoje ? 'HOJE' : f.data < c.hoje ? 'PASSADO' : 'FUTURO', geradaEm: c.agora, cartoes };
}

export async function lista(filaId: string, f: Filtro, operadorId: string, caps: Capacidades, pagina = 1) {
    const fila = permitidas(caps).find(x => x.id === filaId);
    if (!fila) throw new ErroOperacao(404, 'FILA_NAO_ENCONTRADA', 'Fila não encontrada.');
    if (!fila.carregar) throw new ErroOperacao(409, 'FILA_INDISPONIVEL', fila.indisponivel!);
    const c = contexto(f, operadorId), { itens, parcial } = await itensDa(fila, c);
    const filtrados = f.situacao ? itens.filter(i => i.situacao === f.situacao) : itens;
    const paginas = Math.max(1, Math.ceil(filtrados.length / PAGINA)), p = Math.min(paginas, Math.max(1, Math.trunc(pagina) || 1));
    return {
        fila: cabecalho(fila), data: f.data, hoje: c.hoje, geradaEm: c.agora, total: filtrados.length, parcial, pagina: p, paginas,
        situacoes: [...new Set(itens.map(i => i.situacao))].sort(), produtos: [...new Set(itens.map(i => i.produto).filter(Boolean))].sort(),
        itens: filtrados.slice((p - 1) * PAGINA, p * PAGINA).map(({ ordem: _ordem, ...i }) => i),
    };
}

/** Filtros extras da lista de conversas: ids das conversas com vínculo confirmado que atendem ao critério. */
export async function conversasPorFiltro(filtro: string, caps: Capacidades): Promise<string[] | null> {
    const hoje = diaDoInstante(new Date());
    let donos: (string | null)[];
    if (filtro === 'atraso' && caps.whatsapp && caps.cliente) {
        const vinculados = (await prisma.waConversation.findMany({ where: { customerId: { not: null } }, select: { customerId: true }, distinct: ['customerId'] })).map((c: any) => c.customerId);
        const [l, c] = await Promise.all([
            prisma.loan.findMany({ where: { customerId: { in: vinculados }, status: { in: CONTRATO_VIVO }, isInvestment: false, installments: { some: { status: { in: PENDENTES }, ...venceuAntesDe(hoje) } } }, select: { customerId: true }, distinct: ['customerId'] }),
            prisma.phoneSale.findMany({ where: { customerId: { in: vinculados }, status: { in: VENDA_VIVA }, installments: { some: { status: { in: ['OPEN', 'PARTIAL'] }, ...venceuAntesDe(hoje) } } }, select: { customerId: true }, distinct: ['customerId'] }),
        ]);
        donos = [...l, ...c].map((x: any) => x.customerId);
    } else if ((filtro === 'promessa_hoje' || filtro === 'retorno_vencido') && caps.whatsapp && caps.promessas) {
        const agora = new Date();
        const p = await prisma.paymentPromise.findMany({ where: { status: 'OPEN', ...(filtro === 'promessa_hoje' ? { promisedDate: new Date(`${hoje}T00:00:00Z`), dueAt: { gt: agora } } : { dueAt: { lte: agora } }) }, select: { customerId: true }, distinct: ['customerId'] });
        donos = p.map((x: any) => x.customerId);
    } else return null;
    return (await prisma.waConversation.findMany({ where: { customerId: { in: donos as string[] } }, select: { id: true }, orderBy: { lastMessageAt: 'desc' }, take: TETO })).map((c: any) => c.id);
}
