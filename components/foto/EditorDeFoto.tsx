import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RotateCcw, RotateCw } from 'lucide-react';
import { Button } from '../Button';
import { AVISO_EQUIPE } from '../../services/foto';

type Imagem = { fonte: CanvasImageSource; w: number; h: number; soltar: () => void };
/** Zoom, giros de 90° e deslocamento em frações do lado do quadro. */
type Quadro = { z: number; g: number; x: number; y: number };
const INICIO: Quadro = { z: 1, g: 0, x: 0, y: 0 }, limitar = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n));
const SETAS: Record<string, [number, number]> = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] };

async function abrir(b: Blob): Promise<Imagem> {
  try { const m = await createImageBitmap(b, { imageOrientation: 'from-image' }); return { fonte: m, w: m.width, h: m.height, soltar: () => m.close() }; }
  catch { /* navegador sem suporte: abre como imagem comum */ }
  const url = URL.createObjectURL(b), i = new Image();
  try { i.src = url; await i.decode(); return { fonte: i, w: i.naturalWidth, h: i.naturalHeight, soltar: () => URL.revokeObjectURL(url) }; }
  catch (e) { URL.revokeObjectURL(url); throw e; }
}
/** O mesmo desenho serve à prévia e ao arquivo: o que aparece é o que é salvo. */
function desenhar(c: HTMLCanvasElement, i: Imagem, q: Quadro) {
  const l = c.width, x = c.getContext('2d')!, s = (l * q.z) / Math.min(i.w, i.h);
  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, 0, l, l); x.imageSmoothingQuality = 'high';
  x.translate(l / 2 + q.x * l, l / 2 + q.y * l); x.rotate((q.g * Math.PI) / 2); x.scale(s, s); x.drawImage(i.fonte, -i.w / 2, -i.h / 2);
}

