import { createHash, randomUUID } from 'node:crypto';
import type { Assunto } from './entender';
import { evoButtonsInstance } from '../evoButtons';

/**
 * Atendimento com quatro assuntos: chave de ativação, estado da conversa e trilha das demandas.
 *
 * Nada de tabela nova: o estado fica em system_settings, uma linha por conversa (mesmo lugar do
 * `wa_bot_ai:<conversa>`), e a trilha em audit_logs. Nenhum dos dois guarda texto livre do cliente,
 * documento, valor ou telefone. Respostas de formulário continuam só em wa_bot_sessions.
 */
export const VERSAO_DO_MENU = 4;

/** Desligado por padrão. Ligado, só vale para a instância e as conversas listadas ('*' libera todas). */
export function atendimentoAtivo(p: { phone: string; convId?: string | null }, env: NodeJS.ProcessEnv = process.env): boolean {
    if (env.WA_ATENDIMENTO_V2 !== 'true') return false;
    if ((env.WA_ATENDIMENTO_V2_INSTANCIA || '').trim() !== evoButtonsInstance(env)) return false;
    const lista = (env.WA_ATENDIMENTO_V2_CONVERSAS || '').split(',').map(x => x.trim()).filter(Boolean);
    return lista.includes('*') || lista.includes(p.phone) || (!!p.convId && lista.includes(p.convId));
}

export interface Demanda { id: string; assunto: Assunto; em: string; /** Resposta verificável já entregue. */ respondida?: boolean; /** Passou pela equipe: nunca conta como resolvida pelo bot. */ equipe?: boolean; cobranca?: string }
export interface Estado {
    v: number;
    /** Últimos cartões enviados: id da mensagem e opções. É o que prova de onde veio uma seleção. */
    cartoes: { m: string; ids: string[]; em: string; menu?: number }[];
    demanda: Demanda | null;
    falhas: number;
    ofertaRecusada?: boolean;
    /** Pergunta de sim ou não em aberto. */
    pergunta?: 'OFERTA_PESSOA' | 'CONFIRMAR_PAGAMENTO' | 'CONTINUAR_PEDIDO' | 'TENTAR_DE_NOVO' | null;
    refazer?: string | null;
    contexto?: 'PAGAMENTO' | 'PEDIDO' | null;
    fila?: { em: string; motivo: string } | null;
    ultimas: { em: string; o: string }[];
}
const novo = (): Estado => ({ v: VERSAO_DO_MENU, cartoes: [], demanda: null, falhas: 0, ultimas: [] });
export const chaveDoEstado = (convId: string) => `wa_atendimento:${convId}`;

export async function lerEstado(db: any, convId: string): Promise<Estado> {
    const row = await db.systemSetting.findUnique({ where: { key: chaveDoEstado(convId) } });
    if (!row) return novo();
    try { return { ...novo(), ...JSON.parse(row.value) }; } catch { return novo(); }
}
export async function temEstado(db: any, convId: string): Promise<boolean> {
    return !!(await db.systemSetting.findUnique({ where: { key: chaveDoEstado(convId) }, select: { key: true } }));
}
export async function gravarEstado(db: any, convId: string, e: Estado) {
    const value = JSON.stringify({ ...e, cartoes: e.cartoes.slice(-8), ultimas: e.ultimas.slice(-12) }), key = chaveDoEstado(convId);
    await db.systemSetting.upsert({ where: { key }, update: { value }, create: { key, value } });
}
export const anotar = (e: Estado, o: string, now: Date) => { e.ultimas.push({ em: now.toISOString(), o }); };

export type Evento =
    | 'INICIO' | 'INTENCAO' | 'CONSULTA_OK' | 'NAO_ENTENDEU' | 'FALHA_TECNICA' | 'FALHA_IDENTIFICACAO' | 'COBRANCA' | 'PEDIU_PESSOA' | 'FILA' | 'FALHA_FILA'
    | 'ASSUMIDA' | 'DEVOLVIDA' | 'RESOLVIDA_BOT' | 'RESOLVIDA_EQUIPE' | 'ENCERRADA';
