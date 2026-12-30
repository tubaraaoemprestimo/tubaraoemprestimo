import React, { useLayoutEffect, useRef, useState } from 'react';
import { CornerUpLeft, Search, SlidersHorizontal, X } from 'lucide-react';
import { Capacidades } from '../../../services/operacao360';
import { Avatar, Botao, Conv, Etiqueta, Flutuante, Icone, nomeDe, Operador, quando, situacaoDaConversa, SITUACAO_CONVERSA } from './comum';

/** `filtro` é o que o servidor entende; 'bot' e 'ia' dividem o mesmo estado automático e são separados aqui. */
export type Filtros = { filtro: string; linha: string; etiqueta: string; operador: string; de: string; ate: string; busca: string };
export const SEM_FILTRO: Filtros = { filtro: 'all', linha: '', etiqueta: '', operador: '', de: '', ate: '', busca: '' };
const RAPIDOS: [string, string, string][] = [['all', 'Todas', 'Todas as conversas'], ['unread', 'Não lidas', 'Não lidas'], ['waiting', 'Aguardando', 'Aguardando atendente'], ['mine', 'Meus', 'Meus atendimentos']];
const AVANCADOS: [string, string][] = [['ia', 'IA respondendo'], ['bot', 'Bot de botões'], ['human', 'Atendimento humano'], ['unassigned', 'Sem responsável'], ['closed', 'Finalizadas'], ['archived', 'Arquivadas']];
const DA_OPERACAO: [string, string, 'cliente' | 'promessas'][] = [['atraso', 'Em atraso', 'cliente'], ['promessa_hoje', 'Promessa hoje', 'promessas'], ['retorno_vencido', 'Retorno vencido', 'promessas']];
export const LINHAS: [string, string][] = [['', 'Todos os números'], ['main', 'Número principal'], ['buttons', 'Número de botões']];
const br = (d: string) => d.split('-').reverse().slice(0, 2).join('/');

const Linha = React.memo(function Linha({ c, ativa, abrir }: { c: Conv; ativa: boolean; abrir: (c: Conv) => void }) {
  const s = situacaoDaConversa(c), { icone: I, nome, cor } = SITUACAO_CONVERSA[s], falta = s === 'humano' && c.lastMessageFromMe === false, situacao = falta ? 'Cliente aguardando a sua resposta' : `${nome}${c.operatorName && s === 'humano' ? `: ${c.operatorName}` : ''}`;
  return (
    <li data-conv={c.id}>
      <button type="button" onClick={() => abrir(c)} aria-current={ativa || undefined} className={`ct-conversa flex w-full items-center gap-3 px-3 py-2.5 text-left ${ativa ? 'ct-ativa' : ''}`}>
        <Avatar c={c} tamanho={46} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-2"><span className={`truncate text-[15px] ${c.unreadCount ? 'font-bold' : 'font-medium'}`}>{nomeDe(c)}</span><span className={`shrink-0 text-xs tabular-nums ${c.unreadCount ? 'font-semibold text-sinal-green-400' : 'text-z-secundario'}`}>{quando(c.lastMessageAt)}</span></span>
          <span className="mt-0.5 flex items-center gap-1.5">
            <span title={situacao} className={`shrink-0 ${falta ? 'text-sinal-amber-300' : cor}`}><I size={14} aria-hidden="true" /><span className="sr-only">{situacao}. </span></span>
            <span className={`min-w-0 flex-1 truncate text-[13.5px] ${c.unreadCount ? 'text-tinta' : 'text-z-secundario'}`}>{c.lastMessageFromMe && <CornerUpLeft size={12} className="mr-0.5 inline" aria-label="Enviada pela empresa:" />}{c.lastMessagePreview}</span>
            {!!c.tags?.length && <span className="flex shrink-0 gap-0.5" title={`Etiquetas: ${c.tags.map(t => t.name).join(', ')}`}>{c.tags.slice(0, 3).map(t => <span key={t.id} className="h-2 w-2 rounded-full" style={{ background: t.color }} aria-hidden="true" />)}<span className="sr-only">Etiquetas: {c.tags.map(t => t.name).join(', ')}.</span></span>}
            {c.unreadCount > 0 && <span className="ct-contador shrink-0">{c.unreadCount > 99 ? '99+' : c.unreadCount}<span className="sr-only"> não lidas</span></span>}
          </span>
        </span>
      </button>
    </li>
  );
});

