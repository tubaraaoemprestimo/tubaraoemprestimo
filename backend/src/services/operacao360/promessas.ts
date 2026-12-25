import { createHash } from 'crypto';
import { prisma } from '../prisma';
import { publish } from '../inbox';
import { noPiloto } from './capacidades';
import { conferir, Conferencia } from './conferencia';
import { ErroOperacao } from './erro';
import { abertoDaParcela, ehJuros, nomeProduto, refCurta } from './financeiro';
import { clienteDaConversa, conversaAutorizada } from './identidade';
import { Modalidade, resolverObrigacao } from './obrigacao';
import { dataValida, dataBR, diaDoInstante, diaDoVencimento, fimDoPrazo, FUSO, horaValida, Prazo, prazoDe, somarDias } from './tempo';

/**
 * Promessas de pagamento: registro do que o cliente combinou. Um serviço só para conversa, ficha e Central.
 * As únicas gravações são nas tabelas payment_promise*. Não envia mensagem, não cobra, não gera Pix, não dá baixa.
 */
export type Ator = { id: string; name: string };
type Corpo = Record<string, any>;
const MAX_CENTAVOS = 1_000_000_000; // R$ 10 milhões: acima disso é erro de digitação
const ORIGENS = ['CONVERSA', 'FICHA', 'CENTRAL'];
const recusar = (codigo: string, msg: string, status = 422, extra = {}) => new ErroOperacao(status, codigo, msg, extra);
const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const id = (v: unknown) => texto(v, 80) || null;
const soDia = (d: Date) => d.toISOString().slice(0, 10);
const dataBanco = (dia: string) => new Date(`${dia}T00:00:00Z`);

/** Reais em texto decimal ("150.00") para centavos. Única conversão do valor digitado. */
export function lerValor(v: unknown): number {
    const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
    if (!/^\d{1,9}(\.\d{1,2})?$/.test(s)) throw recusar('VALOR_INVALIDO', 'Informe um valor em reais com no máximo duas casas decimais.');
    const [r, c = ''] = s.split('.');
    const total = Number(r) * 100 + Number(c.padEnd(2, '0'));
    if (total <= 0) throw recusar('VALOR_INVALIDO', 'O valor precisa ser maior que zero.');
    if (total > MAX_CENTAVOS) throw recusar('VALOR_INVALIDO', 'Valor acima do limite permitido.');
    return total;
}
function lerPrazo(data: unknown, hora: unknown) {
    if (!dataValida(data)) throw recusar('DATA_INVALIDA', 'Informe uma data válida.');
    const h = hora === undefined || hora === null || hora === '' ? null : hora;
    if (h !== null && !horaValida(h)) throw recusar('HORA_INVALIDA', 'Informe um horário válido.');
    const agora = new Date(), hoje = diaDoInstante(agora);
    if (data > somarDias(hoje, 366)) throw recusar('DATA_INVALIDA', 'A data está muito distante. Use no máximo um ano.');
    const dueAt = fimDoPrazo(data, h as string | null);
    if (dueAt <= agora) throw recusar('DATA_PASSADA', `Este prazo já passou. Hoje é ${dataBR(hoje)}.`);
    return { data, hora: h as string | null, dueAt };
}
async function lerResponsavel(db: any, v: unknown, ator: Ator): Promise<string> {
    const alvo = id(v) || ator.id;
    const u = await db.user.findFirst({ where: { id: alvo, role: 'ADMIN' }, select: { id: true } });
    if (!u || !noPiloto(alvo)) throw recusar('RESPONSAVEL_INVALIDO', 'Escolha um responsável da equipe com acesso.');
    return alvo;
}
function observacao(v: unknown) {
    if (typeof v === 'string' && v.trim().length > 500) throw recusar('OBSERVACAO_LONGA', 'A observação aceita até 500 caracteres.');
    return texto(v, 500) || null;
}
function motivo(v: unknown, obrigatorio: boolean) {
    const m = texto(v, 300);
    if (obrigatorio && m.length < 3) throw recusar('MOTIVO_OBRIGATORIO', 'Escreva o motivo.');
    return m || null;
}

