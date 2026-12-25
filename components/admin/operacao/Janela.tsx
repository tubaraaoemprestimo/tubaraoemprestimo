import React, { useId, useLayoutEffect, useRef } from 'react';
import { X } from 'lucide-react';

/** Janela da Operação 360. Usa <dialog>: foco preso, volta ao botão de origem e fica acima da ficha. Esc fecha só ela. */
export function Janela({ titulo, onFechar, children, rodape }: { titulo: string; onFechar: () => void; children: React.ReactNode; rodape?: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null); const id = useId();
  // Layout effect: ao sair, fecha antes de o elemento deixar a página, e o foco volta ao botão que abriu.
  useLayoutEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => { if (d?.open) d.close(); }; }, []);
  return (
    <dialog ref={ref} role="dialog" aria-modal="true" aria-labelledby={id}
      onCancel={e => { e.preventDefault(); onFechar(); }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onFechar(); } }}
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none bg-transparent p-0 text-white backdrop:bg-black/80 sm:m-auto sm:h-fit sm:max-h-[92dvh] sm:max-w-xl">
      <div className="flex h-full max-h-[100dvh] flex-col border-zinc-800 bg-zinc-950 sm:max-h-[92dvh] sm:rounded-2xl sm:border">
        <header className="flex shrink-0 items-center gap-2 border-b border-zinc-800 px-4 py-3" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
          <h2 id={id} className="min-w-0 flex-1 text-base font-bold text-[#D4AF37]">{titulo}</h2>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="flex h-11 w-11 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-white"><X size={20} /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">{children}</div>
        {rodape && <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-zinc-800 px-4 py-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>{rodape}</footer>}
      </div>
    </dialog>
  );
}

const TOM = { dourado: 'bg-[#D4AF37] text-black hover:bg-[#e2c050]', neutro: 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700', perigo: 'bg-red-800 text-white hover:bg-red-700' };
export function Botao({ tom = 'neutro', className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tom?: keyof typeof TOM }) {
  return <button type="button" {...p} className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${TOM[tom]} ${className}`} />;
}
export const campo = 'min-h-[44px] w-full rounded-lg border border-zinc-700 bg-black px-3 text-base text-white outline-none focus:border-[#D4AF37] disabled:opacity-60';
export function Campo({ rotulo, ajuda, children }: { rotulo: string; ajuda?: React.ReactNode; children: React.ReactNode }) {
  return <label className="block text-sm"><span className="mb-1 block font-semibold text-zinc-200">{rotulo}</span>{children}{ajuda && <span className="mt-1 block text-xs text-zinc-400">{ajuda}</span>}</label>;
}
export function Aviso({ tom = 'atencao', children }: { tom?: 'atencao' | 'erro' | 'ok'; children: React.ReactNode }) {
  const cls = { atencao: 'border-amber-700/50 bg-amber-950/40 text-amber-200', erro: 'border-red-700/50 bg-red-950/50 text-red-200', ok: 'border-green-700/50 bg-green-950/40 text-green-200' }[tom];
  return <div role={tom === 'erro' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>{children}</div>;
}
