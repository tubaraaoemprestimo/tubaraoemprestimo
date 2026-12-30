import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowDown, ArrowRightLeft, Bot, ChevronDown, ChevronLeft, FlaskConical, Info, Loader2, MoreVertical, MousePointerClick, PanelRight, RotateCcw, Tag, UploadCloud, UserCheck, Users, X } from 'lucide-react';
import { api } from '../../../services/apiClient';
import { useCapacidades } from '../../../services/operacao360';
import { EvolutionPilot } from '../EvolutionPilot';
import { investigacao } from '../investigacao/loja';
import { AcoesDaMensagem, Mensagem } from './Mensagem';
import { Compositor, MaoDoCompositor } from './Compositor';
import { Avatar, Botao, Conv, daConversa, diaDaMensagem, Etiqueta, fone, hora, Icone, lerErro, linhaDe, Menu, Msg, nomeDe, Opcao, Operador, situacaoDaConversa, SITUACAO_CONVERSA } from './comum';

/** `so`: age apenas se esta ainda for a conversa aberta. */
export type Agir = (caminho: string, corpo?: any, so?: string) => Promise<boolean>;
/** Marca discreta no histórico: quem assumiu, devolveu, transferiu ou finalizou. */
export type EventoDeAtendimento = { id: string; em: string; texto: string };
const SUGERIDAS = ['Novo cliente', 'Aguardando documentos', 'Negociação', 'Comprovante recebido', 'Aguardando retorno', 'Atendimento concluído'];

/** Quem atende agora e o próximo passo. Um botão principal; o resto fica no menu. Bot e IA continuam separados. */
function ControleDeAtendimento({ conv, meuId, operadores, onOperadores, agir }: { conv: Conv; meuId: string; operadores: Operador[]; onOperadores: () => void; agir: Agir }) {
  const [ocupado, setOcupado] = useState(false), [transferindo, setTransferindo] = useState(false);
  const s = situacaoDaConversa(conv), botoes = linhaDe(conv) === 'buttons', meu = s === 'humano' && conv.assignedTo === meuId;
  const fazer = async (caminho: string, corpo?: any) => { if (ocupado) return; setOcupado(true); await agir(caminho, corpo); setOcupado(false); };
  const { icone: I, nome, cor } = SITUACAO_CONVERSA[s], girando = <Loader2 size={16} className="animate-spin motion-reduce:animate-none" />;
  if (s === 'fim') return <div data-tb-tour="admin.conversas.modo" className="flex items-center gap-2"><span className="text-sm text-z-secundario">Finalizada</span><Botao tom="ouro" disabled={ocupado} onClick={() => fazer('reopen')}>{ocupado ? girando : <RotateCcw size={16} />} Reabrir</Botao></div>;
  const opcoes = (fechar: () => void) => {
    const op = (i: React.ReactNode, t: string, c: string, b?: any) => <Opcao icone={i} onClick={() => { fechar(); void fazer(c, b); }}>{t}</Opcao>;
    if (transferindo) { const l = operadores.filter(o => o.id !== conv.assignedTo); return <><p className="px-3 py-2 text-xs font-semibold text-z-secundario">Transferir para</p>{l.map(o => <Opcao key={o.id} icone={<Users size={16} />} onClick={() => { fechar(); setTransferindo(false); void fazer('transfer', { toUserId: o.id }); }}>{o.name}</Opcao>)}{!l.length && <p className="px-3 py-2 text-z-secundario">Não há outra pessoa na equipe.</p>}<Opcao icone={<ChevronLeft size={16} />} onClick={() => setTransferindo(false)}>Voltar</Opcao></>; }
    return <>
      {s === 'humano' && <Opcao icone={<ArrowRightLeft size={16} />} onClick={() => { setTransferindo(true); onOperadores(); }}>Transferir atendimento</Opcao>}
      {s === 'humano' && !botoes && op(<Bot size={16} />, 'Devolver para a IA', 'return-ai')}
      {botoes && s !== 'ia' && op(<Bot size={16} />, s === 'bot' ? 'Passar para a IA' : 'Devolver para a IA', 'bot-mode', { mode: 'ai' })}
      {botoes && s !== 'bot' && op(<MousePointerClick size={16} />, s === 'ia' ? 'Voltar para o bot de botões' : 'Devolver para o bot de botões', 'bot-mode', { mode: 'bot' })}
      {s === 'humano' && op(<Users size={16} />, 'Liberar para a fila', 'release')}
      <hr className="my-1 border-z-divisoria" />{op(<Archive size={16} />, 'Finalizar atendimento', 'close')}
    </>;
  };
  const menu = (gatilho: React.ComponentProps<typeof Menu>['gatilho']) => <Menu rotulo="Opções de atendimento" largura={250} opcoes={f => opcoes(f)} gatilho={p => gatilho({ ...p, onClick: () => { setTransferindo(false); p.onClick(); } })} />;
  return (
    <div data-tb-tour="admin.conversas.modo" className="flex min-w-0 items-center gap-1">
      {s === 'humano' ? menu(p => <button {...p} type="button" disabled={ocupado} className={`ct-alvo inline-flex min-w-0 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold hover:bg-z-apoio ${meu ? 'ct-atendendo' : 'text-sinal-amber-300'}`}>{ocupado ? girando : <UserCheck size={16} className="shrink-0" aria-hidden="true" />}<span className="truncate">{meu ? 'Você está atendendo' : `${conv.operatorName || 'Outra pessoa'} está atendendo`}</span><ChevronDown size={16} className="shrink-0" aria-hidden="true" /></button>)
        : <><span className={`hidden items-center gap-1.5 truncate px-1 text-sm xl:inline-flex ${cor}`}><I size={16} aria-hidden="true" /> {nome}</span><Botao tom="ouro" disabled={ocupado} onClick={() => fazer('assume')}>{ocupado ? girando : <UserCheck size={16} aria-hidden="true" />} Assumir atendimento</Botao>
          {menu(p => <Icone {...p} label="Mais opções de atendimento"><ChevronDown size={18} /></Icone>)}</>}
    </div>
  );
}

