import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, RefreshCw, Search, SlidersHorizontal } from 'lucide-react';
import { api } from '../../../services/apiClient';
import { aoMudarPromessa, diaBR, hojeSP, lerEquipe, lerErro, memoriaCentral, momento, Promessa, reais, somarDias, useCapacidades } from '../../../services/operacao360';
import { Aviso, Botao, campo } from './Janela';
import { JanelaPromessa, JanelasPromessa, origemPromessa } from './Cliente360';
import { aoMudarAtendimento, JanelaAtendimento, JanelasAtendimento, type Retorno } from './Atendimento';
import { corpo, evento, type Alvo, type DaTela, type Origem, type Registro } from '../investigacao/loja';
import { VerDetalhes } from '../investigacao/Investigacao';

type Cartao = { id: string; titulo: string; unidade: string; referencia: 'ATUAL' | 'DIA'; criterio: string; origem: string; valor: string | null; temResponsavel: boolean; estado: 'OK' | 'ERRO' | 'INDISPONIVEL'; quantidade?: number; parcial?: boolean; valorCentavos?: number | null; motivo?: string };
type Resumo = { data: string; hoje: string; momento: 'HOJE' | 'PASSADO' | 'FUTURO'; geradaEm: string; cartoes: Cartao[] };
type Item = { id: string; clienteId: string | null; cliente: string; contratoRef: string | null; produto: string | null; obrigacao: string | null; valorCentavos: number | null; data: string | null; hora: string | null; responsavel: { id: string; nome: string | null } | null; situacao: string; proximaAcao: string; origem: string; destino: { tipo: 'conversa' | 'ficha' | 'promessa' | 'modulo' | 'protocolo' | 'retorno'; id: string }; retorno?: Retorno; promessa?: Promessa };
type Lista = { fila: Cartao; total: number; parcial: boolean; pagina: number; paginas: number; situacoes: string[]; produtos: string[]; itens: Item[]; geradaEm: string };

const GRUPOS: [string, string, string[]][] = [
  ['Falar e conferir', 'O que espera alguém da equipe', ['protocolos', 'retornos', 'conversas', 'promessas_conferir', 'comprovantes', 'solicitacoes', 'renegociacoes', 'falhas']],
  ['Vencimentos e compromissos', 'Parcelas e combinados, sem somar um ao outro', ['vencendo', 'atrasos', 'promessas_dia', 'promessas_nao_cumpridas']],
  ['Financeiro oficial', 'Valores do sistema financeiro, sem promessas', ['previsto', 'recebido']],
];
const MODULO: Record<string, string> = { comprovantes: '/admin/finance-hub?tab=receipts', solicitacoes: '/admin/requests', investimentos: '/admin/investors', celulares: '/admin/phone-financing', regua: '/admin/collection-automation', caixa: '/admin/finance' };
type Conta = { quantidade: number; valorCentavos: number };
type Indicadores = Record<'prometido' | 'previstas' | 'paraHoje' | 'aConferir' | 'cumpridas' | 'naoCumpridas', Conta>;
const INDICADOR: [keyof Indicadores, string][] = [['previstas', 'Previstas'], ['paraHoje', 'Para hoje'], ['aConferir', 'A conferir'], ['cumpridas', 'Cumpridas'], ['naoCumpridas', 'Não cumpridas'], ['prometido', 'Total prometido']];
const fimDoMes = (dia: string) => new Date(Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7), 0)).toISOString().slice(0, 10);
const SINGULAR: Record<string, string> = { protocolos: 'protocolo', retornos: 'retorno', conversas: 'conversa', promessas: 'promessa', parcelas: 'parcela', contratos: 'contrato', comprovantes: 'comprovante', 'solicitações': 'solicitação', envios: 'envio', 'lançamentos': 'lançamento' };
const unidade = (n: number | undefined, u: string) => (n === 1 && SINGULAR[u]) || u;
const VALOR: Record<string, string> = { prometido: 'prometidos', previsto: 'previstos', recebido: 'recebidos' };