function impressao(acao: string, corpo: Corpo) {
    const { verificacao: _comprovante, ...c } = corpo; // o comprovante expira e não faz parte do conteúdo
    const ordenar = (x: any): any => Array.isArray(x) ? x.map(ordenar)
        : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().filter(k => x[k] !== undefined).map(k => [k, ordenar(x[k])])) : x;
    return createHash('sha256').update(JSON.stringify([acao, ordenar(c)])).digest('hex');
}

type Chave = { idempotencyKey: string; requestHash: string };
/**
 * Executa um comando uma vez só. Mesma chave e mesmo corpo devolvem o resultado gravado; corpo diferente dá conflito.
 * O registro e o evento entram na mesma transação; se qualquer parte falhar, nada fica.
 */
async function comando(ator: Ator, acao: string, corpo: Corpo, chave: unknown, executar: (tx: any, ev: Chave) => Promise<string>) {
    const k = texto(chave, 80);
    if (!/^[\w-]{8,80}$/.test(k)) throw recusar('CHAVE_OBRIGATORIA', 'Atualize a tela e tente de novo.', 400);
    const requestHash = impressao(acao, corpo);
    const repetido = async (): Promise<string | null> => {
        const e = await prisma.paymentPromiseEvent.findUnique({ where: { actorId_idempotencyKey: { actorId: ator.id, idempotencyKey: k } } });
        if (!e) return null;
        if (e.requestHash !== requestHash) throw recusar('CHAVE_REUTILIZADA', 'Esta operação já foi enviada com outros dados. Atualize a tela.', 409);
        return e.resultPromiseId;
    };
    let resultado = await repetido();
    let repetida = !!resultado;
    if (!resultado) {
        try { resultado = await prisma.$transaction((tx: any) => executar(tx, { idempotencyKey: k, requestHash })); }
        catch (e: any) {
            // Outra requisição com a mesma chave pode ter terminado primeiro: vale o resultado dela.
            resultado = await repetido();
            repetida = !!resultado;
            if (!resultado) throw e?.code === 'P2002' ? await conflitoDeUnicidade(e, corpo) : e;
        }
    }
    const promessa = await detalhar(resultado as string);
    if (!repetida) publish('promise.changed', { promiseId: promessa.id, customerId: promessa.clienteId, conversationId: promessa.conversaId });
    return { promessa, repetida };
}
async function conflitoDeUnicidade(e: any, corpo: Corpo) {
    if (/credit/i.test(JSON.stringify(e?.meta || {}))) return recusar('CREDITO_JA_USADO', 'Este pagamento já confirmou outra promessa.', 409);
    const p = corpo.contratoId ? await abertaDaObrigacao(prisma, corpo) : null;
    return p ? jaExiste(p) : recusar('CONFLITO', 'Outra pessoa alterou este registro ao mesmo tempo. Atualize e tente de novo.', 409);
}
function abertaDaObrigacao(db: any, c: Corpo) {
    const alvo = c.modalidade === 'PHONE' ? { phoneInstallmentId: id(c.parcelaId) } : id(c.parcelaId) ? { installmentId: id(c.parcelaId) } : { loanId: id(c.contratoId), obligationKind: 'CONTRACT' };
    return db.paymentPromise.findFirst({ where: { status: 'OPEN', ...alvo }, select: { id: true, version: true, promisedDate: true, promisedTime: true, amountCents: true } });
}
const jaExiste = (p: any) => recusar('PROMESSA_JA_EXISTE', `Já existe uma promessa em aberto para esta obrigação, para ${dataBR(soDia(p.promisedDate))}. Reagende a promessa existente.`, 409,
    { existente: { id: p.id, versao: p.version, data: soDia(p.promisedDate), hora: p.promisedTime, valorCentavos: p.amountCents } });

function conferirSaldo(valor: number, aberto: number, comprovado: boolean, revisado: unknown) {
    if (comprovado && valor > aberto && revisado !== true) throw recusar('ACIMA_DO_SALDO', 'O valor é maior que o que está em aberto nesta obrigação. Revise antes de salvar.', 422, { abertoCentavos: aberto });
}
const obrigacaoDa = (tx: any, p: any) => resolverObrigacao(tx, { clienteId: p.customerId, modalidade: p.modality, contratoId: p.loanId || p.phoneSaleId, parcelaId: p.installmentId || p.phoneInstallmentId });

