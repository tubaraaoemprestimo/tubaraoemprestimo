/**
 * Datas da operação. Fuso America/Sao_Paulo (o mesmo da régua e dos lembretes). Data civil é "AAAA-MM-DD";
 * instantes ficam em UTC. Dia local = [início do dia, início do dia seguinte).
 */
export const FUSO = 'America/Sao_Paulo';
const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const partes = (d: Date) => Object.fromEntries(fmt.formatToParts(d).map(p => [p.type, p.value])) as Record<string, string>;

export const diaDoInstante = (d: Date) => { const p = partes(d); return `${p.year}-${p.month}-${p.day}`; };
export const horaDoInstante = (d: Date) => { const p = partes(d); return `${p.hour}:${p.minute}`; };

/** Data civil real (recusa 31/02 e afins). */
export function dataValida(s: unknown): s is string {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === s;
}
export const horaValida = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
export const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 864e5);
export const dataBR = (dia: string) => dia.split('-').reverse().join('/');

/** Instante UTC de uma data e hora do relógio local. */
export function instanteLocal(dia: string, hora = '00:00'): Date {
    const alvo = Date.parse(`${dia}T${hora}:00Z`);
    const desvio = (t: number) => { const p = partes(new Date(t)); return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - t; };
    const t = alvo - desvio(alvo);
    return new Date(alvo - desvio(t));
}
export const inicioDoDia = (dia: string) => instanteLocal(dia);
export const intervalo = (dia: string) => ({ gte: inicioDoDia(dia), lt: inicioDoDia(somarDias(dia, 1)) });

/** Fim (exclusivo) do prazo: sem hora, o fim do dia local; com hora, o fim daquele minuto. */
export const fimDoPrazo = (dia: string, hora: string | null) => hora ? new Date(+instanteLocal(dia, hora) + 60000) : inicioDoDia(somarDias(dia, 1));

export type Prazo = 'AGENDADA' | 'PARA_HOJE' | 'PRAZO_PASSADO';
export const prazoDe = (dia: string, dueAt: Date, agora = new Date()): Prazo =>
    agora >= dueAt ? 'PRAZO_PASSADO' : dia === diaDoInstante(agora) ? 'PARA_HOJE' : 'AGENDADA';

/**
 * Vencimentos antigos são instantes: meia-noite do servidor (UTC ou Brasília, conforme a máquina que gravou).
 * Meia-noite UTC exata é uma data sem hora: vale a data escrita, sem recuar um dia ao converter o fuso.
 */
const soData = (d: Date) => +d % 864e5 === 0;
export const diaDoVencimento = (d: Date | string) => { const x = new Date(d); return soData(x) ? x.toISOString().slice(0, 10) : diaDoInstante(x); };
const meiaNoiteUtc = (dia: string) => new Date(`${dia}T00:00:00Z`);
/** Mesma regra em filtro de banco: vencimentos que caem em `dia`. */
export const venceNoDia = (dia: string) => {
    const i = intervalo(dia);
    return { OR: [{ dueDate: { equals: meiaNoiteUtc(dia) } }, { dueDate: { ...i, not: meiaNoiteUtc(somarDias(dia, 1)) } }] };
};
/** Vencimentos anteriores a `dia`. */
export const venceuAntesDe = (dia: string) => ({ dueDate: { lt: inicioDoDia(dia), not: meiaNoiteUtc(dia) } });
