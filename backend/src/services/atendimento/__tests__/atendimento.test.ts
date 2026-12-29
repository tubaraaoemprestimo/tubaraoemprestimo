import { describe, expect, it } from 'vitest';
import { entender, type Intencao } from '../entender';
import { atendimentoAtivo, pseudonimo } from '../estado';
import { resumir, totalizar, type Linha } from '../indicadores';

describe('entender a mensagem', () => {
    const CASOS: [string, Intencao, Intencao?][] = [
        ['Oi', 'SAUDACAO'], ['Olá, bom dia!', 'SAUDACAO'], ['oi tudo bem?', 'SAUDACAO'], ['Oi, já paguei', 'JA_PAGUEI'], ['bom dia quero saber do meu pedido', 'PEDIDO'],
        ['Quero um empréstimo', 'CREDITO'], ['quero crédito', 'CREDITO'], ['como faço pra pedir?', 'CREDITO'], ['quero um emprestimu', 'CREDITO'],
        ['Meu pedido foi aprovado?', 'PEDIDO'], ['tá em análise?', 'PEDIDO'], ['qual documento faltou?', 'DOCUMENTO'], ['meu emprestimo foi recusado?', 'PEDIDO'],
        ['Cadê meu Pix?', 'PIX'], ['kd meu pix', 'PIX'], ['quando cai o dinheiro?', 'LIBERACAO'], ['nao recebi o pix do emprestimo', 'LIBERACAO'],
        ['Já paguei', 'JA_PAGUEI'], ['fiz o Pix e ainda consta aberto', 'JA_PAGUEI'], ['paguei ontem', 'JA_PAGUEI'], ['Ainda não paguei', 'PAGAR'], ['ainda n paguei', 'PAGAR'],
        ['Quanto falta?', 'QUANTO_FALTA'], ['quantas parcelas faltam', 'QUANTO_FALTA'], ['quanto devo?', 'SALDO'], ['pagamento', 'SALDO'], ['quero pagar a parcela', 'PAGAR'], ['manda o pix', 'PAGAR'], ['quero quitar meu contrato', 'PAGAR'], ['tem boleto?', 'PAGAR'],
        ['Atendente', 'PESSOA'], ['atendete', 'PESSOA'], ['quero uma pessoa', 'PESSOA'], ['falar com alguém', 'PESSOA'], ['humano', 'PESSOA'], ['quero falar com alguém sobre meu pagamento', 'PESSOA', 'SALDO'], ['Minha parcela venceu e quero falar com alguém', 'PESSOA', 'SALDO'], ['Quero atendente porque meu pagamento não caiu', 'PESSOA', 'JA_PAGUEI'],
        ['não quero atendente', 'NEGA_PESSOA'], ['nao quero atendente, quero um emprestimo', 'NEGA_PESSOA', 'CREDITO'], ['vocês têm atendente no sábado?', 'HORARIO'], ['qual o horário de atendimento?', 'HORARIO'],
        ['Enviei o comprovante de renda', 'DOCUMENTO'], ['Segue o comprovante do Pix', 'COMPROVANTE'],
        ['sim', 'SIM'], ['não', 'NAO'], ['esse mesmo', 'SIM'], ['a segunda', 'ORDINAL'], ['menu', 'MENU'], ['obrigado, resolveu', 'AGRADECE'],
        ['esqueci minha senha', 'SENHA'], ['extrato', 'EXTRATO'], ['nivel ouro', 'OFERTAS'], ['quero indicar um amigo', 'INDICACAO'], ['minha conta', 'CONTA'],
        ['4', 'NUMERO'], ['10', 'NUMERO'], ['123456', 'NADA'], ['485,00', 'NADA'], ['111.444.777-35', 'NADA'], ['xpto blah', 'NADA'], ['asdf qwer', 'NADA'],
    ];
    it.each(CASOS)('"%s"', (t, i, sobre) => { const r = entender(t); expect(r.intencao).toBe(i); if (sobre) expect(r.sobre).toBe(sobre); });
});

