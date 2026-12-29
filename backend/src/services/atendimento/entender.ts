/**
 * Entendimento da mensagem do cliente no WhatsApp. Regras fixas, sem IA e sem rede:
 * devolve só o assunto. Quem decide titular, contrato, valor ou ação é o servidor.
 */
export type Intencao =
    | 'SAUDACAO' | 'MENU' | 'PESSOA' | 'NEGA_PESSOA' | 'CREDITO' | 'PEDIDO' | 'LIBERACAO' | 'DOCUMENTO'
    | 'PAGAR' | 'SALDO' | 'QUANTO_FALTA' | 'JA_PAGUEI' | 'COMPROVANTE' | 'PIX' | 'EXTRATO'
    | 'OFERTAS' | 'INDICACAO' | 'CONTA' | 'SENHA' | 'HORARIO' | 'CANCELAR'
    | 'SIM' | 'NAO' | 'AGRADECE' | 'ORDINAL' | 'NUMERO' | 'NADA';

export interface Entendido { intencao: Intencao; /** Assunto que acompanha um pedido de pessoa. */ sobre?: Intencao; numero?: number }

export const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

const ABREVIADAS: Record<string, string> = {
    vc: 'voce', vcs: 'voces', q: 'que', oq: 'o que', qto: 'quanto', qt: 'quanto', qnto: 'quanto', qdo: 'quando', n: 'nao', nn: 'nao', naum: 'nao', num: 'nao', ñ: 'nao', kd: 'cade', kade: 'cade', pq: 'porque',
    pgto: 'pagamento', pgt: 'pagamento', pag: 'pagamento', emprest: 'emprestimo', doc: 'documento', docs: 'documento', obg: 'obrigado', obgd: 'obrigado', vlw: 'valeu', blz: 'beleza', msm: 'mesmo', ta: 'esta', to: 'estou', tb: 'tambem', atend: 'atendente', pra: 'para', ss: 'sim', s: 'sim', hj: 'hoje',
};
// Palavras que decidem assunto: aceitam um erro de digitação (dois nas longas).
const VOCABULARIO = ['emprestimo', 'emprestado', 'credito', 'financiamento', 'parcela', 'pagamento', 'pagar', 'paguei', 'comprovante', 'atendente', 'atendimento', 'humano', 'pessoa', 'pedido', 'solicitacao', 'documento', 'contrato', 'boleto', 'extrato', 'aprovado', 'aprovada', 'analise', 'quitar', 'quitacao', 'saldo', 'divida', 'recibo', 'indicacao', 'oferta', 'senha', 'proposta', 'liberado', 'obrigado', 'cancelar', 'recusado', 'renda', 'segunda', 'primeira', 'horario'];

export function distancia(a: string, b: string): number {
    if (Math.abs(a.length - b.length) > 2) return 3;
    let ant = Array.from({ length: b.length + 1 }, (_, i) => i), ant2: number[] = [];
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], ant2[j - 2] + 1);
        }
        ant2 = ant; ant = cur;
    }
    return ant[b.length];
}

/** Palavras do dia a dia parecidas com o vocabulário: não são erro de digitação. */
const NAO_CORRIGIR = new Set(['pagara', 'pagam', 'paga', 'pagas', 'pago', 'pagos', 'pessoal', 'perdido', 'tenha', 'senhor', 'senhora', 'lenda', 'venda', 'tenda', 'salto', 'soldo', 'quinta', 'sesta', 'segundo', 'segundos', 'primeiro', 'vivida', 'duvida', 'contato', 'contratar', 'contraro', 'boleta', 'aberta', 'aberto', 'pedida', 'pedir', 'paquei', 'apagar', 'pegar', 'ligar', 'partir', 'ajudar', 'comprar', 'parar', 'passar']);
NAO_CORRIGIR.delete('paquei');

function corrigir(p: string): string {
    if (ABREVIADAS[p]) return ABREVIADAS[p];
    if (p.length < 5 || VOCABULARIO.includes(p) || NAO_CORRIGIR.has(p)) return p;
    const singular = p.replace(/oes$/, 'ao').replace(/s$/, '');
    if (VOCABULARIO.includes(singular)) return singular;
    const max = p.length >= 9 ? 2 : 1;
    let melhor = p, d = max + 1;
    for (const v of VOCABULARIO) { const x = distancia(singular, v); if (x < d) { d = x; melhor = v; } }
    return melhor;
}
export const preparar = (s: string) => normalizar(s).split(' ').map(corrigir).join(' ');

const SAUDACAO = /^(oi+e?|ola+|opa|e ai|hey|hello|bom dia|boa tarde|boa noite|tudo (bem|bom)|como vai|salve)\b/;
const semSaudacao = (t: string) => { let a = t, b = ''; while (a !== b) { b = a; a = a.replace(SAUDACAO, '').replace(/^(tubarao|pessoal|gente|amigo|amiga|moco|moca|por favor|pf|com voces?|esta tudo bem)\b/, '').trim(); } return a; };

