import { prisma } from '../prisma';
import { indicadoresDaLista } from '../conta/indicadores';
import { STATUS } from '../conta/protocolos';
import { ErroOperacao } from './erro';
import { instancias } from './identidade';
import { nomesDe } from './notas';
import { dataBR } from './tempo';

/**
 * Resumo para quem atende, montado só com registros do sistema. Não usa IA: o texto do cliente é citado como veio e nunca é lido como instrução.
 * Não envia nada, não decide crédito e não negocia valor. O que não existe aparece como lacuna.
 */
type Fonte = { nome: string; em: Date | null; destino: { tipo: 'protocolo' | 'retorno' | 'conversa'; id: string } | null };
export async function resumoDoAtendimento(clienteId: string) {
    const c = await prisma.customer.findUnique({ where: { id: clienteId }, select: { id: true, name: true, userId: true, phone: true } });
    if (!c) throw new ErroOperacao(404, 'CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
    const [protocolos, retorno, conversa, recibos, indicadores] = await Promise.all([
        prisma.serviceTicket.findMany({ where: { customerId: clienteId }, orderBy: { updatedAt: 'desc' }, take: 20, include: { messages: { where: { authorRole: { in: ['CLIENTE', 'EQUIPE'] } }, orderBy: { createdAt: 'desc' }, take: 10 } } }),
        prisma.followUp.findFirst({ where: { customerId: clienteId, status: 'ABERTO' }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }] }),
        prisma.waConversation.findFirst({ where: { customerId: clienteId, instance: { in: await instancias() }, archived: false }, orderBy: { lastMessageAt: 'desc' }, select: { id: true, mode: true, assignedTo: true, lastMessageAt: true } }),
        prisma.paymentReceipt.count({ where: { customerId: clienteId, status: 'PENDING' } }),
        indicadoresDaLista(clienteId),
    ]);
    const x: any = protocolos.find((p: any) => p.status !== 'RESOLVIDO') || protocolos[0] || null, aberto = !!x && x.status !== 'RESOLVIDO', contratos = indicadores(c).contratos;
    const nomes = await nomesDe([x?.assignedTo, retorno?.ownerId, conversa?.assignedTo]), doCliente = x?.messages.find((m: any) => m.authorRole === 'CLIENTE'), daEquipe = x?.messages.find((m: any) => m.authorRole === 'EQUIPE');
    const fontes: Fonte[] = [], lacunas: string[] = [];
    if (x) fontes.push({ nome: `Protocolo ${x.protocol}`, em: x.updatedAt, destino: { tipo: 'protocolo', id: x.id } }); else lacunas.push('Nenhum protocolo aberto por este cliente.');
    if (retorno) fontes.push({ nome: 'Retorno agendado', em: retorno.updatedAt, destino: { tipo: 'retorno', id: retorno.id } }); else lacunas.push('Nenhum retorno agendado.');
    if (conversa) fontes.push({ nome: 'Conversa vinculada no WhatsApp', em: conversa.lastMessageAt, destino: { tipo: 'conversa', id: conversa.id } }); else lacunas.push('Nenhuma conversa de WhatsApp com vínculo confirmado.');
    fontes.push({ nome: 'Contratos e comprovantes', em: new Date(), destino: null });
    const responsavel = (aberto && x.assignedTo) || retorno?.ownerId || conversa?.assignedTo || null, semResposta = !daEquipe || (doCliente && doCliente.createdAt > daEquipe.createdAt);
    const proximaAcao = aberto && x.status === 'AGUARDANDO_CLIENTE' ? 'Aguardar a resposta do cliente ao que a equipe pediu.'
        : aberto && semResposta ? 'Responder ao cliente no protocolo.'
        : retorno ? `Fazer o retorno: ${retorno.subject}.`
        : conversa?.mode === 'WAITING_HUMAN' ? 'Atender a conversa que aguarda alguém da equipe.'
        : recibos ? 'Conferir o comprovante que aguarda análise.'
        : aberto ? 'Concluir o protocolo ou pedir o que falta.' : 'Nenhuma ação pendente registrada.';
    const status = x && (x.status === 'AGUARDANDO_CLIENTE' ? 'Aguardando o cliente' : STATUS[x.status]);
    return {
        clienteId, geradoEm: new Date(), assunto: x?.subject || (conversa ? 'Conversa no WhatsApp' : null), ultimoPedido: doCliente ? { texto: doCliente.body.slice(0, 400), em: doCliente.createdAt } : null,
        encaminhamento: x ? `${status}. ${daEquipe ? `Última resposta da equipe: "${daEquipe.body.slice(0, 200)}"` : 'A equipe ainda não respondeu.'}` : conversa ? (conversa.mode === 'WAITING_HUMAN' ? 'Conversa aguardando atendente.' : conversa.mode === 'HUMAN_ACTIVE' ? 'Conversa com atendente.' : 'Conversa com o robô.') : null,
        responsavel: responsavel ? nomes.get(responsavel) || 'Não encontrado' : null, prazo: retorno ? `${dataBR(retorno.dueDate.toISOString().slice(0, 10))}${retorno.dueTime ? ` às ${retorno.dueTime}` : ''}` : null, atrasado: !!retorno && retorno.dueAt <= new Date(),
        proximaAcao, situacao: { contratosVigentes: contratos.vigentes, emAtraso: contratos.emAtraso, comprovantesEmAnalise: recibos }, fontes, lacunas,
    };
}