export async function criar(ator: Ator, corpo: Corpo, chave: unknown) {
    const modalidade = corpo.modalidade as Modalidade;
    if (modalidade !== 'LOAN' && modalidade !== 'PHONE') throw recusar('MODALIDADE_INVALIDA', 'Modalidade inválida.');
    if (corpo.moeda !== undefined && corpo.moeda !== 'BRL') throw recusar('MOEDA_INVALIDA', 'Só reais (BRL) são aceitos.');
    if (!ORIGENS.includes(corpo.origem)) throw recusar('ORIGEM_INVALIDA', 'Origem inválida.');
    const clienteId = id(corpo.clienteId), contratoId = id(corpo.contratoId), parcelaId = id(corpo.parcelaId), conversaId = id(corpo.conversaId), mensagemId = id(corpo.mensagemId);
    if (!clienteId || !contratoId) throw recusar('CLIENTE_OBRIGATORIO', 'Confirme o cliente e escolha o contrato.');
    if (corpo.origem === 'CONVERSA' && !conversaId) throw recusar('CONVERSA_OBRIGATORIA', 'Abra a conversa para registrar por ela.');
    if (mensagemId && !conversaId) throw recusar('MENSAGEM_INVALIDA', 'Mensagem sem conversa.');
    const valor = lerValor(corpo.valor), nota = observacao(corpo.observacao);

    return comando(ator, 'CREATE', corpo, chave, async (tx, ev) => {
        const prazo = lerPrazo(corpo.data, corpo.hora);
        if (conversaId) {
            const c = await conversaAutorizada(conversaId, tx);
            if (clienteDaConversa(c, ator.id, corpo.verificacao)?.id !== clienteId) throw recusar('IDENTIDADE_NAO_CONFIRMADA', 'Confirme de quem é esta conversa antes de registrar a promessa.', 409);
            if (mensagemId && !await tx.waMessage.count({ where: { id: mensagemId, conversationId: conversaId } })) throw recusar('MENSAGEM_INVALIDA', 'A mensagem não pertence a esta conversa.');
        }
        const { vencimento: _vencimento, abertoCentavos, saldoComprovado, ...refs } = await resolverObrigacao(tx, { clienteId, modalidade, contratoId, parcelaId });
        const existente = await abertaDaObrigacao(tx, corpo);
        if (existente) throw jaExiste(existente);
        conferirSaldo(valor, abertoCentavos, saldoComprovado, corpo.acimaDoSaldoRevisado);
        const ownerId = await lerResponsavel(tx, corpo.responsavelId, ator);
        const p = await tx.paymentPromise.create({ data: {
            ...refs, customerId: clienteId, conversationId: conversaId, messageId: mensagemId, origin: corpo.origem, amountCents: valor,
            promisedDate: dataBanco(prazo.data), promisedTime: prazo.hora, timezone: FUSO, dueAt: prazo.dueAt, authorId: ator.id, ownerId, note: nota, createdAt: new Date(),
        } });
        const changes = { valorCentavos: valor, data: prazo.data, hora: prazo.hora, responsavelId: ownerId, ...(saldoComprovado && valor > abertoCentavos ? { acimaDoSaldoRevisado: true } : {}) };
        await evento(tx, p.id, 'CREATE', ator, ev, { changes });
        return p.id;
    });
}