const PESSOA = [
    /\b(atendente|humano|supervisor|gerente)\b/,
    /\b(falar|conversar|falo|fala|falasse|atendid[oa]|atender)\b.{0,24}\b(alguem|pessoa|gente|equipe|voces|funcionari[oa])\b/,
    /\b(quero|queria|preciso|gostaria)( de)?( uma?)? pessoa\b/, /\bpessoa (real|de verdade)\b/, /^(alguem|pessoa|uma pessoa)$/, /\bme (liga|ligue|chama|chame)\b/,
];
const HORARIO = /\b(horario|que horas|hora (abre|fecha)|abre|fecham?|funciona|endereco de voces|onde fica)\b/;
/** "vocês têm atendente no sábado?" é dúvida; "quero atendente" é pedido. */
const PEDE = /\b(quero|queria|preciso|gostaria|falar|chama|chame|me passa|transfere|passa para)\b/;
const NEGA_PESSOA = /\b(nao|sem)\b( \w+){0,3} (atendente|humano|pessoa|falar com|transferir|transfere)\b/;

const NAO_PAGOU = /\b(nao|sem)( \w+){0,2} (paguei|pagamento feito|fiz o (pix|pagamento)|consegui (pagar|fazer o pix)|pago)\b/;
const PAGOU = /\b(paguei|ja (foi )?pag[oa]|esta pag[oa]|foi pag[oa]|fiz( o| um| uma)? (pix|pagamento|transferencia|deposito)|transferi|depositei|efetuei|quitei|mandei o pix|pix (feito|enviado)|(consta|continua|esta|ta|segue) (como )?(em )?aberto|nao (caiu|baixou|deu baixa|compensou)( \w+){0,2} (pagamento|pix|parcela)|(pagamento|pix|parcela) (ainda )?nao (caiu|baixou|foi baixad[oa]|compensou))\b/;

/** Só o assunto, sem olhar pedido de pessoa. */
function assunto(t: string): Intencao {
    if (/\b(esqueci|redefinir|recuperar|trocar|mudar|resetar)\b.{0,16}\bsenha\b/.test(t)) return 'SENHA';
    if (/\b(comprovante|holerite|contracheque)\b.*\b(renda|endereco|residencia|salario)\b|\b(holerite|contracheque)\b/.test(t)) return 'DOCUMENTO';
    if (NAO_PAGOU.test(t)) return 'PAGAR';
    if (/\bcomprovante\b/.test(t)) return 'COMPROVANTE';
    if (PAGOU.test(t)) return 'JA_PAGUEI';
    if (/\bnao recebi\b|\b(dinheiro|valor|emprestimo|pix)\b.*\b(cair|cai|vai cair|liberad[oa]|liberar|liberam|libera|deposit\w+)\b|\bquando\b.*\b(cai|recebo|libera\w*|vou receber|deposita\w*)\b|\bliberacao\b|\breceber o (emprestimo|dinheiro|pix)\b/.test(t)) return 'LIBERACAO';
    if (/\bquant[oa]s?\b.*\b(falta|faltam|resta|restam)\b|\bfalta(m)? quant[oa]s?\b/.test(t)) return 'QUANTO_FALTA';
    if (/\b(nivel ouro|ofertas?|cupom|cupons|promocao|pre aprovado)\b/.test(t)) return 'OFERTAS';
    if (/\b(indicar|indicacao|indico|indique|codigo de amigo)\b/.test(t)) return 'INDICACAO';
    if (/\b(quant[oa]|qual)\b.*\b(devo|devendo|saldo|divida|valor|juros|multa)\b|\b(saldo|divida|devo|proxima parcela|parcela\w* (em )?(atras\w+|abert\w+|vencid\w+)|parcela venc\w+|venceu|vencimento|atrasad[oa])\b/.test(t)) return 'SALDO';
    if (/\b(pagar|pago como|boleto|segunda via|quitar|quitacao|link (de|do|para|da)|gera\w* (o |um )?pix|manda\w* (o |um )?(pix|link)|chave pix|pix copia|copia e cola)\b/.test(t)) return 'PAGAR';
    if (/\bdocumento\b/.test(t) && !/\b(contrato|recibo)\b/.test(t)) return 'DOCUMENTO';
    if (/\b(aprovad[oa]|reprovad[oa]|recusad[oa]|negad[oa]|analise|andamento|status|proposta|contraproposta|meu pedido|minha solicitacao|pedido|solicitacao|meu cadastro)\b/.test(t) && !/\b(fazer|novo|nova|quero (um|uma))\b.*\b(pedido|solicitacao)\b/.test(t)) return 'PEDIDO';
    if (/\b(emprestimo|credito|emprestado|financiamento|financiar|limpa nome|investir|capital)\b|\b(fazer|novo|nova)\b.*\b(pedido|solicitacao)\b|\bcomo( eu)? (faco|faz)\b.*\b(pedir|solicitar|contratar)\b|\bpreciso de dinheiro\b/.test(t)) return 'CREDITO';
    if (/\b(extrato|contrato|recibo|declaracao|historico)\b/.test(t)) return 'EXTRATO';
    if (/\bpix\b/.test(t)) return 'PIX';
    if (/\b(pagamento|parcela|recorrencia)\b/.test(t)) return 'SALDO';
    if (/\b(minha conta|meus dados|meus avisos|notificac\w+|trocar (e ?mail|telefone)|aplicativo|app|cadastro)\b/.test(t)) return 'CONTA';
    if (HORARIO.test(t)) return 'HORARIO';
    return 'NADA';
}