/** Ajuste do recorte: arrastar, ampliar, girar. Só no aparelho; nada é enviado antes de "Salvar foto". `onSalvar` devolve a mensagem de erro, ou null. */
export function EditorDeFoto({ origem, onSalvar, onCancelar, onOcupado }: { origem: Blob; onSalvar: (recorte: Blob) => Promise<string | null>; onCancelar: () => void; onOcupado?: (sim: boolean) => void }) {
  const tela = useRef<HTMLCanvasElement>(null), palco = useRef<HTMLDivElement>(null);
  const [img, setImg] = useState<Imagem | null>(null), [q, setQ] = useState(INICIO), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
  const menor = img ? Math.min(img.w, img.h) : 1, MAX = limitar(menor / 128, 1, 4);
  const mudar = (f: (a: Quadro) => Quadro) => setQ(a => {
    if (!img) return a;
    const n = f(a), z = limitar(n.z, 1, MAX), deitada = n.g % 2 === 1, w = (deitada ? img.h : img.w) / menor, h = (deitada ? img.w : img.h) / menor;
    const mx = Math.max(0, (z * w - 1) / 2), my = Math.max(0, (z * h - 1) / 2);
    return { z, g: n.g, x: limitar(n.x, -mx, mx), y: limitar(n.y, -my, my) };
  });
  const mudarRef = useRef(mudar); mudarRef.current = mudar;

  useEffect(() => {
    let sim = true, minha: Imagem | null = null; setImg(null); setErro(''); setQ(INICIO);
    abrir(origem).then(i => {
      if (!sim) { i.soltar(); return; }
      if (Math.min(i.w, i.h) < 32) { i.soltar(); setErro('Esta foto é pequena demais. Escolha outra.'); return; }
      minha = i; setImg(i);
    }, () => { if (sim) setErro('Este aparelho não conseguiu abrir a foto. Use JPEG, PNG ou WebP.'); });
    return () => { sim = false; minha?.soltar(); };
  }, [origem]);
  useEffect(() => { if (img && tela.current) desenhar(tela.current, img, q); }, [img, q]);
  useEffect(() => {
    const p = palco.current; if (!p) return;
    const roda = (e: WheelEvent) => { e.preventDefault(); mudarRef.current(a => ({ ...a, z: a.z * (e.deltaY < 0 ? 1.06 : 0.94) })); };
    p.addEventListener('wheel', roda, { passive: false }); return () => p.removeEventListener('wheel', roda);
  }, []);

  const dedos = useRef(new Map<number, { x: number; y: number }>());
  const baixar = (e: React.PointerEvent) => { if (!img || ocupado) return; dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); palco.current!.setPointerCapture(e.pointerId); };
  const arrastar = (e: React.PointerEvent) => {
    const antes = dedos.current.get(e.pointerId); if (!antes) return;
    const agora = { x: e.clientX, y: e.clientY }, outro = [...dedos.current].find(([k]) => k !== e.pointerId)?.[1], l = palco.current!.clientWidth;
    if (outro) { const k = Math.hypot(agora.x - outro.x, agora.y - outro.y) / (Math.hypot(antes.x - outro.x, antes.y - outro.y) || 1); mudar(a => ({ ...a, z: a.z * k })); }
    else mudar(a => ({ ...a, x: a.x + (agora.x - antes.x) / l, y: a.y + (agora.y - antes.y) / l }));
    dedos.current.set(e.pointerId, agora);
  };
  const soltar = (e: React.PointerEvent) => { dedos.current.delete(e.pointerId); };
  const teclas = (e: React.KeyboardEvent) => { const p = SETAS[e.key]; if (p) { e.preventDefault(); mudar(a => ({ ...a, x: a.x + p[0], y: a.y + p[1] })); } };

  const salvar = async () => {
    if (!img || ocupado) return; setErro(''); setOcupado(true); onOcupado?.(true);
    const c = document.createElement('canvas'); c.width = c.height = Math.max(32, Math.min(1024, Math.round(menor / q.z))); desenhar(c, img, q);
    const b = await new Promise<Blob | null>(ok => c.toBlob(ok, 'image/jpeg', 0.92));
    const falha = b ? await onSalvar(b) : 'Não foi possível preparar a foto. Tente de novo.';
    onOcupado?.(false); setOcupado(false); if (falha) setErro(falha);
  };
  const acao = 'inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-z-borda px-3 text-sm font-semibold text-tinta hover:border-acento-ouro disabled:opacity-50';
  return (
    <div className="space-y-4">
      <div ref={palco} tabIndex={0} role="group" aria-label="Enquadramento da foto. Arraste ou use as setas para mover." onKeyDown={teclas} onPointerDown={baixar} onPointerMove={arrastar} onPointerUp={soltar} onPointerCancel={soltar}
        className="relative mx-auto aspect-square w-full max-w-[300px] cursor-grab touch-none select-none overflow-hidden rounded-2xl bg-base-poco focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento-ouro">
        <canvas ref={tela} width={600} height={600} aria-hidden="true" className={`h-full w-full ${img ? '' : 'invisible'}`} />
        {img ? <span aria-hidden="true" className="pointer-events-none absolute inset-2 rounded-full shadow-[0_0_0_999px_rgba(0,0,0,.45)] outline outline-2 outline-white/80" />
          : !erro && <span role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-z-secundario"><Loader2 size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> Abrindo a foto…</span>}
      </div>
      <label className="flex items-center gap-3 text-sm text-z-secundario">Zoom<input type="range" min={1} max={MAX} step={0.01} value={q.z} disabled={!img || MAX <= 1 || ocupado} onChange={e => { const z = Number(e.target.value); mudar(a => ({ ...a, z })); }} className="h-11 flex-1 accent-acento-ouro" /></label>
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className={acao} disabled={!img || ocupado} onClick={() => mudar(a => ({ ...a, g: (a.g + 1) % 4, x: -a.y, y: a.x }))}><RotateCw size={16} aria-hidden="true" /> Girar</button>
        <button type="button" className={acao} disabled={!img || ocupado} onClick={() => setQ(INICIO)}><RotateCcw size={16} aria-hidden="true" /> Redefinir</button>
      </div>
      <p className="text-center text-xs text-z-secundario">{AVISO_EQUIPE}</p>
      {erro && <p role="alert" className="text-center text-sm text-sinal-red-400">{erro}</p>}
      <div className="flex gap-3">
        <Button type="button" variant="secondary" className="min-w-0 flex-1 !px-3" disabled={ocupado} onClick={onCancelar}>Cancelar</Button>
        <Button type="button" variant="gold" className="min-w-0 flex-1 !px-3" disabled={!img || ocupado} isLoading={ocupado} onClick={salvar}>Salvar foto</Button>
      </div>
    </div>
  );
}
