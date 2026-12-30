import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, Bot, Check, CheckCheck, CheckCircle2, Clock, MousePointerClick, UserCheck } from 'lucide-react';
import { dataHora, type DaTela } from '../investigacao/loja';

/** Tipos, textos e peças pequenas da Central WhatsApp. */
export type Etiqueta = { id: string; name: string; color: string; count?: number };
export type Conv = {
  id: string; instance?: string; customerId?: string | null; remoteJid: string; phone: string | null; name: string | null; profilePicUrl: string | null; mode: string; assignedTo: string | null; operatorName: string | null; unreadCount: number;
  lastMessageAt: string | null; lastMessagePreview: string | null; lastMessageFromMe: boolean | null; archived: boolean; version: number;
  customer: null | { id: string; name: string; isLegacy: boolean; hasAccount: boolean; confirmed: boolean }; phoneMatches?: number; line?: 'main' | 'buttons'; botAi?: boolean; tags?: Etiqueta[];
};
export type Msg = {
  id: string; conversationId: string; externalId: string; fromMe: boolean; origin: string; senderName?: string | null; senderUserId?: string | null; type: string; text: string | null; mediaMime: string | null; mediaName: string | null;
  quotedExternalId: string | null; status: string; error: string | null; timestamp: string; imported: boolean; clientRequestId?: string | null;
};
export type Operador = { id: string; name: string };

/** O evento em tempo real traz a conversa crua, sem dizer de qual número ela é. */
export const linhaDe = (c: Pick<Conv, 'line' | 'instance'>): 'main' | 'buttons' => c.line || (/^(evo|whaileys):/.test(c.instance || '') ? 'buttons' : 'main');

export type Situacao = 'bot' | 'ia' | 'fila' | 'humano' | 'fim';
/** Bot de botões e IA são estados diferentes: os dois são AI_ACTIVE no servidor, separados pelo número e por `botAi`. */
export const situacaoDaConversa = (c: Pick<Conv, 'mode' | 'line' | 'instance' | 'botAi'>): Situacao => (c.mode === 'WAITING_HUMAN' ? 'fila' : c.mode === 'HUMAN_ACTIVE' ? 'humano' : c.mode === 'CLOSED' ? 'fim' : linhaDe(c) === 'buttons' && !c.botAi ? 'bot' : 'ia');
export const SITUACAO_CONVERSA: Record<Situacao, { nome: string; icone: React.ElementType; cor: string }> = {
  bot: { nome: 'Bot de botões respondendo', icone: MousePointerClick, cor: 'text-sinal-sky-300' }, ia: { nome: 'IA respondendo', icone: Bot, cor: 'text-sinal-purple-300' },
  fila: { nome: 'Aguardando atendente', icone: Clock, cor: 'text-sinal-amber-300' }, humano: { nome: 'Atendimento humano', icone: UserCheck, cor: 'text-sinal-green-400' }, fim: { nome: 'Finalizada', icone: CheckCircle2, cor: 'text-z-apagado' },
};

export const ORIGEM: Record<string, string> = { CLIENTE: 'Cliente', IA: 'IA', HUMANO: 'Atendente', AUTOMACAO: 'Bot', DISPOSITIVO_EXTERNO: 'Celular da empresa', ORIGEM_DESCONHECIDA: 'Origem não identificada' };
export const ACAO: Record<string, string> = { WA_ASSUME: 'assumiu o atendimento', WA_RETURN_TO_AI: 'devolveu para o automático', WA_TRANSFER: 'transferiu o atendimento', WA_RELEASE: 'liberou para a fila', WA_CLOSE: 'finalizou o atendimento', WA_REOPEN: 'reabriu a conversa', WA_HUMAN_REQUESTED: 'cliente pediu uma pessoa', WA_LINK_CUSTOMER: 'vinculou o cadastro', WA_UNLINK_CUSTOMER: 'desvinculou o cadastro', WA_BOT_RETURN_24H: 'voltou a atender depois de 24 horas sem atendente', WA_MESSAGE_SENT: 'enviou mensagem' };
export const TIPO: Record<string, string> = { text: 'Texto', image: 'Foto', video: 'Vídeo', audio: 'Áudio', document: 'Documento', sticker: 'Figurinha', view_once: 'Visualização única' };
/** O que o WhatsApp confirmou desta mensagem. Aceita não é entregue. */
export const SITUACAO: Record<string, string> = { READ: 'Lida', DELIVERED: 'Entregue', SENT: 'Aceita', PENDING: 'Enviando', FAILED: 'Não enviada', UNKNOWN: 'A confirmar' };
/** Passou do tempo máximo de resposta e ninguém confirmou (servidor reiniciado no meio, por exemplo): não está mais "enviando". */
export const situacaoDe = (m: Msg) => (m.origin === 'HUMANO' && m.status === 'PENDING' && m.externalId.startsWith('local:') && Date.now() - +new Date(m.timestamp) > 90000 ? 'UNKNOWN' : m.status);

