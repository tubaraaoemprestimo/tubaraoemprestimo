import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { ChevronDown, Maximize2, MessageCircle, Minimize2, PanelLeft, Settings2, Volume2, VolumeX, X } from 'lucide-react';
import { api } from '../../../services/apiClient';
import { connectInbox } from '../../../services/inboxRealtime';
import { estadoInbox, promessaMudou, useCapacidades, useConferida } from '../../../services/operacao360';
import type { JanelaPromessa } from '../operacao/Cliente360';
import { Protegido } from '../operacao/Protegido';
import { cartao, dataHora } from '../investigacao/loja';
import { Conversa, EventoDeAtendimento } from './Conversa';
import { Detalhes, vinculoDe } from './Detalhes';
import { Filtros, Lista, LINHAS, SEM_FILTRO } from './Lista';
import { ACAO, Conv, Etiqueta, Flutuante, Icone, lerErro, linhaDe, Menu, meuId, Msg, Operador, situacaoDaConversa, usePreferencia, useTela, useVoltarFecha } from './comum';
import './central.css';

const parte = <K extends 'FaixaPromessas' | 'JanelasPromessa'>(k: K) => React.lazy(() => import('../operacao/Cliente360').then(m => ({ default: m[k] as React.ComponentType<any> })));
const FaixaPromessas = parte('FaixaPromessas'), JanelasPromessa = parte('JanelasPromessa');
const recentes = (l: Conv[]) => [...l].sort((a, b) => +new Date(b.lastMessageAt || 0) - +new Date(a.lastMessageAt || 0));
const NO_SERVIDOR: Record<string, string> = { ia: 'ai', bot: 'ai' };
const diaLocal = (d: string, depois = 0) => { const [a, m, x] = d.split('-').map(Number); return new Date(a, m - 1, x + depois); };

/** Mesma regra dos filtros do servidor, para o que chega em tempo real não entrar numa lista em que não cabe. `null`: só o servidor sabe. */
function cabe(c: Conv, f: Filtros, eu: string): boolean | null {
  const s = situacaoDaConversa(c), porFiltro: Record<string, boolean> = { all: !c.archived, unread: c.unreadCount > 0, waiting: s === 'fila', mine: s === 'humano' && c.assignedTo === eu, ia: s === 'ia' && !c.archived, bot: s === 'bot' && !c.archived, human: s === 'humano', unassigned: ['fila', 'humano'].includes(s) && !c.assignedTo, closed: s === 'fim', archived: c.archived };
  if (porFiltro[f.filtro] === false || (f.linha && linhaDe(c) !== f.linha) || (f.operador && c.assignedTo !== f.operador)) return false;
  const t = +new Date(c.lastMessageAt || 0); if ((f.de && t < +diaLocal(f.de)) || (f.ate && t >= +diaLocal(f.ate, 1))) return false;
  return !(f.filtro in porFiltro) || f.busca.trim() || f.etiqueta ? null : true;
}

/** Ajusta a moldura administrativa só enquanto a Central está aberta. As outras páginas continuam como eram. */
function useMoldura(menu: string, cheia: boolean, celularNaConversa: boolean) {
  useLayoutEffect(() => {
    const m = document.querySelector<HTMLElement>('[data-ui="admin-shell"]'); if (!m) return;
    m.dataset.atendimento = cheia ? 'cheia' : menu; if (celularNaConversa) m.dataset.atendimentoCelular = 'conversa'; else delete m.dataset.atendimentoCelular;
    return () => { delete m.dataset.atendimento; delete m.dataset.atendimentoCelular; };
  }, [menu, cheia, celularNaConversa]);
  // Menu recolhido abre ao passar o mouse nos ícones, ao andar com Tab ou ao tocar num grupo. Quem chegou clicando nele não o encontra aberto por cima da lista.
  useEffect(() => {
    const m = document.querySelector<HTMLElement>('[data-ui="admin-shell"]'), partes = [...(m?.querySelectorAll<HTMLElement>('[data-ui="admin-side"] :is([data-ui="admin-links"], [data-ui="nav-exit"])') || [])]; if (!m || !partes.length || menu !== 'compacto' || cheia) return;
    const dentro = (n: EventTarget | null) => partes.some(p => p.contains(n as Node | null)), abre = () => { m.dataset.atendimentoMenu = ''; }, fecha = () => { delete m.dataset.atendimentoMenu; };
    const entra = (e: PointerEvent) => { if (e.pointerType !== 'touch') abre(); }, sai = (e: PointerEvent) => { if (e.pointerType !== 'touch' && !dentro(e.relatedTarget) && !partes.some(p => p.querySelector(':focus-visible'))) fecha(); };
    const foco = (e: FocusEvent) => { if ((e.target as Element).matches(':focus-visible')) abre(); }, perde = (e: FocusEvent) => { if (!dentro(e.relatedTarget) && !partes.some(p => p.matches(':hover'))) fecha(); };
    const toca = (e: MouseEvent) => { if ((e.target as Element).closest('[data-ui="nav-group"] > button')) abre(); }, fora = (e: PointerEvent) => { if (e.pointerType === 'touch' && !dentro(e.target)) fecha(); };
    partes.forEach(p => { p.addEventListener('pointerenter', entra); p.addEventListener('pointerleave', sai); p.addEventListener('focusin', foco); p.addEventListener('focusout', perde); p.addEventListener('click', toca); }); document.addEventListener('pointerdown', fora);
    return () => { fecha(); document.removeEventListener('pointerdown', fora); partes.forEach(p => { p.removeEventListener('pointerenter', entra); p.removeEventListener('pointerleave', sai); p.removeEventListener('focusin', foco); p.removeEventListener('focusout', perde); p.removeEventListener('click', toca); }); };
  }, [menu, cheia]);
  // Teclado do celular: a conversa ocupa só a parte visível, e o campo de mensagem fica logo acima das teclas.
  useEffect(() => {
    const m = document.querySelector<HTMLElement>('[data-ui="admin-shell"]'), v = window.visualViewport; if (!m || !v || !celularNaConversa) return;
    const por = () => { m.style.setProperty('--ct-alto', `${v.height}px`); m.style.setProperty('--ct-topo', `${v.offsetTop}px`); };
    por(); v.addEventListener('resize', por); v.addEventListener('scroll', por);
    return () => { v.removeEventListener('resize', por); v.removeEventListener('scroll', por); m.style.removeProperty('--ct-alto'); m.style.removeProperty('--ct-topo'); };
  }, [celularNaConversa]);
}

