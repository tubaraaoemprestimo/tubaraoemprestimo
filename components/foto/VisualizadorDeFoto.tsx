import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Loader2, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { carregarFoto, Fonte } from '../../services/foto';

const MAX = 5, INTEIRA = { z: 1, x: 0, y: 0 }, limitar = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const botao = 'flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white';
const parar = (e: React.SyntheticEvent) => e.stopPropagation(); // o clique não chega à linha, ao cartão nem aos detalhes de trás

/**
 * Foto de perfil inteira, por cima de qualquer tela. Só consulta: sem baixar, editar ou compartilhar.
 * Janela nativa: fica acima da ficha aberta, prende o foco e o devolve ao botão de origem ao fechar.
 */
export function VisualizadorDeFoto({ nome, fonte, versao, onFechar, onSumiu }: { nome: string; fonte: Fonte; versao: string; onFechar: () => void; onSumiu?: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null), palco = useRef<HTMLDivElement>(null), vivos = useRef({ fonte, onFechar, onSumiu }); vivos.current = { fonte, onFechar, onSumiu };
  const [url, setUrl] = useState(''), [falhou, setFalhou] = useState(false), [vez, setVez] = useState(0), [v, setV] = useState(INTEIRA);
  const mover = (f: (a: typeof v) => typeof v) => setV(a => {
    const n = f(a), z = limitar(n.z, 1, MAX), r = palco.current?.getBoundingClientRect(), mx = r ? r.width * (z - 1) / 2 : 0, my = r ? r.height * (z - 1) / 2 : 0;
    return { z, x: limitar(n.x, -mx, mx), y: limitar(n.y, -my, my) };
  });
  const zoom = (k: number) => mover(a => ({ z: a.z * k, x: a.x * k, y: a.y * k }));

  useEffect(() => {
    const d = dlg.current!, origem = document.activeElement as HTMLElement | null; if (!d.open) d.showModal();
    // O teclado para aqui: a ficha e a lista de trás também fecham com Escape.
    const tecla = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); vivos.current.onFechar(); }
      else if (e.key === '+' || e.key === '=') zoom(1.25); else if (e.key === '-') zoom(0.8); else if (e.key === '0') setV(INTEIRA);
    };
    const roda = (e: WheelEvent) => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.12 : 0.89); };
    // A foto pode ter saído enquanto a tela estava em segundo plano.
    const voltou = () => { if (document.visibilityState === 'visible') setVez(n => n + 1); };
    d.addEventListener('keydown', tecla); d.addEventListener('wheel', roda, { passive: false }); document.addEventListener('visibilitychange', voltou);
    return () => { d.removeEventListener('keydown', tecla); d.removeEventListener('wheel', roda); document.removeEventListener('visibilitychange', voltou); if (d.open) d.close(); origem?.isConnected && origem.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => {
    const c = new AbortController(); let minha = ''; setUrl(''); setFalhou(false); setV(INTEIRA);
    void carregarFoto(vivos.current.fonte, 'g', c.signal).then(r => {
      if (c.signal.aborted) { if (r.url) URL.revokeObjectURL(r.url); return; }
      if (r.url) { minha = r.url; setUrl(r.url); } else if (r.ausente) { vivos.current.onSumiu?.(); vivos.current.onFechar(); } else setFalhou(true);
    });
    return () => { c.abort(); if (minha) URL.revokeObjectURL(minha); };
  }, [fonte.quem, versao, vez]);

  // Um dedo arrasta, dois ampliam. Toque simples fora da imagem fecha.
  const dedos = useRef(new Map<number, { x: number; y: number }>()), andou = useRef(false);
  const baixar = (e: React.PointerEvent) => { if (!dedos.current.size) andou.current = false; else andou.current = true; dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); palco.current!.setPointerCapture(e.pointerId); };
  const arrastar = (e: React.PointerEvent) => {
    const antes = dedos.current.get(e.pointerId); if (!antes) return;
    const agora = { x: e.clientX, y: e.clientY }, outro = [...dedos.current].find(([k]) => k !== e.pointerId)?.[1];
    if (!outro && !andou.current && Math.hypot(agora.x - antes.x, agora.y - antes.y) <= 4) return;
    andou.current = true;
    if (outro) zoom(Math.hypot(agora.x - outro.x, agora.y - outro.y) / (Math.hypot(antes.x - outro.x, antes.y - outro.y) || 1));
    else mover(a => ({ ...a, x: a.x + agora.x - antes.x, y: a.y + agora.y - antes.y }));
    dedos.current.set(e.pointerId, agora);
  };
  const soltar = (e: React.PointerEvent) => {
    if (!dedos.current.delete(e.pointerId) || dedos.current.size || andou.current || e.type === 'pointercancel') return;
    const i = palco.current?.querySelector('img')?.getBoundingClientRect();
    if (!i || e.clientX < i.left || e.clientX > i.right || e.clientY < i.top || e.clientY > i.bottom) onFechar();
  };

  return ReactDOM.createPortal(
    <dialog ref={dlg} data-ui="foto-ampliada" aria-label={`Foto de ${nome}`} onCancel={e => { e.preventDefault(); onFechar(); }} onClick={parar} onPointerDown={parar} onMouseDown={parar}
      className="m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-hidden bg-black/90 p-0 text-white backdrop:bg-transparent">
      <div className="flex h-full flex-col" style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)', paddingLeft: 'env(safe-area-inset-left)', paddingRight: 'env(safe-area-inset-right)' }}>
        <div className="flex items-center gap-3 px-4 py-3">
          <p className="min-w-0 flex-1 truncate text-base font-semibold">{nome}</p>
          <button type="button" autoFocus onClick={onFechar} aria-label="Fechar foto" className={botao}><X size={22} aria-hidden="true" /></button>
        </div>
        <div ref={palco} onPointerDown={baixar} onPointerMove={arrastar} onPointerUp={soltar} onPointerCancel={soltar} className="flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden" style={{ cursor: v.z > 1 ? 'grab' : 'default' }}>
          {url ? <img src={url} alt={`Foto de ${nome}`} draggable={false} onError={() => { setUrl(''); setFalhou(true); }} className="h-auto max-w-none" style={{ width: 'min(92vw, 74dvh, 760px)', transform: `translate(${v.x}px,${v.y}px) scale(${v.z})` }} />
            : falhou ? (
              <div role="alert" className="space-y-4 p-6 text-center" onPointerDown={parar}>
                <p>Não foi possível abrir a foto</p>
                <div className="flex justify-center gap-3">
                  <button type="button" onClick={() => setVez(n => n + 1)} className="min-h-[44px] rounded-lg bg-white px-4 font-semibold text-black">Tentar novamente</button>
                  <button type="button" onClick={onFechar} className="min-h-[44px] rounded-lg border border-white/40 px-4 font-semibold">Fechar</button>
                </div>
              </div>)
            : <p role="status" className="flex items-center gap-2"><Loader2 size={20} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> Abrindo a foto…</p>}
        </div>
        <div className="flex items-center justify-center gap-3 px-4 py-3">
          <button type="button" onClick={() => zoom(0.8)} disabled={!url || v.z <= 1} aria-label="Reduzir" className={botao}><Minus size={20} aria-hidden="true" /></button>
          <button type="button" onClick={() => setV(INTEIRA)} disabled={!url || v.z === 1} aria-label="Restaurar tamanho" className={botao}><RotateCcw size={18} aria-hidden="true" /></button>
          <button type="button" onClick={() => zoom(1.25)} disabled={!url || v.z >= MAX} aria-label="Ampliar" className={botao}><Plus size={20} aria-hidden="true" /></button>
          <span role="status" className="sr-only">{url ? `Ampliação de ${Math.round(v.z * 100)} por cento` : ''}</span>
        </div>
      </div>
    </dialog>, document.body);
}
