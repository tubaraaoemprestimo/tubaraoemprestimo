import { ErroConta } from './titular';
import type { ContratoConta } from './contratos';
import { destinoContrato } from './inicio';
import type { Pagamento } from './extrato';

export type ItemAgenda = { id: string; dia: string; contratoId: string; contratoFinal: string; produto: string; natureza: 'JUROS' | 'PARCELA'; situacao: 'PREVISTO' | 'VENCIDO' | 'CONFERENCIA' | 'PAGO'; valorCentavos: number | null; pagoEm: string | null; destino: string };
/** O dia é sempre o vencimento original do contrato, na data civil do sistema. Pagamento confirmado aparece no dia do vencimento, com a data em que foi pago. */
export function agendaDoMes(contratos: ContratoConta[], pagos: Pagamento[], mes: unknown) {
    if (typeof mes !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new ErroConta(422, 'MES_INVALIDO', 'Mês inválido.');
    const itens: ItemAgenda[] = contratos.flatMap(c => c.obrigacoes.filter(o => o.vencimento.startsWith(mes)).map(o => {
        const p = o.situacao === 'PAGO' ? pagos.find(x => x.parcelaId === o.id) : null;
        return { id: o.id, dia: o.vencimento, contratoId: c.id, contratoFinal: c.final, produto: c.produto, natureza: c.natureza, situacao: o.situacao, valorCentavos: p ? p.valorCentavos : o.valorCentavos, pagoEm: p?.dia || null, destino: destinoContrato(c, o.id) };
    }));
    return { mes, itens: itens.sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : a.id < b.id ? -1 : 1)) };
}
