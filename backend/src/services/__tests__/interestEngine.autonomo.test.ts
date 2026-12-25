import { describe, expect, it } from 'vitest';
import { computeCharge } from '../interestEngine';

/**
 * Caracterização da regra vigente de autônomo/comércio, mantida pelo proprietário em 25/12/2026.
 * Os valores são escritos à mão a partir da regra (diária + R$ 20 por dia corrido). Não vêm da função testada.
 */
const dia = (s: string) => new Date(`${s}T03:00:00Z`); // meia-noite de São Paulo, como o vencimento é gravado
const cobrar = (base: number, dias: number, de: string, ate: string, extra: object = {}) =>
    computeCharge({ profileType: 'AUTONOMO', principal: 3000, loanAmount: 3000, base, daysOverdue: dias, dueDate: dia(de), today: dia(ate), monthlyRate: 0.3, ...extra });

describe('AUTONOMO: valores exatos da regra vigente', () => {
    it.each([
        // diária, dias, vencimento, hoje, total, o que o caso cobre
        [100, 0, '2027-03-10', '2027-03-10', 100, 'no dia do vencimento'],
        [100, 1, '2027-03-09', '2027-03-10', 120, 'um dia'],
        [100, 3, '2027-03-07', '2027-03-10', 160, 'três dias, vencido num domingo'],
        [100, 7, '2027-03-03', '2027-03-10', 240, 'sete dias, com um domingo'],
        [100, 1, '2027-03-06', '2027-03-07', 120, 'só o domingo'],
        [100, 14, '2027-02-24', '2027-03-10', 380, 'dois domingos e virada de mês'],
        [100, 1, '2027-02-28', '2027-03-01', 120, 'fevereiro de 28 dias'],
        [100, 2, '2028-02-28', '2028-03-01', 140, 'fevereiro de 29 dias'],
        [100, 1, '2026-12-31', '2027-01-01', 120, 'virada de ano'],
        [100, 30, '2027-01-10', '2027-02-09', 700, 'trinta dias'],
        [33.33, 3, '2027-03-07', '2027-03-10', 93.33, 'centavos'],
        [0.01, 1, '2027-03-09', '2027-03-10', 20.01, 'um centavo'],
    ])('diária %d, %d dia(s), de %s a %s: %d (%s)', (base, dias, de, ate, total) => {
        const r = cobrar(base, dias, de, ate);
        expect(Number(r.total.toFixed(2))).toBe(total);
        expect(r).toMatchObject({ base, jurosMes: 0, multa7: 0, multaDiaria: dias * 20, usedRate: 0 });
        expect(cobrar(base, dias, de, ate, { sundayPolicyForFine: 'PULA_DOMINGO' })).toEqual(r);
    });

    it('a multa diária informada é respeitada; os R$ 20 são só o padrão', () => {
        expect(cobrar(100, 3, '2027-03-07', '2027-03-10', { lateFeeDaily: 15 }).total).toBe(145);
    });

    it('dias negativos não descontam', () => {
        expect(cobrar(100, -2, '2027-03-12', '2027-03-10').total).toBe(100);
    });

    it('arredonda para o mesmo centavo que a regra em toda a faixa de valores', () => {
        for (let c = 1; c <= 200000; c += 37) for (const d of [1, 6, 7, 29]) expect(Math.round(cobrar(c / 100, d, '2027-03-01', '2027-03-08').total * 100)).toBe(c + d * 2000);
    });

    it('as outras modalidades seguem com a regra própria', () => {
        const de = (profileType: string, base?: number) => computeCharge({ profileType, principal: 1000, loanAmount: 1000, base, daysOverdue: 3, monthlyRate: 0.3 }).total;
        expect(de('CLT')).toBe(430); expect(de('GARANTIA')).toBe(430); expect(de('GARANTIA_VEICULO')).toBe(430); // 300 + 70 + 60
        expect(de('MOTO', 250)).toBe(250); expect(de('LIMPA_NOME', 90)).toBe(90); expect(de('INVESTIDOR', 90)).toBe(90);
    });
});