export const lerErro = (e: any) => (typeof e === 'string' ? e : e?.error || 'Erro');
export const fone = (p?: string | null) => { if (!p) return ''; const d = p.replace(/\D/g, ''); return d.length === 13 ? `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}` : d.length === 12 ? `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}` : p; };
/** Telefone igual não prova quem é: o nome do cadastro só aparece depois do vínculo conferido. */
export const nomeDe = (c: Pick<Conv, 'customer' | 'name' | 'phone'>) => (c.customer?.confirmed && c.customer.name) || c.name || fone(c.phone) || 'Contato';
export const hora = (s: string) => new Date(s).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const zero = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const diasAtras = (s: string) => Math.round((zero(new Date()) - zero(new Date(s))) / 864e5);
export const quando = (s?: string | null) => { if (!s) return ''; const n = diasAtras(s); return n <= 0 ? hora(s) : n === 1 ? 'Ontem' : new Date(s).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }); };
export const diaDaMensagem = (s: string) => { const n = diasAtras(s), d = new Date(s); return n <= 0 ? 'Hoje' : n === 1 ? 'Ontem' : n < 7 ? d.toLocaleDateString('pt-BR', { weekday: 'long' }) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }); };
export const novaChave = () => (crypto as any).randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const meuId = () => { if (import.meta.env.VITE_DEMO_MODE === 'true') return 'admin-demo'; try { const t = JSON.parse(localStorage.getItem('tubarao_auth') || '{}').accessToken; return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).id as string; } catch { return ''; } };

// Detalhes da investigação. O texto das mensagens nunca entra aqui.
export const daMensagem = (m: Msg) => (): DaTela => ({
  titulo: m.fromMe ? `Mensagem enviada: ${ORIGEM[m.origin] || m.origin}` : 'Mensagem recebida', valor: m.fromMe ? SITUACAO[situacaoDe(m)] || 'A confirmar' : 'Recebida',
  definicao: m.fromMe ? 'Aceita quer dizer que o WhatsApp recebeu o envio. Entregue e Lida dependem da confirmação do aparelho do cliente.' : 'Mensagem que chegou ao número da empresa.', fonte: 'Mensagens da conversa (GET /inbox/conversations/:id/messages)', periodo: dataHora(m.timestamp), aviso: 'O texto fica só na conversa e não é copiado para este detalhe.',
  campos: [['Tipo', TIPO[m.type] || 'Outro'], ['Data e hora', dataHora(m.timestamp)], ['Origem', ORIGEM[m.origin] || m.origin], ['Atendente', m.fromMe ? m.senderName : null], ['Importada do histórico', m.imported ? 'Sim' : 'Não'], ['Responde a outra mensagem', m.quotedExternalId ? 'Sim' : 'Não']],
});
export const daConversa = (c: Conv) => (): DaTela => ({
  titulo: `Conversa: ${nomeDe(c)}`, valor: SITUACAO_CONVERSA[situacaoDaConversa(c)].nome, definicao: 'Situação do atendimento desta conversa na Central.', fonte: 'Conversas (GET /inbox/conversations)', periodo: 'Posição de agora', aviso: 'O texto das mensagens não é copiado para este detalhe.',
  campos: [['Número', linhaDe(c) === 'buttons' ? 'Botões' : 'Principal'], ['Responsável', c.operatorName || 'Sem responsável'], ['Não lidas', c.unreadCount], ['Última mensagem', dataHora(c.lastMessageAt)], ['Quem falou por último', c.lastMessageFromMe == null ? null : c.lastMessageFromMe ? 'Empresa' : 'Cliente'], ['Etiquetas', (c.tags || []).map(t => t.name).join(', ')], ['Cliente vinculado', c.customer ? (c.customer.confirmed ? 'Sim' : 'A conferir') : 'Não'], ['Arquivada', c.archived ? 'Sim' : 'Não']],
});

