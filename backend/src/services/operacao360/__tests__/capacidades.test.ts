import { describe, expect, it } from 'vitest';
import { capacidadesDe, chaves, noPiloto } from '../capacidades';

const LIGADO = { OPERACAO_360: 'true', WHATSAPP_360: 'true', CLIENTE_360_PAINEL: 'true', PROMESSAS_PAGAMENTO: 'true', CENTRAL_DO_DIA: 'true' };
const NADA = { whatsapp: false, cliente: false, promessas: false, central: false }, TUDO = { whatsapp: true, cliente: true, promessas: true, central: true };
const de = (id: string, extra: object, role = 'ADMIN') => capacidadesDe({ id, role }, { ...LIGADO, ...extra });

describe('Operação 360: quem usa, fechado por padrão', () => {
    it.each([['ausente', {}], ['vazio', { OPERACAO_360_PILOTO: '' }], ['só espaços e vírgulas', { OPERACAO_360_PILOTO: ' , ,, ' }], ['id que não existe', { OPERACAO_360_PILOTO: 'nao-existe' }], ['curinga', { OPERACAO_360_PILOTO: '*' }], ['"todos" escrito no piloto', { OPERACAO_360_PILOTO: 'todos' }], ['"true" no piloto', { OPERACAO_360_PILOTO: 'true' }], ['parte do id', { OPERACAO_360_PILOTO: 'op-an' }], ['separador errado', { OPERACAO_360_PILOTO: 'op-ana;op-beto' }]])(
        'piloto %s: ninguém', (_n, extra) => { for (const id of ['op-ana', 'op-beto', '']) expect(de(id, extra)).toEqual(NADA); });

    it('um id válido libera só essa conta', () => {
        expect(de('op-ana', { OPERACAO_360_PILOTO: 'op-ana' })).toEqual(TUDO); expect(de('op-ana', { OPERACAO_360_PILOTO: ' op-ana , ' })).toEqual(TUDO);
        for (const id of ['op-beto', 'op-fora', 'OP-ANA']) expect(de(id, { OPERACAO_360_PILOTO: 'op-ana' })).toEqual(NADA);
        expect(de('op-ana', { OPERACAO_360_PILOTO: 'op-ana' }, 'CLIENT')).toEqual(NADA);
    });

    it('abertura geral exige "true" exato e piloto vazio; havendo lista, vale a lista', () => {
        expect(de('op-beto', { OPERACAO_360_TODOS: 'true' })).toEqual(TUDO);
        for (const v of ['', 'TRUE', '1', 'sim', ' true', 'false']) expect(de('op-beto', { OPERACAO_360_TODOS: v })).toEqual(NADA);
        expect(de('op-beto', { OPERACAO_360_TODOS: 'true', OPERACAO_360_PILOTO: 'op-ana' })).toEqual(NADA);
        expect(de('cli', { OPERACAO_360_TODOS: 'true' }, 'CLIENT')).toEqual(NADA); expect(capacidadesDe(undefined, { ...LIGADO, OPERACAO_360_TODOS: 'true' })).toEqual(NADA);
    });

    it('abertura não liga nada sozinha: a chave geral continua mandando', () => {
        expect(chaves({ OPERACAO_360_TODOS: 'true', WHATSAPP_360: 'true' })).toEqual(NADA); expect(noPiloto('x', {})).toBe(false);
    });
});