const ORDINAIS: [RegExp, number][] = [[/^(a |o |essa |esse )?(primeir[oa]|1a|1o)( \w+)?$/, 1], [/^(a |o |essa |esse )?(segund[oa]|2a|2o)( \w+)?$/, 2], [/^(a |o |essa |esse )?(terceir[oa]|3a|3o)( \w+)?$/, 3], [/^(a |o |essa |esse )?(quart[oa]|4a|4o)( \w+)?$/, 4], [/^(a |o |essa |esse )?ultim[oa]( \w+)?$/, -1]];

export function entender(bruto: string): Entendido {
    const cru = normalizar(bruto);
    if (/^\d{1,2}$/.test(cru)) return { intencao: 'NUMERO', numero: Number(cru) };
    // Documento, código, valor ou telefone: nunca é opção nem assunto.
    if (/^[\d\s]+$/.test(cru)) return { intencao: 'NADA' };
    const t = preparar(bruto);
    if (!t) return { intencao: /👍|🙏|❤|✅|👏/u.test(bruto) ? 'AGRADECE' : 'NADA' };
    if (/^(menu|inicio|opcoes|voltar ao menu|ver opcoes)$/.test(t)) return { intencao: 'MENU' };
    if (/^(cancelar|sair|parar|desistir)$/.test(t)) return { intencao: 'CANCELAR' };
    for (const [re, n] of ORDINAIS) if (re.test(t)) return { intencao: 'ORDINAL', numero: n };
    if (/^(sim|isso|isso mesmo|esse mesmo|essa mesma|esse|essa|pode|pode ser|quero|claro|com certeza|ok|okay|confirmo|confirmar|beleza|certo|positivo|por favor|sim por favor|sim quero|pode sim)$/.test(t)) return { intencao: 'SIM' };
    if (/^(nao|nao quero|agora nao|nao obrigado|nao precisa|deixa|deixa para la|negativo|continuar aqui)$/.test(t)) return { intencao: 'NAO' };

    const corpo = semSaudacao(t);
    if (!corpo) return { intencao: 'SAUDACAO' };
    if (NEGA_PESSOA.test(corpo)) { const sobre = assunto(corpo); return { intencao: 'NEGA_PESSOA', ...(sobre !== 'NADA' && { sobre }) }; }
    if (PESSOA.some(r => r.test(corpo)) && !(HORARIO.test(corpo) && !PEDE.test(corpo)) && !/^(tem|voces tem|existe|qual)\b.*\batendente\b/.test(corpo)) {
        const sobre = assunto(corpo.replace(/\bequipe\b/g, ''));
        return { intencao: 'PESSOA', ...(sobre !== 'NADA' && { sobre }) };
    }
    const a = assunto(corpo);
    if (a !== 'NADA') return { intencao: a };
    if (/^(muito )?(obrigad[oa]|valeu|agradeco|resolveu|resolvido|era isso|era so isso|perfeito|deu certo|entendi|show|otimo|maravilha)\b/.test(corpo)) return { intencao: 'AGRADECE' };
    if (/^(sim|quero sim|pode sim)\b/.test(corpo) && corpo.split(' ').length <= 3) return { intencao: 'SIM' };
    if (/\b(atendimento|atendente)\b/.test(corpo)) return { intencao: 'HORARIO' };
    return { intencao: 'NADA' };
}

export type Assunto = 'CREDITO' | 'PEDIDO' | 'PAGAMENTO' | 'COMPROVANTE' | 'OUTROS' | 'INDEFINIDO';
export const ASSUNTO_DE: Partial<Record<Intencao, Assunto>> = {
    CREDITO: 'CREDITO', PEDIDO: 'PEDIDO', LIBERACAO: 'PEDIDO', DOCUMENTO: 'PEDIDO', PAGAR: 'PAGAMENTO', SALDO: 'PAGAMENTO', QUANTO_FALTA: 'PAGAMENTO', EXTRATO: 'PAGAMENTO',
    JA_PAGUEI: 'COMPROVANTE', COMPROVANTE: 'COMPROVANTE', OFERTAS: 'OUTROS', INDICACAO: 'OUTROS', CONTA: 'OUTROS', SENHA: 'OUTROS', HORARIO: 'OUTROS',
};
export const NOME_DO_ASSUNTO: Record<Assunto, string> = { CREDITO: 'Solicitar crédito', PEDIDO: 'Consultar pedido', PAGAMENTO: 'Parcelas e pagamentos', COMPROVANTE: 'Pagamento já feito', OUTROS: 'Outros assuntos', INDEFINIDO: 'Não identificado' };