export function EditorDeEtiquetas({ conv, etiquetas, agir, onMudou, avisar }: { conv: Conv; etiquetas: Etiqueta[]; agir: Agir; onMudou: () => void; avisar: (t: string) => void }) {
  const [nova, setNova] = useState(''), [ocupada, setOcupada] = useState(false), faltam = SUGERIDAS.filter(s => !etiquetas.some(t => t.name.toLowerCase() === s.toLowerCase()));
  const criar = async (name: string) => { if (name.length < 2 || ocupada) return; setOcupada(true); const { data, error } = await api.post<any>('/inbox/tags', { name }); if (error) avisar(`⚠️ ${lerErro(error)}`); else { setNova(''); await agir('tags', { tagId: data.tag.id, on: true }, conv.id); } onMudou(); setOcupada(false); };
  return (
    <div className="space-y-2" role="group" aria-label="Etiquetas da conversa">
      <div className="flex flex-wrap gap-1.5">{etiquetas.map(t => { const on = (conv.tags || []).some(x => x.id === t.id); return <button key={t.id} type="button" aria-pressed={on} onClick={async () => { await agir('tags', { tagId: t.id, on: !on }); onMudou(); }} className={`ct-toque inline-flex items-center gap-1.5 rounded-full border px-3 text-[13px] ${on ? 'border-transparent bg-z-trilho font-semibold text-tinta' : 'border-z-divisoria text-z-secundario hover:text-tinta'}`}><span className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} aria-hidden="true" />{t.name}</button>; })}</div>
      <form onSubmit={e => { e.preventDefault(); void criar(nova.trim()); }} className="flex gap-1.5"><input value={nova} onChange={e => setNova(e.target.value)} list="ct-etiquetas" placeholder="Nova etiqueta" aria-label="Nova etiqueta" maxLength={40} className="ct-campo min-w-0 flex-1" /><datalist id="ct-etiquetas">{faltam.map(s => <option key={s} value={s} />)}</datalist><Botao type="submit" disabled={ocupada || nova.trim().length < 2}>Criar</Botao></form>
      {!!faltam.length && <p className="text-xs text-z-secundario">Sugestões: {faltam.map((s, i) => <React.Fragment key={s}>{i > 0 && ', '}<button type="button" onClick={() => setNova(s)} className="underline underline-offset-2">{s}</button></React.Fragment>)}.</p>}
    </div>
  );
}

