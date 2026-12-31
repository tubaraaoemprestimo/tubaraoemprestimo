import { prisma } from '../prisma';
import { noPiloto } from './capacidades';
import { ErroOperacao } from './erro';
import { lerChave, nomesDe } from './notas';
import type { Ator } from './promessas';
import { dataBR, dataValida, diaDoInstante, fimDoPrazo, horaValida, prazoDe, somarDias } from './tempo';

/**
 * Retorno de atendimento: um lembrete interno, guardado no banco. Não cobra, não promete pagamento e não envia mensagem.
 * Sem rotina agendada: a fila lê o que está gravado, então reiniciar o servidor não repete nem perde nenhum.
 */
const recusar = (s: number, c: string, m: string) => new ErroOperacao(s, c, m);
const PRIORIDADES = ['ALTA', 'NORMAL', 'BAIXA'];
export const PRIORIDADE: Record<string, string> = { ALTA: 'Alta', NORMAL: 'Normal', BAIXA: 'Baixa' };
const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const soDia = (d: Date) => d.toISOString().slice(0, 10);

function lerPrazo(data: unknown, hora: unknown) {
    const h = hora === undefined || hora === null || hora === '' ? null : hora, hoje = diaDoInstante(new Date());
    if (!dataValida(data) || data > somarDias(hoje, 366)) throw recusar(422, 'DATA_INVALIDA', 'Informe uma data de até um ano.');
    if (h !== null && !horaValida(h)) throw recusar(422, 'HORA_INVALIDA', 'Informe um horário válido.');
    const dueAt = fimDoPrazo(data, h as string | null);
    if (dueAt <= new Date()) throw recusar(422, 'DATA_PASSADA', `Este prazo já passou. Hoje é ${dataBR(hoje)}.`);
    return { dueDate: new Date(`${data}T00:00:00Z`), dueTime: h as string | null, dueAt };
}
async function lerResponsavel(v: unknown, ator: Ator) {
    const id = texto(v, 80) || ator.id;
    if (!noPiloto(id) || !(await prisma.user.count({ where: { id, role: 'ADMIN' } }))) throw recusar(422, 'RESPONSAVEL_INVALIDO', 'Escolha um responsável da equipe com acesso.');
    return id;
}

export async function montarRetornos(rows: any[]) {
    const [nomes, clientes, protocolos] = await Promise.all([
        nomesDe(rows.flatMap(r => [r.ownerId, r.createdBy])),
        prisma.customer.findMany({ where: { id: { in: [...new Set(rows.map(r => r.customerId))] } }, select: { id: true, name: true } }),
        prisma.serviceTicket.findMany({ where: { id: { in: rows.map(r => r.ticketId).filter(Boolean) } }, select: { id: true, protocol: true } }),
    ]);
    const c = new Map<string, string>(clientes.map((x: any) => [x.id, x.name])), p = new Map<string, string>(protocolos.map((x: any) => [x.id, x.protocol]));
    return rows.map(r => ({
        id: r.id as string, versao: r.version as number, clienteId: r.customerId as string, cliente: c.get(r.customerId) || null, assunto: r.subject as string, prioridade: r.priority as string,
        data: soDia(r.dueDate), hora: r.dueTime as string | null, prazoAte: r.dueAt as Date, estado: r.status as string, prazo: r.status === 'ABERTO' ? prazoDe(soDia(r.dueDate), r.dueAt) : null,
        responsavel: { id: r.ownerId as string, nome: nomes.get(r.ownerId) || null }, criadoPor: nomes.get(r.createdBy) || null, protocoloId: r.ticketId as string | null, protocolo: r.ticketId ? p.get(r.ticketId) || null : null,
        historico: (r.history as any[]) || [], criadoEm: r.createdAt as Date,
    }));
}
export const listarRetornos = async (clienteId: string) => montarRetornos(await prisma.followUp.findMany({ where: { customerId: clienteId }, orderBy: [{ status: 'asc' }, { dueAt: 'asc' }, { id: 'asc' }], take: 100 }));
const um = async (id: string) => {
    const r = await prisma.followUp.findUnique({ where: { id } });
    if (!r) throw recusar(404, 'RETORNO_NAO_ENCONTRADO', 'Retorno não encontrado.');
    return { retorno: (await montarRetornos([r]))[0] };
};