// ───────── Preferências deste aparelho (aparência e teclado). Nada de cliente aqui. ─────────
const ouvintes = new Set<() => void>();
const ler = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const preferencia = { ler, guardar: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento, vale até sair */ } ouvintes.forEach(f => f()); } };
export function usePreferencia(chave: string, padrao: string): [string, (v: string) => void] {
  const v = useSyncExternalStore(f => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => ler(chave) ?? padrao);
  return [v, (n: string) => preferencia.guardar(chave, n)];
}
export function useTela(consulta: string) {
  return useSyncExternalStore(f => { const m = window.matchMedia(consulta); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, () => window.matchMedia(consulta).matches);
}

// ───────── Voltar do aparelho: fecha a ficha, depois a conversa, só então sai da Central ─────────
const camadas: { id: number; fechar: () => void; hash: string }[] = []; let ultima = Number(history.state?.central || 0), pular = 0, ouvindo = false;
function aoVoltar(e: PopStateEvent) {
  if (pular) { pular--; e.stopImmediatePropagation(); return; }
  const topo = camadas[camadas.length - 1]; if (!topo || location.hash !== topo.hash /* foi um link, não o voltar */ || Number(e.state?.central || 0) >= topo.id) return; // fechou algo que estava por cima
  camadas.pop(); e.stopImmediatePropagation(); topo.fechar();
}
export function useVoltarFecha(ativo: boolean, fechar: () => void) {
  const f = useRef(fechar); f.current = fechar;
  useEffect(() => {
    if (!ativo) return;
    if (!ouvindo) { window.addEventListener('popstate', aoVoltar, true); ouvindo = true; }
    const c = { id: ++ultima, fechar: () => f.current(), hash: location.hash }; camadas.push(c); history.pushState({ ...(history.state || {}), central: c.id }, '');
    return () => { const i = camadas.indexOf(c); if (i < 0) return; camadas.splice(i, 1); if (location.hash === c.hash) { pular++; history.back(); } };
  }, [ativo]);
}

// ───────── Peças ─────────
export function Avatar({ c, tamanho = 44 }: { c: Pick<Conv, 'profilePicUrl' | 'customer' | 'name'>; tamanho?: number }) {
  const [ruim, setRuim] = useState(false), estilo = { width: tamanho, height: tamanho, fontSize: tamanho * 0.4 };
  return c.profilePicUrl && !ruim ? <img src={c.profilePicUrl} alt="" loading="lazy" onError={() => setRuim(true)} style={estilo} className="shrink-0 rounded-full object-cover" referrerPolicy="no-referrer" />
    : <span aria-hidden="true" style={estilo} className="ct-avatar flex shrink-0 items-center justify-center rounded-full font-semibold">{((c.customer?.confirmed && c.customer.name) || c.name || '?').charAt(0).toUpperCase()}</span>;
}
export function IconeStatus({ s }: { s: string }) {
  if (s === 'READ') return <CheckCheck size={15} className="text-sinal-sky-400" aria-label="Lida" />;
  if (s === 'DELIVERED') return <CheckCheck size={15} aria-label="Entregue" />;
  if (s === 'SENT') return <Check size={15} aria-label="Aceita" />;
  if (s === 'PENDING') return <Clock size={13} aria-label="Enviando" />;
  if (s === 'FAILED') return <AlertTriangle size={14} className="text-sinal-red-400" aria-label="Não enviada" />;
  return <span className="font-bold" role="img" aria-label="A confirmar">?</span>;
}
export function Botao({ children, onClick, tom = 'neutro', disabled, className = '', ...resto }: { children: React.ReactNode; onClick?: () => void; tom?: 'neutro' | 'ouro' | 'perigo' | 'limpo'; disabled?: boolean; className?: string } & Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'aria-label'>) {
  const cor = { neutro: 'bg-z-apoio text-tinta hover:bg-z-trilho', ouro: 'bg-acento text-base-sobre-destaque hover:brightness-110', perigo: 'bg-sinal-red-700 text-white', limpo: 'text-z-secundario hover:bg-z-apoio hover:text-tinta' }[tom];
  return <button type="button" {...resto} onClick={onClick} disabled={disabled} className={`ct-alvo inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${cor} ${className}`}>{children}</button>;
}
export const Icone = React.forwardRef<HTMLButtonElement, { children: React.ReactNode; label: string; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; ativo?: boolean; ouro?: boolean; disabled?: boolean; className?: string } & Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-expanded' | 'aria-haspopup' | 'aria-pressed'>>(
  ({ children, label, onClick, ativo, ouro, disabled, className = '', ...resto }, ref) => <button ref={ref} type="button" {...resto} onClick={onClick} aria-label={label} title={label} disabled={disabled} className={`ct-icone flex shrink-0 items-center justify-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${ouro ? 'bg-acento text-base-sobre-destaque hover:brightness-110' : ativo ? 'bg-z-apoio text-tinta' : 'text-z-secundario hover:bg-z-apoio hover:text-tinta'} ${className}`}>{children}</button>);