type Item = { k: string } & ({ dia: string } | { evento: EventoDeAtendimento } | { naoLidas: number } | { m: Msg; primeira: boolean; citada?: Msg; igual?: Msg });

export function Conversa({ conv, etiquetas, operadores, onOperadores, onEtiquetas, msgs, carregando, erro, onRecarregar, temMais, onAntigas, eventos, primeiraNaoLida, naoLidas, meuId, agir, onVoltar, onDetalhes, detalhes, onEnviada, avisar, numero, onVerificar, faixa, onPrometer }: {
  conv: Conv; etiquetas: Etiqueta[]; operadores: Operador[]; onOperadores: () => void; onEtiquetas: () => void; msgs: Msg[]; carregando: boolean; erro: boolean; onRecarregar: () => void; temMais: boolean; onAntigas: () => Promise<void>; eventos: EventoDeAtendimento[]; primeiraNaoLida: string | null; naoLidas: number;
  meuId: string; agir: Agir; onVoltar: () => void; onDetalhes: () => void; detalhes: boolean; onEnviada: (m: Msg, troca?: string) => void; avisar: (t: string) => void; numero?: string; onVerificar: () => void; faixa?: React.ReactNode; onPrometer?: (m: Msg) => void;
}) {
  const { whatsapp } = useCapacidades(), [citada, setCitada] = useState<Msg | null>(null), [etiquetando, setEtiquetando] = useState(false), [tecnico, setTecnico] = useState(false), [antigas, setAntigas] = useState(false), [arrastando, setArrastando] = useState(false);
  const mao = useRef<MaoDoCompositor>(null), area = useRef<HTMLDivElement>(null), noFim = useRef(true), [longe, setLonge] = useState(false), [novas, setNovas] = useState(0), ancora = useRef<{ alto: number; topo: number; primeira: string } | null>(null), vistas = useRef<{ ultima?: string; n: number }>({ n: 0 }), abriu = useRef(false);
  const meu = conv.mode === 'HUMAN_ACTIVE' && conv.assignedTo === meuId, deOutro = conv.mode === 'HUMAN_ACTIVE' && !!conv.assignedTo && conv.assignedTo !== meuId;

  const itens = useMemo(() => {
    const porExterno = new Map(msgs.map(m => [m.externalId, m])), saida: Item[] = [], desde = msgs[0] ? +new Date(msgs[0].timestamp) : 0, ev = eventos.filter(e => !temMais || +new Date(e.em) >= desde).sort((a, b) => +new Date(a.em) - +new Date(b.em)); let dia = '', j = 0, antes: Msg | null = null;
    const abrirDia = (s: string) => { const d = new Date(s).toDateString(); if (d !== dia) { dia = d; saida.push({ k: `d-${d}`, dia: diaDaMensagem(s) }); antes = null; } };
    const soltar = (ate: number) => { while (j < ev.length && +new Date(ev[j].em) <= ate) { abrirDia(ev[j].em); saida.push({ k: `e-${ev[j].id}`, evento: ev[j] }); antes = null; j++; } };
    msgs.forEach(m => {
      soltar(+new Date(m.timestamp)); abrirDia(m.timestamp);
      if (m.id === primeiraNaoLida) { saida.push({ k: 'nao-lidas', naoLidas }); antes = null; }
      const junta = (a: Msg | null | undefined, b: Msg) => !!a && a.fromMe === b.fromMe && a.origin === b.origin && a.senderName === b.senderName && Math.abs(+new Date(b.timestamp) - +new Date(a.timestamp)) < 3e5;
      // Confirmação que chegou por outro caminho: mesmo texto, depois da tentativa. É pista para a pessoa conferir, não junta sozinho.
      const igual = m.fromMe && m.text && !['SENT', 'DELIVERED', 'READ'].includes(m.status) ? msgs.find(o => o.id !== m.id && o.fromMe && o.text === m.text && ['SENT', 'DELIVERED', 'READ'].includes(o.status) && +new Date(o.timestamp) >= +new Date(m.timestamp) - 5000 && +new Date(o.timestamp) - +new Date(m.timestamp) < 600000) : undefined;
      saida.push({ k: m.id, m, primeira: !junta(antes, m), citada: m.quotedExternalId ? porExterno.get(m.quotedExternalId) : undefined, igual }); antes = m;
    });
    soltar(Infinity); return saida;
  }, [msgs, eventos, primeiraNaoLida, naoLidas, temMais]);

  /** Um bloco por dia: a data fica presa no alto só enquanto o dia dela passa. */
  const dias = useMemo(() => { const l: { k: string; dia?: string; itens: Item[] }[] = []; for (const i of itens) { if ('dia' in i) l.push({ k: i.k, dia: i.dia, itens: [] }); else { if (!l.length) l.push({ k: 'inicio', itens: [] }); l[l.length - 1].itens.push(i); } } return l; }, [itens]);
  const descer = (suave = false) => { const el = area.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: suave && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' }); };
  useLayoutEffect(() => {
    const el = area.current; if (!el || !msgs.length) return;
    if (ancora.current && ancora.current.primeira !== msgs[0].id) { el.scrollTop = ancora.current.topo + el.scrollHeight - ancora.current.alto; ancora.current = null; vistas.current.n = msgs.length; return; } // entraram mensagens antigas em cima: quem lia continua no mesmo ponto
    const fim = msgs[msgs.length - 1], nova = fim.id !== vistas.current.ultima && msgs.length > vistas.current.n; vistas.current = { ultima: fim.id, n: msgs.length };
    if (!abriu.current) { abriu.current = true; const marca = el.querySelector<HTMLElement>('[data-nao-lidas]'); if (marca) { el.scrollTop += marca.getBoundingClientRect().top - el.getBoundingClientRect().top - 60; noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; setLonge(!noFim.current); } else descer(); return; }
    if (noFim.current || (nova && fim.fromMe && fim.origin === 'HUMANO')) descer(); else if (nova && !fim.fromMe) setNovas(n => n + 1);
    if (ancora.current) ancora.current = { ...ancora.current, alto: el.scrollHeight, topo: el.scrollTop }; // chegou mensagem embaixo enquanto as antigas carregavam
  }, [msgs]);
  // Teclado do celular, anexo ou faixa encolhem a conversa: quem estava no fim continua vendo a última mensagem.
  useEffect(() => { const el = area.current; if (!el || typeof ResizeObserver === 'undefined') return; const o = new ResizeObserver(() => { if (noFim.current) el.scrollTop = el.scrollHeight; }); o.observe(el); if (el.firstElementChild) o.observe(el.firstElementChild); return () => o.disconnect(); }, []);
  const rolou = () => { const el = area.current!, f = el.scrollHeight - el.scrollTop - el.clientHeight < 80; if (f !== noFim.current) { noFim.current = f; setLonge(!f); } if (f && novas) setNovas(0); if (el.scrollTop < 60 && temMais && !antigas && abriu.current) void mais(); };
  const mais = async () => { const el = area.current; if (!el || antigas) return; setAntigas(true); ancora.current = { alto: el.scrollHeight, topo: el.scrollTop, primeira: msgs[0]?.id || '' }; await onAntigas(); setAntigas(false); setTimeout(() => { ancora.current = null; }, 0); };

  /** Com outra pessoa atendendo não há campo de mensagem, mas a consulta do envio continua valendo. */
  const consultar = async () => { if (mao.current) { mao.current.consultar(); return; } const { data } = await api.get<any>(`/inbox/conversations/${conv.id}/messages?limit=50`); if (data) data.items.forEach((m: Msg) => onEnviada(m)); else avisar('⚠️ Ainda sem conexão com o servidor'); };
  const vivos = useRef({ onPrometer, avisar, consultar }); vivos.current = { onPrometer, avisar, consultar };
  const promete = !!onPrometer;
  const acoes = useMemo<AcoesDaMensagem>(() => ({
    citar: m => { setCitada(m); mao.current?.focar(); }, consultar: () => void vivos.current.consultar(), avisar: t => vivos.current.avisar(t), prometer: promete ? m => vivos.current.onPrometer?.(m) : undefined,
    irPara: x => { const e = area.current?.querySelector<HTMLElement>(`[data-msg="${CSS.escape(x)}"]`); if (!e) { vivos.current.avisar('A mensagem citada está mais acima. Carregue as anteriores.'); return; } e.scrollIntoView({ block: 'center' }); e.classList.add('ct-achada'); setTimeout(() => e.classList.remove('ct-achada'), 1600); },
  }), [promete]);
  const soltarArquivo = (e: React.DragEvent) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); setArrastando(false); if (!deOutro) mao.current?.anexar(e.dataTransfer.files[0]); };
  const controle = <ControleDeAtendimento conv={conv} meuId={meuId} operadores={operadores} onOperadores={onOperadores} agir={agir} />;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" onDragEnter={e => { if (e.dataTransfer.types.includes('Files') && !deOutro) setArrastando(true); }} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={soltarArquivo}>
      <header className="ct-cabecalho shrink-0 border-b border-z-divisoria">
        <div className="flex min-h-[56px] items-center gap-1 px-1.5 md:px-3">
          <Icone label="Voltar para conversas" onClick={onVoltar} className="md:hidden"><ChevronLeft size={24} /></Icone>
          <button type="button" onClick={onDetalhes} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 pr-2 text-left"><Avatar c={conv} tamanho={38} /><span className="min-w-0"><span className="block truncate text-[15px] font-semibold leading-tight">{nomeDe(conv)}</span><span className="block truncate text-[13px] text-z-secundario">{fone(conv.phone) || 'Número oculto pelo WhatsApp'}{linhaDe(conv) === 'buttons' ? ', número de botões' : ''}</span></span><span className="sr-only">Detalhes</span></button>
          <div className="hidden min-w-0 lg:block">{controle}</div>
          <Icone label={detalhes ? 'Fechar detalhes do cliente' : 'Abrir detalhes do cliente'} aria-expanded={detalhes} ativo={detalhes} onClick={onDetalhes}><PanelRight size={20} /></Icone>
          <Menu rotulo="Mais ações da conversa" gatilho={p => <Icone {...p} label="Mais ações"><MoreVertical size={20} /></Icone>} opcoes={f => <>
            <Opcao icone={<Tag size={16} />} onClick={() => { f(); setEtiquetando(true); }}>Etiquetas{conv.tags?.length ? ` (${conv.tags.length})` : ''}</Opcao>
            <Opcao icone={<Info size={16} />} onClick={() => { f(); investigacao.abrir('admin.central.conversa', daConversa(conv)(), document.activeElement as HTMLElement); }}>Situação da conversa</Opcao>
            <hr className="my-1 border-z-divisoria" /><Opcao icone={<FlaskConical size={16} />} onClick={() => { f(); setTecnico(true); }}>Teste técnico</Opcao>
          </>} />
        </div>
        <div className="border-t border-z-divisoria px-2 py-1 lg:hidden">{controle}</div>
      </header>
      {faixa}
      {etiquetando && <section aria-label="Etiquetas" className="shrink-0 border-b border-z-divisoria px-3 py-2"><div className="mb-1 flex items-center justify-between"><h3 className="text-sm font-semibold">Etiquetas</h3><Icone label="Fechar etiquetas" onClick={() => setEtiquetando(false)}><X size={18} /></Icone></div><EditorDeEtiquetas conv={conv} etiquetas={etiquetas} agir={agir} onMudou={onEtiquetas} avisar={avisar} /></section>}
      {tecnico && <div className="relative shrink-0"><EvolutionPilot id={conv.id} mine={meu} phone={conv.phone} /><Icone label="Fechar teste técnico" onClick={() => setTecnico(false)} className="!absolute right-1 top-0"><X size={16} /></Icone></div>}

      <div className="relative min-h-0 flex-1">
        <div ref={area} onScroll={rolou} tabIndex={0} role="log" aria-label={`Mensagens com ${nomeDe(conv)}`} aria-live="polite" className="ct-historico absolute inset-0 overflow-y-auto overscroll-contain outline-offset-[-3px]">
          <div className="mx-auto w-full max-w-[980px] px-3 pb-3 pt-2 md:px-5">
            {temMais && <button type="button" onClick={() => void mais()} disabled={antigas} className="ct-alvo mx-auto flex items-center gap-2 rounded-full px-4 text-[13px] text-z-secundario hover:text-tinta">{antigas && <Loader2 size={14} className="animate-spin motion-reduce:animate-none" />}{antigas ? 'Carregando…' : 'Carregar mensagens anteriores'}</button>}
            {carregando && !msgs.length && <p role="status" className="py-16 text-center text-sm text-z-secundario">Carregando mensagens…</p>}
            {erro && !msgs.length && <div role="alert" className="py-16 text-center text-sm"><p className="mb-3">Não foi possível carregar as mensagens.</p><Botao onClick={onRecarregar}>Tentar de novo</Botao></div>}
            {!carregando && !erro && !msgs.length && <p className="py-16 text-center text-sm text-z-secundario">Nenhuma mensagem nesta conversa.</p>}
            {dias.map(d => <div key={d.k}>{d.dia && <p className="ct-dia sticky top-2 z-[1] my-3 text-center"><span>{d.dia}</span></p>}{d.itens.map(i => 'm' in i ? <Mensagem key={i.k} m={i.m} primeira={i.primeira} citada={i.citada} igual={i.igual} minha={!!i.m.senderUserId && i.m.senderUserId === meuId} com360={whatsapp} acoes={acoes} />
              : 'evento' in i ? <p key={i.k} className="my-2 text-center text-xs text-z-secundario">{i.evento.texto}, {hora(i.evento.em)}</p>
              : 'naoLidas' in i ? <p key={i.k} data-nao-lidas="" className="ct-nao-lidas my-3 flex items-center gap-3 text-xs font-semibold"><span>{i.naoLidas === 1 ? '1 mensagem não lida' : `${i.naoLidas} mensagens não lidas`}</span></p> : null)}</div>)}
          </div>
        </div>
        {longe && <button type="button" onClick={() => { setNovas(0); descer(true); }} className="ct-descer absolute bottom-3 right-4 z-10 inline-flex min-h-[44px] items-center gap-2 rounded-full border border-z-divisoria bg-z-apoio px-3 text-sm font-semibold shadow-lg"><ArrowDown size={18} aria-hidden="true" />{novas ? <span role="status">{novas === 1 ? '1 nova mensagem' : `${novas} novas mensagens`}</span> : <span className="sr-only">Ir para a última mensagem</span>}</button>}
      </div>
      {deOutro ? <p className="shrink-0 border-t border-z-divisoria p-3 text-center text-sm text-z-secundario">{conv.operatorName || 'Outra pessoa'} está atendendo. Peça a transferência para responder.</p>
        : <Compositor ref={mao} conv={conv} citada={citada} onCitada={setCitada} numero={numero} assume={!meu && conv.mode !== 'CLOSED'} onEnviada={onEnviada} avisar={avisar} onVerificar={onVerificar} />}
      {arrastando && <div onDragLeave={() => setArrastando(false)} className="ct-soltar absolute inset-2 z-20 flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-acento-ouro text-sm font-semibold"><UploadCloud size={32} aria-hidden="true" /> Solte para anexar. Você confere antes de enviar.</div>}
    </div>
  );
}