export async function criarRetorno(ator: Ator, clienteId: string, b: any, chave: unknown) {
    const k = lerChave(chave), subject = texto(b?.assunto, 160), priority = PRIORIDADES.includes(b?.prioridade) ? b.prioridade : 'NORMAL', ticketId = texto(b?.protocoloId, 80) || null;
    const daChave = { createdBy_clientRequestId: { createdBy: ator.id, clientRequestId: k } }, repetido = await prisma.followUp.findUnique({ where: daChave, select: { id: true } });
    if (repetido) return um(repetido.id);
    if (subject.length < 3) throw recusar(422, 'ASSUNTO_CURTO', 'Escreva o assunto do retorno.');
    const prazo = lerPrazo(b?.data, b?.hora), ownerId = await lerResponsavel(b?.responsavelId, ator);
    if (!(await prisma.customer.count({ where: { id: clienteId } }))) throw recusar(404, 'CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
    if (ticketId && !(await prisma.serviceTicket.count({ where: { id: ticketId, customerId: clienteId } }))) throw recusar(422, 'PROTOCOLO_INVALIDO', 'O protocolo não é deste cliente.');
    try { return um((await prisma.followUp.create({ data: { customerId: clienteId, ticketId, subject, priority, ...prazo, ownerId, createdBy: ator.id, clientRequestId: k, createdAt: new Date(), updatedAt: new Date() } })).id); }
    catch (e: any) { if (e?.code !== 'P2002') throw e; return um((await prisma.followUp.findUniqueOrThrow({ where: daChave, select: { id: true } })).id); }
}

/** Remarcar, passar para outra pessoa (o prazo não muda), concluir ou cancelar. A versão impede decidir sobre uma tela antiga. */
export async function agirRetorno(ator: Ator, id: string, acao: string, b: any) {
    const r = await prisma.followUp.findUnique({ where: { id } });
    if (!r) throw recusar(404, 'RETORNO_NAO_ENCONTRADO', 'Retorno não encontrado.');
    if (r.status !== 'ABERTO') throw recusar(409, 'JA_ENCERRADO', 'Este retorno já foi encerrado.');
    const nota = texto(b?.nota, 300) || null, dados: any = {}, linha: any = { acao, por: ator.name, em: new Date().toISOString(), nota };
    if (acao === 'remarcar') { Object.assign(dados, lerPrazo(b?.data, b?.hora)); linha.de = `${soDia(r.dueDate)}${r.dueTime ? ` ${r.dueTime}` : ''}`; linha.para = `${b.data}${b.hora ? ` ${b.hora}` : ''}`; }
    else if (acao === 'responsavel') { dados.ownerId = await lerResponsavel(b?.responsavelId, ator); linha.para = (await nomesDe([dados.ownerId])).get(dados.ownerId); }
    else if (acao === 'concluir') Object.assign(dados, { status: 'CONCLUIDO', closedAt: new Date() });
    else if (acao === 'cancelar') { if (!nota) throw recusar(422, 'MOTIVO_OBRIGATORIO', 'Escreva o motivo.'); Object.assign(dados, { status: 'CANCELADO', closedAt: new Date() }); }
    else throw recusar(404, 'ACAO_INVALIDA', 'Ação não encontrada.');
    const ok = await prisma.followUp.updateMany({ where: { id, status: 'ABERTO', version: Number(b?.versao) }, data: { ...dados, version: { increment: 1 }, updatedAt: new Date(), history: [...((r.history as any[]) || []), linha] } });
    if (ok.count !== 1) throw recusar(409, 'VERSAO_ANTIGA', 'O retorno mudou em outra tela. Atualize antes de continuar.');
    return um(id);
}

/** Protocolo transferido: os retornos abertos dele vão junto, com o mesmo prazo. */
export async function acompanharTransferencia(tx: any, ticketId: string, para: string, ator: Ator) {
    for (const r of await tx.followUp.findMany({ where: { ticketId, status: 'ABERTO', ownerId: { not: para } } })) {
        const history = [...((r.history as any[]) || []), { acao: 'responsavel', por: ator.name, em: new Date().toISOString(), nota: 'Acompanhou a transferência do protocolo' }];
        await tx.followUp.update({ where: { id: r.id }, data: { ownerId: para, version: { increment: 1 }, updatedAt: new Date(), history } });
    }
}