/** Muda o registro só se ninguém mudou antes (versão). `de` = estados em que a ação é permitida. */
async function transitar(tx: any, alvo: string, versao: unknown, de: string[], dados: (p: any) => any) {
    const p = await tx.paymentPromise.findUnique({ where: { id: alvo } });
    if (!p) throw recusar('PROMESSA_NAO_ENCONTRADA', 'Promessa não encontrada.', 404);
    if (typeof versao !== 'number' || versao !== p.version) throw recusar('VERSAO_ANTIGA', 'Esta promessa mudou depois que você abriu. Atualize e confira antes de salvar.', 409);
    if (!de.includes(p.status)) throw recusar('ESTADO_NAO_PERMITE', 'O estado atual desta promessa não permite esta ação.', 409);
    const data = await dados(p);
    const r = await tx.paymentPromise.updateMany({ where: { id: alvo, version: versao, status: p.status }, data: { ...data, version: { increment: 1 } } });
    if (r.count !== 1) throw recusar('VERSAO_ANTIGA', 'Outra pessoa alterou esta promessa ao mesmo tempo. Atualize e tente de novo.', 409);
    return p;
}
const evento = (tx: any, promiseId: string, action: string, ator: Ator, ev: object, extra: { reason?: string | null; changes?: any; resultPromiseId?: string } = {}) =>
    tx.paymentPromiseEvent.create({ data: { promiseId, action, actorId: ator.id, resultPromiseId: promiseId, createdAt: new Date(), ...extra, ...ev } });

/** Encerra o combinado anterior e abre o novo, ligado a ele. Só o novo fica em aberto. */
export const reagendar = (ator: Ator, alvo: string, corpo: Corpo, chave: unknown) => comando(ator, 'RESCHEDULE', { ...corpo, alvo }, chave, async (tx, ev) => {
    const prazo = lerPrazo(corpo.data, corpo.hora), reason = motivo(corpo.motivo, false);
    const p = await transitar(tx, alvo, corpo.versao, ['OPEN'], () => ({ status: 'REPLACED', closedAt: new Date() }));
    const valor = corpo.valor === undefined ? p.amountCents : lerValor(corpo.valor);
    const o = await obrigacaoDa(tx, p); // obrigação paga ou cancelada não recebe novo combinado
    if (valor !== p.amountCents) conferirSaldo(valor, o.abertoCentavos, o.saldoComprovado, corpo.acimaDoSaldoRevisado);
    const ownerId = corpo.responsavelId ? await lerResponsavel(tx, corpo.responsavelId, ator) : p.ownerId;
    const { modality, obligationKind, customerId, loanId, installmentId, phoneSaleId, phoneInstallmentId, conversationId, messageId, origin, timezone, note } = p;
    const nova = await tx.paymentPromise.create({ data: {
        modality, obligationKind, customerId, loanId, installmentId, phoneSaleId, phoneInstallmentId, conversationId, messageId, origin, timezone, note,
        amountCents: valor, promisedDate: dataBanco(prazo.data), promisedTime: prazo.hora, dueAt: prazo.dueAt, authorId: ator.id, ownerId, replacesId: p.id, createdAt: new Date(),
    } });
    const changes = { de: { data: soDia(p.promisedDate), hora: p.promisedTime, valorCentavos: p.amountCents }, para: { data: prazo.data, hora: prazo.hora, valorCentavos: valor } };
    await evento(tx, p.id, 'RESCHEDULE', ator, ev, { reason, changes, resultPromiseId: nova.id });
    await evento(tx, nova.id, 'CREATE', ator, {}, { reason, changes: { ...changes, substitui: p.id } });
    return nova.id;
});

export const corrigir = (ator: Ator, alvo: string, corpo: Corpo, chave: unknown) => comando(ator, 'CORRECT', { ...corpo, alvo }, chave, async (tx, ev) => {
    const reason = motivo(corpo.motivo, true), changes: any = {};
    await transitar(tx, alvo, corpo.versao, ['OPEN'], async p => {
        const d: any = {};
        if (corpo.valor !== undefined) {
            const v = lerValor(corpo.valor);
            if (v !== p.amountCents) {
                const o = await obrigacaoDa(tx, p);
                conferirSaldo(v, o.abertoCentavos, o.saldoComprovado, corpo.acimaDoSaldoRevisado);
                d.amountCents = v; changes.valorCentavos = [p.amountCents, v];
            }
        }
        const antes = { data: soDia(p.promisedDate), hora: p.promisedTime }, depois = { data: corpo.data ?? antes.data, hora: corpo.hora !== undefined ? corpo.hora || null : antes.hora };
        if (depois.data !== antes.data || depois.hora !== antes.hora) {
            const z = lerPrazo(depois.data, depois.hora);
            Object.assign(d, { promisedDate: dataBanco(z.data), promisedTime: z.hora, dueAt: z.dueAt }); changes.prazo = [antes, { data: z.data, hora: z.hora }];
        }
        if (corpo.observacao !== undefined) { const n = observacao(corpo.observacao); if (n !== p.note) { d.note = n; changes.observacao = 'alterada'; } }
        if (!Object.keys(d).length) throw recusar('NADA_MUDOU', 'Nenhuma mudança para salvar.');
        return d;
    });
    await evento(tx, alvo, 'CORRECT', ator, ev, { reason, changes });
    return alvo;
});

