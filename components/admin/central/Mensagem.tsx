import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, ChevronDown, Copy, Download, FileText, Image as Foto, Info, Loader2, Pause, Play, Reply, Video } from 'lucide-react';
import { getApiBaseUrl } from '../../../services/runtimeConfig';
import { investigacao } from '../investigacao/loja';
import { daMensagem, Flutuante, hora, IconeStatus, Msg, Opcao, ORIGEM, SITUACAO, situacaoDe } from './comum';

/** Mídia carregada sob demanda pelo backend autenticado (nada fica guardado no navegador). */
function useMidia(m: Msg) {
  const [url, setUrl] = useState<string | null>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), atual = useRef<string | null>(null), vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; if (atual.current) URL.revokeObjectURL(atual.current); }; }, []);
  const carregar = async () => {
    if (atual.current) return atual.current;
    setOcupado(true); setErro('');
    try {
      const token = JSON.parse(localStorage.getItem('tubarao_auth') || '{}').accessToken;
      const r = await fetch(`${getApiBaseUrl()}/inbox/messages/${m.id}/media`, { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Mídia indisponível');
      const u = URL.createObjectURL(await r.blob()); if (!vivo.current) { URL.revokeObjectURL(u); return null; }
      atual.current = u; setUrl(u); return u;
    } catch (e: any) { if (vivo.current) setErro(e.message); return null; } finally { if (vivo.current) setOcupado(false); }
  };
  return { url, erro, ocupado, carregar };
}

const tempo = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');
function Audio({ m }: { m: Msg }) {
  const { url, erro, ocupado, carregar } = useMidia(m), ref = useRef<HTMLAudioElement>(null), [tocando, setTocando] = useState(false), [t, setT] = useState(0), [total, setTotal] = useState(0), [vel, setVel] = useState(1), tocar = useRef(false);
  const alternar = async () => { if (!url) { tocar.current = true; await carregar(); return; } const a = ref.current!; if (a.paused) void a.play().catch(() => {}); else a.pause(); };
  useEffect(() => { if (url && tocar.current) { tocar.current = false; void ref.current?.play().catch(() => {}); } }, [url]);
  const velocidade = () => { const v = vel === 1 ? 1.5 : vel === 1.5 ? 2 : 1; setVel(v); if (ref.current) ref.current.playbackRate = v; };
  return (
    <div className="flex w-64 max-w-full items-center gap-2 py-1">
      <button type="button" onClick={alternar} disabled={ocupado} aria-label={tocando ? 'Pausar áudio' : 'Ouvir áudio'} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-acento text-base-sobre-destaque">{ocupado ? <Loader2 size={18} className="animate-spin motion-reduce:animate-none" /> : tocando ? <Pause size={18} /> : <Play size={18} className="ml-0.5" />}</button>
      <div className="min-w-0 flex-1">
        <input type="range" min={0} max={total || 1} step={0.1} value={Math.min(t, total || 1)} disabled={!url} onChange={e => { if (ref.current) ref.current.currentTime = Number(e.target.value); setT(Number(e.target.value)); }} aria-label="Posição do áudio" aria-valuetext={tempo(t)} className="ct-faixa block w-full" />
        <p className="ct-meta text-xs tabular-nums">{erro ? <span role="alert" className="text-sinal-red-300">{erro}</span> : url ? `${tempo(t)} / ${tempo(total)}` : 'Áudio'}</p>
      </div>
      {url && <button type="button" onClick={velocidade} aria-label={`Velocidade ${vel}x. Mudar`} className="ct-meta shrink-0 rounded-md px-1.5 py-1 text-xs font-semibold tabular-nums">{vel}x</button>}
      {url && <audio ref={ref} src={url} preload="metadata" onPlay={() => setTocando(true)} onPause={() => setTocando(false)} onEnded={() => { setTocando(false); setT(0); }} onTimeUpdate={e => setT(e.currentTarget.currentTime)} onLoadedMetadata={e => setTotal(e.currentTarget.duration)} onDurationChange={e => setTotal(e.currentTarget.duration)} />}
    </div>
  );
}
function Midia({ m }: { m: Msg }) {
  const { url, erro, ocupado, carregar } = useMidia(m);
  if (!m.mediaMime || m.type === 'text' || m.type === 'other') return null;
  if (m.type === 'view_once') return <p className="ct-meta text-sm">Mensagem de visualização única. Abra no celular.</p>;
  if (m.externalId.startsWith('local:') || m.externalId.startsWith('sys:')) return <p className="ct-meta inline-flex items-center gap-1.5 text-sm"><FileText size={15} aria-hidden="true" /> {m.type === 'audio' ? 'Áudio enviado' : m.mediaName || 'Arquivo enviado'}</p>;
  if (m.type === 'audio') return <Audio m={m} />;
  if (url && (m.type === 'image' || m.type === 'sticker')) return <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt={m.fromMe ? 'Imagem enviada' : 'Imagem recebida'} className="mb-1 max-h-80 rounded-lg" /></a>;
  if (url && m.type === 'video') return <video src={url} controls playsInline className="mb-1 max-h-80 max-w-full rounded-lg" />;
  if (url) return <a href={url} download={m.mediaName || 'documento'} className="ct-anexo mb-1 inline-flex max-w-full items-center gap-2 rounded-lg px-3 py-2 text-sm underline"><FileText size={18} className="shrink-0" /><span className="min-w-0 truncate">{m.mediaName || 'Baixar documento'}</span></a>;
  const I = m.type === 'document' ? FileText : m.type === 'video' ? Video : Foto;
  return <button type="button" onClick={() => void carregar()} disabled={ocupado} className="ct-anexo ct-alvo mb-1 inline-flex max-w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-medium">{ocupado ? <Loader2 size={18} className="shrink-0 animate-spin motion-reduce:animate-none" /> : <I size={18} className="shrink-0" />}<span className="min-w-0 truncate">{ocupado ? 'Carregando…' : m.type === 'image' ? 'Ver foto' : m.type === 'video' ? 'Ver vídeo' : m.type === 'sticker' ? 'Ver figurinha' : m.mediaName || 'Abrir documento'}</span>{!ocupado && m.type === 'document' && <Download size={15} className="shrink-0" aria-hidden="true" />}{erro && <span role="alert" className="text-xs text-sinal-red-300">{erro}</span>}</button>;
}

export interface AcoesDaMensagem { citar: (m: Msg) => void; prometer?: (m: Msg) => void; consultar: () => void; avisar: (t: string) => void; irPara: (externalId: string) => void }
/** Balão. Só redesenha quando a própria mensagem muda: `acoes` é um objeto estável. */
export const Mensagem = React.memo(function Mensagem({ m, primeira, citada, minha, com360, igual, acoes }: { m: Msg; primeira: boolean; citada?: Msg | null; minha: boolean; com360: boolean; igual?: Msg; acoes: AcoesDaMensagem }) {
  const gatilho = useRef<HTMLButtonElement>(null), [menu, setMenu] = useState(false), [, bater] = useState(0), s = com360 ? situacaoDe(m) : m.status;
  // "Enviando" vira "A confirmar" sozinho quando passa do tempo máximo, sem esperar outra mudança na tela.
  useEffect(() => { const falta = 90500 - (Date.now() - +new Date(m.timestamp)); if (!com360 || !m.fromMe || m.status !== 'PENDING' || falta <= 0) return; const t = setTimeout(() => bater(n => n + 1), falta); return () => clearTimeout(t); }, [com360, m.fromMe, m.status, m.timestamp]);
  const autor = m.fromMe ? (m.origin === 'HUMANO' ? (minha ? null : m.senderName || ORIGEM.HUMANO) : ORIGEM[m.origin] || m.origin) : null;
  const copiar = async () => { setMenu(false); try { await navigator.clipboard.writeText(m.text || ''); acoes.avisar('Texto copiado'); } catch { acoes.avisar('Não foi possível copiar'); } };
  const incerta = m.fromMe && (com360 ? s === 'UNKNOWN' : m.status === 'UNKNOWN' && !!m.error);
  return (
    <div data-msg={m.externalId} data-id={m.id} className={`ct-linha flex ${m.fromMe ? 'justify-end' : 'justify-start'} ${primeira ? 'mt-3' : 'mt-0.5'}`}>
      <div className={`ct-balao group relative ${m.fromMe ? 'ct-enviada' : 'ct-recebida'} ${primeira ? 'ct-primeira' : ''}`}>
        {autor && primeira && <p className="ct-autor mb-0.5 pr-6 text-xs font-semibold">{autor}</p>}
        {m.quotedExternalId && <button type="button" onClick={() => acoes.irPara(m.quotedExternalId!)} className="ct-citacao mb-1 block w-full rounded-md px-2 py-1 text-left text-[13px]"><span className="line-clamp-2">{citada ? citada.text || `[${citada.type === 'image' ? 'Foto' : citada.type === 'audio' ? 'Áudio' : citada.type === 'video' ? 'Vídeo' : 'Arquivo'}]` : 'Mensagem citada'}</span></button>}
        <Midia m={m} />
        {m.text && <p className="whitespace-pre-wrap break-words text-[15px] leading-[1.4]">{m.text}</p>}
        <p className="ct-meta -mb-0.5 mt-0.5 flex items-center justify-end gap-1 text-[11px] leading-4 tabular-nums">
          {m.imported && <span title="Veio da sincronização do histórico">histórico</span>}
          <time dateTime={m.timestamp}>{hora(m.timestamp)}</time>
          {m.fromMe && <span title={SITUACAO[s]} className="inline-flex"><IconeStatus s={s} /></span>}
        </p>
        {m.status === 'FAILED' && <p role="alert" className="mt-1 text-xs text-sinal-red-300">{m.error || 'Falha no envio'}</p>}
        {incerta && <p className="mt-1 text-xs text-sinal-amber-300">{com360 && <strong>Envio a confirmar. </strong>}{m.error || 'O WhatsApp não confirmou esta mensagem. Ela pode ter saído.'}{com360 && igual && <> <strong>Há uma mensagem igual às {hora(igual.timestamp)}: {SITUACAO[igual.status]?.toLowerCase()}.</strong> Confira antes de escrever de novo.</>}{com360 && <button type="button" onClick={acoes.consultar} className="ml-1 min-h-[44px] font-semibold underline">Consultar estado</button>}</p>}
        <button ref={gatilho} type="button" onClick={() => setMenu(v => !v)} aria-label={`Ações da mensagem das ${hora(m.timestamp)}`} aria-haspopup="menu" aria-expanded={menu} className={`ct-acoes absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md ${menu ? 'opacity-100' : ''}`}><ChevronDown size={16} aria-hidden="true" /></button>
        {menu && <Flutuante ancora={gatilho.current} onFechar={() => setMenu(false)} rotulo="Ações da mensagem" menu largura={220}>
          <Opcao icone={<Reply size={16} />} onClick={() => { setMenu(false); acoes.citar(m); }}>Responder</Opcao>
          {m.text && <Opcao icone={<Copy size={16} />} onClick={copiar}>Copiar texto</Opcao>}
          {acoes.prometer && !m.fromMe && <Opcao icone={<CalendarClock size={16} />} onClick={() => { setMenu(false); acoes.prometer!(m); }}>Registrar promessa</Opcao>}
          <Opcao icone={<Info size={16} />} onClick={() => { setMenu(false); investigacao.abrir('admin.central.mensagem', daMensagem(m)(), gatilho.current!); }}>Detalhes do envio</Opcao>
        </Flutuante>}
      </div>
    </div>
  );
});
