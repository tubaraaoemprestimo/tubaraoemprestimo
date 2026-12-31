import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { dataBR, dinheiro, hoje, ItemAgenda, useConsulta, useEscondido } from '../../services/conta';
import { acaoTexto, caixa, Estado, foco, Selo, Tom } from './ui';

export const SITUACAO: Record<ItemAgenda['situacao'], { nome: string; tom: Tom; cor: string }> = {
  PREVISTO: { nome: 'Previsto', tom: 'neutro', cor: 'bg-blue-500' }, VENCIDO: { nome: 'Vencido', tom: 'erro', cor: 'bg-sinal-red-500' },
  CONFERENCIA: { nome: 'Em conferência', tom: 'atencao', cor: 'bg-amber-500' }, PAGO: { nome: 'Pago', tom: 'ok', cor: 'bg-sinal-green-500' },
};
const MESES = 'janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
const mesDe = (mes: string, n: number) => { const [a, m] = mes.split('-').map(Number), t = a * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
/** Conta feita só com ano e mês, sem horário: nenhum dia muda por causa de fuso. */
export function semanasDo(mes: string): (number | null)[][] {
  const [a, m] = mes.split('-').map(Number), inicio = new Date(Date.UTC(a, m - 1, 1)).getUTCDay(), dias = new Date(Date.UTC(a, m, 0)).getUTCDate(), celas = [...Array(inicio).fill(null), ...Array.from({ length: dias }, (_, i) => i + 1)];
  while (celas.length % 7) celas.push(null);
  return Array.from({ length: celas.length / 7 }, (_, i) => celas.slice(i * 7, i * 7 + 7));
}

/** Vencimentos e pagamentos confirmados do mês. O dia é o do contrato; pago aparece no vencimento, com a data em que foi pago. */
export function Calendario() {
  const oculto = useEscondido(), agora = hoje(), [mes, setMes] = useState(agora.slice(0, 7)), [dia, setDia] = useState<string | null>(null), c = useConsulta<{ mes: string; itens: ItemAgenda[] }>(`/agenda?mes=${mes}`), [a, m] = mes.split('-').map(Number), trocar = (n: number) => { setMes(x => mesDe(x, n)); setDia(null); };
  const itens = c.dados?.itens || [], doDia = (d: string) => itens.filter(i => i.dia === d), lista = dia ? doDia(dia) : itens;
  return (
    <section data-tb-tour="cliente.contratos.calendario" aria-label="Calendário financeiro">
      <div className="mb-3 flex items-center justify-between"><button type="button" aria-label="Mês anterior" onClick={() => trocar(-1)} className={`flex h-11 w-11 items-center justify-center rounded-lg bg-z-apoio ${foco}`}><ChevronLeft size={20} /></button><h2 aria-live="polite" className="font-bold">{MESES[m - 1]} de {a}</h2><button type="button" aria-label="Próximo mês" onClick={() => trocar(1)} className={`flex h-11 w-11 items-center justify-center rounded-lg bg-z-apoio ${foco}`}><ChevronRight size={20} /></button></div>
      <Estado c={c} linhas={4}>{() => <>
        <table className={`${caixa} mb-3 w-full table-fixed border-separate border-spacing-0 p-2 text-center text-sm`}>
          <thead><tr>{['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'].map(d => <th key={d} scope="col" abbr={d} className="py-2 text-xs font-semibold text-z-secundario"><span aria-hidden="true">{d[0]}</span><span className="sr-only">{d}</span></th>)}</tr></thead>
          <tbody>{semanasDo(mes).map((s, i) => <tr key={i}>{s.map((n, k) => {
            if (!n) return <td key={k} />; const d = `${mes}-${String(n).padStart(2, '0')}`, xs = doDia(d), resumo = xs.map(x => SITUACAO[x.situacao].nome.toLowerCase()).join(', ');
            return <td key={k} className="p-0.5">{xs.length ? <button type="button" aria-pressed={dia === d} aria-label={`Dia ${n}: ${xs.length} ${xs.length === 1 ? 'item' : 'itens'}, ${resumo}`} onClick={() => setDia(dia === d ? null : d)} className={`flex min-h-[44px] w-full flex-col items-center justify-center gap-1 rounded-lg font-bold ${foco} ${dia === d ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio'}`}>{n}<span className="flex gap-0.5">{xs.slice(0, 3).map(x => <span key={x.id} className={`h-1.5 w-1.5 rounded-full ${SITUACAO[x.situacao].cor}`} />)}</span></button>
              : <span className={`flex min-h-[44px] items-center justify-center rounded-lg ${d === agora ? 'border border-acento-ouro font-bold' : 'text-z-secundario'}`}>{n}{d === agora && <span className="sr-only"> (hoje)</span>}</span>}</td>;
          })}</tr>)}</tbody>
        </table>
        <ul aria-label="Legenda" className="mb-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-z-secundario">{Object.values(SITUACAO).map(s => <li key={s.nome} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${s.cor}`} aria-hidden="true" />{s.nome}</li>)}</ul>
        <div className="mb-2 flex items-center justify-between"><h3 className="font-bold">{dia ? dataBR(dia) : 'No mês'}</h3>{dia && <button type="button" onClick={() => setDia(null)} className={acaoTexto}>Ver o mês todo</button>}</div>
        {lista.length ? <ul className="space-y-2">{lista.map(x => <li key={x.id} className={`${caixa} p-4 text-sm`}>
          <div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-bold">{x.natureza === 'JUROS' ? 'Juros' : 'Parcela'}, {x.produto}</p><p className="text-xs text-z-secundario">Contrato final {x.contratoFinal}. {x.situacao === 'VENCIDO' ? 'Venceu' : 'Vence'} em {dataBR(x.dia)}{x.pagoEm ? `, pago em ${dataBR(x.pagoEm)}` : ''}</p></div><Selo tom={SITUACAO[x.situacao].tom}>{SITUACAO[x.situacao].nome}</Selo></div>
          <div className="mt-1 flex items-center justify-between gap-3"><span className="font-semibold tabular-nums">{dinheiro(x.valorCentavos, oculto, x.situacao === 'PAGO' ? 'Valor não registrado' : 'Consultar valor atualizado')}</span><Link to={x.destino} className={acaoTexto}>{x.situacao === 'PAGO' ? 'Ver contrato' : 'Ver parcela'}</Link></div>
        </li>)}</ul> : <p className="py-6 text-center text-sm text-z-secundario">Nenhum vencimento neste mês.</p>}
      </>}</Estado>
    </section>
  );
}
