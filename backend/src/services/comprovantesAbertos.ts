import { prisma } from './prisma';
import { chaveDe } from './documentosPrivados';
import { ErroOperacao } from './operacao360/erro';
import { lerChave, nomesDe } from './operacao360/notas';
import { reaisParaCentavos } from './valorExato';

/**
 * Comprovantes ainda pendentes de parcela que NÃO está paga (os de parcela paga continuam na conciliação antiga).
 * Só leitura. O arquivo não prova o recebimento: a baixa sai apenas pela conferência oficial na InfinitePay, no valor exato.
 * Nada aqui é decidido pela idade do comprovante.
 */
export type ClasseAberta = 'DIVERGENCIA_CONTRATO' | 'EM_CONFERENCIA' | 'PROVEDOR_CONFIRMOU' | 'POSSIVEL_DUPLICIDADE' | 'SEM_VALOR' | 'DIVERGENCIA_VALOR' | 'SEM_REFERENCIA' | 'AGUARDA_CONFIRMACAO';
export const MOTIVO: Record<ClasseAberta, string> = {
    DIVERGENCIA_CONTRATO: 'O comprovante foi enviado por um cadastro diferente do dono do contrato.',
    EM_CONFERENCIA: 'Já existe um pagamento desta parcela em conferência na InfinitePay.',
    PROVEDOR_CONFIRMOU: 'A InfinitePay já confirmou uma cobrança desta parcela. Confira para aplicar a baixa oficial.',
    POSSIVEL_DUPLICIDADE: 'O mesmo arquivo, ou o mesmo valor no mesmo dia, já foi enviado para esta parcela.',
    SEM_VALOR: 'O valor não foi informado no envio.',
    DIVERGENCIA_VALOR: 'O valor informado é diferente do exigido na data do envio.',
    SEM_REFERENCIA: 'Não há cobrança online deste contrato até a data do envio: falta a referência oficial da transação. Precisa de conferência documental.',
    AGUARDA_CONFIRMACAO: 'Já havia cobrança online deste contrato na data do envio, mas a InfinitePay não confirmou o pagamento.',
};
export const RESULTADOS = ['CREDITO_LOCALIZADO', 'CREDITO_NAO_LOCALIZADO', 'AGUARDA_PROVA', 'VALOR_DIVERGENTE'] as const;

const ABERTAS = ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'];
const diaSP = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);

type R = { id: string; amount: number | null; createdAt: Date; receiptUrl: string; status: string; customerId: string; installmentId: string };
/** Enviado antes, com o mesmo arquivo ou o mesmo valor no mesmo dia de São Paulo. Valor igual em outro dia não basta. */
export const repetido = (r: R, irmaos: R[]) => irmaos.some(o => o.id !== r.id && (+o.createdAt < +r.createdAt || (+o.createdAt === +r.createdAt && o.id < r.id))
    && ((!!r.receiptUrl && (chaveDe(o.receiptUrl) || o.receiptUrl) === (chaveDe(r.receiptUrl) || r.receiptUrl)) || (o.status === 'PENDING' && r.amount != null && reaisParaCentavos(o.amount) === reaisParaCentavos(r.amount) && diaSP(o.createdAt) === diaSP(r.createdAt))));

export function classificarAberto(f: { donoConfere: boolean; parcelaStatus: string; cobrancas: { status: string }[]; houveCobrancaAteEnvio: boolean; repetido: boolean; informado: number | null; exigido: number | null }): ClasseAberta {
    if (!f.donoConfere) return 'DIVERGENCIA_CONTRATO';
    if (f.cobrancas.some(c => ['CONFIRMING', 'NEEDS_REVIEW'].includes(c.status)) || f.parcelaStatus === 'AWAITING_CONFIRMATION') return 'EM_CONFERENCIA';
    if (f.cobrancas.some(c => c.status === 'PAID')) return 'PROVEDOR_CONFIRMOU';
    if (f.repetido) return 'POSSIVEL_DUPLICIDADE';
    if (!f.informado) return 'SEM_VALOR';
    if (f.exigido != null && f.informado !== f.exigido) return 'DIVERGENCIA_VALOR';
    // Cobrança criada depois do envio não é a referência deste pagamento.
    return f.houveCobrancaAteEnvio ? 'AGUARDA_CONFIRMACAO' : 'SEM_REFERENCIA';
}