export type Motivo = 'PEDIDO_DIRETO' | 'NAO_ENTENDEU' | 'FALHA_TECNICA' | 'PAGAMENTO_EM_CONFERENCIA' | 'PRECO_EM_CONFERENCIA' | 'ESCOLHEU_NA_LISTA';

/** Referência que agrupa sem dizer de quem é. */
export const pseudonimo = (convId: string) => createHash('sha256').update(`atendimento:${convId}`).digest('hex').slice(0, 16);

export async function registrar(db: any, convId: string, d: Demanda, evento: Evento, now: Date, extra: { motivo?: Motivo; assunto?: Assunto; cobranca?: string; por?: string } = {}) {
    await db.auditLog.create({
        data: { userId: 'atendimento', userName: 'Atendimento', action: 'WA_DEMANDA', entity: 'WA_DEMANDA', entityId: d.id, timestamp: now, details: JSON.stringify({ e: evento, a: extra.assunto || d.assunto, c: pseudonimo(convId), ...(extra.motivo && { m: extra.motivo }), ...(extra.cobranca && { r: extra.cobranca }), ...(extra.por && { p: extra.por }) }) },
    }).catch((e: any) => console.error('[Atendimento] trilha:', e?.message));
}

/** Uma demanda por assunto. Esclarecimento e troca de INDEFINIDO para o assunto certo ficam na mesma. */
export async function abrirDemanda(db: any, convId: string, e: Estado, assunto: Assunto, now: Date): Promise<Demanda> {
    const d = e.demanda;
    if (d) {
        const mesma = d.assunto === assunto || assunto === 'INDEFINIDO';
        const continuacao = d.assunto === 'INDEFINIDO' || (d.cobranca && ['PAGAMENTO', 'COMPROVANTE'].includes(assunto) && ['PAGAMENTO', 'COMPROVANTE'].includes(d.assunto));
        if (mesma) return d;
        if (continuacao) { if (d.assunto === 'INDEFINIDO') { d.assunto = assunto; await registrar(db, convId, d, 'INTENCAO', now); } return d; }
    }
    e.demanda = { id: randomUUID(), assunto, em: now.toISOString() };
    await registrar(db, convId, e.demanda, 'INICIO', now);
    return e.demanda;
}

/** Painel mudou o modo da conversa: a demanda acompanha. Sem estado (conversa do fluxo antigo), não faz nada. */
export async function aoMudarAtendimento(db: any, convId: string, acao: string, ator: string, now = new Date()) {
    if (!(await temEstado(db, convId))) return;
    const e = await lerEstado(db, convId);
    const d = e.demanda;
    if (acao === 'WA_ASSUME' || acao === 'WA_REOPEN' || acao === 'WA_TRANSFER') { if (d) { d.equipe = true; await registrar(db, convId, d, 'ASSUMIDA', now, { por: ator }); } }
    else if (acao === 'WA_RETURN_TO_AI') { if (d) await registrar(db, convId, d, 'DEVOLVIDA', now, { por: ator }); e.fila = null; }
    else if (acao === 'WA_CLOSE') { if (d) await registrar(db, convId, d, d.equipe ? 'RESOLVIDA_EQUIPE' : 'ENCERRADA', now, { por: ator }); e.demanda = null; e.fila = null; }
    else return;
    // Seleções e perguntas feitas antes da equipe não valem depois dela.
    e.pergunta = null; e.refazer = null; e.falhas = 0; e.cartoes = [];
    anotar(e, { WA_ASSUME: 'Equipe assumiu', WA_REOPEN: 'Equipe reabriu', WA_TRANSFER: 'Transferida entre atendentes', WA_RETURN_TO_AI: 'Devolvida ao bot', WA_CLOSE: 'Encerrada pela equipe' }[acao]!, now);
    await gravarEstado(db, convId, e);
}
