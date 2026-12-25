import React, { useSyncExternalStore } from 'react';
import { accentStyle } from './accent';
import { tour } from './store';
import './tour.css';

/** Convite único por perfil, no fluxo da página: não cobre conteúdo, não pega foco e não bloqueia nada. */
export const TourInviteSlot: React.FC = () => {
  const show = useSyncExternalStore(tour.subscribe, () => tour.get().invite);
  if (!show) return null;
  return (
    <section className="tbt-convite" style={accentStyle()} aria-label="Convite para o guia">
      <p><strong>Quer conhecer esta área?</strong> Um guia rápido mostra onde fica cada coisa.</p>
      <div>
        <button type="button" className="tbt-botao tbt-principal" onClick={() => tour.answerInvite('start')}>Iniciar guia</button>
        <button type="button" className="tbt-botao" onClick={() => tour.answerInvite('later')}>Agora não</button>
        <button type="button" className="tbt-botao tbt-discreto" onClick={() => tour.answerInvite('never')}>Não mostrar de novo</button>
      </div>
    </section>
  );
};