/**
 * Janela pequena presa a um botão. Posição fixa na tela, para a rolagem das colunas não cortar.
 * Esc e clique fora fecham e devolvem o foco; no menu, as setas andam entre as opções.
 */
export function Flutuante({ ancora, onFechar, children, rotulo, menu, largura = 240, lado = 'direita' }: { ancora: HTMLElement | null; onFechar: () => void; children: React.ReactNode; rotulo: string; menu?: boolean; largura?: number; lado?: 'direita' | 'esquerda' }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState<React.CSSProperties>({ opacity: 0 }), fechar = useRef(onFechar); fechar.current = onFechar;
  useLayoutEffect(() => {
    const por = () => {
      const a = ancora?.getBoundingClientRect(), e = ref.current; if (!a || !e) return;
      const w = Math.min(largura, window.innerWidth - 16), h = e.scrollHeight, v = window.visualViewport, inicio = v?.offsetTop || 0, embaixo = inicio + (v?.height || window.innerHeight) - a.bottom - 12, cima = a.top - inicio - 12, sobe = h > embaixo && cima > embaixo;
      const x = Math.max(8, Math.min(lado === 'direita' ? a.right - w : a.left, window.innerWidth - w - 8));
      setPos({ left: x, width: w, maxHeight: Math.max(160, sobe ? cima : embaixo), ...(sobe ? { bottom: window.innerHeight - a.top + 4 } : { top: a.bottom + 4 }) });
    };
    por(); window.addEventListener('resize', por); window.visualViewport?.addEventListener('resize', por); // teclado do celular
    return () => { window.removeEventListener('resize', por); window.visualViewport?.removeEventListener('resize', por); };
  }, [ancora, largura, lado, children]);
  useEffect(() => {
    (ref.current?.querySelector<HTMLElement>('[data-foco], [role^="menuitem"]') || ref.current)?.focus({ preventScroll: true });
    const fora = (e: Event) => { const t = e.target as Node; if (!ref.current?.contains(t) && !ancora?.contains(t)) fechar.current(); };
    const tecla = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); e.preventDefault(); fechar.current(); ancora?.focus({ preventScroll: true }); };
    document.addEventListener('pointerdown', fora, true); document.addEventListener('keydown', tecla, true);
    return () => { document.removeEventListener('pointerdown', fora, true); document.removeEventListener('keydown', tecla, true); };
  }, [ancora]);
  const andar = (e: React.KeyboardEvent) => {
    const p = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (!menu || !p) return; e.preventDefault();
    const l = [...ref.current!.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled])')], i = l.indexOf(document.activeElement as HTMLElement); l[(i + p + l.length) % l.length]?.focus();
  };
  return <div ref={ref} role={menu ? 'menu' : 'dialog'} aria-label={rotulo} tabIndex={-1} onKeyDown={andar} style={pos} className="ct-flutuante fixed z-50 overflow-y-auto overscroll-contain rounded-xl border border-z-divisoria bg-z-apoio p-1 text-sm text-tinta outline-none">{children}</div>;
}
export const Opcao = ({ children, onClick, icone, perigo, marcada }: { children: React.ReactNode; onClick: () => void; icone?: React.ReactNode; perigo?: boolean; marcada?: boolean }) => (
  <button type="button" role={marcada === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={marcada} onClick={onClick} className={`ct-alvo flex w-full items-center gap-2.5 rounded-lg px-3 text-left outline-none hover:bg-z-trilho focus-visible:bg-z-trilho ${perigo ? 'text-sinal-red-300' : ''} ${marcada ? 'font-semibold' : ''}`}>{icone && <span className="shrink-0 text-z-secundario" aria-hidden="true">{icone}</span>}<span className="min-w-0 flex-1">{children}</span>{marcada && <Check size={16} className="shrink-0 text-acento-ouro" aria-hidden="true" />}</button>
);
/** Botão que abre um menu. `opcoes` recebe a função de fechar. */
export function Menu({ gatilho, rotulo, opcoes, largura, lado }: { gatilho: (p: { ref: React.Ref<HTMLButtonElement>; onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => React.ReactNode; rotulo: string; opcoes: (fechar: () => void) => React.ReactNode; largura?: number; lado?: 'direita' | 'esquerda' }) {
  const ref = useRef<HTMLButtonElement>(null), [aberto, setAberto] = useState(false), fechar = () => setAberto(false);
  return <>{gatilho({ ref, onClick: () => setAberto(a => !a), 'aria-expanded': aberto, 'aria-haspopup': 'menu' })}{aberto && <Flutuante ancora={ref.current} onFechar={fechar} rotulo={rotulo} menu largura={largura} lado={lado}>{opcoes(fechar)}</Flutuante>}</>;
}
