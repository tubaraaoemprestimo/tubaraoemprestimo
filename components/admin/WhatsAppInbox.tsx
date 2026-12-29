import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Send, Paperclip, Mic, Square, X, ChevronLeft, User, Bot, UserCheck, ArrowRightLeft, CheckCheck, Check, Clock, AlertTriangle, Archive, RotateCcw, PanelRightOpen, PanelRightClose, Zap, Smile, RefreshCw, Wifi, WifiOff, FileText, Play, Download, Link2, Reply, Tag, MousePointerClick, CalendarClock } from 'lucide-react';
import {EvolutionPilot} from './EvolutionPilot';
import { FichaAtendimento, IndicadoresAtendimento } from './AtendimentoWhatsApp';
import { api } from '../../services/apiClient';
import { connectInbox } from '../../services/inboxRealtime';
import { getApiBaseUrl } from '../../services/runtimeConfig';
import { Contratos360, envioIncerto, estadoInbox, promessaMudou, rascunho, usaContratosOriginais, useCapacidades, useEnvioIncerto } from '../../services/operacao360';
import type { JanelaPromessa } from './operacao/Cliente360';
import { ParteIndisponivel, Protegido } from './operacao/Protegido';
import { cartao, corpo, dataHora, evento, type DaTela } from './investigacao/loja';
import { VerDetalhes } from './investigacao/Investigacao';

// Operação 360: carregada só quando o servidor libera. Desligada, nem o arquivo é baixado.
const parte = <K extends 'Cliente360' | 'FaixaPromessas' | 'IdentificarCliente' | 'JanelasPromessa'>(k: K) => React.lazy(() => import('./operacao/Cliente360').then(m => ({ default: m[k] as React.ComponentType<any> })));
const Cliente360 = parte('Cliente360'), FaixaPromessas = parte('FaixaPromessas'), IdentificarCliente = parte('IdentificarCliente'), JanelasPromessa = parte('JanelasPromessa');
/** Muda quando o vínculo da conversa muda, para reler a identidade. */
const vinculoDe = (c: Conv) => c.customerId || '';

// Central WhatsApp em tempo real: lista · conversa · ficha (3 colunas no desktop, 3 telas no celular).

type Conv = { id: string; customerId?: string | null; remoteJid: string; phone: string | null; name: string | null; profilePicUrl: string | null; mode: string; assignedTo: string | null; operatorName: string | null; unreadCount: number; lastMessageAt: string | null; lastMessagePreview: string | null; lastMessageFromMe: boolean | null; archived: boolean; version: number; customer: null | { id: string; name: string; isLegacy: boolean; hasAccount: boolean; confirmed: boolean }; phoneMatches?: number; line?: 'main' | 'buttons'; botAi?: boolean; tags?: TagT[] };
type TagT = { id: string; name: string; color: string; count?: number };
type Msg = { id: string; conversationId: string; externalId: string; fromMe: boolean; origin: string; senderName?: string | null; type: string; text: string | null; mediaMime: string | null; mediaName: string | null; quotedExternalId: string | null; status: string; error: string | null; timestamp: string; imported: boolean; clientRequestId?: string | null };

const MODE: Record<string, { label: string; cls: string }> = {
  AI_ACTIVE: { label: 'IA atendendo', cls: 'bg-sinal-purple-900/50 text-sinal-purple-200' },
  WAITING_HUMAN: { label: 'Aguardando atendente', cls: 'bg-sinal-amber-900/60 text-sinal-amber-200' },
  HUMAN_ACTIVE: { label: 'Humano atendendo', cls: 'bg-sinal-green-900/60 text-sinal-green-200' },
  CLOSED: { label: 'Finalizada', cls: 'bg-z-apoio text-z-secundario' },
};
const modeOf = (c: { mode: string; line?: string; botAi?: boolean }) => (c.line === 'buttons' && c.mode === 'AI_ACTIVE' ? (c.botAi ? { label: 'IA atendendo', cls: MODE.AI_ACTIVE.cls } : { label: 'Bot de botões', cls: 'bg-sinal-sky-900/50 text-sinal-sky-200' }) : MODE[c.mode]);
const LINES: [string, string][] = [['', 'Todos os números'], ['main', '📱 Principal'], ['buttons', '🤖 Botões']];
const ORIGIN: Record<string, string> = { CLIENTE: 'Cliente', IA: 'IA', HUMANO: 'Atendente', AUTOMACAO: 'Automação', DISPOSITIVO_EXTERNO: 'Celular da empresa', ORIGEM_DESCONHECIDA: 'Origem não identificada' };
const FILTERS: [string, string][] = [['all', 'Todas'], ['unread', 'Não lidas'], ['waiting', 'Aguardando'], ['ai', 'IA'], ['human', 'Humano'], ['mine', 'Meus'], ['unassigned', 'Sem responsável'], ['closed', 'Finalizadas'], ['archived', 'Arquivadas']];
const FILTROS_360: [string, string, 'cliente' | 'promessas'][] = [['atraso', 'Em atraso', 'cliente'], ['promessa_hoje', 'Promessa hoje', 'promessas'], ['retorno_vencido', 'Retorno vencido', 'promessas']];
const EMOJIS = ['😀', '😊', '😉', '🙏', '👍', '👏', '🙌', '✅', '❤️', '🎉', '🤝', '📄', '💰', '📅', '⏰', '😅', '🙂', '😃'];
const errMsg = (e: any) => (typeof e === 'string' ? e : e?.error || 'Erro');
const fmtPhone = (p?: string | null) => { if (!p) return ''; const d = p.replace(/\D/g, ''); return d.length === 13 ? `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}` : d.length === 12 ? `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}` : p; };
const when = (s?: string | null) => { if (!s) return ''; const d = new Date(s), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); };
const reqId = () => (crypto as any).randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const me = () => { if (import.meta.env.VITE_DEMO_MODE === 'true') return 'admin-demo'; try { const t = JSON.parse(localStorage.getItem('tubarao_auth') || '{}').accessToken; return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).id as string; } catch { return ''; } };

/** O que o WhatsApp confirmou desta mensagem. Aceita não é entregue. */
const SITUACAO: Record<string, string> = { READ: 'Lida', DELIVERED: 'Entregue', SENT: 'Aceita', PENDING: 'Enviando', FAILED: 'Não enviada', UNKNOWN: 'A confirmar' };
/** Passou do tempo máximo de resposta e ninguém confirmou (servidor reiniciado no meio, por exemplo): não está mais "enviando". */
const situacaoDe = (m: Msg) => (m.origin === 'HUMANO' && m.status === 'PENDING' && m.externalId.startsWith('local:') && Date.now() - +new Date(m.timestamp) > 90000 ? 'UNKNOWN' : m.status);
// Detalhes da investigação. O texto das mensagens nunca entra aqui.
const TIPO: Record<string, string> = { text: 'Texto', image: 'Foto', video: 'Vídeo', audio: 'Áudio', document: 'Documento', sticker: 'Figurinha', view_once: 'Visualização única' };
const ACAO: Record<string, string> = { WA_ASSUME: 'assumiu', WA_RETURN_TO_AI: 'devolveu para IA', WA_TRANSFER: 'transferiu', WA_RELEASE: 'liberou para a fila', WA_CLOSE: 'finalizou', WA_REOPEN: 'reabriu', WA_HUMAN_REQUESTED: 'cliente pediu humano', WA_LINK_CUSTOMER: 'vinculou cliente', WA_UNLINK_CUSTOMER: 'desvinculou', WA_MESSAGE_SENT: 'enviou mensagem' };
const daMensagem = (m: Msg) => (): DaTela => ({
  titulo: m.fromMe ? `Mensagem enviada: ${ORIGIN[m.origin] || m.origin}` : 'Mensagem recebida', valor: m.fromMe ? SITUACAO[situacaoDe(m)] || 'A confirmar' : 'Recebida',
  definicao: m.fromMe ? 'Aceita quer dizer que o WhatsApp recebeu o envio. Entregue e Lida dependem da confirmação do aparelho do cliente.' : 'Mensagem que chegou ao número da empresa.', fonte: 'Mensagens da conversa (GET /inbox/conversations/:id/messages)', periodo: dataHora(m.timestamp), aviso: 'O texto fica só na conversa e não é copiado para este detalhe.',
  campos: [['Tipo', TIPO[m.type] || 'Outro'], ['Data e hora', dataHora(m.timestamp)], ['Origem', ORIGIN[m.origin] || m.origin], ['Atendente', m.fromMe ? m.senderName : null], ['Importada do histórico', m.imported ? 'Sim' : 'Não'], ['Responde a outra mensagem', m.quotedExternalId ? 'Sim' : 'Não']],
});
const daConversa = (c: Conv) => (): DaTela => ({
  titulo: `Conversa: ${c.customer?.name || c.name || fmtPhone(c.phone) || 'Contato'}`, valor: modeOf(c)?.label || c.mode, definicao: 'Situação do atendimento desta conversa na Central.', fonte: 'Conversas (GET /inbox/conversations)', periodo: 'Posição de agora', aviso: 'O texto das mensagens não é copiado para este detalhe.',
  campos: [['Número', c.line === 'buttons' ? 'Botões' : 'Principal'], ['Responsável', c.operatorName || 'Sem responsável'], ['Não lidas', c.unreadCount], ['Última mensagem', dataHora(c.lastMessageAt)], ['Quem falou por último', c.lastMessageFromMe == null ? null : c.lastMessageFromMe ? 'Empresa' : 'Cliente'], ['Etiquetas', (c.tags || []).map(t => t.name).join(', ')], ['Cliente vinculado', c.customer ? (c.customer.confirmed ? 'Sim' : 'A conferir') : 'Não'], ['Arquivada', c.archived ? 'Sim' : 'Não']],
});
function StatusIcon({ s }: { s: string }) {
  if (s === 'READ') return <CheckCheck size={14} className="text-sinal-sky-400" aria-label="Lida" />;
  if (s === 'DELIVERED') return <CheckCheck size={14} className="text-z-secundario" aria-label="Entregue" />;
  if (s === 'SENT') return <Check size={14} className="text-z-secundario" aria-label="Enviada" />;
  if (s === 'PENDING') return <Clock size={13} className="text-z-secundario" aria-label="Enviando" />;
  if (s === 'FAILED') return <AlertTriangle size={14} className="text-sinal-red-400" aria-label="Falha" />;
  return <span className="text-[10px] text-z-apagado" aria-label="Status desconhecido">?</span>;
}

