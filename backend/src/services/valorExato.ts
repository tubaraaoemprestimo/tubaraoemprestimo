/**
 * Regra do valor exato (decisão do responsável, 29/12/2026).
 *
 * O preço nasce no servidor, em centavos inteiros, e a baixa só acontece quando
 * o que era devido, o que foi cobrado e o que o provedor confirmou são o MESMO
 * número. Um centavo de diferença não baixa nada: vai para conferência.
 * Não existe exceção por cargo, motivo, comprovante ou tolerância.
 *
 * Só funções puras: quem consulta o provedor e grava no banco é o serviço.
 */

export type Desfecho = 'APLICAR' | 'CONCILIAR' | 'VERIFICAR';

/** Inteiro positivo e seguro, do jeito que o provedor manda. Texto, fração, zero e negativo não valem. */
export function centavosValidos(valor: unknown): number | null {
    return typeof valor === 'number' && Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}

/** Reais com no máximo duas casas para centavos. Fração de centavo volta null: não se arredonda para caber. */
export function reaisParaCentavos(valor: unknown): number | null {
    const texto = typeof valor === 'number' && Number.isFinite(valor) ? String(valor) : typeof valor === 'string' ? valor.trim() : '';
    const partes = /^(\d{1,11})(?:\.(\d{1,2}))?$/.exec(texto);
    if (!partes) return null;
    const centavos = Number(partes[1]) * 100 + Number((partes[2] || '').padEnd(2, '0') || 0);
    return Number.isSafeInteger(centavos) ? centavos : null;
}

