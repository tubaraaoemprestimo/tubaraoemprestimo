import { createHash } from 'crypto';
import type { Request } from 'express';
import { prisma } from '../prisma';
import { mascararEmail } from '../googleIdentidade';
import { ErroOperacao } from './erro';
import { mascararCpf, mascararTelefone, variacoesTelefone } from './identidade';
import { nomesDe } from './notas';

/**
 * Cadastros parecidos para revisão humana. Nada é unido, transferido ou ligado. Sem foto e sem reconhecimento facial.
 * Indício fraco sozinho (telefone de casa, nome igual) não entra na lista: precisa de CPF ou e-mail igual, ou de dois fracos juntos.
 */
const MAX = 200;
export type Comparado = { id: string; name: string; cpf: string; email: string; phone: string; birthDate: string | null; userId: string | null; isLegacy: boolean; cpfPedido: string[] };
const nome = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
const cpfs = (c: Comparado) => [...new Set([c.cpf, ...c.cpfPedido].map(x => String(x || '').replace(/[.\-\s]/g, '')).filter(x => /^\d{11}$/.test(x)))];
const email = (e: string) => { const x = (e || '').trim().toLowerCase(); return /@(imported\.local|whatsapp\.lead)$/.test(x) || !x.includes('@') ? '' : x; };
const tel = (p: string) => { const v = variacoesTelefone(p)[0]; return v ? v.slice(0, 2) + v.slice(-8) : ''; };
const nasc = (d: string | null) => (d || '').replace(/\D/g, '');

export function indicios(a: Comparado, b: Comparado): string[] {
    const forte: string[] = [], fraco: string[] = [];
    if (cpfs(a).some(x => cpfs(b).includes(x))) forte.push('Mesmo CPF no cadastro ou em solicitação');
    if (email(a.email) && email(a.email) === email(b.email)) forte.push('Mesmo e-mail');
    if (tel(a.phone) && tel(a.phone) === tel(b.phone)) fraco.push('Mesmo telefone');
    if (nome(a.name).includes(' ') && nome(a.name) === nome(b.name)) fraco.push('Mesmo nome completo');
    if (nasc(a.birthDate).length === 8 && nasc(a.birthDate) === nasc(b.birthDate)) fraco.push('Mesma data de nascimento');
    return forte.length || fraco.length >= 2 ? [...forte, ...fraco] : [];
}
/** Muda quando qualquer dado comparado muda: uma decisão antiga não esconde um indício novo. */
const impressao = (a: Comparado, b: Comparado) => createHash('sha256').update(JSON.stringify([a, b].map(c => [cpfs(c).sort(), email(c.email), tel(c.phone), nome(c.name), nasc(c.birthDate)]))).digest('hex');

export async function listarDuplicidades(clienteId?: string) {
    const rows = await prisma.customer.findMany({ select: { id: true, name: true, cpf: true, email: true, phone: true, birthDate: true, userId: true, isLegacy: true, loanRequests: { select: { cpf: true } } } });
    const todos: Comparado[] = rows.map(({ loanRequests, ...c }: any) => ({ ...c, cpfPedido: loanRequests.map((r: any) => r.cpf) }));
    const grupos = new Map<string, Comparado[]>(), pares = new Map<string, { a: Comparado; b: Comparado; motivos: string[] }>();
    const chaves = (c: Comparado) => [...cpfs(c).map(x => `c${x}`), email(c.email) && `e${email(c.email)}`, tel(c.phone) && `t${tel(c.phone)}`, nome(c.name).includes(' ') && `n${nome(c.name)}`].filter(Boolean) as string[];
    for (const c of todos) for (const k of chaves(c)) { const g = grupos.get(k); if (g) g.push(c); else grupos.set(k, [c]); }
    for (const g of grupos.values()) if (g.length > 1 && g.length <= 30) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const [a, b] = g[i].id < g[j].id ? [g[i], g[j]] : [g[j], g[i]], k = `${a.id}|${b.id}`;
        if (a.id === b.id || pares.has(k) || (clienteId && a.id !== clienteId && b.id !== clienteId)) continue;
        const motivos = indicios(a, b); if (motivos.length) pares.set(k, { a, b, motivos });
    }
    const gravadas = await prisma.duplicateReview.findMany(), revisoes = new Map<string, any>(gravadas.map((r: any) => [`${r.customerA}|${r.customerB}`, r])), nomes = await nomesDe(gravadas.map((r: any) => r.reviewedBy));
    const ver = (c: Comparado) => ({ id: c.id, nome: c.name, cpf: mascararCpf(cpfs(c)[0]), telefone: mascararTelefone(c.phone), email: mascararEmail(c.email) || null, conta: !!c.userId, antigo: c.isLegacy });
    const itens = [...pares.values()].map(p => {
        const r = revisoes.get(`${p.a.id}|${p.b.id}`), marca = impressao(p.a, p.b), mudou = !!r && r.evidenceHash !== marca;
        return {
            a: ver(p.a), b: ver(p.b), motivos: p.motivos, marca, estado: (!r || mudou ? 'NOVO' : r.decision) as 'NOVO' | 'EM_ANALISE' | 'FALSO_POSITIVO', reavaliar: mudou,
            analise: r ? { decisao: r.decision as string, justificativa: r.reason as string, por: nomes.get(r.reviewedBy) || 'Equipe', em: r.reviewedAt as Date } : null,
        };
    }).sort((x, y) => y.motivos.length - x.motivos.length || (x.a.id + x.b.id < y.a.id + y.b.id ? -1 : 1));
    return { total: itens.length, abertos: itens.filter(i => i.estado !== 'FALSO_POSITIVO').length, itens: itens.slice(0, MAX), parcial: itens.length > MAX };
}

export async function analisarDuplicidade(req: Request, b: any) {
    const [x, y] = [String(b?.a || ''), String(b?.b || '')].sort(), decisao = b?.decisao, motivo = String(b?.justificativa || '').trim().slice(0, 500);
    if (!['EM_ANALISE', 'FALSO_POSITIVO'].includes(decisao)) throw new ErroOperacao(422, 'DECISAO_INVALIDA', 'Escolha uma decisão.');
    if (motivo.length < 5) throw new ErroOperacao(422, 'JUSTIFICATIVA_OBRIGATORIA', 'Escreva a justificativa.');
    const achar = async () => (await listarDuplicidades(x)).itens.find(i => i.a.id === x && i.b.id === y), par = await achar();
    if (!par) throw new ErroOperacao(404, 'PAR_NAO_ENCONTRADO', 'Estes cadastros não têm mais indício em comum.');
    if (par.marca !== b?.marca) throw new ErroOperacao(409, 'DADOS_MUDARAM', 'Os dados mudaram. Confira de novo antes de decidir.');
    const dados = { evidenceHash: par.marca, decision: decisao, reason: motivo, reviewedBy: req.user!.id, reviewedAt: new Date() };
    await prisma.$transaction([
        prisma.duplicateReview.upsert({ where: { customerA_customerB: { customerA: x, customerB: y } }, create: { customerA: x, customerB: y, ...dados }, update: dados }),
        prisma.auditLog.create({ data: { userId: req.user!.id, userName: req.user!.name, action: 'DUPLICIDADE_ANALISADA', entity: 'CUSTOMER', entityId: x, details: JSON.stringify({ outro: y, decisao, motivos: par.motivos }) } }),
    ]);
    return { par: await achar() };
}
