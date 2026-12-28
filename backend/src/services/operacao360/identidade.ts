import jwt from 'jsonwebtoken';
import { prisma } from '../prisma';
import { instanceName } from '../inbox';
import { evoButtonsEnabled, evoButtonsInstanceKey } from '../evoButtons';
import { ErroOperacao } from './erro';
import { segredo as segredoDeSessao } from '../segredos';

/**
 * De quem é a conversa. Telefone igual só sugere candidatos. Dados do cliente pela conversa exigem:
 *  - vínculo confirmado pelo operador na Central (wa_conversations.customer_id), ou
 *  - conferência na hora: o operador escolhe o cadastro e digita os 4 últimos números do CPF informados pelo
 *    cliente. Vale 30 minutos, para este operador, esta conversa e este cliente, e não grava vínculo nenhum.
 */
export const mascararTelefone = (p?: string | null) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 8 ? `(${d.slice(-11, -9) || '••'}) •••••-${d.slice(-4)}` : null; };
export const mascararCpf = (c?: string | null) => (/^\d{11}$/.test(c || '') ? `•••.${c!.slice(3, 6)}.•••-••` : null);
const segredo = () => `${segredoDeSessao('JWT_SECRET')}:operacao360`;

/** Instâncias da Central (mesma regra da rota /inbox). */
export async function instancias(): Promise<string[]> { return [await instanceName(), 'whaileys:tubarao-botoes', ...(evoButtonsEnabled() ? [evoButtonsInstanceKey()] : [])]; }

export async function conversaAutorizada(id: string, db: any = prisma) {
    const c = id ? await db.waConversation.findFirst({ where: { id, instance: { in: await instancias() } }, select: { id: true, customerId: true, phone: true, name: true, mode: true, assignedTo: true, lastMessageAt: true } }) : null;
    if (!c) throw new ErroOperacao(404, 'CONVERSA_NAO_ENCONTRADA', 'Conversa não encontrada.');
    return c;
}

export function comprovarIdentidade(p: { conversaId: string; clienteId: string; operadorId: string }): string {
    return jwt.sign({ v: p.conversaId, c: p.clienteId, o: p.operadorId }, segredo(), { expiresIn: '30m' });
}
/** Cliente confirmado desta conversa, ou null. */
export function clienteDaConversa(conversa: { id: string; customerId: string | null }, operadorId: string, comprovante?: unknown): { id: string; via: 'VINCULO' | 'CONFERENCIA' } | null {
    if (conversa.customerId) return { id: conversa.customerId, via: 'VINCULO' };
    if (typeof comprovante !== 'string' || !comprovante) return null;
    try { const t: any = jwt.verify(comprovante, segredo()); return t.v === conversa.id && t.o === operadorId ? { id: String(t.c), via: 'CONFERENCIA' } : null; } catch { return null; }
}

// Tentativas erradas por operador e conversa: 5 em 15 minutos (em memória; o backend roda em um processo).
const tentativas = new Map<string, number[]>();
export async function conferirCpf(p: { conversaId: string; clienteId: string; operadorId: string; final: string }): Promise<string> {
    const chave = `${p.operadorId}:${p.conversaId}`, agora = Date.now();
    const recentes = (tentativas.get(chave) || []).filter(t => agora - t < 15 * 60000);
    if (recentes.length >= 5) throw new ErroOperacao(429, 'MUITAS_TENTATIVAS', 'Muitas tentativas. Aguarde 15 minutos ou use o vínculo da Central.');
    if (!/^\d{4}$/.test(p.final)) throw new ErroOperacao(400, 'CPF_FINAL_INVALIDO', 'Digite os 4 últimos números do CPF.');
    const c = await prisma.customer.findUnique({ where: { id: p.clienteId }, select: { id: true, cpf: true } });
    if (!c || !/^\d{11}$/.test(c.cpf)) throw new ErroOperacao(409, 'SEM_CPF', 'Este cadastro não tem CPF para conferir. Confira pela ficha original e use o vínculo da Central.');
    if (c.cpf.slice(-4) !== p.final) { if (tentativas.size > 5000) tentativas.clear(); tentativas.set(chave, [...recentes, agora]); throw new ErroOperacao(422, 'CPF_NAO_CONFERE', 'Os números não conferem com este cadastro.'); }
    tentativas.delete(chave);
    return comprovarIdentidade(p);
}

const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
/** Formas brasileiras do mesmo número: com e sem 55, com e sem o nono dígito. Serve só para sugerir candidatos. */
export function variacoesTelefone(raw: unknown): string[] {
    let d = digitos(raw);
    if (d.startsWith('00')) d = d.slice(2);
    if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
    if (d.length !== 10 && d.length !== 11) return [];
    const outro = d.length === 11 ? (d[2] === '9' ? d.slice(0, 2) + d.slice(3) : null) : /[6-9]/.test(d[2]) ? `${d.slice(0, 2)}9${d.slice(2)}` : null;
    return [d, ...(outro ? [outro] : [])];
}

/** Busca autorizada com o mínimo para escolher: nome, CPF e telefone mascarados e quantidade de contratos. */
export async function buscarCandidatos(q: string) {
    const d = digitos(q), nome = q.trim();
    let ids: string[] = [];
    if (d.length === 11 && !/[a-z(]/i.test(nome)) ids = (await prisma.customer.findMany({ where: { cpf: d }, select: { id: true }, take: 5 })).map((c: any) => c.id);
    const tels = variacoesTelefone(d);
    if (tels.length) {
        const rows: any[] = await prisma.$queryRaw`SELECT id, phone FROM customers WHERE right(regexp_replace(phone, '\\D', '', 'g'), 8) = ${tels[0].slice(-8)} LIMIT 50`;
        ids.push(...rows.filter(r => variacoesTelefone(r.phone).some(v => tels.includes(v))).map(r => r.id));
    }
    const porNome = !d && nome.length >= 3 ? { name: { contains: nome, mode: 'insensitive' as const } } : null;
    if (!ids.length && !porNome) return [];
    const rows = await prisma.customer.findMany({ where: porNome || { id: { in: ids } }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 10, select: { id: true, name: true, cpf: true, phone: true, _count: { select: { loans: true } } } });
    return rows.map((c: any) => ({ id: c.id, nome: c.name, cpf: mascararCpf(c.cpf), telefone: mascararTelefone(c.phone), contratos: c._count.loans, podeConferir: /^\d{11}$/.test(c.cpf) }));
}