export function Lista({ convs, ativa, abrir, filtros, mudar, etiquetas, operadores, painel, caps, temMais, onMais, carregando, erro, onRecarregar, rolagem }: {
  convs: Conv[]; ativa: string | null; abrir: (c: Conv) => void; filtros: Filtros; mudar: (f: Partial<Filtros>) => void; etiquetas: Etiqueta[]; operadores: Operador[]; painel: any; caps: Capacidades; temMais: boolean; onMais: () => void; carregando: boolean; erro: boolean; onRecarregar: () => void; rolagem: React.MutableRefObject<number>;
}) {
  const [aberto, setAberto] = useState(false), botao = useRef<HTMLButtonElement>(null), ul = useRef<HTMLUListElement>(null);
  const operacao = caps.whatsapp ? DA_OPERACAO.filter(f => caps[f[2]]) : [], situacoes: [string, string][] = [...AVANCADOS, ...operacao.map(([k, n]) => [k, n] as [string, string])];
  const avancado = situacoes.find(s => s[0] === filtros.filtro), marcas: [string, Partial<Filtros>][] = [
    ...(avancado ? [[avancado[1], { filtro: 'all' }] as [string, Partial<Filtros>]] : []),
    ...(filtros.linha ? [[LINHAS.find(l => l[0] === filtros.linha)![1], { linha: '' }] as [string, Partial<Filtros>]] : []),
    ...(filtros.etiqueta ? [[etiquetas.find(t => t.id === filtros.etiqueta)?.name || 'Etiqueta', { etiqueta: '' }] as [string, Partial<Filtros>]] : []),
    ...(filtros.operador ? [[operadores.find(o => o.id === filtros.operador)?.name || 'Responsável', { operador: '' }] as [string, Partial<Filtros>]] : []),
    ...(filtros.de || filtros.ate ? [[filtros.de && filtros.ate ? `${br(filtros.de)} a ${br(filtros.ate)}` : filtros.de ? `Desde ${br(filtros.de)}` : `Até ${br(filtros.ate)}`, { de: '', ate: '' }] as [string, Partial<Filtros>]] : []),
  ];

  // Conversa que sobe por causa de mensagem nova não empurra a lista de quem está rolando: a primeira linha à vista fica parada.
  const presa = useRef<{ id: string; dy: number } | null>(null);
  const medir = () => { const e = ul.current; if (!e) return; rolagem.current = e.scrollTop; presa.current = null; if (e.scrollTop < 8) return; const topo = e.getBoundingClientRect().top; for (const li of e.children) { const r = li.getBoundingClientRect(); if (r.bottom > topo + 1) { const id = (li as HTMLElement).dataset.conv; if (id) presa.current = { id, dy: r.top - topo }; break; } } };
  useLayoutEffect(() => {
    const e = ul.current; if (!e || !convs.length) return;
    if (rolagem.current && !e.scrollTop) { e.scrollTop = rolagem.current; return; }
    const p = presa.current; if (!p) return; const li = e.querySelector<HTMLElement>(`[data-conv="${CSS.escape(p.id)}"]`); if (li) { const d = li.getBoundingClientRect().top - e.getBoundingClientRect().top - p.dy; if (Math.abs(d) > 1) e.scrollTop += d; }
  }, [convs]);
  const setas = (e: React.KeyboardEvent) => { const p = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!p) return; const l = [...ul.current!.querySelectorAll<HTMLElement>('button.ct-conversa')], i = l.indexOf(document.activeElement as HTMLElement); if (i < 0) return; e.preventDefault(); l[Math.max(0, Math.min(l.length - 1, i + p))]?.focus(); };
  const cont = (k: string) => (k === 'waiting' ? painel?.waiting : k === 'unread' ? painel?.unread : 0), rotulo = 'mb-1 block text-xs font-semibold text-z-secundario';

  return (
    <>
      <div data-tb-tour="admin.conversas.filtros" className="shrink-0 space-y-2 px-3 pb-2 pt-3">
        <div className="flex items-center gap-1.5">
          <div className="relative min-w-0 flex-1"><Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-z-secundario" aria-hidden="true" /><input type="search" value={filtros.busca} onChange={e => mudar({ busca: e.target.value })} placeholder="Nome, telefone ou mensagem" aria-label="Buscar conversas" className="ct-campo ct-busca w-full" /></div>
          <Icone ref={botao} label={marcas.length ? `Filtros, ${marcas.length} em uso` : 'Mais filtros'} aria-expanded={aberto} aria-haspopup="true" ativo={aberto || !!marcas.length} onClick={() => setAberto(a => !a)}><SlidersHorizontal size={19} /></Icone>
        </div>
        <div className="ct-filtros"><div className="flex flex-wrap gap-1" role="group" aria-label="Situação das conversas">{RAPIDOS.map(([k, n, longo]) => <button key={k} type="button" aria-pressed={filtros.filtro === k} title={longo} onClick={() => mudar({ filtro: k })} className={`ct-toque ct-filtro rounded-full text-[13px] ${filtros.filtro === k ? 'ct-escolhido font-semibold' : 'text-z-secundario hover:text-tinta'}`}>{n}{cont(k) ? <span className="tabular-nums"> {cont(k)}</span> : null}</button>)}</div></div>
        {!!marcas.length && <div className="flex flex-wrap gap-1">{marcas.map(([n, limpa]) => <button key={n} type="button" onClick={() => mudar(limpa)} aria-label={`Tirar o filtro ${n}`} className="ct-toque inline-flex items-center gap-1 rounded-full bg-z-apoio px-2.5 text-[13px]">{n} <X size={13} aria-hidden="true" /></button>)}</div>}
      </div>
      {aberto && <Flutuante ancora={botao.current} onFechar={() => setAberto(false)} rotulo="Filtros das conversas" largura={320}>
        <div className="space-y-3 p-2">
          <fieldset><legend className={rotulo}>Situação</legend><div className="flex flex-wrap gap-1">{situacoes.map(([k, n]) => <button key={k} type="button" aria-pressed={filtros.filtro === k} onClick={() => mudar({ filtro: filtros.filtro === k ? 'all' : k })} className={`ct-toque ct-filtro rounded-full border text-[13px] ${filtros.filtro === k ? 'ct-escolhido border-transparent font-semibold' : 'border-z-divisoria'}`}>{n}</button>)}</div></fieldset>
          <label className="block"><span className={rotulo}>Número conectado</span><select value={filtros.linha} onChange={e => mudar({ linha: e.target.value })} className="ct-campo w-full">{LINHAS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <label className="block"><span className={rotulo}>Etiqueta</span><select value={filtros.etiqueta} onChange={e => mudar({ etiqueta: e.target.value })} className="ct-campo w-full"><option value="">Todas</option>{etiquetas.map(t => <option key={t.id} value={t.id}>{t.name} ({t.count || 0})</option>)}</select></label>
          <label className="block"><span className={rotulo}>Responsável</span><select value={filtros.operador} onChange={e => mudar({ operador: e.target.value })} className="ct-campo w-full"><option value="">Qualquer pessoa</option>{operadores.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
          <fieldset><legend className={rotulo}>Última mensagem entre</legend><div className="grid grid-cols-2 gap-2"><input type="date" aria-label="De" value={filtros.de} max={filtros.ate || undefined} onChange={e => mudar({ de: e.target.value })} className="ct-campo w-full" /><input type="date" aria-label="Até" value={filtros.ate} min={filtros.de || undefined} onChange={e => mudar({ ate: e.target.value })} className="ct-campo w-full" /></div></fieldset>
          <div className="flex justify-between gap-2"><Botao tom="limpo" disabled={!marcas.length} onClick={() => mudar({ ...SEM_FILTRO, busca: filtros.busca })}>Limpar</Botao><Botao tom="ouro" onClick={() => setAberto(false)}>Ver conversas</Botao></div>
        </div>
      </Flutuante>}
      <ul ref={ul} onScroll={medir} onKeyDown={setas} aria-busy={carregando} className="min-h-0 flex-1 overflow-y-auto overscroll-contain [overflow-anchor:none]">
        {convs.map(c => <Linha key={c.id} c={c} ativa={ativa === c.id} abrir={abrir} />)}
        {!convs.length && (carregando ? [...Array(7)].map((_, i) => <li key={i} aria-hidden="true" className="flex items-center gap-3 px-3 py-2.5"><span className="h-[46px] w-[46px] rounded-full bg-z-apoio" /><span className="flex-1 space-y-2"><span className="block h-3 w-2/3 rounded bg-z-apoio" /><span className="block h-3 w-full rounded bg-z-cartao" /></span></li>)
          : erro ? <li role="alert" className="p-6 text-center text-sm"><p className="mb-3">Não foi possível carregar as conversas.</p><Botao onClick={onRecarregar}>Tentar de novo</Botao></li>
          : temMais ? <li role="status" className="p-6 text-center text-sm text-z-secundario">Nenhuma até aqui. Há conversas mais antigas para procurar.</li>
          : <li className="p-6 text-center text-sm text-z-secundario">{filtros.busca || marcas.length || filtros.filtro !== 'all' ? 'Nenhuma conversa com estes filtros.' : 'Nenhuma conversa ainda. Para trazer as antigas, use Sincronizar histórico, em Configurações.'}</li>)}
        {temMais && (!!convs.length || !carregando) && <li><button type="button" onClick={onMais} disabled={carregando} className="ct-alvo w-full p-3 text-sm text-z-secundario hover:text-tinta">{carregando ? 'Carregando…' : 'Carregar mais conversas'}</button></li>}
      </ul>
    </>
  );
}