/**
 * Valor exigido quando o comprovante chegou: a mesma conta oficial, com a data do envio e as parcelas que estavam abertas naquele dia.
 * Se a parcela do comprovante não era a da vez, não se inventa um valor.
 */
async function exigidoNoEnvio(loan: any, installmentId: string, em: Date): Promise<number | null> {
    const { computeLoanPaymentQuote } = require('../routes/loans');
    const naquele = loan.installments.filter((i: any) => +new Date(i.createdAt) <= +em && (i.status !== 'PAID' || (i.paidAt && +new Date(i.paidAt) > +em))).map((i: any) => ({ ...i, status: ABERTAS.includes(i.status) ? i.status : 'OPEN' }));
    try { const q = await computeLoanPaymentQuote({ ...loan, installments: naquele }, loan.customer, 'interest_only', { referencia: em }); return q.targetInstallment?.id === installmentId ? Math.round(q.paymentAmount * 100) : null; }
    catch { return null; }
}

export async function comprovantesAbertos() {
    const pendentes: R[] = await prisma.paymentReceipt.findMany({ where: { status: 'PENDING' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    if (!pendentes.length) return [];
    const ids = [...new Set(pendentes.map(r => r.installmentId))];
    const parcelas = await prisma.installment.findMany({ where: { id: { in: ids }, status: { not: 'PAID' } }, select: { id: true, loanId: true, amount: true, status: true, dueDate: true, isInterestPayment: true } }), porParcela = new Map<string, any>(parcelas.map((i: any) => [i.id, i]));
    const daFila = pendentes.filter(r => porParcela.has(r.installmentId)), contratos = [...new Set(parcelas.map((i: any) => i.loanId))] as string[];
    if (!daFila.length) return [];
    const [loans, irmaos, cobrancas, conferencias] = await Promise.all([
        prisma.loan.findMany({ where: { id: { in: contratos } }, include: { installments: true, customer: true, loanRequest: { select: { profileType: true } } } }),
        prisma.paymentReceipt.findMany({ where: { installmentId: { in: [...porParcela.keys()] } } }),
        prisma.paymentCharge.findMany({ where: { loanId: { in: contratos } }, select: { id: true, loanId: true, installmentId: true, chargeType: true, status: true, createdAt: true } }),
        prisma.receiptCheck.findMany({ where: { receiptId: { in: daFila.map(r => r.id) } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
    ]);
    const nomes = await nomesDe(conferencias.map((c: any) => c.authorId)), porContrato = new Map<string, any>(loans.map((l: any) => [l.id, l]));
    return Promise.all(daFila.map(async r => {
        const i = porParcela.get(r.installmentId), l = porContrato.get(i.loanId), meus = irmaos.filter((o: any) => o.installmentId === i.id) as R[], daParcela = cobrancas.filter((c: any) => c.installmentId === i.id && c.status !== 'CANCELLED');
        const informado = reaisParaCentavos(r.amount) || null, exigido = await exigidoNoEnvio(l, i.id, r.createdAt), outros = meus.filter(o => o.id !== r.id && o.status === 'PENDING').length;
        const classe = classificarAberto({ donoConfere: r.customerId === l.customerId, parcelaStatus: i.status, cobrancas: daParcela, houveCobrancaAteEnvio: cobrancas.some((c: any) => c.loanId === l.id && +c.createdAt <= +r.createdAt), repetido: repetido(r, meus), informado, exigido });
        return {
            id: r.id, referencia: r.id.slice(0, 6), recebidoEm: r.createdAt, recebidoDia: diaSP(r.createdAt), classe, motivo: MOTIVO[classe], cliente: l.customer?.name || '', clienteId: l.customerId, contratoId: l.id, contratoFinal: l.id.slice(-6), contratoStatus: l.status,
            modalidade: l.loanRequest?.profileType || 'NAO_INFORMADA', natureza: i.isInterestPayment ? 'JUROS' : 'PARCELA', parcelaId: i.id, parcelaStatus: i.status, vencimento: i.dueDate, valorParcelaCentavos: Math.round(Number(i.amount) * 100), informadoCentavos: informado, exigidoCentavos: exigido,
            avisos: [
                ...(exigido == null ? ['Não foi possível reconstruir o valor exigido na data do envio.'] : []), ...(outros ? [`Há ${outros === 1 ? 'outro comprovante pendente' : `outros ${outros} comprovantes pendentes`} desta parcela.`] : []),
                ...(['CANCELLED', 'PAID', 'COMPLETED'].includes(l.status) ? ['O contrato não está mais em andamento.'] : []),
            ],
            conferencias: conferencias.filter((c: any) => c.receiptId === r.id).map((c: any) => ({ id: c.id, resultado: c.result, motivo: c.reason, final: c.referenceTail, por: nomes.get(c.authorId) || 'Equipe', em: c.createdAt })), receiptUrl: r.receiptUrl,
        };
    }));
}

/** Registra o que a equipe verificou. Não é baixa, não muda parcela nem comprovante e não fala com o cliente. */
export async function registrarConferencia(ator: { id: string; name?: string | null }, receiptId: string, b: any) {
    const chave = lerChave(b?.chave), resultado = String(b?.resultado || ''), motivo = String(b?.motivo || '').replace(/\u0000/g, '').trim(), final = String(b?.final || '').replace(/[^a-zA-Z0-9]/g, '').slice(-8) || null;
    if (!(RESULTADOS as readonly string[]).includes(resultado)) throw new ErroOperacao(422, 'RESULTADO_INVALIDO', 'Escolha o resultado da conferência.');
    if (motivo.length < 10 || motivo.length > 500) throw new ErroOperacao(422, 'MOTIVO_OBRIGATORIO', 'Escreva o que foi conferido, com pelo menos 10 letras.');
    if (resultado === 'CREDITO_LOCALIZADO' && (final?.length || 0) < 4) throw new ErroOperacao(422, 'REFERENCIA_OBRIGATORIA', 'Informe os últimos 4 a 8 caracteres da referência do crédito no extrato.');
    const r = await prisma.paymentReceipt.findUnique({ where: { id: receiptId }, select: { status: true, installmentId: true } });
    if (!r) throw new ErroOperacao(404, 'COMPROVANTE_NAO_ENCONTRADO', 'Comprovante não encontrado.');
    const repetida = await prisma.receiptCheck.findUnique({ where: { authorId_clientRequestId: { authorId: ator.id, clientRequestId: chave } }, select: { id: true } });
    if (repetida) return { id: repetida.id, repetida: true };
    if (r.status !== 'PENDING') throw new ErroOperacao(409, 'JA_RESOLVIDO', 'Este comprovante já foi resolvido. Atualize a lista.');
    try {
        return await prisma.$transaction(async (tx: any) => {
            const c = await tx.receiptCheck.create({ data: { receiptId, result: resultado, reason: motivo, referenceTail: final, createdAt: new Date(), authorId: ator.id, clientRequestId: chave } });
            await tx.auditLog.create({ data: { userId: ator.id, userName: ator.name || 'Painel', action: 'COMPROVANTE_CONFERIDO', entity: 'PAYMENT_RECEIPT', entityId: receiptId, details: JSON.stringify({ resultado, motivo, final }) } });
            return { id: c.id, repetida: false };
        });
    } catch (e: any) { if (e?.code === 'P2002') return { id: null, repetida: true }; throw e; }
}
