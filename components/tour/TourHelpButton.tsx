import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { HelpCircle } from 'lucide-react';
import { TOUR_ENABLED } from './config';
import { tour } from './store';
import './tour.css';

/** Entrada da ajuda. `text` mostra rótulo nas telas de acesso, que não têm cabeçalho compartilhado. */
export const TourHelpButton: React.FC<{ text?: boolean; className?: string }> = ({ text = false, className = '' }) => {
  const ref = useRef<HTMLButtonElement>(null);
  const arrived = useSyncExternalStore(tour.subscribe, () => tour.get().arrived);
  useEffect(() => tour.registerTrigger(), []);
  if (!TOUR_ENABLED) return null;
  return (
    <button
      ref={ref}
      type="button"
      data-tb-help=""
      data-tb-tour="ajuda.guia"
      aria-label={arrived ? 'Tour desta tela, há um guia para continuar' : 'Tour desta tela'}
      title="Tour desta tela"
      aria-haspopup="dialog"
      // Não tira o foco de um campo em edição só por tocar na ajuda.
      onMouseDown={e => e.preventDefault()}
      onClick={() => { void tour.open(ref.current); }}
      className={`tbt-ajuda ${text ? 'tbt-ajuda-texto' : ''} ${className}`}
    >
      <HelpCircle size={text ? 16 : 22} aria-hidden="true" />
      {text && <span>Ajuda desta tela</span>}
      {arrived && <span className="tbt-ponto" aria-hidden="true" />}
    </button>
  );
};
