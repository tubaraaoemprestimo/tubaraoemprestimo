/**
 * Consultas que ficaram sem resposta do servidor. Enquanto houver alguma, zero e lista vazia na tela não são informação.
 * Quando a mesma consulta responde depois, ela sai da lista.
 */
/** Avisos, marketing, ofertas e aparelho: ficar sem elas não falseia saldo nem contrato, e bloqueador de anúncio costuma barrar algumas. */
const ACESSORIAS = /^\/(?:(?:push|notifications|antifraud|campaigns|settings|chatbot)\b|auth\/foto\b|loans\/(?:pre-approval|installment-offer)\b|minha-conta\/preferencias\b|customers\/(?:fotos|[\w-]+\/foto)\b)/;
const semResposta = new Set<string>(), ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach(f => f());

/** Alguma tela com dados de conta foi aberta nesta página. Ao voltar para a entrada, a página recomeça para esvaziar a memória do navegador. */
export const memoria = { usada: false };

export const conexao = {
    falhou(consulta: string) { if (!ACESSORIAS.test(consulta) && !semResposta.has(consulta)) { semResposta.add(consulta); avisar(); } },
    respondeu(consulta: string) { if (semResposta.delete(consulta)) avisar(); },
    limpar() { if (semResposta.size) { semResposta.clear(); avisar(); } },
    comFalha: () => semResposta.size > 0,
    ouvir(f: () => void) { ouvintes.add(f); return () => { ouvintes.delete(f); }; },
};