export function WhatsAppInbox() {
  const caps = useCapacidades(), com360 = caps.cliente || caps.promessas;
  const [params] = useSearchParams();
  const antes = useRef(estadoInbox.ler()).current; // null com a chave desligada
  const [filter, setFilter] = useState(antes?.filter || 'all');
  const [line, setLine] = useState(antes?.line || '');
  const [tag, setTag] = useState(antes?.tag || '');
  const [tags, setTags] = useState<TagT[]>([]);
  const [q, setQ] = useState(antes?.q || '');
  const [convs, setConvs] = useState<Conv[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [sel, setSel] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [view, setView] = useState<'list' | 'chat' | 'info'>('list'); // celular
  const [panel, setPanel] = useState(antes?.panel ?? true); // desktop
  const [janela, setJanela] = useState<JanelaPromessa>(null);
  const [rt, setRt] = useState<'online' | 'reconnecting' | 'polling'>('reconnecting');
  const [health, setHealth] = useState<any>(null);
  const [dash, setDash] = useState<any>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sound, setSound] = useState(() => { try { return localStorage.getItem('inbox_sound') !== 'off'; } catch { return true; } });
  const selRef = useRef<Conv | null>(null); selRef.current = sel;
  const myId = useMemo(me, []);
  const vez = useRef(0), semLeitura = useRef(''), listaRef = useRef<HTMLUListElement>(null), rolagem = useRef(antes?.rolagem || 0);

  const loadConvs = useCallback(async (append = false) => {
    const { data } = await api.get<any>(`/inbox/conversations?filter=${filter}${line ? `&line=${line}` : ''}${tag ? `&tag=${tag}` : ''}${q ? `&q=${encodeURIComponent(q)}` : ''}${append && nextBefore ? `&before=${encodeURIComponent(nextBefore)}` : ''}`);
    if (!data) return;
    setConvs(prev => append ? [...prev, ...data.items.filter((i: Conv) => !prev.some(p => p.id === i.id))] : data.items);
    setNextBefore(data.nextBefore);
  }, [filter, line, tag, q, nextBefore]);
  const loadMeta = useCallback(async () => {
    const [h, d] = await Promise.all([api.get<any>('/inbox/health'), api.get<any>('/inbox/dashboard')]);
    if (h.data) setHealth(h.data); if (d.data) setDash(d.data);
  }, []);

  useEffect(() => { const t = setTimeout(() => loadConvs(false), q ? 300 : 0); return () => clearTimeout(t); }, [filter, line, tag, q]);
  const loadTags = useCallback(async () => { const { data } = await api.get<any>('/inbox/tags'); if (data) setTags(data.items); }, []);
  useEffect(() => { loadTags(); }, [loadTags]);
  useEffect(() => { loadMeta(); const t = setInterval(loadMeta, 60000); return () => clearInterval(t); }, [loadMeta]);

  const upsertConv = (c: Conv) => setConvs(prev => {
    const rest = prev.filter(p => p.id !== c.id);
    const merged = { ...(prev.find(p => p.id === c.id) || {}), ...c } as Conv;
    return [merged, ...rest].sort((a, b) => +new Date(b.lastMessageAt || 0) - +new Date(a.lastMessageAt || 0));
  });
  const upsertMsg = (m: Msg, replaces?: string) => setMsgs(prev => {
    if (selRef.current?.id !== m.conversationId) return prev;
    const rest = prev.filter(p => p.id !== m.id && p.id !== replaces);
    return [...rest, m].sort((a, b) => +new Date(a.timestamp) - +new Date(b.timestamp));
  });

  const beep = () => { if (!sound) return; try { const ctx = new (window.AudioContext || (window as any).webkitAudioContext)(); const o = ctx.createOscillator(); o.frequency.value = 880; o.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.12); } catch { /* sem áudio */ } };
  const notify = (title: string) => { setToast(title); setTimeout(() => setToast(null), 5000); };

  useEffect(() => connectInbox(ev => {
    if (ev.type === 'promise.changed') { promessaMudou(ev); return; }
    if (ev.type === 'sync') { (ev.conversations || []).forEach((c: Conv) => upsertConv(c)); (ev.messages || []).forEach((m: Msg) => upsertMsg(m)); return; }
    if (ev.type === 'conversation.created' || ev.type === 'conversation.updated') {
      // Evento leve: dados de vínculo/operador vêm do servidor ao reabrir a conversa.
      setConvs(prev => { const old = prev.find(p => p.id === ev.conversation.id); return old || ev.type === 'conversation.created' ? [{ ...(old || { customer: null, operatorName: null }), ...ev.conversation }, ...prev.filter(p => p.id !== ev.conversation.id)].sort((a, b) => +new Date(b.lastMessageAt || 0) - +new Date(a.lastMessageAt || 0)) : [ev.conversation, ...prev]; });
      if (selRef.current?.id === ev.conversation.id) setSel(s => s ? { ...s, ...ev.conversation } : s);
    }
    if (ev.type === 'message.created' || ev.type === 'message.updated' || ev.type === 'message.status') {
      upsertMsg(ev.message, ev.replaces);
      if (ev.type === 'message.created' && !ev.message.fromMe && !ev.message.imported) {
        if (selRef.current?.id === ev.conversationId && document.visibilityState === 'visible' && semLeitura.current !== ev.conversationId) api.post(`/inbox/conversations/${ev.conversationId}/read`, {});
        else beep();
      }
    }
    if (ev.type === 'notify.human_requested') { beep(); notify(`🙋 ${ev.name || 'Um cliente'} pediu atendimento humano`); }
    if (ev.type === 'conversation.assigned' && ev.assignedTo === myId) { beep(); notify(`↪ ${ev.by} transferiu uma conversa para você`); }
    if (ev.type === 'notify.send_failed') notify('⚠️ Uma mensagem não foi enviada');
    if (ev.type === 'instance.connection') { setHealth((h: any) => ({ ...(h || {}), state: ev.state })); if (ev.state !== 'open') notify('⚠️ WhatsApp da empresa desconectado'); }
  }, setRt), [myId, sound]);

  const open = async (c: Conv, marcar = true) => {
    const pedido = ++vez.current; semLeitura.current = marcar ? '' : c.id;
    setSel(c); setView('chat'); setMsgs([]); setJanela(null);
    const [m, full] = await Promise.all([api.get<any>(`/inbox/conversations/${c.id}/messages?limit=50`), api.get<any>(`/inbox/conversations/${c.id}`)]);
    const lida = !!c.unreadCount && marcar, zerar = () => { if (lida) setConvs(prev => prev.map(p => p.id === c.id ? { ...p, unreadCount: 0 } : p)); };
    if (lida) api.post(`/inbox/conversations/${c.id}/read`, {});
    if (pedido !== vez.current) { zerar(); return; } // outra conversa foi aberta enquanto esta carregava
    if (m.data) { setMsgs(m.data.items); setHasMore(m.data.hasMore); }
    if (full.data) { setSel(full.data.conversation); upsertConv(full.data.conversation); }
    zerar(); // depois do dado lido antes da marcação
  };
  // Volta de outra tela ou atalho da Central: reabre sem marcar como lida.
  const alvo = params.get('conversa');
  useEffect(() => {
    const id = caps.whatsapp || com360 || caps.central ? alvo || antes?.selId : null;
    if (!id) return;
    let vivo = true; const pedido = vez.current;
    api.get<any>(`/inbox/conversations/${encodeURIComponent(id)}`).then(({ data }) => { if (!vivo || pedido !== vez.current) return; // a pessoa já abriu outra
      if (!data) { if (alvo) notify('⚠️ Esta conversa não está disponível'); return; } open(data.conversation, false); if (!alvo && antes) setView(antes.view); });
    return () => { vivo = false; };
  }, [alvo]);
  useEffect(() => { if (rolagem.current && convs.length && listaRef.current) { listaRef.current.scrollTop = rolagem.current; rolagem.current = 0; } }, [convs]);
  const agora = useRef({ filter, line, tag, q, selId: null as string | null, view, panel }); agora.current = { filter, line, tag, q, selId: sel?.id || null, view, panel };
  useEffect(() => { const ul = listaRef.current; return () => estadoInbox.guardar({ ...agora.current, rolagem: ul?.scrollTop || 0 }); }, []);
  const older = async () => {
    if (!sel || !msgs.length) return;
    const pedido = vez.current;
    const { data } = await api.get<any>(`/inbox/conversations/${sel.id}/messages?limit=50&before=${encodeURIComponent(msgs[0].timestamp)}`);
    if (data && pedido === vez.current) { setMsgs(prev => [...data.items, ...prev]); setHasMore(data.hasMore); }
  };
  const act = async (path: string, body: any = {}) => {
    if (!sel) return;
    const { data, error } = await api.post<any>(`/inbox/conversations/${sel.id}/${path}`, { version: sel.version, ...body });
    if (error) { notify(`⚠️ ${errMsg(error)}`); const r = await api.get<any>(`/inbox/conversations/${sel.id}`); if (r.data) setSel(r.data.conversation); return; }
    setSel(s => s ? { ...s, ...data.conversation } : s); upsertConv({ ...sel, ...data.conversation });
  };

  const instOk = !health || health.state === 'open';
  // Com a Operação 360: três colunas só quando cabem; em tablet, lista e conversa, com a ficha no lugar da conversa. Desligada: layout de antes.
  const amplo = caps.whatsapp || com360;
  const coluna = amplo ? {
    lista: `${view === 'list' ? 'flex' : 'hidden'} lg:flex w-full lg:w-[360px]`,
    chat: view === 'chat' ? 'flex' : view === 'info' ? 'hidden min-[1360px]:flex' : 'hidden lg:flex',
    ficha: `${view === 'info' ? 'flex' : 'hidden'} ${panel ? 'min-[1360px]:flex' : 'min-[1360px]:hidden'} w-full min-w-0 lg:w-auto lg:flex-1 min-[1360px]:w-[330px] min-[1360px]:flex-none`,
  } : {
    lista: `${view === 'list' ? 'flex' : 'hidden'} md:flex w-full md:w-[340px] lg:w-[360px]`,
    chat: `${view === 'chat' ? 'flex' : 'hidden'} md:flex`,
    ficha: `${view === 'info' ? 'flex' : 'hidden'} ${panel ? 'lg:flex' : ''} w-full lg:w-[340px] shrink-0`,
  };
  return (
    <div data-tb-ctx={`admin.ia.conversations.${sel ? (com360 ? 'atendimento-360' : 'atendimento') : 'lista'}`} className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-z-divisoria bg-z-poco-suave text-tinta">
      {/* Barra de estado */}
      <div className="flex flex-wrap items-center gap-2 border-b border-z-divisoria px-3 py-2 text-xs">
        <span {...cartao('admin.central.conexao', () => ({
          titulo: 'Conexão do WhatsApp da empresa', valor: health?.state === 'open' ? 'Conectado' : health?.state === 'unreachable' ? 'Sem resposta' : health?.state === 'connecting' ? 'Reconectando' : health ? 'Desconectado' : 'Ainda não consultado', definicao: 'Estado do número da empresa no serviço de WhatsApp. Desconectado, mensagens novas não chegam e envios falham.', fonte: 'Saúde da Central (GET /inbox/health)', periodo: 'Consultado a cada 60 segundos',
          campos: [['Última recebida', dataHora(health?.lastInboundAt)], ['Última enviada', dataHora(health?.lastOutboundAt)], ['Último aviso do WhatsApp', health?.lastWebhookAt ? dataHora(health.lastWebhookAt) : 'Nenhum desde o último reinício'], ['Painéis conectados', health?.realtimeClients]],
        }))} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 ${instOk ? 'bg-sinal-green-900/50 text-sinal-green-200' : 'bg-sinal-red-900/60 text-sinal-red-200'}`}>{instOk ? <Wifi size={12} /> : <WifiOff size={12} />} WhatsApp {health?.state === 'open' ? 'conectado' : health?.state === 'unreachable' ? 'sem resposta' : health ? (health.state === 'connecting' ? 'reconectando' : 'desconectado') : '…'}</span>
        <span className={`rounded-full px-2 py-1 ${rt === 'online' ? 'bg-z-apoio text-sinal-green-300' : 'bg-z-apoio text-sinal-amber-300'}`}>{rt === 'online' ? 'Tempo real ativo' : rt === 'polling' ? 'Atualizando a cada 45 s' : 'Reconectando…'}</span>
        {dash && <span {...cartao('admin.central.hoje', () => ({
          titulo: 'Movimento da Central', valor: `${dash.receivedToday} recebidas, ${dash.sentToday} enviadas`, definicao: 'Mensagens de hoje e situação atual das conversas, somando todos os números da empresa.', fonte: 'Painel da Central (GET /inbox/dashboard)', periodo: 'Mensagens: hoje. Conversas: posição de agora', exclui: ['Mensagens importadas do histórico, nas recebidas e enviadas'],
          aviso: 'O filtro de número e de etiqueta não muda estes totais. Hoje começa à meia-noite do relógio do servidor. A lista não vem junto: use os filtros Aguardando, Humano e Não lidas para ver as conversas.',
          campos: [['Recebidas hoje', dash.receivedToday], ['Enviadas hoje', dash.sentToday], ['Falhas hoje', dash.failed], ['Conversas aguardando atendente', dash.waiting], ['Conversas com humano', dash.human], ['Conversas não lidas', dash.unread]],
        }))} className="text-z-secundario hidden sm:inline">Hoje: {dash.receivedToday} recebidas · {dash.sentToday} enviadas · {dash.waiting} aguardando · {dash.human} com humano{dash.failed ? ` · ${dash.failed} falhas` : ''}</span>}
        <label className="ml-auto inline-flex items-center gap-1 text-z-secundario"><input type="checkbox" checked={sound} onChange={e => { setSound(e.target.checked); try { localStorage.setItem('inbox_sound', e.target.checked ? 'on' : 'off'); } catch { /* ok */ } }} /> Som</label>
      </div>
      {!instOk && <div role="alert" className="bg-sinal-red-900/40 px-3 py-2 text-sm text-sinal-red-200">O WhatsApp da empresa está desconectado: mensagens novas não chegam e envios vão falhar. Verifique a conexão em Configurações do WhatsApp.</div>}
      {toast && <div role="status" className="bg-acento px-3 py-2 text-sm font-semibold text-base-sobre-destaque">{toast}</div>}

      <div className="flex min-h-0 flex-1">
        {/* Coluna 1 — conversas */}
        <aside className={`${coluna.lista} shrink-0 flex-col border-r border-z-divisoria min-h-0`} aria-label="Conversas">
          <div data-tb-tour="admin.conversas.filtros" className="space-y-2 border-b border-z-divisoria p-2">
            <div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar nome, telefone ou mensagem" aria-label="Buscar conversas" className="w-full min-h-[44px] rounded-lg border border-z-campo-700 bg-base-campo pl-9 pr-3 text-base outline-none focus:border-acento-foco" /></div>
            <div className="flex gap-2">
              <select aria-label="Número" value={line} onChange={e => setLine(e.target.value)} className="alvo-filtro flex-1 rounded-lg border border-z-campo-700 bg-base-campo px-2 text-sm">{LINES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <select aria-label="Etiqueta" value={tag} onChange={e => setTag(e.target.value)} className="alvo-filtro flex-1 rounded-lg border border-z-campo-700 bg-base-campo px-2 text-sm"><option value="">Todas as etiquetas</option>{tags.map(t => <option key={t.id} value={t.id}>{t.name} ({t.count || 0})</option>)}</select>
            </div>
            <div className="flex gap-1 overflow-x-auto pb-1" role="tablist">
              {[...FILTERS, ...(caps.whatsapp ? FILTROS_360.filter(f => caps[f[2]]) : [])].map(([k, l]) => <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} className={`alvo-filtro shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${filter === k ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-tinta-300'}`}>{l}{k === 'waiting' && dash?.waiting ? ` (${dash.waiting})` : ''}{k === 'unread' && dash?.unread ? ` (${dash.unread})` : ''}</button>)}
            </div>
          </div>
          <ul ref={listaRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {convs.map(c => (
              <li key={c.id}>
                <button onClick={() => open(c)} className={`flex w-full gap-3 border-b border-z-linha px-3 py-3 text-left hover:bg-z-cartao ${sel?.id === c.id ? 'bg-z-cartao' : ''}`}>
                  <Avatar c={c} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2"><span className="truncate font-semibold">{c.customer?.name || c.name || fmtPhone(c.phone) || 'Contato'}</span><span className={`shrink-0 text-xs ${c.unreadCount ? 'text-sinal-green-400' : 'text-z-apagado'}`}>{when(c.lastMessageAt)}</span></div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm text-z-secundario">{c.lastMessageFromMe ? '↗ ' : ''}{c.lastMessagePreview}</span>
                      {c.unreadCount > 0 && <span className="shrink-0 rounded-full bg-sinal-green-600 px-2 text-xs font-bold text-white" aria-label={`${c.unreadCount} não lidas`}>{c.unreadCount}</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1 text-[11px]">
                      {c.line === 'buttons' && <span className="rounded bg-sinal-sky-950 px-1.5 text-sinal-sky-300">🤖 Botões</span>}
                      <span className={`rounded px-1.5 ${modeOf(c)?.cls}`}>{modeOf(c)?.label}</span>
                      {caps.whatsapp && c.mode === 'HUMAN_ACTIVE' && c.lastMessageFromMe === false && <span className="rounded bg-sinal-red-950 px-1.5 text-sinal-red-200">Aguardando resposta</span>}
                      {(c.tags || []).map(t => <span key={t.id} className="rounded px-1.5 text-black" style={{ background: t.color }}>{t.name}</span>)}
                      {c.operatorName && <span className="rounded bg-z-apoio px-1.5 text-z-tinta-300">{c.operatorName}</span>}
                      {c.customer && <span className="rounded bg-z-apoio px-1.5 text-acento-ouro">{c.customer.isLegacy ? 'Cliente antigo' : 'Cliente'}{c.customer.confirmed ? '' : ' ?'}</span>}
                    </div>
                  </div>
                </button>
              </li>
            ))}
            {!convs.length && <li className="p-6 text-center text-sm text-z-apagado">Nenhuma conversa neste filtro. {filter === 'all' && 'Use “Sincronizar histórico” para importar conversas antigas.'}</li>}
            {nextBefore && <li><button onClick={() => loadConvs(true)} className="w-full p-3 text-sm text-z-secundario">Carregar mais</button></li>}
          </ul>
        </aside>

        {/* Coluna 2 — conversa */}
        <section className={`${coluna.chat} min-w-0 flex-1 flex-col min-h-0`} aria-label="Conversa">
          {sel ? <Chat key={sel.id} conv={sel} allTags={tags} onTagsChanged={loadTags} msgs={msgs} hasMore={hasMore} onOlder={older} myId={myId} act={act} onBack={() => setView('list')} onInfo={() => { setView('info'); setPanel(true); }} panel={panel} togglePanel={() => setPanel(p => !p)} onSent={upsertMsg} notify={notify} numero={health?.state} onVerificar={loadMeta}
              amplo={amplo} faixa={com360 && caps.promessas ? <Protegido><FaixaPromessas conversaId={sel.id} versao={vinculoDe(sel)} onVer={(ver: any) => setJanela({ ver })} /></Protegido> : null}
              onPrometer={caps.promessas ? m => setJanela({ nova: { mensagem: { id: m.id, texto: m.text, em: m.timestamp } } }) : undefined} />
            : <div className="flex flex-1 items-center justify-center p-6 text-center text-z-apagado">Selecione uma conversa à esquerda.<br />As novas mensagens aparecem aqui sozinhas.</div>}
        </section>

        {/* Coluna 3 — ficha */}
        {sel && <aside className={`${coluna.ficha} flex-col border-l border-z-divisoria min-h-0`} aria-label="Ficha do contato">
          <ContactPanel key={sel.id} conv={sel} onBack={() => setView('chat')} onLinked={c => { setSel(c); upsertConv(c); }} onJanela={com360 ? setJanela : undefined} />
        </aside>}
      </div>
      {sel && janela && <Protegido><JanelasPromessa key={sel.id} alvo={{ conversaId: sel.id }} versao={vinculoDe(sel)} janela={janela} setJanela={setJanela} origem="CONVERSA" /></Protegido>}
    </div>
  );
}

function Avatar({ c }: { c: Conv }) {
  const [bad, setBad] = useState(false);
  return c.profilePicUrl && !bad ? <img src={c.profilePicUrl} alt="" onError={() => setBad(true)} className="h-11 w-11 shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" />
    : <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-acento to-acento-yellow-700 font-bold text-base-sobre-destaque">{(c.customer?.name || c.name || '?').charAt(0).toUpperCase()}</div>;
}

function Chat({ conv, allTags, onTagsChanged, msgs, hasMore, onOlder, myId, act, onBack, onInfo, panel, togglePanel, onSent, notify, amplo, faixa, onPrometer, numero, onVerificar }: { numero?: string; onVerificar: () => Promise<void>; amplo?: boolean; faixa?: React.ReactNode; onPrometer?: (m: Msg) => void; conv: Conv; allTags: TagT[]; onTagsChanged: () => void; msgs: Msg[]; hasMore: boolean; onOlder: () => void; myId: string; act: (p: string, b?: any) => void; onBack: () => void; onInfo: () => void; panel: boolean; togglePanel: () => void; onSent: (m: Msg, r?: string) => void; notify: (s: string) => void }) {
  const { whatsapp } = useCapacidades();
  const [text, setText] = useState(() => rascunho.ler(conv.id));
  useEffect(() => { rascunho.guardar(conv.id, text); }, [conv.id, text]);
  const incerto = useEnvioIncerto(conv.id);
  // O envio começou antes de a conversa ser reaberta e terminou agora: some o texto se saiu, continua se foi recusado.
  const envioAnterior = useRef(incerto);
  useEffect(() => {
    const antes = envioAnterior.current; envioAnterior.current = incerto;
    if (antes?.emCurso && !incerto && !rascunho.ler(conv.id)) setText(t => (t === antes.payload.text ? '' : t));
  }, [incerto]);
  const travado = useRef(false); // o segundo clique pode chegar antes de a tela atualizar
  const [sending, setSending] = useState(false);
  const [quote, setQuote] = useState<Msg | null>(null);
  const [showEmoji, setShowEmoji] = useState(false);
  const [quick, setQuick] = useState<any[] | null>(null);
  const [transfer, setTransfer] = useState<any[] | null>(null);
  const [tagMenu, setTagMenu] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [rec, setRec] = useState<{ mr: MediaRecorder; chunks: Blob[]; start: number } | null>(null);
  const [audio, setAudio] = useState<{ blob: Blob; url: string; mime: string } | null>(null);
  const bottom = useRef<HTMLDivElement>(null); const fileRef = useRef<HTMLInputElement>(null);
  const lastCount = useRef(0);
  useEffect(() => { if (msgs.length > lastCount.current) bottom.current?.scrollIntoView({ block: 'end' }); lastCount.current = msgs.length; }, [msgs.length]);

  // A faixa de promessas e o teclado do celular encolhem a conversa: quem estava no fim continua vendo a última mensagem.
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = area.current; if (!whatsapp || !el || typeof ResizeObserver === 'undefined') return;
    let h = el.clientHeight;
    const o = new ResizeObserver(() => { const noFim = el.scrollHeight - el.scrollTop - h < 80; h = el.clientHeight; if (noFim) el.scrollTop = el.scrollHeight; });
    o.observe(el); return () => o.disconnect();
  }, [whatsapp]);

  const mine = conv.mode === 'HUMAN_ACTIVE' && conv.assignedTo === myId;
  const other = conv.mode === 'HUMAN_ACTIVE' && conv.assignedTo && conv.assignedTo !== myId;
  const desconectado = whatsapp && ['close', 'closed', 'connecting'].includes(numero || ''); // antes de tentar: nada sai e o texto fica

  const marcarIncerto = (e: typeof incerto) => envioIncerto.guardar(conv.id, e);
  /** Enviado: some o texto daqui e do rascunho guardado, mesmo se a conversa já não estiver na tela. */
  const enviado = (texto?: string) => { if (texto && rascunho.ler(conv.id) === texto) rascunho.guardar(conv.id, ''); setText(t => (whatsapp && t !== texto ? t : '')); };
  const send = async (payload: { text?: string; media?: any; quotedExternalId?: string }, repetir?: string) => {
    if (sending || travado.current || desconectado || (incerto && !repetir)) return;
    travado.current = true; setSending(true);
    const clientRequestId = repetir || reqId();
    const guardado = { clientRequestId, payload: { quotedExternalId: quote?.externalId, ...payload } };
    marcarIncerto({ ...guardado, emCurso: true });
    const { data, error } = await api.post<any>(`/inbox/conversations/${conv.id}/send`, { quotedExternalId: quote?.externalId, ...payload, clientRequestId });
    travado.current = false; setSending(false);
    // Sem resposta nenhuma do servidor: pode ter saído. Consulta antes de oferecer outra tentativa; nunca reenvia sozinho.
    if (whatsapp && typeof error === 'string') { marcarIncerto(guardado); return false; }
    if (!error && payload.text && rascunho.ler(conv.id) === payload.text) rascunho.guardar(conv.id, ''); // antes do aviso abaixo
    marcarIncerto(null);
    if (data?.message) onSent(data.message);
    if (data?.warning) notify(`⚠️ ${data.warning}`);
    if (error) { notify(`⚠️ ${errMsg(error)}`); return false; }
    setQuote(null);
    return true;
  };
  const consultar = async () => {
    const { data } = await api.get<any>(`/inbox/conversations/${conv.id}/messages?limit=50`);
    if (!data) { notify('⚠️ Ainda sem conexão com o servidor'); return; }
    data.items.forEach((m: Msg) => onSent(m));
    if (!incerto) return;
    const achada = data.items.find((m: Msg) => m.clientRequestId === incerto.clientRequestId);
    if (achada) { marcarIncerto(null); enviado(incerto.payload.text); } else marcarIncerto({ ...incerto, naoRecebido: true });
  };
  const submit = async (e?: React.FormEvent) => { e?.preventDefault(); if (!text.trim() || incerto || desconectado) return; if (await send({ text })) enviado(text); };

  const toB64 = (blob: Blob) => new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = ko; r.readAsDataURL(blob); });
  const onFile = async (f?: File) => {
    if (!f || incerto || desconectado) { if (fileRef.current) fileRef.current.value = ''; return; }
    if (f.size > 16 * 1024 * 1024) { notify('⚠️ Arquivo acima de 16 MB'); return; }
    const kind = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'document';
    const saiu = await send({ text, media: { base64: await toB64(f), mimetype: f.type || 'application/octet-stream', fileName: f.name, kind } });
    if (saiu || !whatsapp) enviado(text); if (fileRef.current) fileRef.current.value = '';
  };
  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => (window as any).MediaRecorder?.isTypeSupported?.(t)) || '';
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      mr.ondataavailable = e => e.data.size && chunks.push(e.data);
      mr.onstop = () => { stream.getTracks().forEach(t => t.stop()); const blob = new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' }); setAudio({ blob, url: URL.createObjectURL(blob), mime: blob.type }); };
      mr.start(); setRec({ mr, chunks, start: Date.now() });
    } catch { notify('⚠️ Sem acesso ao microfone'); }
  };
  const stopRec = () => { rec?.mr.stop(); setRec(null); };
  const sendAudio = async () => { if (!audio) return; if (await send({ media: { base64: await toB64(audio.blob), mimetype: audio.mime.split(';')[0], fileName: 'audio', kind: 'audio' } })) { URL.revokeObjectURL(audio.url); setAudio(null); } };
  const openQuick = async () => { const { data } = await api.get<any>('/inbox/quick-replies'); setQuick(data?.items || []); };
  const fill = (body: string) => { const n = conv.customer?.name || conv.name || ''; setText(body.replace(/\{nome\}/g, n).replace(/\{primeiro_nome\}/g, n.split(' ')[0]).replace(/\{app\}/g, 'https://www.tubaraoemprestimo.com.br')); setQuick(null); };
  const openTransfer = async () => { const { data } = await api.get<any>('/inbox/operators'); setTransfer((data?.items || []).filter((o: any) => o.id !== conv.assignedTo)); };
  const byExt = useMemo(() => new Map(msgs.map(m => [m.externalId, m])), [msgs]);
  const hora = (s: string) => new Date(s).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  /** Confirmação que chegou por outro caminho: mesmo texto, depois da tentativa. É pista para a pessoa conferir, não junta sozinho. */
  const igual = (m: Msg) => (m.text ? msgs.find(o => o.id !== m.id && o.fromMe && o.text === m.text && ['SENT', 'DELIVERED', 'READ'].includes(o.status) && +new Date(o.timestamp) >= +new Date(m.timestamp) - 5000 && +new Date(o.timestamp) - +new Date(m.timestamp) < 600000) : undefined);

  let lastDay = '';
  return (
    <>
      <header className="flex items-center gap-2 border-b border-z-divisoria px-2 py-2" style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
        <button onClick={onBack} aria-label="Voltar para conversas" className={`${amplo ? 'lg:hidden' : 'md:hidden'} flex h-11 w-11 items-center justify-center rounded-lg bg-z-cartao`}><ChevronLeft /></button>
        <button onClick={onInfo} className={`flex min-w-0 flex-1 items-center gap-2 text-left ${amplo ? 'min-[1360px]:pointer-events-none' : 'lg:pointer-events-none'}`}>
          <Avatar c={conv} />
          <span className="min-w-0"><span className="block truncate font-semibold">{conv.customer?.name || conv.name || fmtPhone(conv.phone) || 'Contato'}</span>
            <span className="block truncate text-xs text-z-secundario">{fmtPhone(conv.phone) || 'Identificador privado do WhatsApp'} · {conv.line === 'buttons' && <span className="rounded bg-sinal-sky-950 px-1 text-sinal-sky-300">🤖 Botões</span>} <span className={`rounded px-1 ${modeOf(conv)?.cls}`}>{modeOf(conv)?.label}</span>{conv.operatorName ? ` · ${conv.operatorName}` : ''}</span></span>
        </button>
        {amplo && <button onClick={onInfo} className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg bg-z-cartao px-3 text-sm font-semibold min-[1360px]:hidden"><User size={16} aria-hidden="true" /> Ficha</button>}
        <button onClick={togglePanel} aria-label={panel ? 'Fechar ficha' : 'Abrir ficha'} className={`hidden ${amplo ? 'min-[1360px]:flex' : 'lg:flex'} h-10 w-10 items-center justify-center rounded-lg bg-z-cartao`}>{panel ? <PanelRightClose size={18} /> : <PanelRightOpen size={18} />}</button>
      </header>

      {faixa}
      <EvolutionPilot key={conv.id} id={conv.id} mine={mine} phone={conv.phone}/>
      {/* Ações de atendimento */}
      <div data-tb-tour="admin.conversas.modo" className="flex gap-2 overflow-x-auto border-b border-z-divisoria px-2 py-2 text-sm">
        {conv.mode !== 'HUMAN_ACTIVE' && conv.mode !== 'CLOSED' && <Btn onClick={() => act('assume')} cls="bg-acento text-base-sobre-destaque"><UserCheck size={16} /> Assumir atendimento</Btn>}
        {other && <span className="shrink-0 self-center rounded bg-sinal-amber-900/50 px-2 py-1 text-sinal-amber-200">Em atendimento por {conv.operatorName}</span>}
        {conv.mode === 'HUMAN_ACTIVE' && conv.line !== 'buttons' && <Btn onClick={() => act('return-ai')}><Bot size={16} /> Devolver para IA</Btn>}
        {conv.line === 'buttons' && !(conv.mode === 'AI_ACTIVE' && conv.botAi) && conv.mode !== 'CLOSED' && <Btn onClick={() => act('bot-mode', { mode: 'ai' })}><Bot size={16} /> Passar para IA</Btn>}
        {conv.line === 'buttons' && !(conv.mode === 'AI_ACTIVE' && !conv.botAi) && conv.mode !== 'CLOSED' && <Btn onClick={() => act('bot-mode', { mode: 'bot' })}><MousePointerClick size={16} /> Voltar para o bot</Btn>}
        <Btn onClick={() => setTagMenu(v => !v)}><Tag size={16} /> Etiquetas{conv.tags?.length ? ` (${conv.tags.length})` : ''}</Btn>
        {conv.mode === 'HUMAN_ACTIVE' && <Btn onClick={openTransfer}><ArrowRightLeft size={16} /> Transferir</Btn>}
        {conv.mode === 'HUMAN_ACTIVE' && <Btn onClick={() => act('release')}><User size={16} /> Liberar para a fila</Btn>}
        {conv.mode !== 'CLOSED' ? <Btn onClick={() => act('close')}><Archive size={16} /> Finalizar</Btn> : <Btn onClick={() => act('reopen')} cls="bg-acento text-base-sobre-destaque"><RotateCcw size={16} /> Reabrir</Btn>}
      </div>

      {tagMenu && (
        <div className="flex flex-wrap items-center gap-2 border-b border-z-divisoria bg-z-cartao/60 px-3 py-2" role="group" aria-label="Etiquetas da conversa">
          {allTags.map(t => { const on = (conv.tags || []).some(x => x.id === t.id); return (
            <button key={t.id} aria-pressed={on} onClick={async () => { await act('tags', { tagId: t.id, on: !on }); onTagsChanged(); }}
              className={`rounded-full px-3 py-1 text-xs font-semibold ${on ? 'text-black' : 'bg-z-apoio text-z-tinta-300'}`} style={on ? { background: t.color } : undefined}>{on ? '✓ ' : ''}{t.name}</button>); })}
          <form onSubmit={async e => { e.preventDefault(); const name = newTag.trim(); if (name.length < 2) return; const { error } = await api.post<any>('/inbox/tags', { name }); if (error) notify(`⚠️ ${errMsg(error)}`); setNewTag(''); onTagsChanged(); }} className="flex gap-1">
            <input value={newTag} onChange={e => setNewTag(e.target.value)} placeholder="Nova etiqueta" aria-label="Nova etiqueta" maxLength={40} className="w-36 rounded-lg border border-z-campo-700 bg-base-campo px-2 py-1 text-xs" />
            <button type="submit" className="rounded-lg bg-z-trilho px-2 text-xs">Criar</button>
          </form>
        </div>
      )}
      {conv.line === 'buttons' && <div className="border-b border-z-divisoria bg-sinal-sky-950/40 px-3 py-1.5 text-xs text-sinal-sky-200">Número de botões: o envio é só de texto. {conv.mode === 'AI_ACTIVE' ? (conv.botAi ? 'A IA está respondendo esta conversa.' : 'O bot de botões está respondendo (sem IA).') : 'Bot e IA pausados enquanto o atendente responde.'}</div>}
      <div ref={area} className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain bg-[radial-gradient(circle_at_top,rgb(var(--t-grafico-conversa-a)),rgb(var(--t-grafico-conversa-b)))] px-3 py-3" aria-live="polite">
        {hasMore && <button onClick={onOlder} className="mx-auto mb-2 block rounded-full bg-z-apoio px-4 py-1.5 text-xs text-z-tinta-300">Mensagens anteriores</button>}
        {msgs.map(m => {
          const day = new Date(m.timestamp).toLocaleDateString('pt-BR');
          const sep = day !== lastDay ? (lastDay = day, <div key={`d-${day}`} className="my-2 text-center"><span className="rounded-full bg-z-apoio px-3 py-0.5 text-[11px] text-z-secundario">{day}</span></div>) : null;
          const q = m.quotedExternalId ? byExt.get(m.quotedExternalId) : null;
          return (
            <React.Fragment key={m.id}>
              {sep}
              <div className={`group flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}>
                <div {...corpo('admin.central.mensagem', daMensagem(m))} className={`relative max-w-[85%] md:max-w-[70%] rounded-2xl px-3 py-2 shadow ${m.fromMe ? (m.origin === 'HUMANO' ? 'bg-balao-ouro border border-acento-ouro/40' : 'bg-z-apoio') + ' rounded-br-sm' : 'bg-z-cartao border border-z-divisoria rounded-bl-sm'}`}>
                  {m.fromMe && <p className="mb-0.5 text-[11px] font-semibold text-acento-ouro">{m.origin === 'HUMANO' && m.senderName ? m.senderName : ORIGIN[m.origin] || m.origin}</p>}
                  {(m.quotedExternalId) && <p className="mb-1 border-l-2 border-acento-ouro pl-2 text-xs text-z-secundario line-clamp-2">{q ? (q.text || `[${q.type}]`) : 'Mensagem citada'}</p>}
                  <div onClick={e => e.stopPropagation()}><MediaView m={m} /></div>
                  {m.text && <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">{m.text}</p>}
                  <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-z-apagado">
                    {m.imported && <span title="Importada do histórico">hist.</span>}
                    <span>{new Date(m.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
                    {m.fromMe && <span className="inline-flex items-center gap-1" title={SITUACAO[situacaoDe(m)]}><StatusIcon s={whatsapp ? situacaoDe(m) : m.status} />{whatsapp && m.origin === 'HUMANO' && <span>{SITUACAO[situacaoDe(m)]}</span>}</span>}
                    {onPrometer && !m.fromMe && <button onClick={() => onPrometer(m)} aria-label="Registrar promessa a partir desta mensagem" title="Registrar promessa" className="-my-2 -mr-2 inline-flex h-10 w-10 items-center justify-center rounded-full text-acento-ouro hover:bg-z-apoio"><CalendarClock size={15} /></button>}
                  </div>
                  {m.status === 'FAILED' && <p className="text-xs text-sinal-red-300">{m.error || 'Falha no envio'}</p>}
                  {(whatsapp ? situacaoDe(m) === 'UNKNOWN' && m.fromMe : m.status === 'UNKNOWN' && m.error) && <p className="text-xs text-sinal-amber-300">{whatsapp && <strong>Envio a confirmar. </strong>}{m.error || 'O WhatsApp não confirmou esta mensagem. Ela pode ter saído.'}{whatsapp && igual(m) && <> <strong>Há uma mensagem igual às {hora(igual(m)!.timestamp)}: {SITUACAO[igual(m)!.status]?.toLowerCase()}.</strong> Confira antes de escrever de novo.</>}{whatsapp && <button onClick={consultar} className="ml-1 min-h-[44px] font-semibold underline">Consultar estado</button>}</p>}
                  <VerDetalhes chave="admin.central.mensagem" origem={daMensagem(m)} rotulo={`mensagem de ${dataHora(m.timestamp)}`} className="pointer-events-none absolute -top-9 right-8 bg-z-trilho opacity-0 focus:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100" />
                  <button onClick={() => setQuote(m)} aria-label="Responder citando" className="absolute -top-2 right-1 hidden rounded-full bg-z-trilho p-1 group-hover:block"><Reply size={12} /></button>
                </div>
              </div>
            </React.Fragment>
          );
        })}
        <div ref={bottom} />
      </div>

      {/* Composer */}
      <div className="border-t border-z-divisoria bg-z-poco-suave px-2 pt-2" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
        {other ? <p className="p-2 text-center text-sm text-z-secundario">{conv.operatorName} está atendendo. Peça a transferência para responder.</p> : <>
          {!mine && conv.mode !== 'CLOSED' && <p className="px-1 pb-1 text-xs text-z-secundario">Ao enviar, você assume o atendimento e a IA para nesta conversa.</p>}
          {whatsapp && <p className="truncate px-1 pb-1 text-xs text-z-tinta-300">Para: <strong>{(conv.customer?.confirmed && conv.customer.name) || conv.name || 'Contato'}</strong> · {fmtPhone(conv.phone) || 'número oculto pelo WhatsApp'}</p>}
          {desconectado && <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-sinal-red-900 bg-sinal-red-950/50 px-3 py-2 text-sm text-sinal-red-100"><span className="min-w-0 flex-1"><strong>WhatsApp da empresa desconectado.</strong> Nada foi enviado. O que você escrever fica guardado aqui enquanto o painel estiver aberto.</span><Btn onClick={onVerificar}>Verificar agora</Btn></div>}
          {whatsapp && incerto?.emCurso && !sending && <p role="status" className="mb-2 rounded-lg bg-z-cartao px-3 py-2 text-sm text-z-tinta-300">Envio em andamento. Aguarde a resposta antes de mandar outra mensagem.</p>}
          {whatsapp && incerto && !incerto.emCurso && <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-sinal-amber-700/50 bg-sinal-amber-950/40 px-3 py-2 text-sm text-sinal-amber-200"><span className="min-w-0 flex-1"><strong>{incerto.naoRecebido ? 'O servidor não recebeu.' : 'Envio a confirmar.'}</strong> {incerto.naoRecebido ? 'A mensagem não consta na conversa. Você decide se envia de novo.' : 'A conexão caiu antes da resposta. Consulte antes de tentar outra vez.'}</span><Btn onClick={consultar}>Consultar estado</Btn>{incerto.naoRecebido && <><Btn onClick={async () => { const { payload, clientRequestId } = incerto; if (await send(payload, clientRequestId)) enviado(payload.text); }} cls="bg-acento text-base-sobre-destaque" disabled={sending}>Enviar de novo</Btn><Btn onClick={() => marcarIncerto(null)}>Descartar</Btn></>}</div>}
          {quote && <div className="mb-2 flex items-center justify-between rounded-lg border-l-2 border-acento-ouro bg-z-cartao px-2 py-1 text-xs text-z-tinta-300"><span className="line-clamp-1">Respondendo: {quote.text || `[${quote.type}]`}</span><button onClick={() => setQuote(null)} aria-label="Cancelar citação"><X size={14} /></button></div>}
          {showEmoji && <div className="mb-2 flex flex-wrap gap-1 rounded-lg bg-z-cartao p-2">{EMOJIS.map(e => <button key={e} onClick={() => setText(t => t + e)} className="h-9 w-9 text-xl">{e}</button>)}</div>}
          {quick && <div className="mb-2 max-h-48 overflow-y-auto rounded-lg bg-z-cartao p-1">{quick.length ? quick.map(r => <button key={r.id} onClick={() => fill(r.body)} className="block w-full rounded px-2 py-2 text-left text-sm hover:bg-z-apoio"><b>{r.title}</b><span className="block truncate text-xs text-z-secundario">{r.body}</span></button>) : <p className="p-2 text-xs text-z-apagado">Nenhuma resposta rápida. Cadastre em Configurações da Central.</p>}</div>}
          {transfer && <div className="mb-2 rounded-lg bg-z-cartao p-2 text-sm"><p className="mb-1 text-xs text-z-secundario">Transferir para:</p>{transfer.map(o => <button key={o.id} onClick={() => { act('transfer', { toUserId: o.id }); setTransfer(null); }} className="mr-2 mb-1 rounded bg-z-apoio px-3 py-2">{o.name}</button>)}<button onClick={() => setTransfer(null)} className="text-xs text-z-secundario">Cancelar</button></div>}
          {audio ? (
            <div className="flex items-center gap-2 pb-1"><audio src={audio.url} controls className="h-10 flex-1" /><Btn onClick={() => { URL.revokeObjectURL(audio.url); setAudio(null); }}><X size={16} /></Btn><Btn onClick={sendAudio} cls="bg-sinal-green-700" disabled={sending}><Send size={16} /> Enviar</Btn></div>
          ) : rec ? (
            <div className="flex items-center gap-2 pb-1"><span className="flex-1 animate-pulse text-sm text-sinal-red-300">● Gravando… toque em parar para ouvir antes de enviar</span><Btn onClick={stopRec} cls="bg-sinal-red-700"><Square size={16} /> Parar</Btn></div>
          ) : (
            <form onSubmit={submit} className="flex items-end gap-1 pb-1">
              <IconBtn label="Emojis" onClick={() => setShowEmoji(s => !s)}><Smile size={20} /></IconBtn>
              <IconBtn label="Respostas rápidas" onClick={() => (quick ? setQuick(null) : openQuick())}><Zap size={20} /></IconBtn>
              <IconBtn label="Anexar arquivo" onClick={() => fileRef.current?.click()}><Paperclip size={20} /></IconBtn>
              <input ref={fileRef} type="file" hidden accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip" onChange={e => onFile(e.target.files?.[0])} />
              <textarea value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && window.innerWidth >= 768) { e.preventDefault(); submit(); } }} rows={1} placeholder="Digite uma mensagem" aria-label="Mensagem" className="max-h-32 min-h-[44px] flex-1 resize-none rounded-2xl border border-z-campo-700 bg-base-campo px-3 py-2.5 text-base outline-none focus:border-acento-foco" />
              {text.trim() ? <IconBtn label="Enviar" onClick={() => submit()} gold disabled={sending || !!incerto || desconectado}><Send size={20} /></IconBtn> : <IconBtn label="Gravar áudio" onClick={startRec} gold><Mic size={20} /></IconBtn>}
            </form>
          )}
        </>}
      </div>
    </>
  );
}

function Btn({ children, onClick, cls = 'bg-z-apoio', disabled }: { children: React.ReactNode; onClick: () => void; cls?: string; disabled?: boolean }) {
  return <button onClick={onClick} disabled={disabled} className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 min-h-[40px] font-semibold disabled:opacity-50 ${cls}`}>{children}</button>;
}
function IconBtn({ children, label, onClick, gold, disabled }: { children: React.ReactNode; label: string; onClick: () => void; gold?: boolean; disabled?: boolean }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label} disabled={disabled} className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full disabled:opacity-50 ${gold ? 'bg-acento text-base-sobre-destaque' : 'text-z-tinta-300 hover:bg-z-apoio'}`}>{children}</button>;
}

/** Mídia carregada sob demanda pelo backend autenticado (nada fica guardado no navegador). */
function MediaView({ m }: { m: Msg }) {
  const [url, setUrl] = useState<string | null>(null); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  if (!m.mediaMime || m.type === 'text' || m.type === 'other') return null;
  if (m.type === 'view_once') return <p className="text-xs text-z-secundario">Mensagem de visualização única (abra no celular).</p>;
  if (m.externalId.startsWith('local:') || m.externalId.startsWith('sys:')) return <p className="text-xs text-z-secundario">{m.type === 'audio' ? '🎤 Áudio enviado' : m.mediaName || 'Arquivo enviado'}</p>;
  const load = async () => {
    setBusy(true); setErr('');
    try {
      const token = JSON.parse(localStorage.getItem('tubarao_auth') || '{}').accessToken;
      const r = await fetch(`${getApiBaseUrl()}/inbox/messages/${m.id}/media`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Mídia indisponível');
      setUrl(URL.createObjectURL(await r.blob()));
    } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  if (!url) return <button onClick={load} disabled={busy} className="mb-1 inline-flex items-center gap-2 rounded-lg bg-base-rebaixo/40 px-3 py-2 text-sm">{m.type === 'audio' ? <Play size={16} /> : m.type === 'document' ? <FileText size={16} /> : <Download size={16} />}{busy ? 'Carregando…' : m.type === 'audio' ? 'Ouvir áudio' : m.type === 'image' ? 'Ver foto' : m.type === 'video' ? 'Ver vídeo' : m.type === 'sticker' ? 'Ver figurinha' : (m.mediaName || 'Abrir documento')}{err && <span className="text-xs text-sinal-red-300"> · {err}</span>}</button>;
  if (m.type === 'image' || m.type === 'sticker') return <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="Imagem recebida" className="mb-1 max-h-72 rounded-lg" /></a>;
  if (m.type === 'video') return <video src={url} controls playsInline className="mb-1 max-h-72 rounded-lg" />;
  if (m.type === 'audio') return <audio src={url} controls className="mb-1 w-64 max-w-full" />;
  return <a href={url} download={m.mediaName || 'documento'} className="mb-1 inline-flex items-center gap-2 rounded-lg bg-base-rebaixo/40 px-3 py-2 text-sm underline"><FileText size={16} /> {m.mediaName || 'Baixar documento'}</a>;
}

/** A ficha 360 não abriu: avisa a pessoa e devolve o bloco original de contratos. */
function FichaIndisponivel({ aoFalhar }: { aoFalhar: () => void }) { useEffect(aoFalhar, []); return <ParteIndisponivel />; }
function ContactPanel({ conv, onBack, onLinked, onJanela }: { conv: Conv; onBack: () => void; onLinked: (c: Conv) => void; onJanela?: (j: JanelaPromessa) => void }) {
  const [d, setD] = useState<any>(null); const [search, setSearch] = useState(''); const [found, setFound] = useState<any[]>([]); const [err, setErr] = useState('');
  // O bloco original só cede lugar quando a ficha 360 mostra os contratos deste mesmo cliente. A chave de promessas não o esconde.
  const caps = useCapacidades(), [contratos360, setContratos360] = useState<Contratos360>('carregando');
  const originais = usaContratosOriginais(!!onJanela, caps.cliente, contratos360, !!d?.customer && d.customer.id === vinculoDe(conv));
  const ficha = onJanela ? <Protegido espera={<p className="p-3 text-z-secundario">Carregando a ficha…</p>} falha={<FichaIndisponivel aoFalhar={() => setContratos360('fora')} />}><IdentificarCliente conversaId={conv.id} telefone={conv.phone} versao={vinculoDe(conv)} /><Cliente360 key={conv.id} alvo={{ conversaId: conv.id }} versao={vinculoDe(conv)} onJanela={onJanela} onContratos={setContratos360} contratosOriginais={originais} /></Protegido> : null;
  const load = async () => { const { data } = await api.get<any>(`/inbox/conversations/${conv.id}/contact`); setD(data); };
  useEffect(() => { load(); }, [conv.id, conv.customer?.id]);
  const find = async () => {
    const digits = search.replace(/\D/g, '');
    const { data } = await api.get<any>(`/legacy-clients/lookup?${digits.length === 11 && !search.includes('(') ? `cpf=${digits}` : `phone=${encodeURIComponent(search || conv.phone || '')}`}`);
    setFound(data?.matches || []);
  };
  const link = async (customerId: string | null) => {
    if (customerId && !window.confirm('Confirma que este contato é o titular do cadastro? (Confira nome e CPF com o cliente antes.)')) return;
    const { data, error } = await api.post<any>(`/inbox/conversations/${conv.id}/link`, { customerId });
    if (error) { setErr(errMsg(error)); return; }
    onLinked(data.conversation); setFound([]); load();
  };
  const c = d?.customer; const brl = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const FICHA = 'Ficha do contato (GET /inbox/conversations/:id/contact)';
  const semVinculo = (): DaTela => ({
    titulo: 'Sem cliente vinculado', valor: 'Sem vínculo', definicao: 'Esta conversa ainda não foi ligada, por uma pessoa, a um cadastro de cliente.', fonte: FICHA, periodo: 'Posição de agora', aviso: d ? undefined : 'A ficha ainda não carregou ou a consulta falhou. O vínculo pode existir.',
    campos: [['Telefone', fmtPhone(conv.phone) || 'Oculto pelo WhatsApp'], ['Cadastro com o mesmo telefone', conv.customer && !conv.customer.confirmed ? conv.customer.name : 'Nenhum indicado'], ['Resultados da busca nesta tela', found.length]],
  });
  const dosComprovantes = (): DaTela => ({
    titulo: 'Comprovantes pendentes', valor: String(d.pendingReceipts), definicao: 'Comprovantes deste cliente que ainda esperam conferência.', fonte: FICHA, periodo: 'Posição de agora', aviso: 'Só a quantidade chega a esta tela. Para conferir cada um, abra Comprovantes e procure pelo cliente.', rota: { rotulo: 'Abrir comprovantes', para: '/admin/finance-hub?tab=receipts' },
  });
  const dasContestacoes = (): DaTela => ({
    titulo: 'Contestações abertas', valor: String(c.disputes.length), definicao: 'Contestações deste cliente em aberto, em análise ou aguardando documento.', fonte: FICHA, periodo: 'Posição de agora', aviso: 'O motivo escrito na contestação não é copiado para cá. Veja em Clientes antigos, na parte de contestações.', total: c.disputes.length,
    registros: c.disputes.map((x: any) => ({ id: x.id, titulo: `Contestação final ${String(x.id).slice(-4)}`, situacao: x.status === 'IN_REVIEW' ? 'Em análise' : x.status, soma: 1 })), rota: { rotulo: 'Abrir Clientes antigos', para: '/admin/legacy-clients' },
  });
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 text-sm space-y-3" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
      <button onClick={onBack} className={`${onJanela ? 'min-[1360px]:hidden' : 'lg:hidden'} inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-z-cartao px-3`}><ChevronLeft size={18} /> Voltar à conversa</button>
      <div className="flex items-center gap-3"><Avatar c={conv} /><div><p className="font-semibold">{conv.name || 'Contato'}</p><p className="text-z-secundario">{fmtPhone(conv.phone) || 'Número oculto pelo WhatsApp (LID)'}</p><VerDetalhes chave="admin.central.conversa" origem={daConversa(conv)} rotulo="situação da conversa" className="-ml-2" /></div></div>
      <FichaAtendimento conversaId={conv.id} versao={conv.version} marca={conv.lastMessageAt} />
      {ficha}
      {!c ? (
        <div {...corpo('admin.central.sem_vinculo', semVinculo)} className="space-y-2 rounded-xl border border-z-divisoria p-3">
          <p className="flex flex-wrap items-center justify-between gap-x-2 font-semibold">Sem cliente vinculado <VerDetalhes chave="admin.central.sem_vinculo" origem={semVinculo} rotulo="Sem cliente vinculado" /></p>
          {conv.customer && !conv.customer.confirmed && <p className="text-xs text-sinal-amber-300">Há um cadastro com o mesmo telefone ({conv.customer.name}), mas o vínculo só vale depois de você conferir.</p>}
          <div className="flex gap-2"><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Telefone ou CPF" className="min-h-[44px] flex-1 rounded-lg border border-z-campo-700 bg-base-campo px-3 text-base" /><Btn onClick={find}><Search size={16} /></Btn></div>
          {found.map(f => <div key={f.id} className="flex items-center justify-between gap-2 border-t border-z-divisoria pt-2"><span>{f.name}{f.cpfMasked ? ` · ${f.cpfMasked}` : ''}</span><Btn onClick={() => link(f.id)} cls="bg-acento text-base-sobre-destaque"><Link2 size={14} /> Vincular</Btn></div>)}
          <a href="#/admin/legacy-clients" className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-z-apoio px-3 font-semibold">Cadastrar cliente antigo</a>
          {err && <p className="text-sinal-red-300">{err}</p>}
        </div>
      ) : (<>
        <div {...corpo('admin.central.cliente', evento('clientes', c.id, c.name))} className="space-y-1 rounded-xl border border-z-divisoria p-3">
          <p className="font-semibold text-acento-ouro">{c.name}</p>
          <p className="text-z-secundario">{c.isLegacy ? 'Cliente antigo' : 'Cliente'} · {c.userId ? 'com conta no app' : 'sem conta no app'} · cadastro {c.status === 'ACTIVE' ? 'ativo' : c.status}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            <a href={`#/admin/customers?open=${c.id}`} className="rounded bg-z-apoio px-2 py-1">Ficha completa</a>
            <a href={`#/admin/legacy-clients`} className="rounded bg-z-apoio px-2 py-1">Clientes antigos</a>
            <button onClick={() => link(null)} className="rounded bg-z-cartao px-2 py-1 text-z-secundario">Desvincular</button>
            <VerDetalhes chave="admin.central.cliente" origem={evento('clientes', c.id, c.name)} rotulo={c.name} />
          </div>
        </div>
        {originais && <div className="rounded-xl border border-z-divisoria p-3"><p className="mb-1 font-semibold">Contratos</p>
          {c.loans.length ? c.loans.map((l: any) => <React.Fragment key={l.id}><a href={`#/admin/contracts?loan=${l.id}`} className="block border-t border-z-linha py-1.5 first:border-0">{l.loanRequest?.profileType || 'Contrato'}{l.isLegacy ? ' (antigo)' : ''} · {l.status === 'ACTIVE' ? `saldo ${brl(l.remainingAmount)}` : l.status === 'COMPLETED' ? 'quitado' : l.status}{l.installments[0] ? <span className="block text-xs text-z-secundario">Próximo: {new Date(l.installments[0].dueDate).toLocaleDateString('pt-BR')} · {brl(l.installments[0].amount)}{l.installments[0].status === 'AWAITING_CONFIRMATION' ? ' · em conferência' : ''}</span> : null}</a><VerDetalhes chave="admin.central.contrato" origem={evento('contratos', l.id, `Contrato final ${l.id.slice(-4)}`)} rotulo={`contrato final ${l.id.slice(-4)}`} className="-ml-2" /></React.Fragment>) : <p className="text-z-apagado">Nenhum contrato.</p>}
        </div>}
        <div className="grid grid-cols-2 gap-2">
          <div><a href="#/admin/finance?tab=receipts" className="block rounded-xl border border-z-divisoria p-3"><b className="block text-lg">{d.pendingReceipts}</b><span className="text-xs text-z-secundario">comprovantes pendentes</span></a><VerDetalhes chave="admin.central.comprovantes" origem={dosComprovantes} rotulo="comprovantes pendentes" /></div>
          <div><a href="#/admin/legacy-clients" className="block rounded-xl border border-z-divisoria p-3"><b className="block text-lg">{c.disputes.length}</b><span className="text-xs text-z-secundario">contestações abertas</span></a><VerDetalhes chave="admin.central.contestacoes" origem={dasContestacoes} rotulo="contestações abertas" /></div>
        </div>
        <div {...cartao('admin.central.comunicacao', () => ({
          titulo: 'Comunicação', valor: c.whatsappOptOut ? 'Não quer receber' : 'Permitida', definicao: 'Preferências do cliente para receber mensagens da empresa.', fonte: FICHA, periodo: 'Posição de agora', rota: { rotulo: 'Abrir ficha do cliente', para: `/admin/customers?open=${c.id}` },
          campos: [['WhatsApp', c.whatsappOptOut ? 'Não quer receber' : 'Permitido'], ['Promoções', c.promoOptOut ? 'Não' : 'Sim'], ['Convites', c.inviteOptOut ? 'Não' : 'Sim'], ['Telefone', c.phoneConfirmed ? 'Confirmado' : 'Não confirmado'], ['Suspensa até', c.commSuspendedUntil ? dataHora(c.commSuspendedUntil) : null], ['Motivo da suspensão', c.commSuspendedReason]],
        }))} className="rounded-xl border border-z-divisoria p-3 text-xs"><p className="mb-1 text-sm font-semibold">Comunicação</p>
          <p>WhatsApp: {c.whatsappOptOut ? <b className="text-sinal-red-300">não quer receber</b> : 'permitido'} · Promoções: {c.promoOptOut ? 'não' : 'sim'} · Telefone {c.phoneConfirmed ? 'confirmado' : 'não confirmado'}</p>
          {c.commSuspendedReason && <p className="text-sinal-amber-300">Suspensa: {c.commSuspendedReason}</p>}
          <p className="pt-1 text-z-apagado">Alterar em Ficha completa → Preferências de comunicação.</p>
        </div>
      </>)}
      {d?.history?.length > 0 && <div {...cartao('admin.central.historico_atendimento', () => ({
        titulo: 'Histórico do atendimento', valor: `${d.history.length} registro(s)`, definicao: 'Ações feitas nesta conversa: assumir, transferir, finalizar e enviar.', fonte: FICHA, periodo: 'Os 15 registros mais recentes', aviso: 'A consulta traz no máximo 15 registros. Ações mais antigas não aparecem aqui.',
        registros: d.history.map((h: any, i: number) => ({ id: String(i), titulo: ACAO[h.action] || h.action, detalhe: h.userName, quando: h.timestamp })),
      }))} className="rounded-xl border border-z-divisoria p-3 text-xs"><p className="mb-1 text-sm font-semibold">Histórico do atendimento</p>{d.history.map((h: any, i: number) => <p key={i} className="text-z-secundario">{new Date(h.timestamp).toLocaleString('pt-BR')} · {h.userName}: {ACAO[h.action] || h.action}</p>)}</div>}
      <p className="text-xs text-z-apagado">Pagamentos, quitações e ajustes são feitos só pelas telas de Contratos e Financeiro, com as confirmações de sempre.</p>
    </div>
  );
}

/** Configurações da central, respostas rápidas e sincronização do histórico. */
export function InboxSettingsPanel() {
  const [s, setS] = useState<any>(null); const [items, setItems] = useState<any[]>([]); const [form, setForm] = useState({ title: '', body: '' }); const [msg, setMsg] = useState(''); const [health, setHealth] = useState<any>(null); const [days, setDays] = useState(30);
  const load = async () => { const [a, b, h] = await Promise.all([api.get<any>('/inbox/settings'), api.get<any>('/inbox/quick-replies?all=1'), api.get<any>('/inbox/health')]); setS(a.data?.settings); setItems(b.data?.items || []); setHealth(h.data); };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (health?.import?.status !== 'RUNNING') return; const t = setInterval(async () => { const h = await api.get<any>('/inbox/health'); setHealth(h.data); }, 4000); return () => clearInterval(t); }, [health?.import?.status]);
  if (!s) return <p className="text-sm text-z-secundario">Carregando…</p>;
  const save = async (patch: any) => { const { error } = await api.put<any>('/inbox/settings', patch); setMsg(error ? errMsg(error) : 'Salvo.'); load(); };
  const add = async (e: React.FormEvent) => { e.preventDefault(); const { error } = await api.post<any>('/inbox/quick-replies', form); setMsg(error ? errMsg(error) : 'Resposta rápida criada.'); if (!error) setForm({ title: '', body: '' }); load(); };
  const imp = health?.import;
  const daSincronia = (): DaTela => ({
    titulo: 'Sincronizar histórico', valor: imp ? `${imp.imported} novas` : 'Nenhuma sincronização registrada', definicao: 'Resultado da última importação de conversas guardadas no serviço de WhatsApp.', fonte: 'Saúde da Central (GET /inbox/health)', periodo: imp?.finishedAt ? `Concluída em ${dataHora(imp.finishedAt)}` : 'Última sincronização', aviso: 'Só os totais chegam a esta tela. As mensagens importadas aparecem nas próprias conversas.',
    campos: [['Situação', !imp ? null : imp.status === 'RUNNING' ? 'Em andamento' : imp.status === 'DONE' ? 'Concluída' : 'Erro'], ['Mensagens lidas', imp?.scanned], ['Mensagens novas', imp?.imported], ['Já existentes ou ignoradas', imp?.skipped], ['Último aviso do WhatsApp', health?.lastWebhookAt ? dataHora(health.lastWebhookAt) : 'Nenhum desde o último reinício'], ['Última recebida', dataHora(health?.lastInboundAt)], ['Última enviada', dataHora(health?.lastOutboundAt)], ['Painéis conectados', health?.realtimeClients ?? 0]],
  });
  const daResposta = (r: any) => (): DaTela => ({ titulo: r.title, valor: r.active ? 'Ativa' : 'Desativada', definicao: 'Texto pronto que o atendente pode usar na conversa.', fonte: 'Respostas rápidas (GET /inbox/quick-replies)', periodo: 'Posição de agora', campos: [['Texto pronto', r.body], ['Criada em', r.createdAt ? dataHora(r.createdAt) : null]] });
  return (
    <div className="space-y-4 text-sm">
      <IndicadoresAtendimento />
      <section data-tb-tour="admin.central.historico" {...corpo('admin.central.sincronia', daSincronia)} className="space-y-2 rounded-xl border border-z-divisoria bg-z-cartao p-4">
        <h3 className="font-bold">Sincronizar histórico</h3>
        <p className="text-z-secundario">Importa conversas guardadas pela Evolution (só leitura). Mensagens importadas não acionam a IA, não geram cobrança e não contam como não lidas. Mensagens anteriores à conexão do WhatsApp na Evolution não existem lá e não podem ser recuperadas.</p>
        <div className="flex flex-wrap items-center gap-2"><label>Últimos <select value={days} onChange={e => setDays(Number(e.target.value))} className="min-h-[40px] rounded bg-base-campo px-2">{[7, 30, 90, 180, 365].map(d => <option key={d} value={d}>{d} dias</option>)}</select></label>
          <Btn disabled={imp?.status === 'RUNNING'} onClick={async () => { const { error } = await api.post<any>('/inbox/import', { days }); setMsg(error ? errMsg(error) : 'Sincronização iniciada.'); load(); }} cls="bg-acento text-base-sobre-destaque"><RefreshCw size={16} /> Sincronizar conversas</Btn>
          <VerDetalhes chave="admin.central.sincronia" origem={daSincronia} rotulo="Sincronizar histórico" /></div>
        {imp && <p className={imp.status === 'ERROR' ? 'text-sinal-red-300' : 'text-z-tinta-300'}>{imp.status === 'RUNNING' ? '⏳ Em andamento' : imp.status === 'DONE' ? '✅ Concluída' : `⚠️ Erro: ${imp.error}`} · {imp.scanned} lidas · {imp.imported} novas · {imp.skipped} já existentes/ignoradas{imp.finishedAt ? ` · ${new Date(imp.finishedAt).toLocaleString('pt-BR')}` : ''}</p>}
        <p className="text-xs text-z-apagado">Último webhook: {health?.lastWebhookAt ? new Date(health.lastWebhookAt).toLocaleString('pt-BR') : 'desde o último reinício, nenhum'} · Última recebida: {health?.lastInboundAt ? new Date(health.lastInboundAt).toLocaleString('pt-BR') : '—'} · Última enviada: {health?.lastOutboundAt ? new Date(health.lastOutboundAt).toLocaleString('pt-BR') : '—'} · Painéis conectados: {health?.realtimeClients ?? 0}</p>
      </section>
      <section data-tb-tour="admin.central.atendimento" className="space-y-3 rounded-xl border border-z-divisoria bg-z-cartao p-4">
        <h3 className="font-bold">Atendimento</h3>
        <label className="block">Nova mensagem em conversa finalizada vai para
          <select value={s.reopenMode} onChange={e => save({ reopenMode: e.target.value })} className="mt-1 block min-h-[44px] w-full rounded bg-base-campo px-2"><option value="AI_ACTIVE">IA (atende sozinha)</option><option value="WAITING_HUMAN">Fila de atendimento humano</option></select></label>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-5 w-5" checked={s.pauseRemindersDuringHuman} onChange={e => save({ pauseRemindersDuringHuman: e.target.checked })} /><span>Pausar lembretes de vencimento (7/5/3 dias) enquanto o cliente está com um atendente. <span className="text-z-secundario">Cobranças de atraso continuam.</span></span></label>
        <label className="block">Mensagem quando o cliente pede atendente
          <textarea data-tb-blur="" defaultValue={s.handoffMessage} onBlur={e => e.target.value !== s.handoffMessage && save({ handoffMessage: e.target.value })} rows={2} className="mt-1 w-full rounded bg-base-campo p-2 text-base" /></label>
      </section>
      <section data-tb-tour="admin.central.respostas" className="space-y-2 rounded-xl border border-z-divisoria bg-z-cartao p-4">
        <h3 className="font-bold">Respostas rápidas</h3>
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-[180px_1fr_auto]"><input required placeholder="Título" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="min-h-[44px] rounded bg-base-campo px-2" /><input required placeholder="Texto (pode usar {nome}, {primeiro_nome}, {app})" value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} className="min-h-[44px] rounded bg-base-campo px-2" /><Btn onClick={() => {}} cls="bg-acento text-base-sobre-destaque">Adicionar</Btn></form>
        {items.map(r => <div key={r.id} {...corpo('admin.central.resposta', daResposta(r))} className="flex items-center justify-between gap-2 border-t border-z-divisoria pt-2"><span className={r.active ? '' : 'text-z-apagado line-through'}><b>{r.title}</b> — {r.body}</span><VerDetalhes chave="admin.central.resposta" origem={daResposta(r)} rotulo={r.title} className="ml-auto shrink-0" /><button onClick={async () => { await api.put<any>(`/inbox/quick-replies/${r.id}`, { active: !r.active }); load(); }} className="text-xs underline">{r.active ? 'Desativar' : 'Ativar'}</button></div>)}
        <p className="text-xs text-z-apagado">Não coloque valores, saldo ou CPF em respostas rápidas: o número pode não ser do titular.</p>
      </section>
      {msg && <p role="status" className="text-sinal-green-300">{msg}</p>}
    </div>
  );
}
