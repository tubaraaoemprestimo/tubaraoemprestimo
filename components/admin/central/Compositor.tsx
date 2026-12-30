import React, { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FileText, Loader2, Mic, Paperclip, Plus, Send, Smile, Square, Trash2, X, Zap } from 'lucide-react';
import { api } from '../../../services/apiClient';
import { arquivoPendente, envioIncerto, rascunho, useCapacidades, useEnvioIncerto } from '../../../services/operacao360';
import { Botao, Conv, Flutuante, Icone, lerErro, Msg, novaChave, usePreferencia, useTela } from './comum';

const EMOJIS = ['😀', '😊', '😉', '🙂', '😃', '😅', '😂', '🤔', '😍', '🥳', '😎', '😢', '😬', '🙏', '👍', '👎', '👏', '🙌', '👋', '🤝', '💪', '👉', '👇', '☝️', '✅', '❌', '⚠️', '❗', '❓', '⭐', '🎉', '❤️', '💛', '🔥', '📄', '📎', '📷', '📱', '💻', '💰', '💳', '🏦', '📅', '⏰', '📍', '🏍️', '🏠', '🦈'];
const LIMITE = 16 * 1024 * 1024, ACEITOS = 'image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip';
type Anexo = { arquivo: File; url: string | null; tipo: 'image' | 'video' | 'audio' | 'document' };
type Resposta = { id: string; title: string; body: string };
/** Vale por um minuto para todas as conversas: abrir a lista não consulta de novo a cada vez. */
let respostas: { em: number; itens: Resposta[] } | null = null;
export const esquecerRespostas = () => { respostas = null; };
const tamanho = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`);
const anexoDe = (f: File): Anexo => { const tipo = f.type.startsWith('image/') ? 'image' : f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'document'; return { arquivo: f, tipo, url: tipo === 'document' ? null : URL.createObjectURL(f) }; };
const audioDe = (blob: Blob) => ({ blob, url: URL.createObjectURL(blob), mime: blob.type });
const gravacao = (m: { kind: string; fileName: string }) => m.kind === 'audio' && m.fileName === 'audio';
const base64 = (blob: Blob) => new Promise<string>((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = ko; r.readAsDataURL(blob); });
const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export interface MaoDoCompositor { anexar: (f?: File) => void; consultar: () => void; focar: () => void }
export const Compositor = React.forwardRef<MaoDoCompositor, { conv: Conv; citada: Msg | null; onCitada: (m: Msg | null) => void; numero?: string; assume: boolean; onEnviada: (m: Msg, troca?: string) => void; avisar: (t: string) => void; onVerificar: () => void }>(function Compositor({ conv, citada, onCitada, numero, assume, onEnviada, avisar, onVerificar }, mao) {
  const { whatsapp } = useCapacidades(), computador = useTela('(min-width: 768px)'), [enter] = usePreferencia('central:enter', 'sim');
  const [texto, setTexto] = useState(() => rascunho.ler(conv.id));
  useEffect(() => { rascunho.guardar(conv.id, texto); }, [conv.id, texto]);
  const incerto = useEnvioIncerto(conv.id);
  // O envio começou antes de a conversa ser reaberta e terminou agora: some o texto se saiu, continua se foi recusado.
  const envioAnterior = useRef(incerto);
  useEffect(() => {
    const antes = envioAnterior.current; envioAnterior.current = incerto;
    if (!antes?.emCurso || incerto) return;
    if (!rascunho.ler(conv.id)) setTexto(t => (t === antes.payload.text ? '' : t));
    const falta = arquivoPendente.ler(conv.id); if (!antes.payload.media) return;
    if (gravacao(antes.payload.media)) { if (!falta?.audio) setAudio(null); } else if (!falta?.anexo) setAnexo(null);
  }, [incerto]);
  const travado = useRef(false); // o segundo clique pode chegar antes de a tela atualizar
  const [enviando, setEnviando] = useState(false), [anexo, setAnexo] = useState<Anexo | null>(() => { const f = arquivoPendente.ler(conv.id)?.anexo; return f ? anexoDe(f) : null; }), [emojis, setEmojis] = useState(false), [rapidas, setRapidas] = useState<{ aberta: boolean; busca: string; barra?: boolean }>({ aberta: false, busca: '' }), [lista, setLista] = useState<Resposta[] | null>(respostas?.itens || null), [marcada, setMarcada] = useState(0);
  const [gravando, setGravando] = useState<{ mr: MediaRecorder; desde: number; descartar?: boolean } | null>(null), [segundos, setSegundos] = useState(0), [audio, setAudio] = useState<{ blob: Blob; url: string; mime: string } | null>(() => { const b = arquivoPendente.ler(conv.id)?.audio; return b ? audioDe(b) : null; });
  const campo = useRef<HTMLTextAreaElement>(null), arquivo = useRef<HTMLInputElement>(null), botaoEmoji = useRef<HTMLButtonElement>(null), botaoRapida = useRef<HTMLButtonElement>(null), caixa = useRef<HTMLDivElement>(null);
  const desconectado = whatsapp && ['close', 'closed', 'connecting'].includes(numero || ''); // antes de tentar: nada sai e o texto fica
  const parado = enviando || !!incerto || desconectado;

  useLayoutEffect(() => { const t = campo.current; if (!t) return; t.style.height = 'auto'; t.style.height = `${Math.min(t.scrollHeight, 160)}px`; }, [texto, audio, gravando]);
  useEffect(() => { arquivoPendente.guardar(conv.id, { anexo: anexo?.arquivo, audio: audio?.blob }); }, [conv.id, anexo, audio]);
  useEffect(() => () => { if (anexo?.url) URL.revokeObjectURL(anexo.url); }, [anexo]);
  useEffect(() => () => { if (audio) URL.revokeObjectURL(audio.url); }, [audio]);
  useEffect(() => { if (!gravando) return; const i = setInterval(() => setSegundos(Math.floor((Date.now() - gravando.desde) / 1000)), 500); return () => clearInterval(i); }, [gravando]);
  const gravador = useRef(gravando), pedindo = useRef(false), vivo = useRef(true); gravador.current = gravando;
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; const g = gravador.current; if (g) { g.descartar = true; g.mr.stop(); } }; }, []); // trocou de conversa gravando: solta o microfone

  const marcarIncerto = (e: typeof incerto) => envioIncerto.guardar(conv.id, e);
  /** Enviado: some o texto daqui e do rascunho guardado, mesmo se a conversa já não estiver na tela. */
  const saiu = (t?: string) => { if (t && rascunho.ler(conv.id) === t) rascunho.guardar(conv.id, ''); setTexto(x => (x === t ? '' : x)); };
  /** O arquivo saiu: tira da tela e da memória, para não ficar pronto para um segundo envio. */
  const arquivoSaiu = (m: { kind: string; fileName: string }) => { const p = arquivoPendente.ler(conv.id); if (gravacao(m)) { arquivoPendente.guardar(conv.id, { anexo: p?.anexo }); setAudio(null); } else { arquivoPendente.guardar(conv.id, { audio: p?.audio }); setAnexo(null); } };
  const enviar = async (payload: { text?: string; media?: any; quotedExternalId?: string }, repetir?: string) => {
    if (enviando || travado.current || desconectado || (incerto && !repetir)) return;
    travado.current = true; setEnviando(true);
    const clientRequestId = repetir || novaChave(), guardado = { clientRequestId, payload: { quotedExternalId: citada?.externalId, ...payload } };
    marcarIncerto({ ...guardado, emCurso: true });
    const { data, error } = await api.post<any>(`/inbox/conversations/${conv.id}/send`, { quotedExternalId: citada?.externalId, ...payload, clientRequestId });
    travado.current = false; setEnviando(false);
    // Sem resposta nenhuma do servidor: pode ter saído. Consulta antes de oferecer outra tentativa; nunca reenvia sozinho.
    if (whatsapp && typeof error === 'string') { marcarIncerto(guardado); return false; }
    if (!error && payload.text && rascunho.ler(conv.id) === payload.text) rascunho.guardar(conv.id, ''); // antes do aviso abaixo
    if (!error && payload.media) arquivoSaiu(payload.media);
    marcarIncerto(null);
    if (data?.message) onEnviada(data.message);
    if (data?.warning) avisar(`⚠️ ${data.warning}`);
    if (error) { avisar(`⚠️ ${lerErro(error)}`); return false; }
    onCitada(null);
    return true;
  };
  const consultar = async () => {
    const { data } = await api.get<any>(`/inbox/conversations/${conv.id}/messages?limit=50`);
    if (!data) { avisar('⚠️ Ainda sem conexão com o servidor'); return; }
    data.items.forEach((m: Msg) => onEnviada(m));
    const i = envioIncerto.ler(conv.id); if (!i) return;
    const achada = data.items.find((m: Msg) => m.clientRequestId === i.clientRequestId);
    if (achada?.status === 'FAILED') { marcarIncerto(null); avisar('⚠️ O WhatsApp recusou esta mensagem. O texto continua no campo.'); } // chegou ao servidor, mas não saiu
    else if (achada) { if (i.payload.media) arquivoSaiu(i.payload.media); marcarIncerto(null); saiu(i.payload.text); } else marcarIncerto({ ...i, naoRecebido: true });
  };
  const submeter = async () => {
    if (parado) return;
    if (anexo) { const t = anexo.tipo === 'audio' ? '' : texto; if (await enviar({ text: t, media: { base64: await base64(anexo.arquivo), mimetype: anexo.arquivo.type || 'application/octet-stream', fileName: anexo.arquivo.name, kind: anexo.tipo } })) saiu(t); return; }
    if (!texto.trim()) return; const t = texto; if (await enviar({ text: t })) saiu(t);
    campo.current?.focus();
  };
  const anexar = (f?: File) => {
    if (arquivo.current) arquivo.current.value = '';
    if (!f || incerto || desconectado) return;
    if (f.size > LIMITE) { avisar('⚠️ Arquivo acima de 16 MB'); return; }
    setAnexo(anexoDe(f)); campo.current?.focus();
  };
  useImperativeHandle(mao, () => ({ anexar, consultar, focar: () => campo.current?.focus() }));

  const gravar = async () => {
    if (pedindo.current || gravador.current) return; pedindo.current = true;
    try {
      const som = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!vivo.current) { som.getTracks().forEach(t => t.stop()); return; } // trocou de conversa enquanto o navegador pedia permissão
      const mime = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => (window as any).MediaRecorder?.isTypeSupported?.(t)) || '';
      const mr = new MediaRecorder(som, mime ? { mimeType: mime } : undefined), partes: Blob[] = [], g = { mr, desde: Date.now(), descartar: false };
      mr.ondataavailable = e => { if (e.data.size) partes.push(e.data); };
      mr.onstop = () => { som.getTracks().forEach(t => t.stop()); if (g.descartar) return; const blob = new Blob(partes, { type: mr.mimeType || mime || 'audio/webm' }); setAudio(audioDe(blob)); };
      setSegundos(0); mr.start(); setGravando(g);
    } catch { if (vivo.current) avisar('⚠️ Sem acesso ao microfone'); } finally { pedindo.current = false; }
  };
  const pararGravacao = (descartar: boolean) => { if (!gravando) return; gravando.descartar = descartar; gravando.mr.stop(); setGravando(null); };
  const enviarAudio = async () => { if (audio) await enviar({ media: { base64: await base64(audio.blob), mimetype: audio.mime.split(';')[0], fileName: 'audio', kind: 'audio' } }); };

  // Respostas rápidas: pelo botão ou digitando "/" no começo. Escolher só escreve no campo; quem envia é a pessoa.
  const buscarRespostas = async () => { if (respostas && Date.now() - respostas.em < 60000) { setLista(respostas.itens); return; } const { data } = await api.get<any>('/inbox/quick-replies'); if (data) { respostas = { em: Date.now(), itens: data.items }; setLista(data.items); } else setLista(l => l || []); };
  const abrirRapidas = (busca = '', barra = false) => { setRapidas({ aberta: true, busca, barra }); setMarcada(0); void buscarRespostas(); };
  const fecharRapidas = () => setRapidas({ aberta: false, busca: '' });
  const achadas = useMemo(() => { const b = semAcento(rapidas.busca.trim()); return (lista || []).filter(r => !b || semAcento(`${r.title} ${r.body}`).includes(b)); }, [lista, rapidas.busca]);
  const usar = (r: Resposta) => { const n = (conv.customer?.confirmed && conv.customer.name) || conv.name || '', corpo = (n ? r.body : r.body.replace(/,?\s*\{(nome|primeiro_nome)\}/g, '')).replace(/\{nome\}/g, n).replace(/\{primeiro_nome\}/g, n.split(' ')[0]).replace(/\{app\}/g, 'https://www.tubaraoemprestimo.com.br'); setTexto(t => (rapidas.barra || !t.trim() ? corpo : `${t.trimEnd()}\n${corpo}`)); fecharRapidas(); campo.current?.focus(); };
  const mudar = (v: string) => { setTexto(v); if (/^\/\S{0,30}$/.test(v)) { if (!rapidas.aberta) abrirRapidas(v.slice(1), true); else { setRapidas({ aberta: true, busca: v.slice(1), barra: true }); setMarcada(0); } } else if (rapidas.barra) fecharRapidas(); };
  const inserir = (e: string) => { const t = campo.current, i = t?.selectionStart ?? texto.length, f = t?.selectionEnd ?? i; setTexto(texto.slice(0, i) + e + texto.slice(f)); requestAnimationFrame(() => { t?.focus(); t?.setSelectionRange(i + e.length, i + e.length); }); };
  const teclado = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (rapidas.barra && rapidas.aberta) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setMarcada(m => (achadas.length ? (m + (e.key === 'ArrowDown' ? 1 : -1) + achadas.length) % achadas.length : 0)); return; }
      // Com a lista aberta, Enter só escolhe. Sem resposta para escolher, não envia a barra para o cliente.
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); if (achadas[marcada]) usar(achadas[marcada]); return; }
      if (e.key === 'Escape') { e.preventDefault(); fecharRapidas(); return; }
    }
    if (e.key === 'Enter' && !e.shiftKey && computador && enter === 'sim') { e.preventDefault(); void submeter(); }
  };
  const colar = (e: React.ClipboardEvent) => { const f = [...e.clipboardData.files][0]; if (f && !e.clipboardData.getData('text/plain')) { e.preventDefault(); anexar(f); } }; // planilha copiada traz texto e imagem: vale o texto
  const itens = (barra: boolean) => <>
    {achadas.map((r, i) => <button key={r.id} type="button" id={`rapida-${i}`} role="option" aria-selected={barra && i === marcada} onClick={() => usar(r)} className={`block w-full rounded-lg px-3 py-2 text-left hover:bg-z-trilho ${barra && i === marcada ? 'bg-z-trilho' : ''}`}><span className="block font-semibold">{r.title}</span><span className="line-clamp-2 text-xs text-z-secundario">{r.body}</span></button>)}
    {lista && !achadas.length && <p className="p-3 text-z-secundario">{lista.length ? 'Nenhuma resposta com esse texto. Esc fecha esta lista.' : 'Nenhuma resposta cadastrada. Crie em Respostas rápidas, no menu da Central.'}</p>}{!lista && <p className="p-3 text-z-secundario">Carregando…</p>}
  </>;

  return (
    <div ref={caixa} className="ct-compositor relative shrink-0 border-t border-z-divisoria px-2 pt-2 md:px-3" style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}>
      {desconectado && <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-sinal-red-950/50 px-3 py-2 text-sm text-sinal-red-200"><span className="min-w-0 flex-1"><strong>WhatsApp desconectado.</strong> Nada foi enviado. O texto fica guardado aqui enquanto o painel estiver aberto.</span><Botao onClick={onVerificar}>Verificar agora</Botao></div>}
      {incerto?.emCurso && !enviando && <p role="status" className="mb-2 rounded-lg bg-z-apoio px-3 py-2 text-sm">Envio em andamento. Aguarde a resposta antes de mandar outra mensagem.</p>}
      {whatsapp && incerto && !incerto.emCurso && <div role="alert" className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-sinal-amber-950/40 px-3 py-2 text-sm text-sinal-amber-200"><span className="min-w-0 flex-1 basis-60"><strong>{incerto.naoRecebido ? 'O servidor não recebeu.' : 'Envio a confirmar.'}</strong> {incerto.naoRecebido ? 'A mensagem não consta na conversa. Você decide se envia de novo.' : 'A conexão caiu antes da resposta. Consulte antes de tentar outra vez.'}</span><Botao onClick={consultar}>Consultar estado</Botao>{incerto.naoRecebido && <><Botao tom="ouro" disabled={enviando} onClick={async () => { const { payload, clientRequestId } = incerto; if (await enviar(payload, clientRequestId)) saiu(payload.text); }}>Enviar de novo</Botao><Botao onClick={() => marcarIncerto(null)}>Descartar</Botao></>}</div>}
      {citada && <div className="ct-citacao mb-2 flex items-center gap-2 rounded-lg py-1 pl-3 pr-1 text-sm"><span className="min-w-0 flex-1"><span className="line-clamp-1"><strong>Respondendo:</strong> {citada.text || 'arquivo'}</span>{!anexo && <span className="block text-xs text-z-secundario">Em texto, o cliente pode receber a resposta sem a citação.</span>}</span><Icone label="Cancelar citação" onClick={() => onCitada(null)}><X size={16} /></Icone></div>}
      {anexo && <div className="mb-2 flex items-center gap-3 rounded-lg bg-z-apoio p-2 text-sm">
        {anexo.tipo === 'image' && anexo.url ? <img src={anexo.url} alt="Prévia do anexo" className="h-16 w-16 shrink-0 rounded-md object-cover" /> : anexo.tipo === 'video' && anexo.url ? <video src={anexo.url} muted className="h-16 w-16 shrink-0 rounded-md object-cover" /> : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-z-trilho"><FileText size={22} aria-hidden="true" /></span>}
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{anexo.arquivo.name}</span><span className="text-xs text-z-secundario">{tamanho(anexo.arquivo.size)}. {enviando ? 'Enviando…' : anexo.tipo === 'audio' ? 'Vai como áudio, sem legenda.' : 'O texto abaixo vai como legenda.'}</span></span>
        <Icone label="Remover anexo" disabled={enviando} onClick={() => setAnexo(null)}><X size={18} /></Icone>
      </div>}
      {rapidas.aberta && rapidas.barra && <div role="listbox" id="rapidas" aria-label="Respostas rápidas" className="ct-flutuante absolute inset-x-2 bottom-full z-20 ct-rapidas mb-1 overflow-y-auto rounded-xl border border-z-divisoria bg-z-apoio p-1 text-sm md:inset-x-3">{itens(true)}</div>}
      {rapidas.aberta && !rapidas.barra && <Flutuante ancora={botaoRapida.current} onFechar={fecharRapidas} rotulo="Respostas rápidas" largura={360} lado="esquerda"><input data-foco="" value={rapidas.busca} onChange={e => setRapidas({ aberta: true, busca: e.target.value })} placeholder="Buscar por título ou texto" aria-label="Buscar resposta rápida" className="ct-campo mb-1 w-full" /><div role="listbox" aria-label="Respostas rápidas">{itens(false)}</div></Flutuante>}
      {emojis && <Flutuante ancora={botaoEmoji.current} onFechar={() => setEmojis(false)} rotulo="Emojis" largura={336} lado="esquerda"><div className="grid grid-cols-8 gap-0.5">{EMOJIS.map(e => <button key={e} type="button" onClick={() => inserir(e)} className="flex h-10 items-center justify-center rounded-md text-xl hover:bg-z-trilho">{e}</button>)}</div></Flutuante>}

      {audio ? <div className="flex items-center gap-2"><Icone label="Descartar áudio" disabled={enviando} onClick={() => setAudio(null)}><Trash2 size={20} /></Icone><audio src={audio.url} controls className="h-11 min-w-0 flex-1" /><Botao tom="ouro" disabled={parado} onClick={enviarAudio}>{enviando ? <Loader2 size={18} className="animate-spin motion-reduce:animate-none" /> : <Send size={18} />} Enviar</Botao></div>
        : gravando ? <div className="flex items-center gap-2"><Icone label="Cancelar gravação" onClick={() => pararGravacao(true)}><Trash2 size={20} /></Icone><p role="status" className="flex min-w-0 flex-1 items-center gap-2 text-sm"><span className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-sinal-red-500 motion-reduce:animate-none" aria-hidden="true" /> <span className="truncate">Gravando, {Math.floor(segundos / 60)}:{String(segundos % 60).padStart(2, '0')}. Pare para ouvir antes de enviar.</span></p><Botao tom="perigo" onClick={() => pararGravacao(false)}><Square size={16} /> Parar</Botao></div>
        : <form onSubmit={e => { e.preventDefault(); void submeter(); }} className="flex items-end gap-0.5 md:gap-1">
          {!computador && <Icone ref={botaoRapida} label="Respostas rápidas" aria-expanded={rapidas.aberta} onClick={() => (rapidas.aberta ? fecharRapidas() : abrirRapidas())}><Zap size={21} /></Icone>}
          {computador && <><Icone ref={botaoEmoji} label="Emojis" aria-expanded={emojis} onClick={() => setEmojis(v => !v)}><Smile size={21} /></Icone><Icone ref={botaoRapida} label="Respostas rápidas. Também abre com a barra" aria-expanded={rapidas.aberta} onClick={() => (rapidas.aberta ? fecharRapidas() : abrirRapidas())}><Zap size={21} /></Icone></>}
          <Icone label="Anexar arquivo" disabled={!!incerto || desconectado} onClick={() => arquivo.current?.click()}>{computador ? <Paperclip size={21} /> : <Plus size={22} />}</Icone>
          <input ref={arquivo} type="file" hidden accept={ACEITOS} onChange={e => anexar(e.target.files?.[0])} />
          <textarea ref={campo} value={texto} onChange={e => mudar(e.target.value)} onKeyDown={teclado} onPaste={colar} rows={1} placeholder={assume ? 'Mensagem (ao enviar, você assume)' : 'Mensagem'} aria-label="Mensagem" aria-describedby={assume ? 'ct-assume' : undefined} role="combobox" aria-expanded={rapidas.aberta && !!rapidas.barra} aria-controls="rapidas" aria-activedescendant={rapidas.barra && achadas.length ? `rapida-${marcada}` : undefined} className="ct-campo ct-mensagem min-w-0 flex-1 resize-none" />
          {assume && <span id="ct-assume" className="sr-only">Ao enviar, você assume o atendimento e a resposta automática para nesta conversa.</span>}
          {texto.trim() || anexo ? <Icone label="Enviar" ouro disabled={parado} onClick={() => void submeter()}>{enviando ? <Loader2 size={20} className="animate-spin motion-reduce:animate-none" /> : <Send size={20} />}</Icone> : <Icone label="Gravar áudio" disabled={desconectado || !!incerto} onClick={gravar}><Mic size={21} /></Icone>}
        </form>}
    </div>
  );
});