export const trocarResponsavel = (ator: Ator, alvo: string, corpo: Corpo, chave: unknown) => comando(ator, 'CHANGE_OWNER', { ...corpo, alvo }, chave, async (tx, ev) => {
    const novo = await lerResponsavel(tx, corpo.responsavelId, ator);
    const p = await transitar(tx, alvo, corpo.versao, ['OPEN'], x => { if (x.ownerId === novo) throw recusar('NADA_MUDOU', 'Esta pessoa já é a responsável.'); return { ownerId: novo }; });
    await evento(tx, alvo, 'CHANGE_OWNER', ator, ev, { reason: motivo(corpo.motivo, false), changes: { responsavelId: [p.ownerId, novo] } });
    return alvo;
});

export const cancelar = (ator: Ator, alvo: string, corpo: Corpo, chave: unknown) => comando(ator, 'CANCEL', { ...corpo, alvo }, chave, async (tx, ev) => {
    const reason = motivo(corpo.motivo, true);
    await transitar(tx, alvo, corpo.versao, ['OPEN'], () => ({ status: 'CANCELLED', closedAt: new Date() }));
    await evento(tx, alvo, 'CANCEL', ator, ev, { reason });
    return alvo;
});

/** Só com o prazo vencido. É uma marcação da equipe: não muda parcela, atraso, multa nem cobrança. */
export const naoCumprida = (ator: Ator, alvo: string, corpo: Corpo, chave: unknown) => comando(ator, 'BREAK', { ...corpo, alvo }, chave, async (tx, ev) => {
    const p = await transitar(tx, alvo, corpo.versao, ['OPEN', 'FULFILLED'], x => {
        if (x.status === 'OPEN' && new Date() < x.dueAt) throw recusar('PRAZO_ABERTO', 'O prazo ainda não terminou.', 409);
        return { status: 'BROKEN', closedAt: new Date() };
    });
    const reason = motivo(corpo.motivo, p.status === 'FULFILLED'); // desfazer uma confirmação exige motivo
    if (p.status === 'FULFILLED') await tx.paymentPromiseCredit.updateMany({ where: { promiseId: alvo, active: true }, data: { active: false } });
    await evento(tx, alvo, 'BREAK', ator, ev, { reason, changes: { de: p.status } });
    return alvo;
});

/** Confirma o combinado com pagamento já baixado pelo fluxo oficial, escolhido e revisado pelo operador. Não dá baixa. */
export const cumprir = (ator: Ator, alvo: string, corpo: Corpo, chave: unknown) => comando(ator, 'FULFILL', { ...corpo, alvo }, chave, async (tx, ev) => {
    if (corpo.revisado !== true) throw recusar('REVISAO_OBRIGATORIA', 'Confira o pagamento antes de confirmar.');
    const pedidos = [...new Set((Array.isArray(corpo.creditos) ? corpo.creditos.slice(0, 20) : []).map((c: any) => `${c?.tipo}:${c?.id}`))];
    const p = await transitar(tx, alvo, corpo.versao, ['OPEN', 'BROKEN'], () => ({ status: 'FULFILLED', closedAt: new Date() }));
    const escolhidos = (await conferir([p], tx)).get(p.id)!.creditos.filter(x => pedidos.includes(`${x.tipo}:${x.id}`));
    if (!pedidos.length || escolhidos.length !== pedidos.length) throw recusar('SEM_PAGAMENTO_COMPATIVEL', 'Não há pagamento confirmado compatível com esta promessa.', 409);
    if (escolhidos.some(x => x.usadoEmOutra)) throw recusar('CREDITO_JA_USADO', 'Este pagamento já confirmou outra promessa.', 409);
    if (escolhidos.reduce((s, x) => s + x.valorCentavos, 0) < p.amountCents) throw recusar('PAGAMENTO_PARCIAL', 'O pagamento confirmado é menor que o combinado. A promessa continua em aberto.', 409);
    await tx.paymentPromiseCredit.createMany({ data: escolhidos.map(x => ({ promiseId: p.id, kind: x.tipo, creditId: x.id, amountCents: x.valorCentavos })) });
    await evento(tx, alvo, 'FULFILL', ator, ev, { reason: motivo(corpo.motivo, false), changes: { creditos: escolhidos.map(x => ({ tipo: x.tipo, valorCentavos: x.valorCentavos })) } });
    return alvo;
});