export const emReais = (centavos: number) => `R$ ${(Math.abs(centavos) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

export interface Conferencia {
    /** Total devido pela finalidade escolhida, na cotação original. */
    devido: number | null;
    /** Valor gravado na cobrança, igual à soma dos itens enviados ao checkout. */
    cobrado: number;
    /** `amount` e `paid_amount` respondidos por payment_check, já passados por centavosValidos. */
    amount: number | null;
    paidAmount: number | null;
    /** O provedor respondeu sucesso e pago. */
    confirmado: boolean;
}

export function conferirValor(c: Conferencia): { desfecho: Desfecho; motivo: string; recebido: number | null; diferenca: number | null } {
    if (!c.confirmado) return { desfecho: 'VERIFICAR', motivo: 'pagamento ainda não confirmado pela InfinitePay', recebido: null, diferenca: null };
    // Sem o valor realmente pago não há dinheiro a lançar, nem como pendente.
    if (c.paidAmount === null) return { desfecho: 'VERIFICAR', motivo: 'a InfinitePay não informou um valor pago válido', recebido: null, diferenca: null };
    const recebido = c.paidAmount;
    const diferenca = recebido - (c.devido ?? c.cobrado);
    const fora = (motivo: string) => ({ desfecho: 'CONCILIAR' as const, motivo, recebido, diferenca });
    if (c.devido === null) return fora('contrato, titular ou recorrência atual não corresponde à cobrança');
    if (c.devido !== c.cobrado) return fora('Cotação divergente do valor cobrado');
    if (c.amount === null) return fora('a InfinitePay não informou o valor nominal');
    if (c.amount !== c.cobrado) return fora('valor nominal da InfinitePay diferente do cobrado');
    if (recebido !== c.cobrado) return fora('valor recebido diferente do cobrado');
    return { desfecho: 'APLICAR', motivo: '', recebido, diferenca: 0 };
}

/** Campos que o aplicativo pode mandar ao pedir uma cobrança. O preço, se vier, só serve para conferir. */
const REFERENCIAS = new Set(['loanId', 'type', 'installmentId']);
const PRECO_EM_REAIS = ['expectedAmount', 'amount', 'valor', 'price'];
const PRECO_EM_CENTAVOS = ['amountCents', 'amount_cents'];

/**
 * Confere o pedido do aplicativo contra o preço calculado aqui. Devolve o motivo da recusa, ou null.
 * Nunca troca o preço: ou bate com o do servidor, ou não há link.
 */
export function recusarPedido(corpo: Record<string, unknown>, precoCentavos: number, parcelaId: string): { codigo: 'PRICE_CHANGED' | 'FIELD_NOT_ALLOWED'; mensagem: string } | null {
    for (const [campo, valor] of Object.entries(corpo || {})) {
        if (valor === undefined) continue;
        if (campo === 'installmentId') {
            if (valor !== parcelaId) return { codigo: 'PRICE_CHANGED', mensagem: 'A cobrança em aberto mudou. Atualize a tela e confira o valor antes de pagar.' };
        } else if (REFERENCIAS.has(campo)) continue;
        else if (PRECO_EM_REAIS.includes(campo) || PRECO_EM_CENTAVOS.includes(campo)) {
            const informado = PRECO_EM_CENTAVOS.includes(campo) ? centavosValidos(valor) : reaisParaCentavos(valor);
            if (informado !== precoCentavos) return { codigo: 'PRICE_CHANGED', mensagem: `O valor desta cobrança é ${emReais(precoCentavos)}. Ele é calculado pelo sistema e não pode ser alterado.` };
        } else if (campo === 'quantity' && valor === 1) continue;
        else return { codigo: 'FIELD_NOT_ALLOWED', mensagem: 'O pedido trouxe um dado que só o sistema define. Atualize o aplicativo e tente de novo.' };
    }
    return null;
}

export interface OrigemDoPreco {
    tipo: 'interest_only' | 'full';
    perfil: string;
    /** Taxa como está no contrato/cliente/configuração, antes de virar fração. null = nenhuma cadastrada. */
    taxaCadastrada: number | null;
    /** Quanto a taxa resolvida cobra no mês. */
    jurosDoMes: number;
    /** Valor escrito na recorrência que será baixada. */
    valorDaRecorrencia: number;
    /** Principal que ainda falta. */
    saldo: number;
    /** Recorrências abertas já vencidas. */
    vencidas: number;
}

const ROLAGEM = ['CLT', 'GARANTIA', 'GARANTIA_VEICULO'];
const cent = (v: number) => Math.round(v * 100);

/**
 * O preço só é emitido quando as origens que o sistema mostra contam a mesma história.
 * Devolve o motivo do impedimento, ou null. Não escolhe qual origem está certa.
 */
export function impedimentoDoPreco(o: OrigemDoPreco): string | null {
    if (!(o.saldo > 0)) return 'o contrato não tem saldo em aberto';
    if (ROLAGEM.includes(o.perfil)) {
        const t = o.taxaCadastrada;
        if (t === null || !Number.isFinite(t) || t <= 0) return 'taxa de juros não cadastrada';
        // 1 pode ser 1% ou o fator 1 (100%). O número sozinho não diz a unidade.
        if (t === 1) return 'taxa de juros com unidade ambígua';
        if (cent(o.valorDaRecorrencia) !== cent(o.jurosDoMes)) return 'valor da recorrência diferente do juro calculado pela taxa do contrato';
        // A cotação de quitação soma só o juro da recorrência mais antiga; as outras vencidas ficariam sem cobrança.
        if (o.tipo === 'full' && o.vencidas > 1) return 'quitação com mais de uma recorrência vencida';
        return null;
    }
    // Aqui o saldo já contém a recorrência: a cotação de quitação a soma outra vez.
    if (o.tipo === 'full' && cent(o.valorDaRecorrencia) > 0) return 'cotação de quitação diferente do saldo do contrato';
    if (cent(o.valorDaRecorrencia) > cent(o.saldo)) return 'recorrência maior que o saldo do contrato';
    return null;
}

/** Nenhuma baixa sem prova: é o erro que toda rota de baixa devolve quando falta a confirmação do provedor. */
export class BaixaRecusada extends Error {
    constructor(message: string, readonly codigo: 'SEM_PROVA' | 'VALOR_DIVERGENTE' | 'OBRIGACAO_MUDOU' = 'SEM_PROVA') {
        super(message);
        this.name = 'BaixaRecusada';
    }
}

export const SEM_PROVA = 'A baixa só acontece com o pagamento confirmado pela InfinitePay no valor exato da cobrança. Nada foi alterado. O comprovante continua guardado para conferência.';