/** O item só abre no servidor quando o id é mesmo de contrato, parcela, pedido, comprovante ou caixa. Celular, conversa e envio ficam com o que a fila trouxe. */
const alvoDoItem = (fila: string, i: Item): Alvo | null => {
  const familia = fila === 'comprovantes' ? 'comprovantes' : fila === 'recebido' ? 'movimentos' : fila === 'previsto' ? 'contratos' : fila === 'vencendo' && i.origem === 'Contratos' ? 'parcelas' : fila === 'atrasos' && i.origem === 'Contratos' ? 'contratos' : fila === 'solicitacoes' && i.origem === 'Solicitações' ? 'pedidos' : null;
  return familia && { familia, id: i.id, titulo: i.cliente };
};
const quandoDoItem = (i: Item) => (i.data ? `${diaBR(i.data)}${i.hora ? ` às ${i.hora}` : ''}` : null);
const camposDoItem = (i: Item): DaTela['campos'] => [['Contrato', i.contratoRef], ['Produto', i.produto], ['O que é', i.obrigacao], ['Data', quandoDoItem(i)], ['Valor', reais(i.valorCentavos)], ['Situação', i.situacao], ['Responsável', i.responsavel ? i.responsavel.nome || 'Não encontrado' : 'Sem responsável'], ['Próxima ação', i.proximaAcao]];
const origemItem = (fila: string, i: Item): Origem => {
  const a = alvoDoItem(fila, i);
  if (a) return evento(a.familia, a.id, a.titulo);
  if (i.promessa) return origemPromessa(i.promessa);
  return { titulo: i.cliente, valor: reais(i.valorCentavos) ?? i.situacao, definicao: 'Item da fila da Central do dia.', fonte: `${i.origem} (POST /operacao/central/:fila)`, periodo: quandoDoItem(i) || 'Posição de agora', campos: camposDoItem(i), registros: i.clienteId ? [{ id: i.clienteId, titulo: i.cliente, detalhe: 'Cadastro do cliente', evento: { familia: 'clientes', id: i.clienteId } }] : undefined };
};
const registroDoItem = (fila: string, i: Item, conta: boolean): Registro => ({ id: i.id, titulo: i.cliente, detalhe: [i.contratoRef, i.produto, i.obrigacao, quandoDoItem(i)].filter(Boolean).join(', '), situacao: i.situacao, valor: reais(i.valorCentavos) || undefined, soma: conta ? 1 : undefined, evento: alvoDoItem(fila, i) || undefined, campos: camposDoItem(i) });
/** Os itens só estão no navegador depois que a fila é aberta, e em páginas de 20. */
const origemFila = (c: Cartao, dia: string, lista: Lista | null, filtrada: boolean, minha: boolean, comFiltro: boolean): DaTela => {
  const ok = c.estado === 'OK', inteira = !!lista && lista.paginas === 1 && !filtrada && !c.parcial;
  return {
    titulo: c.titulo, valor: ok ? `${c.quantidade}${c.parcial ? '+' : ''} ${unidade(c.quantidade, c.unidade)}` : 'Indisponível', definicao: c.criterio, fonte: `${c.origem} (POST /operacao/central)`, periodo: c.referencia === 'ATUAL' ? 'Posição de agora' : `Dia ${diaBR(dia)}`,
    aviso: [!ok && (c.motivo || 'A contagem falhou nesta leitura. Tente de novo.'), ok && c.parcial && 'Contagem parcial: a fila passou do limite de leitura do servidor.', ok && minha && !c.temResponsavel && 'Esta fila não guarda responsável: mostra a equipe toda.', ok && !lista && !!c.quantidade && 'Abra a fila no card para trazer os registros.', ok && lista && !inteira && `Aqui estão só os ${lista.itens.length} registros da página ${lista.pagina} de ${lista.paginas}${filtrada ? ', com o filtro de situação' : ''}.`].filter(Boolean).join(' ') || undefined,
    inclui: ok && comFiltro ? ['Só o que passa nos filtros de busca, responsável e produto desta tela.'] : undefined,
    campos: ok && c.valor ? [[`Valores ${VALOR[c.valor]}`, reais(c.valorCentavos)]] : undefined, total: inteira ? c.quantidade : undefined, registros: ok && lista ? lista.itens.map(i => registroDoItem(c.id, i, inteira)) : undefined,
  };
};
const CONTA: Record<keyof Indicadores, string> = {
  previstas: 'Promessas em aberto com prazo ainda por vir.', paraHoje: 'Promessas em aberto com prazo para hoje.', aConferir: 'Promessas em aberto com prazo já passado.', cumpridas: 'Promessas que a equipe confirmou como cumpridas.', naoCumpridas: 'Promessas que a equipe marcou como não cumpridas.', prometido: 'Todas as promessas do mês: em aberto, cumpridas e não cumpridas.',
};

