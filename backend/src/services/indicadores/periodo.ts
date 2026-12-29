/**
 * Períodos dos relatórios em horário de Brasília: início incluído, fim excluído.
 * As colunas do banco guardam UTC sem fuso; `sqlUtc` devolve o texto nesse formato, para a sessão do banco não converter nada.
 */
export const FUSO = 'America/Sao_Paulo';
export const PRESETS = ['hoje', 'ontem', 'mes', 'mes_passado', 'ano', 'tudo'] as const;
export type Preset = (typeof PRESETS)[number];
export interface Periodo { de: Date | null; ate: Date; rotulo: string; preset: Preset | 'intervalo' }

const partes = (d: Date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
    return { a: +p.year, m: +p.month, d: +p.day, h: +p.hour, min: +p.minute, s: +p.second };
};
/** Meia-noite de Brasília daquele dia civil. Mês e dia podem passar do limite (mês 13, dia 0). */
export function meiaNoite(ano: number, mes: number, dia: number): Date {
    const alvo = Date.UTC(ano, mes - 1, dia);
    let t = alvo + 3 * 3600e3;
    for (let i = 0; i < 2; i++) { const p = partes(new Date(t)); t += alvo - Date.UTC(p.a, p.m - 1, p.d, p.h, p.min, p.s); }
    return new Date(t);
}
export const diaCivil = (d: Date) => { const p = partes(d); return `${p.a}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };
export const sqlUtc = (d: Date) => d.toISOString().replace('T', ' ').replace('Z', '');
const br = (d: Date) => diaCivil(d).split('-').reverse().join('/');

export function periodo(p: { periodo?: unknown; de?: unknown; ate?: unknown }, corte: Date): Periodo {
    const civil = (v: unknown) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(v || '')); if (!m) return null; const d = meiaNoite(+m[1], +m[2], +m[3]); return diaCivil(d) === m[0] ? { d, prox: meiaNoite(+m[1], +m[2], +m[3] + 1) } : null; };
    if (p.de || p.ate) {
        const i = civil(p.de), f = civil(p.ate);
        if (!i || !f || f.prox <= i.d) throw new PeriodoInvalido();
        return { de: i.d, ate: f.prox, rotulo: `${br(i.d)} a ${br(f.d)}`, preset: 'intervalo' };
    }
    const h = partes(corte), preset = (p.periodo || 'tudo') as Preset, amanha = meiaNoite(h.a, h.m, h.d + 1);
    switch (preset) {
        case 'hoje': return { de: meiaNoite(h.a, h.m, h.d), ate: amanha, rotulo: `Hoje, ${br(corte)}`, preset };
        case 'ontem': { const de = meiaNoite(h.a, h.m, h.d - 1); return { de, ate: meiaNoite(h.a, h.m, h.d), rotulo: `Ontem, ${br(de)}`, preset }; }
        case 'mes': return { de: meiaNoite(h.a, h.m, 1), ate: meiaNoite(h.a, h.m + 1, 1), rotulo: `Este mês, ${String(h.m).padStart(2, '0')}/${h.a}`, preset };
        case 'mes_passado': { const de = meiaNoite(h.a, h.m - 1, 1); return { de, ate: meiaNoite(h.a, h.m, 1), rotulo: `Mês passado, ${br(de).slice(3)}`, preset }; }
        case 'ano': return { de: meiaNoite(h.a, 1, 1), ate: meiaNoite(h.a + 1, 1, 1), rotulo: `Este ano, ${h.a}`, preset };
        case 'tudo': return { de: null, ate: amanha, rotulo: 'Todo o histórico registrado', preset };
        default: throw new PeriodoInvalido();
    }
}
/** Mesmo trecho do período anterior: 1 a 29 deste mês contra 1 a 29 do mês passado. */
export function anterior(p: Periodo, corte: Date): Periodo | null {
    if (!p.de || p.preset === 'intervalo') return null;
    const i = partes(p.de), decorrido = Math.min(+p.ate, +corte) - +p.de;
    const de = p.preset === 'ano' ? meiaNoite(i.a - 1, 1, 1) : p.preset === 'mes' || p.preset === 'mes_passado' ? meiaNoite(i.a, i.m - 1, 1) : meiaNoite(i.a, i.m, i.d - 1);
    const ate = new Date(Math.min(+de + decorrido, +p.de));
    return { de, ate, rotulo: `${br(de)} a ${br(new Date(+ate - 1))}`, preset: 'intervalo' };
}
export class PeriodoInvalido extends Error { constructor() { super('Período inválido'); } }
