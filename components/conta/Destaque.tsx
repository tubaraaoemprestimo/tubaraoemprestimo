import React from 'react';
import { AlertTriangle, ArrowRight, BadgeCheck, CalendarClock, ClipboardList, FileCheck2, FileWarning, Hourglass, MessageSquare, Search, Sparkles, UserCog, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { dataBR, dinheiro, Inicio, quando, Tarefa, useEscondido } from '../../services/conta';
import { Skeleton } from '../Skeleton';
import { caixa, Falha, foco, Selo } from './ui';

const ICONE: Record<string, React.ComponentType<any>> = { H01: UserCog, H02: Search, H03: FileWarning, H04: FileCheck2, H05: CalendarClock, H06: Hourglass, H07: BadgeCheck, H08: Sparkles, ATENDIMENTO: MessageSquare, CADASTRO: UserCog, COMPROVANTE_RECUSADO: FileWarning, NEUTRO: BadgeCheck, INDISPONIVEL: WifiOff };
const urgente = (t: Tarefa) => t.atrasada || t.tipo === 'H03' || t.tipo === 'COMPROVANTE_RECUSADO';

/** Valor ao lado da tarefa: o do servidor, escondido quando a pessoa pediu, ou o aviso de que precisa ser consultado. */
function Valor({ t }: { t: Tarefa }) {
  const oculto = useEscondido();
  if (t.consultarValor) return <span className="font-semibold">Consultar valor atualizado</span>;
  return t.valorCentavos === null || t.valorCentavos === undefined ? null : <span className="font-semibold tabular-nums">{dinheiro(t.valorCentavos, oculto)}</span>;
}

/** Topo do início: uma ação principal e as outras em lista curta. Quem decide a ordem é o servidor. */
export function Destaque({ inicio, erro, onTentar }: { inicio: Inicio | null; erro: string | null; onTentar: () => void }) {
  if (!inicio) return <section data-ui="destaque" data-tb-tour="cliente.inicio.destaque" aria-label="Sua situação" className="mt-4">{erro ? <Falha texto={`Não foi possível carregar sua situação. ${erro}`} onTentar={onTentar} /> : <div role="status" aria-label="Carregando sua situação"><Skeleton className="h-36 w-full rounded-2xl" /></div>}</section>;
  const { destaque: d, outras, quantidade, falhas } = inicio, Icone = ICONE[d.tipo] || ClipboardList, lista = outras.slice(0, 3);
  return (
    <section data-ui="destaque" data-tb-tour="cliente.inicio.destaque" aria-label="Sua situação" className={`mt-4 p-5 ${caixa} ${urgente(d) ? 'border-sinal-red-700/60' : 'border-acento-ouro/40'}`}>
      <div className="flex gap-3">
        <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${urgente(d) ? 'bg-sinal-red-900/40 text-sinal-red-200' : 'bg-acento-ouro/15 text-acento-ouro'}`}><Icone size={22} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-bold leading-snug text-tinta">{d.titulo}</h3>
          <p className="mt-1 break-words text-sm text-z-secundario">{d.texto}</p>
          {d.motivo && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-tinta"><strong>Motivo:</strong> {d.motivo}</p>}
          {(d.valorCentavos !== undefined || d.consultarValor) && d.prazo && <p className="mt-2 flex flex-wrap gap-x-3 text-sm text-tinta"><span>{d.atrasada ? 'Venceu' : 'Vence'} em {dataBR(d.prazo)}</span><Valor t={d} /></p>}
          {d.tipo === 'H06' && d.desde && <p className="mt-2 text-xs text-z-secundario">Desde {quando(d.desde)}</p>}
        </div>
      </div>
      {d.acao ? <Link to={d.acao.destino} className={`mt-4 flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-acento px-4 text-sm font-bold text-base-sobre-destaque ${foco}`}>{d.acao.rotulo} <ArrowRight size={16} aria-hidden="true" /></Link>
        : d.tipo === 'INDISPONIVEL' && <button type="button" onClick={onTentar} className={`mt-4 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-acento px-4 text-sm font-bold text-base-sobre-destaque ${foco}`}>Tentar novamente</button>}
      {falhas.length > 0 && d.tipo !== 'INDISPONIVEL' && <p role="status" className="mt-3 flex items-center gap-2 text-xs text-sinal-amber-200"><AlertTriangle size={14} className="shrink-0" aria-hidden="true" /> Parte das informações não respondeu. <button type="button" onClick={onTentar} className="min-h-[44px] font-semibold underline">Tentar novamente</button></p>}
      {lista.length > 0 && <ul className="mt-4 divide-y divide-z-divisoria border-t border-z-divisoria">
        {lista.map(t => <li key={t.id}>{t.acao ? <Link to={t.acao.destino} className={`flex min-h-[48px] items-center gap-3 py-2 text-sm ${foco}`}><Compacta t={t} /></Link> : <div className="flex min-h-[48px] items-center gap-3 py-2 text-sm"><Compacta t={t} /></div>}</li>)}
      </ul>}
      <Link to="/client/pendencias" className={`mt-2 flex min-h-[44px] items-center justify-between rounded-lg text-sm font-semibold text-acento-ouro ${foco}`}><span>Minhas pendências</span><Selo tom={quantidade ? 'atencao' : 'neutro'}>{falhas.length && !quantidade ? 'conferir' : quantidade}</Selo></Link>
    </section>
  );
}
function Compacta({ t }: { t: Tarefa }) {
  return <><span className="min-w-0 flex-1"><span className="block font-semibold text-tinta">{t.titulo}</span><span className="block truncate text-xs text-z-secundario">{t.prazo ? `${t.atrasada ? 'Venceu' : 'Vence'} em ${dataBR(t.prazo)}` : t.texto}</span></span><span className="shrink-0 text-xs text-z-secundario"><Valor t={t} /></span><ArrowRight size={14} className="shrink-0 text-z-sutil" aria-hidden="true" /></>;
}

/** Item completo, usado em Minhas pendências. */
export function ItemPendencia({ t }: { t: Tarefa }) {
  const Icone = ICONE[t.tipo] || ClipboardList;
  return (
    <li className={`${caixa} p-4`}>
      <div className="flex gap-3">
        <Icone size={20} className={`mt-0.5 shrink-0 ${urgente(t) ? 'text-sinal-red-400' : 'text-acento-ouro'}`} aria-hidden="true" />
        <div className="min-w-0 flex-1 text-sm">
          <h3 className="font-bold text-tinta">{t.titulo}</h3><p className="mt-1 break-words text-z-secundario">{t.texto}</p>
          {t.motivo && <p className="mt-1 whitespace-pre-wrap break-words text-tinta"><strong>Motivo:</strong> {t.motivo}</p>}
          <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-z-secundario">{t.prazo ? <span>{t.atrasada ? 'Venceu' : 'Vence'} em {dataBR(t.prazo)}</span> : t.desde ? <span>Desde {quando(t.desde, false)}</span> : <span>Sem data registrada</span>}<Valor t={t} /></p>
          {t.acao && <Link to={t.acao.destino} className={`mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-z-apoio px-4 font-semibold text-tinta hover:bg-z-trilho ${foco}`}>{t.acao.rotulo} <ArrowRight size={14} aria-hidden="true" /></Link>}
        </div>
      </div>
    </li>
  );
}
