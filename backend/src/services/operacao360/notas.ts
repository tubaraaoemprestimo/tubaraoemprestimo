import { prisma } from '../prisma';
import { ErroOperacao } from './erro';
import type { Ator } from './promessas';

/** Anotações "Somente equipe". Só as rotas de /operacao leem esta tabela: nada do cliente, mensagem, PDF, exportação ou IA. */
const recusar = (s: number, c: string, m: string) => new ErroOperacao(s, c, m);
const lerCorpo = (v: unknown) => { const s = typeof v === 'string' ? v.replace(/\u0000/g, '').trim() : ''; if (s.length < 2 || s.length > 2000) throw recusar(422, 'TEXTO_INVALIDO', 'A anotação precisa ter de 2 a 2.000 letras.'); return s; };
export const lerChave = (v: unknown) => { const k = String(v || ''); if (!/^[\w-]{8,80}$/.test(k)) throw recusar(400, 'CHAVE_OBRIGATORIA', 'Atualize a tela e tente de novo.'); return k; };
export async function nomesDe(ids: (string | null | undefined)[]) {
    const u = [...new Set(ids.filter(Boolean))] as string[];
    return new Map<string, string>(u.length ? (await prisma.user.findMany({ where: { id: { in: u } }, select: { id: true, name: true } })).map((x: any) => [x.id, x.name]) : []);
}

export async function listarNotas(clienteId: string) {
    const rows = await prisma.customerNote.findMany({ where: { customerId: clienteId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 100 });
    const nomes = await nomesDe(rows.flatMap((n: any) => [n.authorId, ...((n.revisions as any[]) || []).map(r => r.por)]));
    return rows.map((n: any) => ({ id: n.id, texto: n.body, autor: nomes.get(n.authorId) || 'Equipe', autorId: n.authorId, em: n.createdAt, versao: n.version, editadaEm: n.version > 1 ? n.updatedAt : null, protocoloId: n.ticketId, versoes: ((n.revisions as any[]) || []).map(r => ({ texto: r.texto, por: nomes.get(r.por) || 'Equipe', ate: r.ate })) }));
}

export async function criarNota(ator: Ator, clienteId: string, b: any, chave: unknown) {
    const k = lerChave(chave), body = lerCorpo(b?.texto), ticketId = b?.protocoloId ? String(b.protocoloId) : null;
    if (!(await prisma.customer.count({ where: { id: clienteId } }))) throw recusar(404, 'CLIENTE_NAO_ENCONTRADO', 'Cliente não encontrado.');
    if (ticketId && !(await prisma.serviceTicket.count({ where: { id: ticketId, customerId: clienteId } }))) throw recusar(422, 'PROTOCOLO_INVALIDO', 'O protocolo não é deste cliente.');
    try { await prisma.customerNote.create({ data: { customerId: clienteId, ticketId, authorId: ator.id, body, clientRequestId: k, createdAt: new Date(), updatedAt: new Date() } }); }
    catch (e: any) { if (e?.code !== 'P2002') throw e; } // toque repetido: a anotação já está gravada
    return { itens: await listarNotas(clienteId) };
}

/** Só quem escreveu edita, e o texto anterior continua guardado. */
export async function editarNota(ator: Ator, id: string, b: any) {
    const body = lerCorpo(b?.texto), n = await prisma.customerNote.findUnique({ where: { id } });
    if (!n) throw recusar(404, 'NOTA_NAO_ENCONTRADA', 'Anotação não encontrada.');
    if (n.authorId !== ator.id) throw recusar(403, 'SO_O_AUTOR', 'Só quem escreveu pode editar esta anotação.');
    if (n.body !== body) {
        const revisions = [...((n.revisions as any[]) || []), { texto: n.body, por: ator.id, ate: new Date().toISOString() }];
        const r = await prisma.customerNote.updateMany({ where: { id, version: Number(b?.versao) }, data: { body, version: { increment: 1 }, updatedAt: new Date(), revisions } });
        if (r.count !== 1) throw recusar(409, 'VERSAO_ANTIGA', 'A anotação mudou em outra tela. Confira antes de salvar.');
    }
    return { itens: await listarNotas(n.customerId) };
}
