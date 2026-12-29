import { NOME_DO_ASSUNTO, type Assunto } from './entender';
import { lerEstado, type Evento, type Motivo } from './estado';

/**
 * Indicadores do atendimento. A unidade é a demanda, não a mensagem.
 *
 * Coorte: demandas INICIADAS no período. O desfecho é o que se sabe hoje, mesmo que tenha vindo depois.
 * Quem passou pela fila ou pela equipe nunca conta como resolvida pelo bot.
 * Abandono: não existe regra definida pelo dono. Sem desfecho, a demanda fica em aberto; o painel diz isso.
 */
export interface Linha { demanda: string; em: Date; e: Evento; a: Assunto; m?: Motivo; c: string; r?: string }
export type Situacao = 'RESOLVIDA_BOT' | 'FILA' | 'EM_ATENDIMENTO' | 'RESOLVIDA_EQUIPE' | 'ENCERRADA' | 'ABERTA';
export interface Resumida { id: string; assunto: Assunto; inicio: Date; fim: Date | null; situacao: Situacao; transferida: boolean; motivo: Motivo | null; naoEntendeu: number; falhas: number; esperaMs: number | null; conversa: string; recontato: boolean; cobranca?: string }

/** `pagas`: cobranças confirmadas e aplicadas. Pagamento só se resolve por elas, nunca por link enviado. */
export function resumir(linhas: Linha[], pagas: Map<string, Date> = new Map(), recontatoMs = 72 * 3600e3): Resumida[] {
    const por = new Map<string, Linha[]>();
    for (const l of [...linhas].sort((a, b) => +a.em - +b.em)) por.set(l.demanda, [...(por.get(l.demanda) || []), l]);
    const out: Resumida[] = [];
    for (const [id, ls] of por) {
        const ini = ls.find(l => l.e === 'INICIO');
        if (!ini) continue;
        const de = (e: Evento) => ls.filter(l => l.e === e), ultimo = (e: Evento) => de(e).at(-1);
        const fila = de('FILA')[0], assumida = de('ASSUMIDA')[0], equipe = ultimo('RESOLVIDA_EQUIPE'), bot = ultimo('RESOLVIDA_BOT'), encerrada = ultimo('ENCERRADA');
        const cobranca = ls.map(l => l.r).filter(Boolean).at(-1), paga = cobranca ? pagas.get(cobranca) : undefined;
        const transferida = !!(fila || assumida), devolvida = ultimo('DEVOLVIDA');
        let situacao: Situacao = 'ABERTA', fim: Date | null = null;
        if (equipe) { situacao = 'RESOLVIDA_EQUIPE'; fim = equipe.em; }
        else if (encerrada) { situacao = 'ENCERRADA'; fim = encerrada.em; }
        else if (transferida) situacao = devolvida && (!assumida || devolvida.em > ultimo('ASSUMIDA')!.em) ? 'ABERTA' : assumida ? 'EM_ATENDIMENTO' : 'FILA';
        else if (bot && (!cobranca || paga)) { situacao = 'RESOLVIDA_BOT'; fim = bot.em; }
        else if (paga) { situacao = 'RESOLVIDA_BOT'; fim = paga; }
        out.push({
            id, assunto: ls.at(-1)!.a, inicio: ini.em, fim, situacao, transferida, motivo: (de('PEDIU_PESSOA')[0]?.m || fila?.m) ?? null, naoEntendeu: de('NAO_ENTENDEU').length, falhas: de('FALHA_TECNICA').length + de('FALHA_FILA').length + de('FALHA_IDENTIFICACAO').length,
            esperaMs: fila && assumida ? Math.max(0, +assumida.em - +fila.em) : null, conversa: ini.c, recontato: false, cobranca,
        });
    }
    // Recontato: mesma conversa volta ao mesmo assunto dentro da janela, depois de um desfecho.
    out.sort((a, b) => +a.inicio - +b.inicio);
    for (let i = 0; i < out.length; i++) out[i].recontato = out.slice(0, i).some(x => x.conversa === out[i].conversa && x.assunto === out[i].assunto && x.fim && +out[i].inicio >= +x.fim && +out[i].inicio - +x.fim <= recontatoMs);
    return out;
}