describe('chave de ativação', () => {
    const base = { EVO_PILOT_INSTANCE: 'tubarao-tecnico-v2', WA_ATENDIMENTO_V2: 'true', WA_ATENDIMENTO_V2_INSTANCIA: 'tubarao-tecnico-v2', WA_ATENDIMENTO_V2_CONVERSAS: '5511955550001, conversa-1' } as any;
    it('desligada por padrão e com qualquer parte faltando', () => {
        const p = { phone: '5511955550001', convId: null };
        for (const env of [{}, { ...base, WA_ATENDIMENTO_V2: undefined }, { ...base, WA_ATENDIMENTO_V2: '1' }, { ...base, WA_ATENDIMENTO_V2_INSTANCIA: 'outra' }, { ...base, WA_ATENDIMENTO_V2_INSTANCIA: undefined }, { ...base, WA_ATENDIMENTO_V2_CONVERSAS: '' }]) expect(atendimentoAtivo(p, env as any)).toBe(false);
    });
    it('vale só para o número ou a conversa da lista', () => {
        expect(atendimentoAtivo({ phone: '5511955550001' }, base)).toBe(true); expect(atendimentoAtivo({ phone: '5511955550009', convId: 'conversa-1' }, base)).toBe(true); expect(atendimentoAtivo({ phone: '551195555000', convId: 'x' }, base)).toBe(false);
        expect(atendimentoAtivo({ phone: 'qualquer' }, { ...base, WA_ATENDIMENTO_V2_CONVERSAS: '*' })).toBe(true);
    });
    it('a referência da conversa não revela a conversa', () => { expect(pseudonimo('conversa-1')).not.toContain('conversa'); expect(pseudonimo('conversa-1')).toBe(pseudonimo('conversa-1')); });
});

describe('contas dos indicadores', () => {
    const T = Date.parse('2027-03-10T12:00:00Z'), h = 3600e3;
    const l = (demanda: string, hora: number, e: Linha['e'], x: Partial<Linha> = {}): Linha => ({ demanda, em: new Date(T + hora * h), e, a: 'PEDIDO', c: 'c1', ...x });
    it('sem demanda: taxas sem dados, nunca zero por cento', () => { expect(totalizar([])).toMatchObject({ iniciadas: 0, taxaResolucaoBot: null, taxaTransferencia: null, taxaFalhaTecnica: null, medianaPrimeiraRespostaMs: null }); });
    it('passou pela equipe: nunca é resolução do bot, nem depois da devolução', () => {
        const [d] = resumir([l('a', 0, 'INICIO'), l('a', 1, 'FILA', { m: 'PEDIDO_DIRETO' }), l('a', 2, 'ASSUMIDA'), l('a', 3, 'DEVOLVIDA'), l('a', 4, 'RESOLVIDA_BOT')]);
        expect(d).toMatchObject({ situacao: 'ABERTA', transferida: true, esperaMs: h });
    });
    it('link enviado e agradecimento não resolvem; pagamento aplicado resolve', () => {
        const ls = [l('a', 0, 'INICIO', { a: 'PAGAMENTO' }), l('a', 1, 'COBRANCA', { a: 'PAGAMENTO', r: 'cob' }), l('a', 2, 'RESOLVIDA_BOT', { a: 'PAGAMENTO' })];
        expect(resumir(ls)[0].situacao).toBe('ABERTA'); expect(resumir(ls, new Map([['cob', new Date(T + 5 * h)]]))[0].situacao).toBe('RESOLVIDA_BOT');
    });
    it('recontato respeita a janela, a conversa e o assunto', () => {
        const base = [l('a', 0, 'INICIO'), l('a', 1, 'RESOLVIDA_BOT')];
        const volta = (hora: number, x: Partial<Linha> = {}, janela = 72) => resumir([...base, l('b', hora, 'INICIO', x)], new Map(), janela * h)[1].recontato;
        expect(volta(10)).toBe(true); expect(volta(80)).toBe(false); expect(volta(80, {}, 168)).toBe(true); expect(volta(10, { c: 'c2' })).toBe(false); expect(volta(10, { a: 'CREDITO' })).toBe(false);
    });
    it('trilha sem início não vira demanda e a ordem de chegada não muda a conta', () => {
        expect(resumir([l('x', 0, 'FILA')])).toEqual([]);
        const ls = [l('a', 0, 'INICIO'), l('a', 1, 'FILA'), l('a', 3, 'ASSUMIDA'), l('a', 4, 'RESOLVIDA_EQUIPE')]; expect(resumir([...ls].reverse())).toEqual(resumir(ls));
    });
});
