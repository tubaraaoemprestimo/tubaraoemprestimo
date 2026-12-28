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
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none bg-transparent p-0 text-tinta backdrop:bg-black/80 sm:m-auto sm:h-fit sm:max-h-[92dvh] sm:max-w-xl">
      <div className="flex h-full max-h-[100dvh] flex-col border-z-divisoria bg-z-poco-suave sm:max-h-[92dvh] sm:rounded-2xl sm:border">
        <header className="flex shrink-0 items-center gap-2 border-b border-z-divisoria px-4 py-3" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
          <h2 id={id} className="min-w-0 flex-1 text-base font-bold text-acento-ouro">{titulo}</h2>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="flex h-11 w-11 items-center justify-center rounded-lg text-z-secundario hover:bg-z-apoio hover:text-tinta"><X size={20} /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4">{children}</div>
        {rodape && <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-z-divisoria px-4 py-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>{rodape}</footer>}
      </div>
    </dialog>
  );
}

const TOM = { dourado: 'bg-acento text-base-sobre-destaque hover:bg-acento-e2c050', neutro: 'bg-z-apoio text-z-tinta-100 hover:bg-z-trilho', perigo: 'bg-sinal-red-800 text-tinta hover:bg-sinal-red-700' };
export function Botao({ tom = 'neutro', className = '', ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { tom?: keyof typeof TOM }) {
  return <button type="button" {...p} className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${TOM[tom]} ${className}`} />;
}
export const campo = 'min-h-[44px] w-full rounded-lg border border-z-campo-700 bg-base-campo px-3 text-base text-tinta outline-none focus:border-acento-foco disabled:opacity-60';
export function Campo({ rotulo, ajuda, children }: { rotulo: string; ajuda?: React.ReactNode; children: React.ReactNode }) {
  return <label className="block text-sm"><span className="mb-1 block font-semibold text-z-tinta-200">{rotulo}</span>{children}{ajuda && <span className="mt-1 block text-xs text-z-secundario">{ajuda}</span>}</label>;
}
export function Aviso({ tom = 'atencao', children }: { tom?: 'atencao' | 'erro' | 'ok'; children: React.ReactNode }) {
  const cls = { atencao: 'border-sinal-amber-700/50 bg-sinal-amber-950/40 text-sinal-amber-200', erro: 'border-sinal-red-700/50 bg-sinal-red-950/50 text-sinal-red-200', ok: 'border-sinal-green-700/50 bg-sinal-green-950/40 text-sinal-green-200' }[tom];
  return <div role={tom === 'erro' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>{children}</div>;
}