// ───────── Consulta ─────────
export interface PromessaView {
    id: string; versao: number; clienteId: string; cliente: string | null; modalidade: Modalidade; contratoId: string; contratoRef: string; produto: string; parcelaId: string | null;
    obrigacao: { tipo: string; rotulo: string; vencimento: string | null; abertoCentavos: number | null; situacao: string | null };
    valorCentavos: number; moeda: string; data: string; hora: string | null; fuso: string; prazoAte: Date; estado: string; prazo: Prazo | null;
    autor: { id: string; nome: string | null }; responsavel: { id: string; nome: string | null }; observacao: string | null;
    origem: string; conversaId: string | null; mensagemId: string | null; substitui: string | null;
    criadaEm: Date; atualizadaEm: Date; encerradaEm: Date | null; conferencia: Conferencia;
}
const TIPO: Record<string, string> = { INSTALLMENT: 'Recorrência', INTEREST: 'Juros do mês', CONTRACT: 'Saldo do contrato' };

export async function montar(rows: any[], db: any = prisma): Promise<PromessaView[]> {
    if (!rows.length) return [];
    const uniq = (...ks: string[]) => [...new Set(rows.flatMap(r => ks.map(k => r[k])).filter(Boolean))] as string[];
    const inst = uniq('installmentId'), cel = uniq('phoneInstallmentId'), loans = uniq('loanId');
    const [clientes, users, contratos, parcelas, celulares, conf] = await Promise.all([
        db.customer.findMany({ where: { id: { in: uniq('customerId') } }, select: { id: true, name: true } }),
        db.user.findMany({ where: { id: { in: uniq('authorId', 'ownerId') } }, select: { id: true, name: true } }),
        loans.length ? db.loan.findMany({ where: { id: { in: loans } }, select: { id: true, loanRequest: { select: { profileType: true } } } }) : [],
        inst.length ? db.installment.findMany({ where: { id: { in: inst } }, select: { id: true, dueDate: true, amount: true, lateFeeAmount: true, fineAccumulated: true, status: true, isInterestPayment: true } }) : [],
        cel.length ? db.phoneSaleInstallment.findMany({ where: { id: { in: cel } }, select: { id: true, dueDate: true, amountCents: true, paidCents: true, status: true } }) : [],
        conferir(rows, db),
    ]);
    const porId = (xs: any[]) => new Map<string, any>(xs.map(x => [x.id, x]));
    const mc = porId(clientes), mu = porId(users), ml = porId(contratos), mp = porId(parcelas), mt = porId(celulares);
    const agora = new Date();
    return rows.map(r => {
        const i = mp.get(r.installmentId), c = mt.get(r.phoneInstallmentId), perfil = ml.get(r.loanId)?.loanRequest?.profileType;
        const data = soDia(r.promisedDate), vencimento = i || c ? diaDoVencimento((i || c).dueDate) : null, contratoId = r.loanId || r.phoneSaleId;
        const tipo = i && ehJuros(perfil, i) ? 'INTEREST' : r.obligationKind;
        return {
            id: r.id, versao: r.version, clienteId: r.customerId, cliente: mc.get(r.customerId)?.name ?? null, modalidade: r.modality, contratoId, contratoRef: refCurta(contratoId),
            produto: nomeProduto(r.modality === 'PHONE' ? 'CELULAR' : perfil), parcelaId: r.installmentId || r.phoneInstallmentId,
            obrigacao: { tipo, rotulo: `${TIPO[tipo] || tipo}${vencimento ? ` com vencimento em ${dataBR(vencimento)}` : ''}`, vencimento, abertoCentavos: i ? abertoDaParcela(i) : c ? c.amountCents - c.paidCents : null, situacao: (i || c)?.status || null },
            valorCentavos: r.amountCents, moeda: r.currency, data, hora: r.promisedTime, fuso: r.timezone, prazoAte: r.dueAt, estado: r.status, prazo: r.status === 'OPEN' ? prazoDe(data, r.dueAt, agora) : null,
            autor: { id: r.authorId, nome: mu.get(r.authorId)?.name ?? null }, responsavel: { id: r.ownerId, nome: mu.get(r.ownerId)?.name ?? null }, observacao: r.note,
            origem: r.origin, conversaId: r.conversationId, mensagemId: r.messageId, substitui: r.replacesId,
            criadaEm: r.createdAt, atualizadaEm: r.updatedAt, encerradaEm: r.closedAt, conferencia: conf.get(r.id)!,
        };
    });
}

