import { describe, expect, it } from 'vitest';
import { classificarEnvio } from '../resultadoEnvio';

/** Só vira "não saiu" o que tem prova. Tudo que sobra é incerto. */
const evo = (m: string, extra = {}) => Object.assign(new Error(`Evolution V2 indisponível (${m})`), { semResposta: false, ...extra }), http = (status: number, data: any = {}) => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
describe('Resultado do envio manual', () => {
    it('não saiu: sem conexão com a Evolution ou aparelho desconectado', () => {
        for (const e of [evo('connect ECONNREFUSED 127.0.0.1:8080'), evo('getaddrinfo ENOTFOUND x'), new Error('Evolution V2 de botões não configurada no servidor'), evo('Connection Closed'), http(500, { response: { message: ['Error: Connection Closed'] } }), http(404, { response: { message: ['The "x" instance does not exist'] } }), Object.assign(new Error(''), { code: 'ECONNREFUSED' })]) expect(classificarEnvio(e), e.message).toBe('INDISPONIVEL');
    });
    it('não saiu: recusa comprovada', () => { for (const e of [evo('400'), evo('Bad Request'), evo('Unauthorized'), http(400), http(401), http(413), new Error('Número inválido para envio WhatsApp')]) expect(classificarEnvio(e), e.message).toBe('RECUSADA'); });
    it('incerto: tempo esgotado, queda no meio, resposta sem número da mensagem, falha interna ou de passagem, e erro que ninguém conhece', () => {
        for (const e of [evo('timeout of 25000ms exceeded', { semResposta: true }), evo('socket hang up', { semResposta: true }), evo('500'), evo('Request failed with status code 502'), evo('Request failed with status code 504'), evo('Internal Server Error'), http(500), http(503), http(504), http(408), evo('write EPIPE'), new Error('qualquer coisa'), null, undefined]) expect(classificarEnvio(e), String((e as any)?.message)).toBe('INCERTO');
    });
});