/** Uma consulta cancelável: trocar o filtro ou sair descarta a resposta anterior. Filtros vão no corpo, nunca no endereço. */
function useConsulta<T>(caminho: string | null, corpo: string) {
  const rota = caminho && `${caminho} ${corpo}`;
  const [e, setE] = useState<{ dados: T | null; erro: string | null; carregando: boolean; rota: string | null }>({ dados: null, erro: null, carregando: !!rota, rota: null });
  const [vez, setVez] = useState(0);
  useEffect(() => {
    if (!rota) return;
    const c = new AbortController();
    setE(x => ({ ...x, carregando: true }));
    api.post<T>(caminho!, JSON.parse(corpo), { signal: c.signal, timeout: 20000 }).then(({ data, error }) => { if (!c.signal.aborted) setE(x => ({ dados: data ?? (x.rota === rota ? x.dados : null), erro: data ? null : lerErro(error).mensagem, carregando: false, rota })); });
    return () => c.abort();
  }, [rota, vez]);
  return { ...e, dados: rota && e.rota === rota ? e.dados : rota ? null : e.dados, recarregar: useCallback(() => setVez(v => v + 1), []) };
}

export function CentralDoDia({ onVoltar }: { onVoltar: () => void }) {
  const caps = useCapacidades(), navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [hoje, setHoje] = useState(() => hojeSP());
  const [busca, setBusca] = useState(memoriaCentral.busca); // pode ter nome de cliente: fica na memória da sessão, nunca no endereço
  const [q, setQ] = useState(memoriaCentral.busca);
  const [equipe, setEquipe] = useState<{ id: string; nome: string }[]>([]);
  const [janela, setJanela] = useState<{ clienteId: string; j: JanelaPromessa } | null>(null);
  const [atendimento, setAtendimento] = useState<{ clienteId: string | null; j: JanelaAtendimento } | null>(null);
  const [maisFiltros, setMaisFiltros] = useState(false); // no celular, busca e listas ficam recolhidas
  const lista = useRef<HTMLElement>(null), topo = useRef<HTMLDivElement>(null);
  const p = (k: string) => params.get(k) || '';
  const escolhida = /^\d{4}-\d{2}-\d{2}$/.test(p('data')) ? p('data') : '', data = escolhida || hoje, fila = p('fila'), minha = p('escopo') === 'minha';
  // Filtros no endereço: o botão voltar do navegador devolve data, fila e página. Sem nome, CPF ou valor.
  const muda = (m: Record<string, string>, empilha = false) => { const n = new URLSearchParams(params); for (const [k, v] of Object.entries(m)) { if (v) n.set(k, v); else n.delete(k); } setParams(n, { replace: !empilha }); };

  useEffect(() => { memoriaCentral.busca = busca; const t = setTimeout(() => setQ(busca.trim()), 300); return () => clearTimeout(t); }, [busca]);
  useEffect(() => { let vivo = true; lerEquipe().then(({ data: d }) => { if (vivo && d) setEquipe(d.itens); }); return () => { vivo = false; }; }, []);

  const filtros = { data, escopo: minha ? 'minha' : 'equipe', responsavel: minha ? '' : p('responsavel'), produto: p('produto'), q };
  const resumo = useConsulta<Resumo>('/operacao/central', JSON.stringify(filtros));
  const itens = useConsulta<Lista>(fila ? `/operacao/central/${encodeURIComponent(fila)}` : null, JSON.stringify({ ...filtros, situacao: p('situacao'), pagina: Number(p('pagina')) || 1 }));
  const mes = { de: `${data.slice(0, 7)}-01`, ate: fimDoMes(data) };
  const ind = useConsulta<Indicadores>(caps.promessas ? '/operacao/promessas/indicadores' : null, JSON.stringify({ ...mes, escopo: filtros.escopo, responsavel: filtros.responsavel }));
  const atualizar = useCallback(() => { resumo.recarregar(); itens.recarregar(); ind.recarregar(); }, [resumo.recarregar, itens.recarregar, ind.recarregar]);

  // Renova a cada minuto só com a aba visível; vira o dia quando a data não foi escolhida à mão.
  useEffect(() => {
    const olhar = () => { if (document.visibilityState !== 'visible') return; const h = hojeSP(); if (h !== hoje) setHoje(h); atualizar(); };
    const t = setInterval(olhar, 60000);
    const viraDia = setTimeout(olhar, Math.max(1000, Date.parse(`${somarDias(hoje, 1)}T03:00:01Z`) - Date.now()));
    document.addEventListener('visibilitychange', olhar);
    return () => { clearInterval(t); clearTimeout(viraDia); document.removeEventListener('visibilitychange', olhar); };
  }, [hoje, atualizar]);
  useEffect(() => aoMudarPromessa(atualizar), [atualizar]);
  useEffect(() => aoMudarAtendimento(atualizar), [atualizar]);

  // Volta à mesma altura depois de abrir uma conversa ou ficha.
  const restaurar = useRef(memoriaCentral.rolagem);
  useEffect(() => { const m = topo.current?.closest('main'); if (!resumo.dados || (fila && !itens.dados) || !restaurar.current || !m) return; m.scrollTop = restaurar.current; restaurar.current = 0; }, [resumo.dados, itens.dados, fila]);
  const sair = (rota: string) => { memoriaCentral.rolagem = topo.current?.closest('main')?.scrollTop || 0; navigate(rota); };
  useEffect(() => { memoriaCentral.rolagem = 0; }, []);

  const abrirFila = (id: string) => { muda({ fila: id === fila ? '' : id, pagina: '', situacao: '' }); if (id !== fila) requestAnimationFrame(() => lista.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })); };
  const abrir = (i: Item) => {
    if (i.destino.tipo === 'conversa') sair(`/admin/ai-hub?tab=conversations&conversa=${i.destino.id}`);
    else if (i.destino.tipo === 'ficha' && i.destino.id) sair(`/admin/customers?open=${i.destino.id}`);
    else if (i.destino.tipo === 'promessa' && i.promessa) setJanela({ clienteId: i.promessa.clienteId, j: { ver: i.promessa } });
    else if (i.destino.tipo === 'protocolo') setAtendimento({ clienteId: i.clienteId, j: { protocolo: i.destino.id } });
    else if (i.destino.tipo === 'retorno' && i.retorno) setAtendimento({ clienteId: i.clienteId, j: { retorno: i.retorno } });
    else if (MODULO[i.destino.id]) sair(MODULO[i.destino.id]);
  };
  const r = resumo.dados, cartao = (id: string) => r?.cartoes.find(c => c.id === id), l = itens.dados, atual = cartao(fila);
  const filtrosAtivos = [q, !minha && p('responsavel'), p('produto')].filter(Boolean).length;
  const aba = (on: boolean) => `min-h-[44px] rounded-lg px-2.5 text-sm sm:px-3 font-semibold ${on ? 'bg-acento text-base-sobre-destaque' : 'text-z-tinta-300 hover:bg-z-apoio'}`;

  return (
    <div ref={topo} data-tb-ctx="admin.painel.central" className="min-h-screen bg-base-fundo p-4 text-tinta md:p-8">
      <header className="mb-4 flex items-center gap-3 md:mb-5">
        <button type="button" onClick={onVoltar} aria-label="Voltar ao painel" className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-z-cartao px-3 text-sm font-semibold text-z-tinta-200 hover:bg-z-apoio"><ArrowLeft size={16} aria-hidden="true" /> <span className="hidden sm:inline">Voltar ao painel</span></button>
        <div className="mr-auto min-w-0"><h1 className="text-2xl font-bold leading-tight text-acento-ouro md:text-3xl">Central do dia</h1>
          <p className="text-xs text-z-secundario" role="status">{r ? `Atualizado às ${momento(r.geradaEm).slice(-5)}` : resumo.carregando ? 'Carregando…' : ''}</p></div>
        <button type="button" onClick={atualizar} aria-label="Atualizar a Central" className="flex h-11 w-11 items-center justify-center rounded-lg bg-z-cartao text-z-tinta-300 hover:bg-z-apoio"><RefreshCw size={16} className={resumo.carregando ? 'animate-spin motion-reduce:animate-none' : ''} /></button>
      </header>

      <div data-tb-tour="admin.central.filtros" className="mb-4 grid gap-3 rounded-2xl border border-z-divisoria bg-z-poco-suave p-3 lg:grid-cols-[auto_auto_1fr]">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Data">
          {([['Ontem', somarDias(hoje, -1)], ['Hoje', ''], ['Amanhã', somarDias(hoje, 1)]] as const).map(([n, d]) => <button key={n} type="button" aria-pressed={escolhida === d} onClick={() => muda({ data: d, pagina: '' })} className={aba(escolhida === d)}>{n}</button>)}
          <input type="date" aria-label="Escolher data" value={data} onChange={e => muda({ data: e.target.value, pagina: '' })} className="min-h-[44px] min-w-[8.5rem] flex-1 rounded-lg border border-z-campo-700 bg-base-campo px-2 text-base sm:flex-none" />
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="De quem">
          <button type="button" aria-pressed={minha} onClick={() => muda({ escopo: 'minha', responsavel: '', pagina: '' })} className={aba(minha)}>Minha fila</button>
          <button type="button" aria-pressed={!minha} onClick={() => muda({ escopo: '', pagina: '' })} className={aba(!minha)}>Equipe</button>
          <button type="button" aria-expanded={maisFiltros} onClick={() => setMaisFiltros(v => !v)} className="ml-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-z-tinta-300 hover:bg-z-apoio sm:hidden"><SlidersHorizontal size={15} aria-hidden="true" /> Filtros{filtrosAtivos ? ` (${filtrosAtivos})` : ''}</button>
        </div>
        <div className={`${maisFiltros ? 'grid' : 'hidden sm:grid'} gap-2 sm:grid-cols-2 xl:grid-cols-3`}>
          <label className="relative sm:col-span-2 xl:col-span-1"><Search size={16} aria-hidden="true" className="absolute left-3 top-3.5 text-z-apagado" /><input value={busca} onChange={e => { setBusca(e.target.value); if (p('pagina')) muda({ pagina: '' }); }} placeholder="Cliente ou contrato" aria-label="Buscar cliente ou contrato" className={`${campo} pl-9`} /></label>
          <select aria-label="Responsável" disabled={minha} value={p('responsavel')} onChange={e => muda({ responsavel: e.target.value, pagina: '' })} className={campo}><option value="">Todos os responsáveis</option>{equipe.map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}</select>
          <select aria-label="Produto" value={p('produto')} onChange={e => muda({ produto: e.target.value, pagina: '' })} className={campo}><option value="">Todos os produtos</option>{[...new Set([...(l?.produtos || []), 'Empréstimo CLT', 'Empréstimo com garantia', 'Garantia de veículo', 'Comércio e autônomo', 'Financiamento de moto', 'Limpa nome', 'Financiamento de celular', ...(p('produto') ? [p('produto')] : [])])].sort().map(x => <option key={x}>{x}</option>)}</select>
        </div>
      </div>
      {r && r.momento !== 'HOJE' && <p className="mb-4 text-sm text-z-tinta-300">{r.momento === 'PASSADO' ? `Consulta de ${diaBR(data)}. Filas marcadas “agora” mostram a posição atual, não a daquele dia.` : `Previsão para ${diaBR(data)}. Filas marcadas “agora” mostram a posição atual.`}</p>}
      {resumo.erro && <div className="mb-4"><Aviso tom="erro">Não foi possível carregar a Central. {resumo.erro} <button type="button" onClick={resumo.recarregar} className="min-h-[36px] font-semibold underline">Tentar de novo</button></Aviso></div>}

      <div data-tb-tour="admin.central.cartoes" className="space-y-5">
        {GRUPOS.map(([titulo, sub, ids]) => {
          const cs = r ? ids.map(cartao).filter(Boolean) as Cartao[] : null;
          if (cs && !cs.length) return null;
          return (
            <section key={titulo} aria-label={titulo}>
              <h2 className="text-sm font-bold text-tinta">{titulo} <span className="font-normal text-z-secundario">· {sub}</span></h2>
              <div className="mt-2 grid grid-cols-1 gap-2 min-[380px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {cs ? cs.map(c => (
                  <article key={c.id} className={`flex flex-col rounded-xl border bg-z-poco-suave ${fila === c.id ? 'border-acento-ouro' : 'border-z-divisoria'}`}>
                    <button type="button" disabled={c.estado !== 'OK'} aria-expanded={c.estado === 'OK' ? fila === c.id : undefined} onClick={() => abrirFila(c.id)} className="flex flex-1 flex-col items-start rounded-t-xl p-3 text-left enabled:hover:bg-z-cartao">
                      <span className="block text-sm font-semibold text-z-tinta-200">{c.titulo}</span>
                      {c.estado === 'OK' ? <>
                        <span className="mt-1 flex flex-wrap items-baseline gap-x-1.5"><span className={`text-2xl font-bold ${c.quantidade ? 'text-tinta' : 'text-z-apagado'}`}>{c.quantidade}{c.parcial ? '+' : ''}</span><span className="text-xs text-z-secundario">{unidade(c.quantidade, c.unidade)}</span></span>
                        {c.valor && <span className={`block text-sm font-semibold ${c.valor === 'prometido' ? 'text-z-tinta-300' : 'text-acento-ouro'}`}>{reais(c.valorCentavos)} <span className="font-normal text-z-secundario">{VALOR[c.valor]}</span></span>}
                      </> : <span className="mt-1 block text-sm text-sinal-amber-200">{c.estado === 'ERRO' ? 'Indisponível agora' : 'Sem fonte no servidor'}</span>}
                      <span className="mt-1 block text-[11px] text-z-apagado">{c.referencia === 'ATUAL' ? 'agora' : diaBR(r!.data)}{minha && !c.temResponsavel && c.estado === 'OK' ? ' · fila da equipe' : ''}</span>
                    </button>
                    {c.estado === 'ERRO' && <button type="button" onClick={resumo.recarregar} className="min-h-[40px] border-t border-z-divisoria px-3 text-left text-xs font-semibold text-z-tinta-200">Tentar de novo</button>}
                    <VerDetalhes chave="admin.central.fila" origem={() => origemFila(c, r!.data, fila === c.id ? l : null, !!p('situacao'), minha, filtrosAtivos > 0)} rotulo={c.titulo} className="self-start" />
                    <details className="border-t border-z-linha px-3 text-xs text-z-secundario"><summary className="flex min-h-[36px] cursor-pointer items-center">O que conta</summary><p className="pb-2">{c.motivo || c.criterio} <span className="block text-z-apagado">Origem: {c.origem}.</span></p></details>
                  </article>
                )) : ids.slice(0, 4).map(i => <div key={i} aria-hidden="true" className="h-28 animate-pulse rounded-xl bg-z-cartao motion-reduce:animate-none" />)}
              </div>
            </section>
          );
        })}
      </div>

      {caps.promessas && <section aria-label="Promessas do mês" className="mt-5 rounded-xl border border-z-divisoria bg-z-poco-suave p-3">
        <h2 className="text-sm font-bold">Promessas do mês <span className="font-normal text-z-secundario">· de {diaBR(mes.de)} a {diaBR(mes.ate)}, pela data prometida</span></h2>
        {ind.dados ? <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 xl:grid-cols-6">{INDICADOR.map(([k, n]) => { const x = ind.dados![k], o = (): Origem => ({ titulo: `Promessas do mês: ${n.toLowerCase()}`, valor: `${x.quantidade} ${unidade(x.quantidade, 'promessas')}`, definicao: CONTA[k], fonte: 'Acompanhamento de promessas (POST /operacao/promessas/indicadores)', periodo: `De ${diaBR(mes.de)} a ${diaBR(mes.ate)}, pela data prometida`, exclui: ['Promessas canceladas.', 'Data antiga de promessa reagendada: conta só a nova.'], aviso: 'É combinado, não recebimento. O servidor devolve só a quantidade e o valor: para ver cada promessa, use as filas de promessas acima.', campos: [['Valor combinado', reais(x.valorCentavos)], ['De quem', minha ? 'Minha fila' : filtros.responsavel ? 'Responsável escolhido no filtro' : 'Equipe']] }); return <div key={k} {...corpo('admin.central.promessas_mes', o)}><dt className="text-xs text-z-secundario">{n}</dt><dd><strong>{x.quantidade}</strong> <span className="text-z-secundario">· {reais(x.valorCentavos)}</span><br /><VerDetalhes chave="admin.central.promessas_mes" origem={o} rotulo={`promessas do mês, ${n.toLowerCase()}`} className="-ml-2" /></dd></div>; })}</dl>
          : <p className="mt-2 text-sm text-z-secundario">{ind.erro ? <>Indisponível agora. <button type="button" onClick={ind.recarregar} className="min-h-[36px] font-semibold underline">Tentar de novo</button></> : 'Carregando…'}</p>}
        <p className="mt-2 text-xs text-z-apagado">Combinados com clientes, não recebimentos. Cada reagendamento conta uma vez, na data nova. Canceladas não entram.</p>
      </section>}

      {fila && <section ref={lista} data-tb-tour="admin.central.lista" aria-label={l?.fila.titulo || atual?.titulo || 'Lista'} className="mt-6 scroll-mt-20 rounded-2xl border border-z-divisoria bg-z-poco-suave">
        <div className="flex flex-wrap items-center gap-3 border-b border-z-divisoria p-3">
          <h2 className="mr-auto font-bold">{l?.fila.titulo || atual?.titulo || 'Carregando…'} {l && <span className="font-normal text-z-secundario">· {l.total}{l.parcial ? '+' : ''} {unidade(l.total, l.fila.unidade)}</span>}</h2>
          {l && (l.situacoes.length > 1 || p('situacao')) && <select aria-label="Situação" value={p('situacao')} onChange={e => muda({ situacao: e.target.value, pagina: '' })} className="min-h-[44px] rounded-lg border border-z-campo-700 bg-base-campo px-2 text-sm"><option value="">Todas as situações</option>{l.situacoes.map(s => <option key={s}>{s}</option>)}</select>}
          <button type="button" onClick={() => muda({ fila: '', pagina: '', situacao: '' })} className="min-h-[44px] rounded-lg px-3 text-sm text-z-tinta-300 hover:bg-z-apoio">Fechar lista</button>
        </div>
        {itens.erro && !l ? <div className="p-3"><Aviso tom="erro">{itens.erro} <button type="button" onClick={itens.recarregar} className="min-h-[36px] font-semibold underline">Tentar de novo</button></Aviso></div>
          : !l ? <p role="status" className="p-6 text-center text-sm text-z-secundario">Carregando a lista…</p>
          : !l.itens.length ? <p className="p-6 text-center text-sm text-z-secundario">Nada nesta fila com os filtros atuais.</p>
          : <ul className="divide-y divide-z-linha">{l.itens.map(i => (
            <li key={i.id} {...corpo('admin.central.item', () => origemItem(l.fila.id, i))} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
              <div className="min-w-0 flex-1 text-sm">
                <p className="break-words font-semibold">{i.cliente}{i.contratoRef && <span className="font-normal text-z-apagado"> {i.contratoRef}</span>}</p>
                <p className="text-z-secundario">{[i.produto, i.obrigacao, i.data && `${diaBR(i.data)}${i.hora ? ` ${i.hora}` : ''}`].filter(Boolean).join(' · ')}</p>
                <p className="text-xs text-z-apagado">{i.situacao} · {i.responsavel ? `com ${i.responsavel.nome || 'responsável não encontrado'}` : 'sem responsável'} · {i.origem}</p>
              </div>
              {i.valorCentavos !== null && <p className="shrink-0 font-bold text-acento-ouro">{reais(i.valorCentavos)}</p>}
              <div className="flex shrink-0 flex-wrap gap-2">
                {caps.promessas && i.clienteId && (fila === 'vencendo' || fila === 'atrasos') && <Botao onClick={() => setJanela({ clienteId: i.clienteId!, j: { nova: { sugestao: fila === 'vencendo' ? { parcelaId: i.id } : { contratoId: i.id } } } })}>Registrar promessa</Botao>}
                <Botao onClick={() => abrir(i)} disabled={i.destino.tipo === 'ficha' && !i.destino.id}>{i.proximaAcao} <ArrowRight size={14} aria-hidden="true" /></Botao>
                <VerDetalhes chave="admin.central.item" origem={() => origemItem(l.fila.id, i)} rotulo={i.cliente} />
              </div>
            </li>))}</ul>}
        {l && l.paginas > 1 && <nav aria-label="Páginas" className="flex items-center justify-center gap-3 border-t border-z-divisoria p-3 text-sm"><Botao disabled={l.pagina <= 1} onClick={() => muda({ pagina: String(l.pagina - 1) })}>Anterior</Botao><span>{l.pagina} de {l.paginas}</span><Botao disabled={l.pagina >= l.paginas} onClick={() => muda({ pagina: String(l.pagina + 1) })}>Próxima</Botao></nav>}
      </section>}

      {atendimento && <JanelasAtendimento clienteId={atendimento.clienteId} janela={atendimento.j} setJanela={j => setAtendimento(j && { clienteId: atendimento.clienteId, j })} />}
      {janela?.j && <JanelasPromessa key={janela.clienteId} alvo={{ clienteId: janela.clienteId }} janela={janela.j} setJanela={j => setJanela(j && { clienteId: janela.clienteId, j })} origem="CENTRAL"
        atalhos={x => <div className="flex flex-wrap gap-2">{x.conversaId && <Botao onClick={() => sair(`/admin/ai-hub?tab=conversations&conversa=${x.conversaId}`)}>Abrir conversa</Botao>}{caps.cliente && <Botao onClick={() => sair(`/admin/customers?open=${x.clienteId}`)}>Abrir ficha completa</Botao>}</div>} />}
    </div>
  );
}
