import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ChevronRight, Info, RefreshCw, Search, X } from 'lucide-react';
import { api } from '../../../services/apiClient';
import { apiService } from '../../../services/apiService';
import { abrirDe, dataHora, dia, hora, investigacao, legivel, mostrar, reais, useInvestigacao, type Alvo, type DaTela, type DoServidor, type Familia, type Origem, type Registro } from './loja';
import { consulta, type Indicador, type Quadro } from './useIndicadores';

/** Janela única de investigação do painel. Um diálogo só, com trilha interna: indicador, registro, cliente, contrato, parcela. */

const AREA = 'px-4 sm:px-6', LEVE = 'text-z-secundario';
const botao = 'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50';
const TOM = (s?: string | null) => (/^(PAID|APPROVED|ACTIVE|COMPLETED|Vínculo comprovado)$/.test(s || '') ? 'text-sinal-green-400' : /^(REJECTED|LATE|FAILED|CANCELLED|EXPIRED|DEFAULTED)$/.test(s || '') ? 'text-sinal-red-400' : /^(PENDING|OPEN|WAITING_DOCS|PENDING_ACCEPTANCE|AWAITING_CONFIRMATION|NEEDS_REVIEW|CONFIRMING|PAYMENT_LINK_CREATED|Vínculo não comprovado)$/.test(s || '') ? 'text-sinal-yellow-400' : LEVE);
const FICHA: Partial<Record<Familia, (id: string) => { rotulo: string; para: string }>> = {
  clientes: id => ({ rotulo: 'Abrir ficha do cliente', para: `/admin/customers?open=${id}` }), contratos: id => ({ rotulo: 'Abrir contrato', para: `/admin/contracts?loan=${id}` }),
  comprovantes: () => ({ rotulo: 'Abrir comprovantes', para: '/admin/finance-hub?tab=receipts' }), cobrancas: () => ({ rotulo: 'Abrir conciliação', para: '/admin/finance-hub?tab=reconciliation' }), pedidos: () => ({ rotulo: 'Abrir solicitações', para: '/admin/requests' }),
};
const NOME: Record<Familia, string> = { movimentos: 'Movimento de caixa', parcelas: 'Parcela', contratos: 'Contrato', pedidos: 'Solicitação', clientes: 'Cliente', comprovantes: 'Comprovante', cobrancas: 'Cobrança online' };

export function VerDetalhes({ chave, origem, rotulo, className = '' }: { chave: string; origem: Origem | (() => Origem); /** De quem é o detalhe, para o leitor de tela. */ rotulo?: string; className?: string }) {
  return <button type="button" data-ver-detalhes={chave} aria-haspopup="dialog" aria-label={rotulo ? `Ver detalhes: ${rotulo}` : undefined} onClick={abrirDe(chave, origem)} className={`inline-flex min-h-[44px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-acento-ouro hover:underline ${className}`}><Info size={14} aria-hidden="true" /> Ver detalhes</button>;
}

