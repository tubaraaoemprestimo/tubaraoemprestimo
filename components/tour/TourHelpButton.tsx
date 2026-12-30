import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { HelpCircle } from 'lucide-react';
import { TOUR_ENABLED } from './config';
import { tour } from './store';
import './tour.css';

/** Entrada da ajuda. `text` mostra rótulo nas telas de acesso, que não têm cabeçalho compartilhado. */
export const TourHelpButton: React.FC<{ text?: boolean; className?: string; /** Desenho próprio no lugar do ícone e do texto padrão. */ children?: React.ReactNode }> = ({ text = false, className = '', children }) => {
  const ref = useRef<HTMLButtonElement>(null);
  const arrived = useSyncExternalStore(tour.subscribe, () => tour.get().arrived);
  useEffect(() => tour.registerTrigger(), []);
  if (!TOUR_ENABLED) return null;
  const nome = children ? 'Ajuda desta tela' : 'Tour desta tela';
  return (
    <button
      ref={ref}
      type="button"
      data-tb-help=""
      data-tb-tour="ajuda.guia"
      aria-label={arrived ? `${nome}, há um guia para continuar` : nome}
      title={nome}
      aria-haspopup="dialog"
      // Não tira o foco de um campo em edição só por tocar na ajuda.
      onMouseDown={e => e.preventDefault()}
      onClick={() => { void tour.open(ref.current); }}
      className={children ? className : `tbt-ajuda ${text ? 'tbt-ajuda-texto' : ''} ${className}`}
    >
      {children ?? <><HelpCircle size={text ? 16 : 22} aria-hidden="true" />{text && <span>Ajuda desta tela</span>}</>}
      {arrived && <span className="tbt-ponto" aria-hidden="true" />}
    </button>
  );
};
