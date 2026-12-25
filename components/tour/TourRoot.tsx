import React, { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { TOUR_ENABLED } from './config';
import { tour } from './store';
import { TourHelp } from './TourHelp';
import { TourLayer } from './TourLayer';
import { TourVisit } from './TourVisit';
import './tour.css';

/** Erro na ajuda desliga só a ajuda. A página continua montada e utilizável. */
class TourBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  declare props: { children: React.ReactNode };
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { tour.fail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

const Coordinator: React.FC = () => {
  const { pathname, search } = useLocation();
  const snap = useSyncExternalStore(tour.subscribe, tour.get);
  useEffect(() => { tour.onRoute(pathname, search); }, [pathname, search]);
  useEffect(() => tour.dispose, []);

  if (snap.view === 'visit') return <TourVisit snap={snap} />;
  if (snap.view === 'home' || snap.view === 'index' || snap.view === 'read') return <TourHelp snap={snap} />;
  if (snap.view === 'notice') {
    // Aviso sem camada e sem foco: a pessoa termina o que estava fazendo no próprio campo ou janela.
    return createPortal(
      <div className="tbt-aviso" role="status">
        <p>{snap.notice}</p>
        <button type="button" className="tbt-botao" onMouseDown={e => e.preventDefault()} onClick={tour.close}>Entendi</button>
      </div>,
      document.body,
    );
  }
  if (snap.shield) return <TourLayer passive><div className="tbt-protecao" /></TourLayer>;
  return null;
};

export const TourRoot: React.FC = () => (TOUR_ENABLED ? <TourBoundary><Coordinator /></TourBoundary> : null);
