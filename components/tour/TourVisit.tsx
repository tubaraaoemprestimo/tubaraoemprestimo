import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { findRegion, hasRegion, regionBox, revealRegion, viewBox } from './dom';
import { layoutStep, type Layout } from './position';
import { tour, type TourSnapshot } from './store';
import { TourLayer } from './TourLayer';

const same = (a: Layout | null, b: Layout) => !!a && JSON.stringify(a) === JSON.stringify(b);

const VisitCard: React.FC<{ snap: TourSnapshot }> = ({ snap }) => {
  const { visit } = snap;
  const step = visit.steps[visit.index];
  const guide = snap.guides.find(g => g.id === visit.guideId);
  const card = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const preparing = visit.phase === 'preparing';
  const last = visit.index === visit.steps.length - 1;

  const measure = useCallback(() => {
    if (!card.current) return;
    const el = step?.target ? findRegion(step.target) : null;
    const next = layoutStep(el ? regionBox(el) : null, { w: card.current.offsetWidth, h: card.current.offsetHeight }, viewBox());
    setLayout(now => (same(now, next) ? now : next));
  }, [step]);

  useLayoutEffect(() => {
    const el = step?.target && !step.keepScroll ? findRegion(step.target) : null;
    if (el) revealRegion(el, tour.scroll);
    measure();
  }, [step, measure, preparing]);

  // Observadores existem só enquanto a visita está aberta, com no máximo um cálculo por quadro.
  useEffect(() => {
    let frame = 0;
    const plan = () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (tour.stillValid()) measure(); });
    };
    const root = document.getElementById('root');
    const changes = new MutationObserver(plan);
    if (root) changes.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-tb-ctx', 'data-tb-tour', 'class', 'style'] });
    const size = new ResizeObserver(plan);
    if (card.current) size.observe(card.current);
    const view = window.visualViewport;
    window.addEventListener('resize', plan);
    window.addEventListener('scroll', plan, { capture: true, passive: true });
    window.addEventListener('storage', plan);
    view?.addEventListener('resize', plan);
    view?.addEventListener('scroll', plan);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      changes.disconnect();
      size.disconnect();
      window.removeEventListener('resize', plan);
      window.removeEventListener('scroll', plan, { capture: true });
      window.removeEventListener('storage', plan);
      view?.removeEventListener('resize', plan);
      view?.removeEventListener('scroll', plan);
    };
  }, [measure]);

  useEffect(() => { title.current?.focus({ preventScroll: true }); }, [preparing]);

  const hole = layout?.hole;
  return (
    <>
      <div className={`tbt-fundo ${hole ? 'tbt-fundo-claro' : ''}`} />
      {hole && <div className="tbt-foco" style={{ left: hole.x, top: hole.y, width: hole.w, height: hole.h }} />}
      <section
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tbt-titulo"
        aria-describedby="tbt-texto"
        data-tb-place={layout?.placement}
        data-tb-step={step ? `${visit.guideId}/${step.id}` : undefined}
        // Região obrigatória ausente: a pessoa vê a explicação central e os testes enxergam a lacuna.
        data-tb-gap={step?.required && layout && !hasRegion(step.target!) ? '' : undefined}
        className="tbt-cartao"
        style={layout ? { left: layout.card.x, top: layout.card.y } : { visibility: 'hidden' }}
      >
        <header>
          <span className="tbt-etapa">{preparing ? 'Preparando' : `Etapa ${visit.index + 1} de ${visit.steps.length}`}</span>
          <span className="tbt-oculto" aria-live="polite">
            {step ? `Etapa ${visit.index + 1} de ${visit.steps.length}. ${step.title}. ${step.text}` : ''}
          </span>
          <button type="button" className="tbt-icone" aria-label="Fechar e pausar o guia" onClick={tour.pause}><X size={20} aria-hidden="true" /></button>
        </header>
        <div className="tbt-rolagem" data-tb-scroll="">
          <h2 id="tbt-titulo" ref={title} tabIndex={-1}>{step?.title ?? guide?.name}</h2>
          <p id="tbt-texto">{step?.text ?? 'Conferindo o que está disponível nesta tela…'}</p>
        </div>
        {step && (
          <>
            <div className="tbt-progresso" aria-hidden="true"><i style={{ width: `${((visit.index + 1) / visit.steps.length) * 100}%` }} /></div>
            <footer>
              <button type="button" className="tbt-botao" disabled={visit.index === 0} onClick={tour.back}>Voltar</button>
              {last
                ? <button type="button" className="tbt-botao tbt-principal" onClick={tour.finish}>Concluir</button>
                : <button type="button" className="tbt-botao tbt-principal" onClick={tour.next}>Próximo</button>}
              <button type="button" className="tbt-botao tbt-discreto" onClick={tour.pause}>Pausar</button>
              <button type="button" className="tbt-botao tbt-discreto" onClick={tour.skip}>Pular guia</button>
            </footer>
          </>
        )}
      </section>
    </>
  );
};

export const TourVisit: React.FC<{ snap: TourSnapshot }> = ({ snap }) => (
  <TourLayer onEscape={tour.pause}><VisitCard snap={snap} /></TourLayer>
);