export async function detalhar(alvo: string) {
    const r = await prisma.paymentPromise.findUnique({ where: { id: alvo }, include: { events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } } });
    if (!r) throw recusar('PROMESSA_NAO_ENCONTRADA', 'Promessa não encontrada.', 404);
    const atores = await prisma.user.findMany({ where: { id: { in: [...new Set(r.events.map((e: any) => e.actorId))] as string[] } }, select: { id: true, name: true } });
    // Mesmo instante: a abertura vem primeiro.
    const eventos = [...r.events].sort((a: any, b: any) => +a.createdAt - +b.createdAt || Number(b.action === 'CREATE') - Number(a.action === 'CREATE'));
    const historico = eventos.map((e: any) => ({ acao: e.action, por: atores.find((a: any) => a.id === e.actorId)?.name ?? null, motivo: e.reason, mudancas: e.changes, em: e.createdAt }));
    return { ...(await montar([r]))[0], historico };
}

/** Todas em aberto na primeira página, com as encerradas mais recentes; as demais vêm por página. */
export async function listarDoCliente(clienteId: string, pagina = 1) {
    const POR = 10, p = Math.max(1, Math.trunc(pagina) || 1), ordem = [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
    const [abertas, encerradas] = await Promise.all([
        p === 1 ? prisma.paymentPromise.findMany({ where: { customerId: clienteId, status: 'OPEN' }, orderBy: [{ dueAt: 'asc' }, { id: 'asc' }], take: 200 }) : [],
        prisma.paymentPromise.findMany({ where: { customerId: clienteId, status: { not: 'OPEN' } }, orderBy: ordem, skip: (p - 1) * POR, take: POR + 1 }),
    ]);
    return { itens: await montar([...abertas, ...encerradas.slice(0, POR)]), haMais: encerradas.length > POR };
}

/** Indicadores do período pela data prometida. A versão substituída nunca conta. Não entram em nenhum total financeiro. */
export async function indicadores(de: string, ate: string, responsavelId?: string) {
    const agora = new Date();
    const rows = await prisma.paymentPromise.findMany({
        where: { promisedDate: { gte: dataBanco(de), lte: dataBanco(ate) }, status: { in: ['OPEN', 'FULFILLED', 'BROKEN'] }, ...(responsavelId ? { ownerId: responsavelId } : {}) },
        select: { amountCents: true, status: true, promisedDate: true, dueAt: true },
    });
    const conta = (f: (r: any) => boolean) => { const x = rows.filter(f); return { quantidade: x.length, valorCentavos: x.reduce((s: number, r: any) => s + r.amountCents, 0) }; };
    const aberta = (prazo: Prazo) => conta(r => r.status === 'OPEN' && prazoDe(soDia(r.promisedDate), r.dueAt, agora) === prazo);
    return {
        unidade: 'promessas', periodo: { de, ate, criterio: 'data prometida' }, prometido: conta(() => true),
        previstas: aberta('AGENDADA'), paraHoje: aberta('PARA_HOJE'), aConferir: aberta('PRAZO_PASSADO'),
        cumpridas: conta(r => r.status === 'FULFILLED'), naoCumpridas: conta(r => r.status === 'BROKEN'),
    };
}