const taxa = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);
const mediana = (v: number[]) => { if (!v.length) return null; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

export function totalizar(ds: Resumida[]) {
    const n = (f: (d: Resumida) => boolean) => ds.filter(f).length, total = ds.length;
    return {
        iniciadas: total, resolvidasBot: n(d => d.situacao === 'RESOLVIDA_BOT'), transferidas: n(d => d.transferida),
        aguardando: n(d => d.situacao === 'FILA'), emAtendimento: n(d => d.situacao === 'EM_ATENDIMENTO'), resolvidasEquipe: n(d => d.situacao === 'RESOLVIDA_EQUIPE'),
        abertas: n(d => d.situacao === 'ABERTA' && !d.transferida), devolvidasAbertas: n(d => d.situacao === 'ABERTA' && d.transferida), encerradasSemAtendimento: n(d => d.situacao === 'ENCERRADA'),
        pedidosDiretos: n(d => d.transferida && d.motivo === 'PEDIDO_DIRETO'), comFalhaTecnica: n(d => d.falhas > 0), naoCompreendidas: n(d => d.naoEntendeu > 0), recontatos: n(d => d.recontato),
        taxaResolucaoBot: taxa(n(d => d.situacao === 'RESOLVIDA_BOT'), total), taxaTransferencia: taxa(n(d => d.transferida), total), taxaFalhaTecnica: taxa(n(d => d.falhas > 0), total), taxaRecontato: taxa(n(d => d.recontato), total),
        medianaPrimeiraRespostaMs: mediana(ds.map(d => d.esperaMs).filter((v): v is number => v != null)),
    };
}

export async function relatorio(db: any, p: { de: Date; ate: Date; assunto?: string; motivo?: string; recontatoHoras: number }) {
    // Desfecho pode vir depois do período; a janela de recontato olha para trás.
    const desde = new Date(+p.de - p.recontatoHoras * 3600e3);
    const rows = await db.auditLog.findMany({ where: { entity: 'WA_DEMANDA', timestamp: { gte: desde } }, orderBy: { timestamp: 'asc' }, select: { entityId: true, timestamp: true, details: true }, take: 100000 });
    const linhas: Linha[] = rows.flatMap((r: any) => { try { return [{ demanda: r.entityId, em: r.timestamp, ...JSON.parse(r.details) }]; } catch { return []; } });
    const ids = [...new Set(linhas.map(l => l.r).filter(Boolean))] as string[];
    const pagas = new Map<string, Date>((ids.length ? await db.paymentCharge.findMany({ where: { id: { in: ids }, status: 'PAID' }, select: { id: true, paidAt: true } }) : []).map((c: any) => [c.id, c.paidAt]));
    const ds = resumir(linhas, pagas, p.recontatoHoras * 3600e3).filter(d => d.inicio >= p.de && d.inicio < p.ate && (!p.assunto || d.assunto === p.assunto) && (!p.motivo || d.motivo === p.motivo));
    const grupo = <K extends string>(chave: (d: Resumida) => K | null) => { const g = new Map<K, Resumida[]>(); for (const d of ds) { const k = chave(d); if (k) g.set(k, [...(g.get(k) || []), d]); } return g; };
    return {
        periodo: { de: p.de, ate: p.ate }, recontatoHoras: p.recontatoHoras, regraDeAbandono: null, limite: rows.length === 100000,
        total: totalizar(ds),
        porAssunto: [...grupo(d => d.assunto)].map(([a, v]) => ({ assunto: a, nome: NOME_DO_ASSUNTO[a], ...totalizar(v) })).sort((a, b) => b.iniciadas - a.iniciadas),
        porMotivo: [...grupo(d => (d.transferida ? d.motivo : null))].map(([motivo, v]) => ({ motivo, quantidade: v.length })).sort((a, b) => b.quantidade - a.quantidade),
    };
}

/** Ficha curta da conversa para a equipe. Só rótulos do sistema; o texto do cliente está no histórico ao lado. */
export async function fichaDaConversa(db: any, conv: any) {
    const est = await lerEstado(db, conv.id);
    if (!est.demanda && !est.ultimas.length && !est.fila) return null;
    const sessao = conv.phone ? await db.waBotSession.findUnique({ where: { phone: conv.phone }, select: { verified: true, step: true, userId: true, data: true } }) : null;
    const pedido = conv.waitingSince || est.fila?.em ? await db.waMessage.findFirst({ where: { conversationId: conv.id, fromMe: false, timestamp: { lte: new Date(est.fila?.em || conv.waitingSince) } }, orderBy: { timestamp: 'desc' }, select: { text: true, type: true, timestamp: true } }) : null;
    const responsavel = conv.assignedTo ? (await db.user.findUnique({ where: { id: conv.assignedTo }, select: { name: true } }))?.name || null : null;
    const refs: string[] = [];
    const d: any = sessao?.data || {};
    if (sessao?.verified && d.loanId) refs.push(`Contrato final ${String(d.loanId).slice(-4)}`);
    if (sessao?.verified && d.suppReqId) refs.push(`Pedido final ${String(d.suppReqId).slice(-4)}`);
    if (est.demanda?.cobranca) refs.push(`Cobrança final ${est.demanda.cobranca.slice(-4)}`);
    const trilha = est.demanda ? await db.auditLog.findMany({ where: { entity: 'WA_DEMANDA', entityId: est.demanda.id }, orderBy: { timestamp: 'asc' }, select: { details: true } }) : [];
    const ev = trilha.map((t: any) => { try { return JSON.parse(t.details); } catch { return {}; } });
    return {
        assunto: est.demanda ? NOME_DO_ASSUNTO[est.demanda.assunto] : null, demanda: pedido ? (pedido.text || '').slice(0, 200) || `[${pedido.type}]` : null,
        etapa: conv.mode === 'WAITING_HUMAN' ? 'Em fila' : conv.mode === 'HUMAN_ACTIVE' ? 'Em atendimento' : conv.mode === 'CLOSED' ? 'Encerrado' : 'Com o bot',
        identificacao: sessao?.verified ? 'Titular conferido pelo código' : 'Pendente', referencias: refs,
        motivo: est.fila?.motivo || null, naFilaDesde: conv.waitingSince || est.fila?.em || null, responsavel, assumidaEm: conv.assignedAt || null,
        semEntender: ev.filter((e: any) => e.e === 'NAO_ENTENDEU').length, falhas: ev.filter((e: any) => /^FALHA_/.test(e.e)).length,
        ultimas: est.ultimas.slice(-6).reverse(),
    };
}