const Nota = ({ tom = 'aviso', children }: { tom?: 'aviso' | 'erro'; children: React.ReactNode }) => (
  <p role={tom === 'erro' ? 'alert' : 'status'} className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${tom === 'erro' ? 'border-sinal-red-700/50 bg-sinal-red-950/50 text-sinal-red-200' : 'border-sinal-amber-700/50 bg-sinal-amber-950/40 text-sinal-amber-200'}`}><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="min-w-0">{children}</span></p>
);
const Espera = () => <div role="status" className="space-y-3 py-2"><span className="sr-only">Carregando</span>{[0, 1, 2, 3].map(i => <div key={i} aria-hidden="true" className="h-14 animate-pulse rounded-lg bg-z-apoio motion-reduce:animate-none" />)}</div>;

/** Cada passo da trilha fica montado: ao voltar, busca, página carregada e rolagem estão como estavam. */
function Passo({ visivel, children }: { visivel: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), pos = useRef(0);
  useLayoutEffect(() => { if (visivel && ref.current) ref.current.scrollTop = pos.current; }, [visivel]);
  return <div ref={ref} hidden={!visivel} data-passo={visivel ? 'atual' : 'anterior'} onScroll={e => { if (visivel) pos.current = e.currentTarget.scrollTop; }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))' }}>{children}</div>;
}

function Abas({ atual, itens, onMudar }: { atual: string; itens: [string, string][]; onMudar: (a: string) => void }) {
  return <div role="tablist" aria-label="Partes do detalhe" className={`sticky top-0 z-10 flex gap-1 overflow-x-auto border-b border-z-divisoria bg-z-poco-suave ${AREA}`} onKeyDown={e => { const k = itens.findIndex(i => i[0] === atual), d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); const p = itens[(k + d + itens.length) % itens.length][0]; onMudar(p); (e.currentTarget.children[(k + d + itens.length) % itens.length] as HTMLElement).focus(); } }}>
    {itens.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={atual === k} tabIndex={atual === k ? 0 : -1} onClick={() => onMudar(k)} className={`min-h-[44px] shrink-0 border-b-2 px-3 text-sm font-semibold ${atual === k ? 'border-acento text-tinta' : `border-transparent ${LEVE} hover:text-tinta`}`}>{t}</button>)}
  </div>;
}
const Lista = ({ titulo, itens }: { titulo: string; itens?: string[] }) => (itens?.length ? <section><h3 className="mb-1 font-semibold">{titulo}</h3><ul className={`list-disc space-y-1 pl-5 text-sm ${LEVE}`}>{itens.map(i => <li key={i}>{i}</li>)}</ul></section> : null);
const Campos = ({ itens }: { itens: [string, React.ReactNode][] }) => <dl className="divide-y divide-z-linha">{itens.map(([k, v], i) => <div key={i} className="flex items-baseline justify-between gap-4 py-2 text-sm"><dt className={`max-w-[60%] shrink-0 break-words ${LEVE}`}>{k}</dt><dd className="min-w-0 break-words text-right font-medium">{v}</dd></div>)}</dl>;

function Linha({ titulo, detalhe, quando, situacao, valor, sinal, onAbrir }: { titulo: string; detalhe?: string; quando?: string; situacao?: string; valor?: string; sinal?: number | null; onAbrir?: () => void }) {
  const dentro = <>
    <span className="min-w-0 flex-1"><span className="block break-words font-semibold text-tinta">{titulo}</span>{detalhe && <span className={`block break-words text-xs ${LEVE}`}>{detalhe}</span>}<span className="mt-0.5 flex flex-wrap gap-x-3 text-xs">{quando && <span className={LEVE}>{quando}</span>}{situacao && <span className={TOM(situacao)}>{legivel(situacao)}</span>}</span></span>
    {valor && <span className={`shrink-0 text-right font-bold tabular-nums ${sinal != null && sinal < 0 ? 'text-sinal-red-400' : 'text-tinta'}`}>{valor}</span>}
    {onAbrir && <ChevronRight size={18} className={`shrink-0 ${LEVE}`} aria-hidden="true" />}
  </>;
  const cls = 'flex min-h-[56px] w-full items-center gap-3 px-1 py-2 text-left text-sm';
  return onAbrir ? <button type="button" onClick={onAbrir} className={`${cls} rounded-lg hover:bg-z-apoio/50`}>{dentro}</button> : <div className={cls}>{dentro}</div>;
}

// ───────── Indicador do servidor ─────────
interface Item { id: string; familia: Familia; quando: string | null; valor: number | null; parcela: number | null; origem: string; situacao: string; clienteId: string | null; cliente: string | null; cpf: string | null; contratoId: string | null; modalidade: string | null; texto: string | null; extra: any }
interface Grupo { nome: string; quantidade: number; valor: number }
interface Detalhe extends Indicador { mudou: boolean; corte: string; familia?: Familia; temporal: boolean; periodo: Quadro['periodo']; criterios: { inclui: string[]; exclui: string[]; data: string }; itens: Item[]; proximo: string | null; filtrado: { valor: number; quantidade: number } | null; filtros: { origens: Grupo[]; situacoes: Grupo[]; modalidades: Grupo[] } | null; composicao: Grupo[]; conferencia: null | { pontos: { texto: string; abrir?: string }[]; fontes: { nome: string; quantidade: number; valor: number; abrir?: string; nota?: string }[]; externa: string | null } }
const PERIODOS: [string, string][] = [['hoje', 'Hoje'], ['ontem', 'Ontem'], ['mes', 'Este mês'], ['mes_passado', 'Mês passado'], ['ano', 'Este ano'], ['tudo', 'Todo o histórico']];

function DoCalculo({ origem, idTitulo }: { origem: DoServidor; idTitulo: string }) {
  const [filtro, setFiltro] = useState(origem.filtro || {}), [aba, setAba] = useState('registros'), [busca, setBusca] = useState(''), [buscando, setBuscando] = useState('');
  const [sel, setSel] = useState<{ origem?: string; situacao?: string; modalidade?: string; ordem?: string }>(origem.selecao || {}), [d, setD] = useState<Detalhe | null>(null), [itens, setItens] = useState<Item[]>([]), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(true), [novo, setNovo] = useState(false);
  const vez = useRef(0), base = `/indicadores/${origem.indicador}`;
  useEffect(() => { const t = setTimeout(() => setBuscando(busca.trim()), 300); return () => clearTimeout(t); }, [busca]);
  const carregar = useCallback(async (mais?: Detalhe) => {
    const minha = ++vez.current; setOcupado(true);
    const { data, error } = await api.get<Detalhe>(`${base}?${consulta({ ...filtro, ...sel, busca: buscando, ...(mais && { cursor: mais.proximo, corte: mais.corte, versao: mais.versao }) })}`);
    if (minha !== vez.current) return;
    setOcupado(false);
    if (error || !data) { setErro(typeof error?.error === 'string' ? error.error : 'Não foi possível carregar.'); return; }
    setErro('');
    // Mudou no meio da leitura: não mistura páginas de retratos diferentes. A pessoa atualiza tudo junto.
    if (mais && data.mudou) { setNovo(true); return; }
    setNovo(false); setD(data); setItens(a => (mais ? [...a, ...data.itens] : data.itens));
  }, [base, filtro, sel, buscando]);
  useEffect(() => { void carregar(); return () => { vez.current++; }; }, [carregar]);
  useEffect(() => {
    if (!d) return;
    const t = setInterval(async () => { if (document.visibilityState !== 'visible') return; const { data } = await api.get<Quadro>(`/indicadores?${consulta({ ids: origem.indicador, ...filtro })}`); if (data && data.indicadores[origem.indicador].versao !== d.versao) setNovo(true); }, 30000);
    return () => clearInterval(t);
  }, [d, filtro, origem.indicador]);

  // O título de espera sai quando o número chega: devolve o foco ao título definitivo, se a pessoa não foi a outro lugar.
  const pronto = !!d;
  useLayoutEffect(() => { if (pronto && (!document.activeElement || document.activeElement === document.body)) document.getElementById(idTitulo)?.focus({ preventScroll: true }); }, [pronto, idTitulo]);

  if (!d) return <div className={`${AREA} py-5`}><h2 id={idTitulo} tabIndex={-1} className="text-xl font-bold outline-none">Detalhe do indicador</h2>{erro ? <div className="mt-4 space-y-3"><Nota tom="erro">{erro}</Nota><button type="button" onClick={() => carregar()} className={`${botao} bg-acento text-base-sobre-destaque`}>Tentar de novo</button></div> : <Espera />}</div>;
  const v = (n: number | null | undefined) => mostrar(n, d.unidade), razao = !!d.partes, dinheiro = d.unidade === 'dinheiro', filtrando = !!(buscando || sel.origem || sel.situacao || sel.modalidade), carregado = itens.reduce((s, i) => s + (dinheiro ? i.parcela || 0 : 1), 0);
  const escolher = (rotulo: string, k: 'origem' | 'situacao' | 'modalidade', g?: Grupo[]) => (g && g.length > 1 ? <label className="min-w-0 flex-1 text-xs"><span className={LEVE}>{rotulo}</span><select value={sel[k] || ''} onChange={e => setSel({ ...sel, [k]: e.target.value || undefined })} className="mt-1 min-h-[44px] w-full rounded-lg border border-z-campo-700 bg-base-campo px-2 text-base sm:text-sm"><option value="">Todas</option>{g.map(x => <option key={x.nome} value={x.nome}>{legivel(x.nome)} ({x.quantidade})</option>)}</select></label> : null);
  const antes = origem.visto && origem.visto.valor !== d.valor && JSON.stringify(filtro) === JSON.stringify(origem.filtro || {});
  return <>
    <header className={`${AREA} pb-4 pt-5`}>
      <h2 id={idTitulo} tabIndex={-1} className="text-xl font-bold outline-none">{d.titulo}</h2>
      <p data-valor-do-indicador="" className={`mt-1 break-words text-3xl font-bold tabular-nums ${d.valor != null && d.valor < 0 ? 'text-sinal-red-400' : 'text-tinta'}`}>{v(d.valor)}</p>
      <p className={`mt-2 text-sm ${LEVE}`}>{d.definicao}</p>
      <p className={`mt-2 text-xs ${LEVE}`}>{d.temporal ? d.periodo.rotulo : 'Posição de agora'}. {razao ? '' : `${d.quantidade.toLocaleString('pt-BR')} registro(s). `}Calculado em {dataHora(d.corte)}, horário de Brasília.</p>
      {d.temporal && <label className="mt-3 block max-w-xs text-xs"><span className={LEVE}>Período</span><select value={filtro.de ? 'intervalo' : filtro.periodo || 'tudo'} onChange={e => setFiltro({ periodo: e.target.value })} className="mt-1 min-h-[44px] w-full rounded-lg border border-z-campo-700 bg-base-campo px-2 text-base sm:text-sm">{filtro.de && <option value="intervalo">{d.periodo.rotulo}</option>}{PERIODOS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>}
      <div className="mt-3 space-y-2">
        {antes && <Nota>O card mostrava {v(origem.visto!.valor)} às {hora(origem.visto!.corte)}. O número mudou desde então.</Nota>}
        {d.aviso && <Nota>{d.disponibilidade === 'parcial' ? 'Cobertura parcial. ' : ''}{d.aviso}{origem.indicador === 'resultado' && <button type="button" onClick={() => investigacao.entrar({ indicador: 'sem_composicao', filtro })} className="ml-1 font-semibold underline">Ver quais</button>}</Nota>}
        {novo && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-acento-ouro/50 px-3 py-1 text-sm"><span>Há dados novos. O total e a lista atualizam juntos.</span><button type="button" onClick={() => carregar()} className={`${botao} text-acento-ouro`}><RefreshCw size={16} aria-hidden="true" /> Atualizar</button></div>}
        {erro && <Nota tom="erro">{erro} O que está na tela é de {hora(d.corte)}.</Nota>}
      </div>
    </header>
    {razao ? <div className={`${AREA} space-y-5`}>
      <div><h3 className="font-semibold">As duas partes da conta</h3>{(['numerador', 'denominador'] as const).map((k, i) => { const p = d.partes![k]; return <Linha key={k} titulo={p.titulo} detalhe={i ? 'Dividido por' : 'Quantidade de cima'} valor={mostrar(p.valor, p.unidade)} onAbrir={() => investigacao.entrar({ indicador: p.id, filtro })} />; })}</div>
      <Lista titulo="Entra na conta" itens={d.criterios.inclui} /><Lista titulo="Fica de fora" itens={d.criterios.exclui} /><p className={`text-sm ${LEVE}`}>Data considerada: {d.criterios.data}.</p>
    </div> : <>
      <Abas atual={aba} onMudar={setAba} itens={[['registros', d.familia === 'movimentos' ? 'Movimentos' : 'Registros'], ['criterios', 'Como calculamos'], ...(d.conferencia ? [['conferencia', 'Conferência']] as [string, string][] : [])]} />
      {aba === 'registros' && <div role="tabpanel" className={`${AREA} pt-4`}>
        <div className="grid grid-cols-2 items-end gap-2 sm:flex sm:flex-wrap">
          <label className="relative col-span-2 min-w-[14rem] flex-[2] text-xs"><span className={LEVE}>Cliente, contrato ou referência</span><Search size={16} className={`absolute bottom-3.5 left-3 ${LEVE}`} aria-hidden="true" /><input type="search" value={busca} onChange={e => setBusca(e.target.value)} autoComplete="off" className="mt-1 min-h-[44px] w-full rounded-lg border border-z-campo-700 bg-base-campo pl-9 pr-3 text-base text-tinta outline-none focus:border-acento-foco sm:text-sm" /></label>
          {escolher('Origem', 'origem', d.filtros?.origens)}{escolher('Situação', 'situacao', d.filtros?.situacoes)}{escolher('Modalidade', 'modalidade', d.filtros?.modalidades)}
          <label className="min-w-0 flex-1 text-xs"><span className={LEVE}>Ordem</span><select value={sel.ordem || 'recentes'} onChange={e => setSel({ ...sel, ordem: e.target.value })} className="mt-1 min-h-[44px] w-full rounded-lg border border-z-campo-700 bg-base-campo px-2 text-base sm:text-sm"><option value="recentes">Mais recentes</option><option value="antigos">Mais antigos</option>{dinheiro && <><option value="maior">Maior valor</option><option value="menor">Menor valor</option></>}</select></label>
        </div>
        <p aria-live="polite" className="my-3 text-sm">{filtrando && d.filtrado ? <>Neste filtro: <b className="tabular-nums">{v(d.filtrado.valor)}</b> em {d.filtrado.quantidade} registro(s). Total do indicador: <b className="tabular-nums">{v(d.valor)}</b>.</> : <>Total: <b className="tabular-nums">{v(d.valor)}</b> em {d.quantidade} registro(s).</>}{d.proximo && dinheiro && <span className={LEVE}> À vista: {itens.length} registro(s), {v(carregado)}.</span>}</p>
        <ul aria-busy={ocupado} className={`divide-y divide-z-linha ${ocupado ? 'opacity-60' : ''}`}>{itens.map(i => <li key={i.id}><Linha titulo={i.cliente || i.texto?.split(' contrato:')[0] || `${NOME[i.familia]} final ${i.id.slice(-4)}`} detalhe={[i.origem, i.contratoId && `contrato final ${i.contratoId.slice(-4)}`, legivel(i.modalidade), i.familia === 'parcelas' && i.extra.dias > 0 && i.situacao !== 'PAID' && `${i.extra.dias} dia(s) de atraso`].filter(Boolean).join(', ')} quando={i.familia === 'parcelas' ? `Vence em ${dia(i.extra.vencimento)}` : dataHora(i.quando)} situacao={i.situacao} valor={i.parcela != null && dinheiro ? reais(i.parcela) : i.valor != null ? reais(i.valor) : i.familia === 'comprovantes' ? 'Sem valor' : undefined} sinal={dinheiro ? i.parcela : null} onAbrir={() => investigacao.entrar({ evento: { familia: i.familia, id: i.id } })} /></li>)}</ul>
        {!itens.length && !ocupado && <p className={`py-8 text-center text-sm ${LEVE}`}>{filtrando ? 'Nenhum registro com esse filtro.' : 'A consulta foi feita e não encontrou registro neste período.'}</p>}
        {d.proximo && <div className="py-4 text-center"><button type="button" disabled={ocupado} onClick={() => carregar(d)} className={`${botao} bg-z-apoio hover:bg-z-trilho`}>{ocupado ? 'Carregando' : 'Mostrar mais'}</button></div>}
      </div>}
      {aba === 'criterios' && <div role="tabpanel" className={`${AREA} space-y-5 pt-4`}>
        <Lista titulo="Entra na conta" itens={d.criterios.inclui} /><Lista titulo="Fica de fora" itens={d.criterios.exclui} />
        <Campos itens={[['Data considerada', d.criterios.data], ['Período', d.temporal ? d.periodo.rotulo : 'Posição de agora'], ['Fuso', 'Brasília'], ['Calculado em', dataHora(d.corte)]]} />
        {d.composicao.length > 1 && <section><h3 className="font-semibold">Do que é feito</h3><Campos itens={d.composicao.map(g => [`${g.nome} (${g.quantidade})`, dinheiro ? reais(g.valor) : g.quantidade.toLocaleString('pt-BR')])} /></section>}
      </div>}
      {aba === 'conferencia' && d.conferencia && <div role="tabpanel" className={`${AREA} space-y-6 pt-4`}>
        <section><h3 className="font-semibold">O que precisa de conferência</h3>{d.conferencia.pontos.length ? <ul className="divide-y divide-z-linha">{d.conferencia.pontos.map(p => <li key={p.texto} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><span className="min-w-0 flex-1 basis-64">{p.texto}</span>{p.abrir && <button type="button" onClick={() => investigacao.entrar({ indicador: p.abrir!, filtro })} className={`${botao} text-acento-ouro`}>Ver registros</button>}</li>)}</ul> : <p className={`text-sm ${LEVE}`}>Nada a apontar neste recorte.</p>}</section>
        {d.conferencia.fontes.length > 0 && <section><h3 className="font-semibold">O mesmo período em outras fontes</h3><p className={`mb-1 text-sm ${LEVE}`}>Servem para comparar. Não somam entre si: um pagamento pode aparecer em mais de uma.</p>{d.conferencia.fontes.map((f, i) => <Linha key={f.nome} titulo={f.nome} detalhe={[`${f.quantidade} registro(s)`, i > 0 && `Diferença de ${reais(f.valor - d.conferencia!.fontes[0].valor)}`, f.nota].filter(Boolean).join('. ')} valor={reais(f.valor)} onAbrir={f.abrir && f.abrir !== origem.indicador ? () => investigacao.entrar({ indicador: f.abrir!, filtro }) : undefined} />)}</section>}
        {d.conferencia.externa && <Nota>{d.conferencia.externa}</Nota>}
      </div>}
    </>}
  </>;
}

// ───────── Registro do servidor: vínculos e história ─────────
function DoRegistro({ alvo, idTitulo, onFicha }: { alvo: Alvo; idTitulo: string; onFicha: (para: string) => void }) {
  const [d, setD] = useState<any>(null), [erro, setErro] = useState(''), [k, setK] = useState(0);
  useEffect(() => { let vivo = true; setErro(''); api.get<any>(`/indicadores/evento/${alvo.familia}/${encodeURIComponent(alvo.id)}`).then(({ data, error }) => { if (!vivo) return; if (error || !data) setErro(typeof error?.error === 'string' ? error.error : 'Não foi possível carregar.'); else setD(data); }); return () => { vivo = false; }; }, [alvo.familia, alvo.id, k]);
  const nome = d ? (alvo.familia === 'clientes' ? d.cliente : `${NOME[alvo.familia]}${alvo.familia === 'movimentos' ? '' : ` final ${alvo.id.slice(-4)}`}`) : alvo.titulo || NOME[alvo.familia], ficha = FICHA[alvo.familia]?.(alvo.id);
  const grupos = useMemo(() => { const g = new Map<Familia, any[]>(); for (const v of d?.vinculos || []) g.set(v.familia, [...(g.get(v.familia) || []), v]); return [...g]; }, [d]);
  return <div className={`${AREA} py-5`}>
    <h2 id={idTitulo} tabIndex={-1} className="break-words text-xl font-bold outline-none">{nome}</h2>
    {erro ? <div className="mt-4 space-y-3"><Nota tom="erro">{erro}</Nota><button type="button" onClick={() => setK(k + 1)} className={`${botao} bg-acento text-base-sobre-destaque`}>Tentar de novo</button></div> : !d ? <Espera /> : <div className="space-y-5">
      <div>{d.valor != null && <p className="mt-1 text-2xl font-bold tabular-nums">{d.classe === 'DEVOLUCAO' || d.classe === 'DESPESA' ? reais(-d.valor) : reais(d.valor)}</p>}<p className={`mt-1 text-sm ${TOM(d.situacao)}`}>{legivel(d.situacao)}{d.cpf && alvo.familia === 'clientes' && <span className={LEVE}> · CPF {d.cpf}</span>}</p></div>
      {d.avisos.map((a: string) => <Nota key={a}>{a}</Nota>)}
      {d.campos.length > 0 && <Campos itens={d.campos.map((c: any) => [c.nome, c.tipo === 'dinheiro' ? reais(c.valor) : c.tipo === 'data' ? dataHora(c.valor) : c.tipo === 'dia' ? dia(c.valor) : legivel(String(c.valor))])} />}
      {ficha && <button type="button" onClick={() => onFicha(ficha.para)} className={`${botao} border border-acento-ouro/50 text-acento-ouro hover:bg-acento-ouro/10`}>{ficha.rotulo}</button>}
      {grupos.map(([f, vs]) => <section key={f}><h3 className="font-semibold">{({ movimentos: 'Movimentos de caixa', parcelas: 'Parcelas', contratos: 'Contratos', pedidos: 'Solicitações', clientes: 'Cliente', comprovantes: 'Comprovantes', cobrancas: 'Cobranças online' } as Record<Familia, string>)[f]}{vs.length > 1 && ` (${vs.length})`}</h3><div className="divide-y divide-z-linha">{vs.map(v => <Linha key={v.id} titulo={v.titulo} detalhe={v.detalhe?.split(', ').map(legivel).join(', ')} valor={v.valor != null ? reais(v.valor) : undefined} onAbrir={() => investigacao.entrar({ evento: { familia: v.familia, id: v.id, titulo: v.titulo } })} />)}</div></section>)}
      {d.indicios.length > 0 && <section><h3 className="font-semibold">Pode ser destes</h3><p className={`text-sm ${LEVE}`}>Mesmo valor no mesmo minuto. É indício para a sua conferência, não vínculo.</p><div className="divide-y divide-z-linha">{d.indicios.map((v: any) => <Linha key={v.id} titulo={v.titulo} valor={v.valor != null ? reais(v.valor) : undefined} onAbrir={() => investigacao.entrar({ evento: { familia: v.familia, id: v.id } })} />)}</div></section>}
      {d.historico.length > 0 && <section><h3 className="mb-1 font-semibold">Histórico</h3><ol className="space-y-2 text-sm">{d.historico.map((h: any, i: number) => <li key={i} className="flex flex-wrap gap-x-3"><time className={`tabular-nums ${LEVE}`}>{dataHora(h.quando)}</time><span className="min-w-0 break-words">{legivel(h.texto)}{h.quem && <span className={LEVE}>, por {h.quem}</span>}</span></li>)}</ol></section>}
      <p className={`text-xs ${LEVE}`}>Consultado em {dataHora(d.corte)}, horário de Brasília.</p>
    </div>}
  </div>;
}

// ───────── Número calculado pela tela ─────────
function DaPropriaTela({ o, idTitulo, onFicha }: { o: DaTela; idTitulo: string; onFicha: (para: string) => void }) {
  const [busca, setBusca] = useState(''), [ate, setAte] = useState(50), rs = o.registros;
  const achados = useMemo(() => { const b = busca.trim().toLocaleLowerCase('pt-BR'); return !rs ? [] : b ? rs.filter(r => [r.titulo, r.detalhe, r.situacao, legivel(r.situacao), ...(r.campos || []).map(c => c[1])].some(t => String(t ?? '').toLocaleLowerCase('pt-BR').includes(b))) : rs; }, [rs, busca]);
  const temSoma = !!rs?.some(r => r.soma != null), soma = (l: Registro[]) => Math.round(l.reduce((s, r) => s + (r.soma || 0), 0) * 100) / 100, f = o.formatar || ((x: number) => x.toLocaleString('pt-BR')), difere = temSoma && o.total != null && Math.abs(soma(rs!) - o.total) >= 0.005;
  return <div className={`${AREA} space-y-5 py-5`}>
    <div><h2 id={idTitulo} tabIndex={-1} className="break-words text-xl font-bold outline-none">{o.titulo}</h2><p data-valor-do-indicador="" className="mt-1 break-words text-3xl font-bold tabular-nums">{o.valor}</p><p className={`mt-2 text-sm ${LEVE}`}>{o.definicao}</p></div>
    {o.aviso && <Nota>{o.aviso}</Nota>}
    {difere && <Nota>Os registros somam {f(soma(rs!))} e o card mostra {f(o.total!)}. Diferença de {f(soma(rs!) - o.total!)}.</Nota>}
    {o.campos && <Campos itens={o.campos.filter(c => c[1] != null && c[1] !== '').map(([k, v]) => [k, legivel(String(v))])} />}
    {rs && <section><h3 className="font-semibold">Registros ({rs.length.toLocaleString('pt-BR')})</h3>
      {rs.length > 8 && <label className="relative mt-2 block max-w-md text-xs"><span className={LEVE}>Procurar nesta lista</span><Search size={16} className={`absolute bottom-3.5 left-3 ${LEVE}`} aria-hidden="true" /><input type="search" value={busca} onChange={e => { setBusca(e.target.value); setAte(50); }} className="mt-1 min-h-[44px] w-full rounded-lg border border-z-campo-700 bg-base-campo pl-9 pr-3 text-base text-tinta outline-none focus:border-acento-foco sm:text-sm" /></label>}
      {(temSoma || busca) && <p aria-live="polite" className="my-2 text-sm">{busca ? <>Neste filtro: {achados.length} registro(s){temSoma && <>, <b className="tabular-nums">{f(soma(achados))}</b></>}. </> : null}{temSoma && <>Total: <b className="tabular-nums">{f(soma(rs))}</b>.</>}</p>}
      <ul className="divide-y divide-z-linha">{achados.slice(0, ate).map(r => <li key={r.id}><Linha titulo={r.titulo} detalhe={r.detalhe} quando={r.quando ? dataHora(r.quando) : undefined} situacao={r.situacao} valor={r.valor} sinal={r.soma} onAbrir={r.evento ? () => investigacao.entrar({ evento: r.evento! }) : r.campos?.length ? () => investigacao.entrar({ titulo: r.titulo, valor: r.valor || legivel(r.situacao) || 'Registro', definicao: r.detalhe || 'Registro que compõe o número anterior.', fonte: o.fonte, campos: r.campos }) : undefined} /></li>)}</ul>
      {!rs.length && <p className={`py-6 text-center text-sm ${LEVE}`}>Nenhum registro nesta seleção.</p>}
      {achados.length > ate && <div className="py-4 text-center"><button type="button" onClick={() => setAte(ate + 50)} className={`${botao} bg-z-apoio hover:bg-z-trilho`}>Mostrar mais</button></div>}
    </section>}
    <Lista titulo="Entra na conta" itens={o.inclui} /><Lista titulo="Fica de fora" itens={o.exclui} />
    <Campos itens={[['Período', o.periodo || 'O que está carregado nesta tela'], ['Fonte', o.fonte]]} />
    {o.rota && <button type="button" onClick={() => onFicha(o.rota!.para)} className={`${botao} border border-acento-ouro/50 text-acento-ouro hover:bg-acento-ouro/10`}>{o.rota.rotulo}</button>}
  </div>;
}

let montados = 0, dono: string | null = null;
export function Investigacao() {
  const { pilha, foco, centro, guardada } = useInvestigacao(), navigate = useNavigate(), id = useId(), ref = useRef<HTMLDialogElement>(null), [saindo, setSaindo] = useState(false);
  const aberta = pilha.length > 0 && !guardada, topo = pilha[pilha.length - 1], marcou = useRef(false), depois = useRef<(() => void) | null>(null);
  // Trilha é da conta que abriu. Saiu do admin ou trocou de conta: some.
  useEffect(() => { const eu = apiService.auth.getUser()?.id || null; if (dono && dono !== eu) investigacao.fechar(); dono = eu; montados++; return () => { montados--; setTimeout(() => { if (!montados) { investigacao.fechar(); dono = null; } }, 1500); }; }, []);

  const terminar = useCallback((acao?: () => void) => {
    if (saindo) return;
    setSaindo(true);
    const volta = foco, lento = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => {
      setSaindo(false); ref.current?.close();
      if (acao) acao(); else { investigacao.fechar(); if (volta?.isConnected) volta.focus({ preventScroll: true }); }
    }, lento ? 140 : 0);
  }, [foco, saindo]);
  /** Sai pela marca do histórico, para o botão voltar do aparelho não sobrar com um passo vazio. */
  const sair = useCallback((acao?: () => void) => { if (marcou.current) { depois.current = () => terminar(acao); window.history.back(); } else terminar(acao); }, [terminar]);

  useLayoutEffect(() => {
    const d = ref.current; if (!aberta || !d) return;
    if (centro) { d.style.setProperty('--ox', `${centro.x}px`); d.style.setProperty('--oy', `${centro.y}px`); }
    if (!d.open) d.showModal();
    window.history.pushState(window.history.state, ''); marcou.current = true;
    return () => { if (d.open) d.close(); };
  }, [aberta]);
  useEffect(() => {
    if (!aberta) return;
    const f = (e: PopStateEvent) => {
      if (!marcou.current) return;
      e.stopImmediatePropagation(); marcou.current = false;
      const a = depois.current; depois.current = null;
      if (a) { a(); return; }
      if (pilha.length > 1) { investigacao.voltar(); window.history.pushState(window.history.state, ''); marcou.current = true; } else terminar();
    };
    window.addEventListener('popstate', f, true); return () => window.removeEventListener('popstate', f, true);
  }, [aberta, pilha.length, terminar]);
  useEffect(() => { if (aberta) document.getElementById(`${id}-${topo?.n}`)?.focus({ preventScroll: true }); }, [topo?.n, aberta]);

  if (guardada && pilha.length) return <div className="fixed bottom-4 left-1/2 z-[65] flex -translate-x-1/2 items-center rounded-xl border border-acento-ouro/60 bg-z-poco-suave shadow-lg" style={{ marginBottom: 'env(safe-area-inset-bottom)' }}><button type="button" onClick={() => investigacao.retomar()} className={`${botao} whitespace-nowrap text-acento-ouro`}><ArrowLeft size={16} aria-hidden="true" /> Voltar à investigação</button><button type="button" aria-label="Encerrar investigação" onClick={() => investigacao.fechar()} className="flex h-11 w-11 items-center justify-center text-z-secundario hover:text-tinta"><X size={18} /></button></div>;
  if (!aberta) return null;
  const ficha = (para: string) => sair(() => { investigacao.guardar(); navigate(para); });
  return (
    <dialog ref={ref} data-ui="investigacao" data-saindo={saindo || undefined} aria-labelledby={`${id}-${topo.n}`} onCancel={e => { e.preventDefault(); sair(); }} onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sair(); } }} onMouseDown={e => { if (e.target === e.currentTarget) sair(); }}>
      <div className="flex h-full max-h-[inherit] flex-col bg-z-poco-suave text-tinta">
        <div className="flex shrink-0 items-center gap-1 border-b border-z-divisoria px-2" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          {pilha.length > 1 ? <button type="button" onClick={() => investigacao.voltar()} className={`${botao} px-2`}><ArrowLeft size={18} aria-hidden="true" /> Voltar</button> : <span className={`px-2 text-sm ${LEVE}`}>Investigação</span>}
          <span className="flex-1" />
          <button type="button" onClick={() => sair()} aria-label="Fechar investigação" className="flex h-11 w-11 items-center justify-center rounded-lg text-z-secundario hover:bg-z-apoio hover:text-tinta"><X size={20} /></button>
        </div>
        {pilha.map(p => { const o = p.origem, t = `${id}-${p.n}`; return <Passo key={p.n} visivel={p === topo}>{'indicador' in o ? <DoCalculo origem={o} idTitulo={t} /> : 'evento' in o ? <DoRegistro alvo={o.evento} idTitulo={t} onFicha={ficha} /> : <DaPropriaTela o={o} idTitulo={t} onFicha={ficha} />}</Passo>; })}
      </div>
    </dialog>
  );
}
