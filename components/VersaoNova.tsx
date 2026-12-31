import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { haVersaoNova } from '../services/versao';

const INTERVALO = 15 * 60_000;
/** Aplicativo instalado pode ficar dias aberto. Ao voltar para ele, avisa que há versão nova; quem decide a hora de recarregar é a pessoa. */
export const VersaoNova: React.FC = () => {
  const [nova, setNova] = useState(false), ultima = useRef(Date.now());
  useEffect(() => {
    const conferir = () => void haVersaoNova().then(s => { if (s) setNova(true); });
    const voltou = () => { if (document.visibilityState !== 'visible' || Date.now() - ultima.current < INTERVALO) return; ultima.current = Date.now(); conferir(); };
    // Uma parte do aplicativo não baixou: se for por causa de publicação, dizer isso é mais útil que um botão que não responde.
    window.addEventListener('vite:preloadError', conferir); document.addEventListener('visibilitychange', voltou);
    return () => { window.removeEventListener('vite:preloadError', conferir); document.removeEventListener('visibilitychange', voltou); };
  }, []);
  if (!nova) return null;
  return (
    <div role="status" data-ui="versao-nova" className="fixed inset-x-3 top-3 z-[110] mx-auto flex max-w-md flex-wrap items-center gap-3 rounded-2xl border border-acento-ouro/50 bg-z-cartao p-3 text-sm text-tinta shadow-xl">
      <RefreshCw size={18} aria-hidden="true" className="shrink-0 text-acento-ouro" />
      <span className="min-w-0 flex-1">Há uma versão nova do aplicativo. Termine o que está fazendo e atualize.</span>
      <span className="ml-auto flex gap-2">
        <button type="button" onClick={() => setNova(false)} className="min-h-[44px] rounded-lg px-3 font-semibold text-z-secundario hover:text-tinta">Depois</button>
        <button type="button" onClick={() => window.location.reload()} className="min-h-[44px] rounded-lg bg-acento px-4 font-bold text-base-sobre-destaque">Atualizar</button>
      </span>
    </div>
  );
};