export function Central({ secoes }: { /** Menu das áreas da Central de IA, montado pela página. */ secoes?: (p: { fechar: () => void; aguardando?: number }) => React.ReactNode }) {
  const caps = useCapacidades(), com360 = caps.cliente || caps.promessas, [params] = useSearchParams(), { key: ida } = useLocation(), eu = useMemo(meuId, []);
  const antes = useRef(estadoInbox.ler()).current; // null com a chave desligada
  const [filtros, setFiltros] = useState<Filtros>(() => ({ ...SEM_FILTRO, filtro: params.get('filtro') || antes?.filter || 'all', linha: antes?.line || '', etiqueta: antes?.tag || '', busca: antes?.q || '' }));
  const mudarFiltros = useCallback((f: Partial<Filtros>) => setFiltros(a => ({ ...a, ...f })), []);
  const pedido = params.get('filtro'); useEffect(() => { if (pedido) mudarFiltros({ filtro: pedido }); }, [pedido, ida]); // o mesmo atalho do menu vale de novo a cada clique
  const [convs, setConvs] = useState<Conv[]>([]), [proximo, setProximo] = useState<string | null>(null), [buscando, setBuscando] = useState(true), [erroLista, setErroLista] = useState(false);
  const [sel, setSel] = useState<Conv | null>(null), [msgs, setMsgs] = useState<Msg[]>([]), [temMais, setTemMais] = useState(false), [abrindo, setAbrindo] = useState(false), [erroMsgs, setErroMsgs] = useState(false), [naoLidas, setNaoLidas] = useState<{ n: number; id: string | null }>({ n: 0, id: null }), [eventos, setEventos] = useState<EventoDeAtendimento[]>([]);
  const [etiquetas, setEtiquetas] = useState<Etiqueta[]>([]), [operadores, setOperadores] = useState<Operador[]>([]), [saude, setSaude] = useState<any>(null), [painel, setPainel] = useState<any>(null), [rt, setRt] = useState<'online' | 'reconnecting' | 'polling'>('reconnecting');
  const [aviso, setAviso] = useState<string | null>(null), [janela, setJanela] = useState<JanelaPromessa>(null), [cheia, setCheia] = useState(false), [ajustes, setAjustes] = useState(false), botaoAjustes = useRef<HTMLButtonElement>(null);
  const celular = useTela('(max-width: 767px)'), largo = useTela('(min-width: 1440px)');
  const [menu, setMenu] = usePreferencia('central:menu', 'compacto'), [som, setSom] = usePreferencia('inbox_sound', 'on'), [enter, setEnter] = usePreferencia('central:enter', 'sim'), [larguraLista, setLarguraLista] = usePreferencia('central:lista', '336'), [fixo, setFixo] = usePreferencia('central:detalhes', 'aberto');
  const [tela, setTela] = useState<'list' | 'chat'>('list'), [gaveta, setGaveta] = useState(false);
  const detalhes = !!sel && (largo ? fixo === 'aberto' : gaveta), conversaAberta = tela === 'chat' && !!sel;
  const selRef = useRef<Conv | null>(null); selRef.current = sel;
  const vivos = useRef({ filtros, operadores, som, convs, temMais, vendo: false }); vivos.current = { filtros, operadores, som, convs, temMais, vendo: !celular || conversaAberta };
  const conferida = useConferida(sel?.id || '');
  const vez = useRef(0), semLeitura = useRef(''), rolagem = useRef(antes?.rolagem || 0), relogio = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useMoldura(menu, cheia, celular && conversaAberta);
  useVoltarFecha(celular && conversaAberta, () => setTela('list')); useVoltarFecha(!largo && gaveta && !!sel, () => setGaveta(false));

  const avisar = useCallback((t: string) => { setAviso(t); clearTimeout(relogio.current); relogio.current = setTimeout(() => setAviso(null), 5000); }, []);
  useEffect(() => () => clearTimeout(relogio.current), []);
  const bip = () => { if (vivos.current.som === 'off') return; try { const c = new (window.AudioContext || (window as any).webkitAudioContext)(), o = c.createOscillator(); o.frequency.value = 880; o.connect(c.destination); o.start(); o.stop(c.currentTime + 0.12); o.onended = () => void c.close(); } catch { /* sem áudio */ } };

  // ───────── Lista ─────────
  const corta = useRef<AbortController | null>(null);
  const carregar = useCallback(async (mais: string | null = null) => {
    corta.current?.abort(); const c = (corta.current = new AbortController()), f = vivos.current.filtros, desde = f.de ? +diaLocal(f.de) : 0;
    setBuscando(true); setErroLista(false); let antesDe = mais || (f.ate ? diaLocal(f.ate, 1).toISOString() : null), achadas: Conv[] = [], voltas = 0;
    const peneira = !!f.operador || f.filtro === 'ia' || f.filtro === 'bot'; // o servidor não separa estes: lê mais páginas até ter o que mostrar
    do {
      const q = new URLSearchParams({ filter: NO_SERVIDOR[f.filtro] || f.filtro, ...(f.linha && { line: f.linha }), ...(f.etiqueta && { tag: f.etiqueta }), ...(f.busca.trim() && { q: f.busca.trim() }), ...(antesDe && { before: antesDe }), ...(peneira && { limit: '60' }) });
      const { data } = await api.get<any>(`/inbox/conversations?${q}`, { signal: c.signal });
      if (c.signal.aborted) return;
      if (!data) { setBuscando(false); setErroLista(true); return; }
      antesDe = data.nextBefore; if (desde && data.items.length && +new Date(data.items[data.items.length - 1].lastMessageAt) < desde) antesDe = null;
      achadas = [...achadas, ...data.items.filter((i: Conv) => (!desde || +new Date(i.lastMessageAt || 0) >= desde) && (!peneira || cabe(i, { ...f, busca: '', etiqueta: '' }, eu) !== false))];
    } while (peneira && antesDe && achadas.length < 20 && ++voltas < 8);
    setConvs(a => (mais ? [...a, ...achadas.filter(i => !a.some(p => p.id === i.id))] : achadas)); setProximo(antesDe); setBuscando(false);
  }, [eu]);
  const primeira = useRef(true);
  useEffect(() => { if (!primeira.current) rolagem.current = 0; const t = setTimeout(() => { if (!primeira.current) setConvs([]); primeira.current = false; void carregar(); }, filtros.busca ? 300 : 0); return () => clearTimeout(t); }, [filtros, carregar]);
  useEffect(() => () => corta.current?.abort(), []);
  const lerPainel = useCallback(async () => { const { data } = await api.get<any>('/inbox/dashboard'); if (data) setPainel(data); }, []);
  const lerSaude = useCallback(async () => { const { data } = await api.get<any>('/inbox/health'); if (data) setSaude(data); }, []);
  const lerEtiquetas = useCallback(async () => { const { data } = await api.get<any>('/inbox/tags'); if (data) setEtiquetas(data.items); }, []);
  const lerOperadores = useCallback(async () => { const { data } = await api.get<any>('/inbox/operators'); if (data) setOperadores(data.items); }, []);
  useEffect(() => {
    void lerEtiquetas(); void lerOperadores();
    const ler = () => { if (document.visibilityState === 'visible') { void lerPainel(); void lerSaude(); } }; ler();
    const t = setInterval(ler, 60000); document.addEventListener('visibilitychange', ler); return () => { clearInterval(t); document.removeEventListener('visibilitychange', ler); };
  }, []);

  /** O evento traz só a conversa: nome do responsável vem da equipe já lida, e o resto fica como estava. */
  const juntar = (velha: Conv | undefined, nova: Partial<Conv> & { id: string }): Conv => { const j = { customer: null, operatorName: null, ...(velha || {}), ...nova } as Conv; if (!('operatorName' in nova) && nova.assignedTo !== undefined && nova.assignedTo !== velha?.assignedTo) j.operatorName = vivos.current.operadores.find(o => o.id === nova.assignedTo)?.name || null; if (nova.customerId !== undefined && nova.customer === undefined && velha && nova.customerId !== velha.customerId) j.customer = null; return j; };
  const porConversa = useCallback((c: Partial<Conv> & { id: string }) => setConvs(lista => {
    const velha = lista.find(p => p.id === c.id); if (velha && c.version !== undefined && c.version < velha.version) return lista; const j = juntar(velha, c), ok = cabe(j, vivos.current.filtros, eu);
    if (!velha && ok !== true) return lista;
    if (velha && ok === false && selRef.current?.id !== c.id) return lista.filter(p => p.id !== c.id);
    return recentes(velha ? lista.map(p => (p.id === c.id ? j : p)) : [j, ...lista]);
  }), [eu]);
  const porMensagem = useCallback((m: Msg, troca?: string) => setMsgs(l => {
    if (selRef.current?.id !== m.conversationId) return l;
    const velha = l.find(p => p.id === m.id || p.id === troca), nova = { ...m, senderName: m.senderName ?? velha?.senderName ?? vivos.current.operadores.find(o => o.id === m.senderUserId)?.name ?? null };
    if (!velha && vivos.current.temMais && l.length && +new Date(m.timestamp) < +new Date(l[0].timestamp)) return l; // é de um trecho que ainda não foi carregado: entra com as anteriores
    if (velha && velha.id === m.id && velha.timestamp === m.timestamp) return l.filter(p => p.id !== troca).map(p => (p.id === m.id ? nova : p));
    return [...l.filter(p => p.id !== m.id && p.id !== troca), nova].sort((a, b) => +new Date(a.timestamp) - +new Date(b.timestamp));
  }), []);
  /** Mudou quem atende: marca no histórico, sem consultar o servidor de novo. */
  const anotar = (velha: Conv, nova: Conv) => { if (velha.mode === nova.mode && velha.assignedTo === nova.assignedTo) return; const n = nova.operatorName || 'Outra pessoa', texto = { HUMAN_ACTIVE: velha.mode === 'HUMAN_ACTIVE' ? `Atendimento transferido para ${n}` : `${n} assumiu o atendimento`, WAITING_HUMAN: 'Conversa na fila, aguardando atendente', AI_ACTIVE: velha.mode === 'CLOSED' ? 'Conversa reaberta' : 'Atendimento devolvido para o automático', CLOSED: 'Atendimento finalizado' }[nova.mode]; if (texto) setEventos(l => [...l, { id: `v${nova.version}-${nova.mode}`, em: new Date().toISOString(), texto }].filter((e, i, a) => a.findIndex(x => x.id === e.id) === i)); };
  const trocarSel = useCallback((c: Partial<Conv> & { id: string }) => { const s = selRef.current; if (!s || s.id !== c.id || (c.version !== undefined && c.version < s.version)) return; const j = juntar(s, c); anotar(s, j); selRef.current = j; setSel(j); }, []);

  const automatico = useRef(new Map<string, { version: number; botAi?: boolean }>()), lendo = useRef(new Set<string>());
  useEffect(() => connectInbox(ev => {
    if (ev.type === 'promise.changed') { promessaMudou(ev); return; }
    if (ev.type === 'sync') { (ev.conversations || []).forEach((c: Conv) => { porConversa(c); trocarSel(c); }); (ev.messages || []).forEach((m: Msg) => porMensagem(m)); return; }
    if (ev.type === 'conversation.created' || ev.type === 'conversation.updated') {
      let c = ev.conversation as Conv; const velha = selRef.current?.id === c.id ? selRef.current : vivos.current.convs.find(p => p.id === c.id), sabida = automatico.current.get(c.id);
      if (!velha && c.botAi === undefined && sabida?.version === c.version) c = { ...c, botAi: sabida.botAi };
      const por = (x: Partial<Conv> & { id: string }) => { porConversa(x); trocarSel(x); };
      // O evento não diz se quem responde é a IA ou o bot. Relê só esta conversa, e só quando ela é nova aqui ou mudou de mãos.
      const duvida = c.mode === 'AI_ACTIVE' && c.botAi === undefined && linhaDe(c) === 'buttons' && (velha ? c.version > velha.version || velha.botAi === undefined : [true, false].some(botAi => cabe({ ...c, botAi }, vivos.current.filtros, eu)));
      if (velha || !duvida) por(c);
      if (duvida && !lendo.current.has(c.id)) {
        lendo.current.add(c.id);
        void api.get<any>(`/inbox/conversations/${c.id}`).then(({ data }) => { lendo.current.delete(c.id); const d: Conv | undefined = data?.conversation; if (!d) { por(c); return; } automatico.current.set(d.id, { version: d.version, botAi: d.botAi }); por(velha ? { id: d.id, version: d.version, botAi: d.botAi } : d); }); // já estava na lista: só acrescenta quem responde
      }
    }
    if (ev.type === 'conversation.read') { setConvs(l => l.map(c => (c.id === ev.conversationId && c.unreadCount ? { ...c, unreadCount: 0 } : c))); }
    if (ev.type === 'message.created' || ev.type === 'message.updated' || ev.type === 'message.status') {
      porMensagem(ev.message, ev.replaces);
      if (ev.type === 'message.created' && !ev.message.fromMe && !ev.message.imported) {
        if (selRef.current?.id === ev.conversationId && vivos.current.vendo && document.visibilityState === 'visible' && semLeitura.current !== ev.conversationId) void api.post(`/inbox/conversations/${ev.conversationId}/read`, {});
        else bip();
      }
    }
    if (ev.type === 'notify.human_requested') { bip(); avisar(`${ev.name || 'Um cliente'} pediu atendimento humano`); setPainel((p: any) => (p ? { ...p, waiting: (p.waiting || 0) + 1 } : p)); }
    if (ev.type === 'conversation.assigned' && ev.assignedTo === eu) { bip(); avisar(`${ev.by} transferiu uma conversa para você`); }
    if (ev.type === 'notify.send_failed') avisar('⚠️ Uma mensagem não foi enviada');
    if (ev.type === 'instance.connection') { setSaude((h: any) => ({ ...(h || {}), state: ev.state })); if (ev.state !== 'open') avisar('⚠️ WhatsApp da empresa desconectado'); }
  }, setRt), [eu]);

  // ───────── Conversa aberta ─────────
  const cortaMsgs = useRef<AbortController | null>(null);
  const abrir = useCallback(async (c: Conv, marcar = true, mostrar = true) => {
    const meuPedido = ++vez.current; semLeitura.current = marcar ? '' : c.id; cortaMsgs.current?.abort(); const s = (cortaMsgs.current = new AbortController()).signal;
    if (mostrar) setTela('chat');
    selRef.current = c; setSel(c); setMsgs([]); setEventos([]); setTemMais(false); setJanela(null); setErroMsgs(false); setAbrindo(true); setNaoLidas({ n: 0, id: null });
    const lida = !!c.unreadCount && marcar, zerar = () => { if (lida) setConvs(l => l.map(p => (p.id === c.id ? { ...p, unreadCount: 0 } : p))); };
    if (lida) void api.post(`/inbox/conversations/${c.id}/read`, {});
    const [m, inteira] = await Promise.all([api.get<any>(`/inbox/conversations/${c.id}/messages?limit=50`, { signal: s }), api.get<any>(`/inbox/conversations/${c.id}`, { signal: s })]);
    if (meuPedido !== vez.current) { zerar(); return; } // outra conversa foi aberta enquanto esta carregava
    setAbrindo(false); setErroMsgs(!m.data);
    if (m.data) { const recebidas = m.data.items.filter((x: Msg) => !x.fromMe), n = c.unreadCount; if (n > 0) setNaoLidas({ n, id: recebidas[Math.max(0, recebidas.length - n)]?.id || null }); // O que chegou ao vivo durante a leitura continua: a resposta pode ter saído do banco antes.
      setMsgs(l => { const inicio = m.data.items[0] ? +new Date(m.data.items[0].timestamp) : 0, vivas = l.filter(x => x.conversationId === c.id && (!m.data.hasMore || +new Date(x.timestamp) >= inicio)); return [...m.data.items.filter((x: Msg) => !vivas.some(v => v.id === x.id)), ...vivas].sort((a, b) => +new Date(a.timestamp) - +new Date(b.timestamp)); }); setTemMais(m.data.hasMore); }
    if (inteira.data && inteira.data.conversation.version >= (selRef.current?.version ?? 0)) { selRef.current = inteira.data.conversation; setSel(inteira.data.conversation); porConversa(inteira.data.conversation); }
    zerar(); // depois do dado lido antes da marcação
  }, [porConversa]);
  const abrirDaLista = useCallback((c: Conv) => { void abrir(c); }, [abrir]);
  // Volta de outra tela ou atalho da Central do dia: reabre sem marcar como lida.
  const alvo = params.get('conversa'), voltou = useRef(false);
  useEffect(() => {
    const id = caps.whatsapp || com360 || caps.central ? alvo || (voltou.current ? null : antes?.selId) : null; voltou.current = true; if (!id) return; // a conversa de antes só volta na chegada, nunca por uma troca de endereço
    let vivo = true; const p = vez.current;
    void api.get<any>(`/inbox/conversations/${encodeURIComponent(id)}`).then(({ data }) => { if (!vivo || p !== vez.current) return; // a pessoa já abriu outra
      if (!data) { if (alvo) avisar('⚠️ Esta conversa não está disponível'); return; } void abrir(data.conversation, false, !!alvo || antes?.view !== 'list'); });
    return () => { vivo = false; };
  }, [alvo]);
  const agora = useRef<any>(null); agora.current = { filter: filtros.filtro, line: filtros.linha, tag: filtros.etiqueta, q: filtros.busca, selId: sel?.id || null, view: tela, panel: detalhes };
  useEffect(() => () => { cortaMsgs.current?.abort(); estadoInbox.guardar({ ...agora.current, rolagem: rolagem.current }); }, []);
  const antigas = async () => {
    const s = selRef.current; if (!s || !msgs.length) return; const p = vez.current, { data } = await api.get<any>(`/inbox/conversations/${s.id}/messages?limit=50&before=${encodeURIComponent(msgs[0].timestamp)}`, { signal: cortaMsgs.current?.signal });
    if (p !== vez.current) return; if (data) { setMsgs(l => [...data.items.filter((m: Msg) => !l.some(x => x.id === m.id)), ...l]); setTemMais(data.hasMore); } else avisar('⚠️ Não foi possível carregar as anteriores');
  };
  const agir = useCallback(async (caminho: string, corpo: any = {}, so?: string) => {
    const s = selRef.current; if (!s || (so && so !== s.id)) return false;
    const { data, error } = await api.post<any>(`/inbox/conversations/${s.id}/${caminho}`, { version: s.version, ...corpo });
    if (error) { avisar(`⚠️ ${lerErro(error)}`); const r = await api.get<any>(`/inbox/conversations/${s.id}`); if (r.data) { porConversa(r.data.conversation); trocarSel(r.data.conversation); } return false; }
    if (data.conversation.botAi !== undefined) automatico.current.set(s.id, { version: data.conversation.version, botAi: data.conversation.botAi });
    porConversa(data.conversation); trocarSel(data.conversation); if (caminho !== 'tags') void lerPainel(); return true;
  }, []);
  /** Registro do servidor vale mais que a marca feita aqui; a marca fica só enquanto o registro dela não chegou. */
  const doHistorico = useCallback((h: { action: string; userName: string; timestamp: string }[]) => setEventos(l => {
    const lidos = h.filter(x => ACAO[x.action] && x.action !== 'WA_MESSAGE_SENT').map((x, i) => ({ id: `h${i}-${x.timestamp}`, em: x.timestamp, texto: `${x.userName} ${ACAO[x.action]}` }));
    return [...lidos, ...l.filter(e => e.id[0] === 'v' && !lidos.some(x => Math.abs(+new Date(x.em) - +new Date(e.em)) < 60000))];
  }), []);

  const abrirDetalhes = () => { if (largo) setFixo(fixo === 'aberto' ? 'fechado' : 'aberto'); else setGaveta(g => !g); };
  useEffect(() => { if (!largo) setGaveta(false); }, [sel?.id, largo]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open], .ct-flutuante')) return; if (gaveta && !largo) setGaveta(false); else if (cheia) setCheia(false); };
    document.addEventListener('keydown', f); return () => document.removeEventListener('keydown', f);
  }, [gaveta, largo, cheia]);
  const arrastar = (e: React.PointerEvent<HTMLDivElement>) => { const alvoEl = e.currentTarget, x0 = e.clientX, w0 = Number(larguraLista); alvoEl.setPointerCapture(e.pointerId); const mover = (v: PointerEvent) => setLarguraLista(String(Math.round(Math.max(280, Math.min(440, w0 + v.clientX - x0))))), solta = () => { alvoEl.removeEventListener('pointermove', mover); alvoEl.removeEventListener('pointerup', solta); alvoEl.removeEventListener('pointercancel', solta); }; alvoEl.addEventListener('pointermove', mover); alvoEl.addEventListener('pointerup', solta); alvoEl.addEventListener('pointercancel', solta); };

  const estado = saude?.state, conectado = !saude || estado === 'open', textoConexao = estado === 'open' ? 'Conectado' : estado === 'unreachable' ? 'Sem resposta' : estado === 'connecting' ? 'Reconectando' : saude ? 'Desconectado' : 'Consultando';
  const textoRt = rt === 'online' ? 'Tempo real ativo' : rt === 'polling' ? 'Sem tempo real: atualiza a cada 45 segundos' : 'Reconectando o tempo real';
  return (
    <div data-ui="central" data-tb-ctx={`admin.ia.conversations.${sel ? (com360 ? 'atendimento-360' : 'atendimento') : 'lista'}`} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden text-tinta">
      <div className={`ct-barra ${conversaAberta ? 'hidden md:flex' : 'flex'} shrink-0 items-center gap-1 border-b border-z-divisoria px-2`}>
        {!cheia && <Icone label={menu === 'compacto' ? 'Abrir menu administrativo' : 'Recolher menu administrativo'} aria-expanded={menu !== 'compacto'} onClick={() => setMenu(menu === 'compacto' ? 'aberto' : 'compacto')} className="hidden md:flex"><PanelLeft size={19} /></Icone>}
        {secoes ? <Menu rotulo="Áreas da Central" lado="esquerda" largura={270} gatilho={p => <button {...p} type="button" className="ct-alvo flex min-w-0 items-center gap-1.5 rounded-lg px-2 text-[15px] font-semibold hover:bg-z-apoio"><MessageCircle size={18} className="shrink-0 text-sinal-green-400" aria-hidden="true" /><h1 className="truncate">WhatsApp</h1><ChevronDown size={16} className="shrink-0 text-z-secundario" aria-hidden="true" /></button>} opcoes={fechar => secoes({ fechar, aguardando: painel?.waiting })} /> : <h1 className="px-2 text-[15px] font-semibold">WhatsApp</h1>}
        <span {...cartao('admin.central.conexao', () => ({
          titulo: 'Conexão do WhatsApp da empresa', valor: saude ? textoConexao : 'Ainda não consultado', definicao: 'Estado do número da empresa no serviço de WhatsApp. Desconectado, mensagens novas não chegam e envios falham.', fonte: 'Saúde da Central (GET /inbox/health)', periodo: 'Consultado a cada 60 segundos',
          campos: [['Tempo real', textoRt], ['Última recebida', dataHora(saude?.lastInboundAt)], ['Última enviada', dataHora(saude?.lastOutboundAt)], ['Último aviso do WhatsApp', saude?.lastWebhookAt ? dataHora(saude.lastWebhookAt) : 'Nenhum desde o último reinício'], ['Painéis conectados', saude?.realtimeClients]],
        }))} title={`${textoConexao}. ${textoRt}`} className="ct-alvo inline-flex cursor-pointer items-center gap-2 rounded-lg px-2 text-[13px] text-z-secundario hover:bg-z-apoio"><span className={`h-2 w-2 shrink-0 rounded-full ${!conectado ? 'bg-sinal-red-500' : !saude ? 'bg-z-trilho-extra' : rt === 'online' ? 'bg-sinal-green-500' : 'bg-sinal-yellow-500'}`} aria-hidden="true" /><span className={conectado ? 'hidden sm:inline' : 'text-sinal-red-300'}>{textoConexao}</span><span className="sr-only">. {textoRt}</span></span>
        {rt !== 'online' && saude && <span role="status" className="hidden truncate text-[13px] text-sinal-amber-300 lg:inline">{rt === 'polling' ? 'Atualizando a cada 45 s' : 'Reconectando…'}</span>}
        <span className="flex-1" />
        <select aria-label="Número conectado" value={filtros.linha} onChange={e => mudarFiltros({ linha: e.target.value })} className="ct-campo ct-numero hidden md:block">{LINHAS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <Icone label={som === 'off' ? 'Ligar o som dos avisos' : 'Desligar o som dos avisos'} aria-pressed={som !== 'off'} onClick={() => setSom(som === 'off' ? 'on' : 'off')}>{som === 'off' ? <VolumeX size={19} /> : <Volume2 size={19} />}</Icone>
        <Icone ref={botaoAjustes} label="Preferências da conversa" aria-expanded={ajustes} onClick={() => setAjustes(a => !a)}><Settings2 size={19} /></Icone>
        <Icone label={cheia ? 'Sair da tela cheia' : 'Tela cheia'} aria-pressed={cheia} onClick={() => setCheia(c => !c)} className="hidden md:flex">{cheia ? <Minimize2 size={19} /> : <Maximize2 size={19} />}</Icone>
        {ajustes && <Flutuante ancora={botaoAjustes.current} onFechar={() => setAjustes(false)} rotulo="Preferências da conversa" largura={300}><div className="space-y-1 p-2">
          <label className="ct-alvo flex cursor-pointer items-center gap-3"><input data-foco="" type="checkbox" checked={enter === 'sim'} onChange={e => setEnter(e.target.checked ? 'sim' : 'nao')} className="h-5 w-5 shrink-0 accent-acento-ouro" /><span>Enter envia a mensagem<span className="block text-xs text-z-secundario">{enter === 'sim' ? 'Shift + Enter quebra a linha.' : 'Enter quebra a linha. Envie pelo botão.'}</span></span></label>
          <label className="ct-alvo flex cursor-pointer items-center gap-3"><input type="checkbox" checked={som !== 'off'} onChange={e => setSom(e.target.checked ? 'on' : 'off')} className="h-5 w-5 shrink-0" /><span>Som ao chegar mensagem</span></label>
          <a href="#/admin/ai-hub?tab=inbox-settings" className="ct-alvo flex items-center font-semibold underline underline-offset-2">Configurações do atendimento</a>
        </div></Flutuante>}
      </div>
      {!conectado && <div role="alert" className="shrink-0 bg-sinal-red-950/60 px-4 py-2 text-sm text-sinal-red-200">O WhatsApp da empresa não está conectado: mensagens novas não chegam e envios vão falhar. <a href="#/admin/settings" className="font-semibold underline">Ver conexão</a></div>}

      <div className="relative flex min-h-0 flex-1">
        <aside style={celular ? undefined : { width: `min(${larguraLista}px, 42%)` }} className={`${conversaAberta && celular ? 'hidden' : 'flex'} w-full shrink-0 flex-col min-h-0 bg-z-cartao md:w-auto`} aria-label="Conversas">
          <Lista convs={convs} ativa={sel?.id || null} abrir={abrirDaLista} filtros={filtros} mudar={mudarFiltros} etiquetas={etiquetas} operadores={operadores} painel={painel} caps={caps} temMais={!!proximo} onMais={() => void carregar(proximo)} carregando={buscando} erro={erroLista} onRecarregar={() => void carregar()} rolagem={rolagem} />
        </aside>
        <div role="separator" aria-orientation="vertical" aria-label="Largura da lista" aria-valuemin={280} aria-valuemax={440} aria-valuenow={Number(larguraLista)} tabIndex={0} onPointerDown={arrastar} onKeyDown={e => { const d = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0; if (d) { e.preventDefault(); setLarguraLista(String(Math.max(280, Math.min(440, Number(larguraLista) + d)))); } }} className="ct-divisor hidden shrink-0 md:block" />
        <section className={`${conversaAberta || !celular ? 'flex' : 'hidden'} ct-fundo min-h-0 min-w-0 flex-1 flex-col`} aria-label="Conversa">
          {sel ? <Conversa key={sel.id} conv={sel} etiquetas={etiquetas} operadores={operadores} onOperadores={lerOperadores} onEtiquetas={lerEtiquetas} msgs={msgs} carregando={abrindo} erro={erroMsgs} onRecarregar={() => void abrir(sel, semLeitura.current !== sel.id)} temMais={temMais} onAntigas={antigas} eventos={eventos} primeiraNaoLida={naoLidas.id} naoLidas={naoLidas.n} meuId={eu} agir={agir} onVoltar={() => setTela('list')} onDetalhes={abrirDetalhes} detalhes={detalhes} onEnviada={porMensagem} avisar={avisar} numero={estado} onVerificar={() => void lerSaude()}
            faixa={com360 && caps.promessas && (vinculoDe(sel) || conferida) ? <Protegido><FaixaPromessas conversaId={sel.id} versao={vinculoDe(sel)} onVer={(ver: any) => setJanela({ ver })} /></Protegido> : null} onPrometer={caps.promessas ? m => setJanela({ nova: { mensagem: { id: m.id, texto: m.text, em: m.timestamp } } }) : undefined} />
            : <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center"><MessageCircle size={40} strokeWidth={1.4} className="text-z-apagado" aria-hidden="true" /><p className="text-lg font-semibold">Escolha uma conversa</p><p className="max-w-sm text-sm text-z-secundario">As mensagens novas aparecem aqui sozinhas. Abrir uma conversa marca as mensagens dela como lidas.</p></div>}
        </section>
        {sel && detalhes && <>
          {!largo && <button type="button" aria-label="Fechar detalhes" tabIndex={-1} onClick={() => setGaveta(false)} className="ct-veu absolute inset-0 z-20 hidden md:block" />}
          <aside className={`${largo ? 'relative w-[320px] border-l' : 'ct-gaveta absolute inset-y-0 right-0 z-30 w-full md:w-[340px] md:border-l'} flex shrink-0 flex-col min-h-0 border-z-divisoria bg-z-cartao`} aria-label="Detalhes do cliente">
            <Detalhes key={sel.id} conv={sel} onFechar={abrirDetalhes} onVinculada={c => { porConversa(c); trocarSel(c); }} onJanela={com360 ? setJanela : undefined} etiquetas={etiquetas} onEtiquetas={lerEtiquetas} agir={agir} avisar={avisar} onHistorico={doHistorico} />
          </aside></>}
        {aviso && <div role="status" className="ct-aviso absolute left-1/2 top-3 z-40 flex max-w-[min(92%,460px)] -translate-x-1/2 items-center gap-1 rounded-xl border border-z-divisoria bg-z-apoio pl-4 text-sm font-medium shadow-lg"><span className="py-2.5">{aviso}</span><Icone label="Fechar aviso" onClick={() => setAviso(null)}><X size={16} /></Icone></div>}
      </div>
      {sel && janela && <Protegido><JanelasPromessa key={sel.id} alvo={{ conversaId: sel.id }} versao={vinculoDe(sel)} janela={janela} setJanela={setJanela} origem="CONVERSA" /></Protegido>}
    </div>
  );
}
