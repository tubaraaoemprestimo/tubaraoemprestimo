/**
 * O que se sabe de um envio manual que não deu certo, só pela resposta recebida. Não faz chamada nenhuma.
 * Na dúvida é INCERTO: dizer que falhou uma mensagem que saiu faz o atendente mandar de novo.
 */
export type ResultadoEnvio = 'INDISPONIVEL' | 'RECUSADA' | 'INCERTO';
export const AVISO_ENVIO: Record<ResultadoEnvio, string> = {
    INDISPONIVEL: 'Não saiu: o WhatsApp da empresa está desconectado. O texto continua com você para tentar quando voltar.',
    RECUSADA: 'Não saiu: o WhatsApp recusou esta mensagem. Confira o número e o conteúdo antes de tentar de novo.',
    INCERTO: 'Sem resposta do WhatsApp (pode ter sido enviada). Aguarde a confirmação antes de reenviar.',
};
export function classificarEnvio(e: any): ResultadoEnvio {
    if (e?.semResposta) return 'INCERTO';
    const m = e?.response?.data?.response?.message ?? e?.response?.data?.message, texto = `${typeof m === 'string' ? m : Array.isArray(m) && typeof m[0] === 'string' ? m[0] : ''} ${e?.code || ''} ${e?.message || ''}`;
    // A conexão nem abriu, ou a Evolution respondeu que o aparelho não está conectado.
    if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|não configurada|connection closed|not connected|instance does not exist/i.test(texto)) return 'INDISPONIVEL';
    const status = Number(e?.response?.status) || Number(/status code (\d{3})|\((\d{3})\)$/.exec(texto.trim())?.slice(1).find(Boolean)) || 0;
    if (status >= 400 && status < 500 && status !== 408) return 'RECUSADA';
    if (!status && /número inválido|invalid|bad request|requires property|unauthorized|forbidden|not found/i.test(texto)) return 'RECUSADA';
    return 'INCERTO';
}
