import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronRight, Compass, ListChecks, PauseCircle, Play, RotateCcw, Search, X } from 'lucide-react';
import { guideForContext, tour, type TourSnapshot } from './store';
import { TourLayer } from './TourLayer';
import type { GuideProgress, TourGuide } from './types';

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function progressOf(snap: TourSnapshot, guide: TourGuide): GuideProgress | null {
  const p = snap.prefs.guides[guide.id];
  return p && p.version === guide.version ? p : null;
}

/** Passo salvo só vale se ainda existir no guia. */
const resumeStep = (snap: TourSnapshot, guide: TourGuide) => {
  const p = progressOf(snap, guide);
  return p?.status === 'paused' && guide.steps.some(s => s.id === p.step) ? p.step : undefined;
};

const STATUS: Record<GuideProgress['status'], string> = { done: 'Concluído', paused: 'Pausado', skipped: 'Pulado' };

const Status: React.FC<{ progress: GuideProgress | null }> = ({ progress }) => progress && (
  <small className={`tbt-estado tbt-${progress.status}`}>
    {progress.status === 'done' ? <CheckCircle2 size={13} aria-hidden="true" /> : <PauseCircle size={13} aria-hidden="true" />}
    {STATUS[progress.status]}
  </small>
);

const Item: React.FC<{ icon: React.ReactNode; title: string; hint: string; main?: boolean; onClick: () => void }> = ({ icon, title, hint, main, onClick }) => (
  <button type="button" className={`tbt-item ${main ? 'tbt-item-principal' : ''}`} onClick={onClick}>
    {icon}
    <span><b>{title}</b><small>{hint}</small></span>
    <ChevronRight size={18} aria-hidden="true" />
  </button>
);

/** Janelas são explicadas aqui, fora delas, para não cobrir confirmação, câmera, assinatura ou envio. */
const Windows: React.FC<{ guide: TourGuide }> = ({ guide }) => (
  <section className="tbt-janelas" aria-label="Janelas desta tela">
    <h3>Janelas desta tela</h3>
    {guide.windows!.map(w => (
      <details key={w.id} data-tb-window={w.id}>
        <summary>{w.title}</summary>
        <p>{w.text}</p>
      </details>
    ))}
  </section>
);

const Home: React.FC<{ snap: TourSnapshot; here: TourGuide | null }> = ({ snap, here }) => {
  const overview = snap.guides.find(g => g.overview);
  const step = here && resumeStep(snap, here);
  const overviewStep = overview && resumeStep(snap, overview);
  const seen = here && progressOf(snap, here)?.status === 'done';
  const more = here ? snap.guides.filter(g => g !== here && g.contexts.includes(snap.context ?? '')) : [];
  const hasProgress = Object.keys(snap.prefs.guides).length > 0;
  return (
    <>
      {here ? (
        <>
          {step && <Item main icon={<Play size={20} aria-hidden="true" />} title="Retomar" hint={`${here.name}, de onde você parou`} onClick={() => tour.start(here.id, step)} />}
          <Item main={!step} icon={<Compass size={20} aria-hidden="true" />} title={seen ? 'Rever o guia desta tela' : 'Conhecer esta tela'} hint={here.name} onClick={() => tour.start(here.id)} />
        </>
      ) : <p className="tbt-nota" role="status">Esta tela ainda está carregando ou não tem um guia próprio. Veja os outros assuntos abaixo.</p>}
      {more.map(g => <Item key={g.id} icon={<Compass size={20} aria-hidden="true" />} title={g.name} hint="Mais sobre esta tela" onClick={() => tour.start(g.id, resumeStep(snap, g))} />)}
      {overview && <Item icon={<Play size={20} aria-hidden="true" />} title="Visão geral" hint={overviewStep ? 'Continuar de onde você parou' : overview.name} onClick={() => tour.start(overview.id, overviewStep)} />}
      <Item icon={<ListChecks size={20} aria-hidden="true" />} title="Todos os guias" hint="Procure por assunto e veja seu progresso" onClick={() => tour.show('index')} />
      {here?.windows?.length ? <Windows guide={here} /> : null}
      <p className="tbt-nota">O guia só explica. Ele não toca em botões, não preenche campos e não envia nada por você.</p>
      {hasProgress && (
        <button type="button" className="tbt-botao tbt-discreto tbt-linha" onClick={tour.resetProgress}>
          <RotateCcw size={15} aria-hidden="true" /> Reiniciar meu progresso na ajuda
        </button>
      )}
    </>
  );
};

const Index: React.FC<{ snap: TourSnapshot }> = ({ snap }) => {
  const [query, setQuery] = useState('');
  // Autorização antes da busca: guia que depende de acesso próprio só entra depois de confirmado pela tela.
  const allowed = snap.guides.filter(g => !g.onlyInContext || g.contexts.includes(snap.context ?? '') || !!snap.prefs.guides[g.id]);
  const words = plain(query).split(/\s+/).filter(Boolean);
  const found = allowed.filter(g => {
    const hay = plain(`${g.module} ${g.name} ${g.path}`);
    return words.every(w => hay.includes(w));
  });
  const modules = [...new Set(found.map(g => g.module))];
  return (
    <>
      <label className="tbt-busca">
        <Search size={18} aria-hidden="true" />
        <span className="tbt-oculto">Procurar guia</span>
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Procurar por assunto" autoComplete="off" />
      </label>
      <p className="tbt-oculto" role="status">{found.length} guias</p>
      {!found.length && <p className="tbt-nota">Nenhum guia com esse assunto. Tente uma palavra mais curta.</p>}
      {modules.map(m => (
        <section key={m} className="tbt-modulo" aria-label={m}>
          <h3>{m}</h3>
          {found.filter(g => g.module === m).map(g => (
            <button key={g.id} type="button" className="tbt-item" data-tb-guide={g.id} onClick={() => tour.read(g.id)}>
              <span><b>{g.name}</b><Status progress={progressOf(snap, g)} /></span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          ))}
        </section>
      ))}
    </>
  );
};

const Reading: React.FC<{ snap: TourSnapshot; guide: TourGuide }> = ({ snap, guide }) => {
  const here = guide.overview || guide.contexts.includes(snap.context ?? '');
  const step = resumeStep(snap, guide);
  return (
    <>
      {!guide.overview && <p className="tbt-caminho"><b>Onde fica:</b> {guide.path}</p>}
      <Status progress={progressOf(snap, guide)} />
      <ol className="tbt-passos">{guide.steps.map(s => <li key={s.id}><b>{s.title}</b><p>{s.text}</p></li>)}</ol>
      {guide.windows?.length ? <Windows guide={guide} /> : null}
      {here ? (
        <button type="button" className="tbt-botao tbt-principal tbt-linha" onClick={() => tour.start(guide.id, step)}>{step ? 'Retomar nesta tela' : 'Ver nesta tela'}</button>
      ) : !guide.contexts.length ? (
        <p className="tbt-nota">Esta etapa acontece em uma página protegida, sem guia por cima dela. Leia aqui antes de começar.</p>
      ) : (
        <>
          <p className="tbt-nota">Para ver este guia na tela, siga o caminho acima pelo menu. A ajuda não abre telas por você.</p>
          <button type="button" className="tbt-botao tbt-principal tbt-linha" onClick={() => tour.waitFor(guide.id)}>Avisar quando eu chegar lá</button>
        </>
      )}
    </>
  );
};

const HelpDialog: React.FC<{ snap: TourSnapshot }> = ({ snap }) => {
  const title = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const guide = snap.guides.find(g => g.id === snap.reading);
  const here = guideForContext(snap.guides, snap.context);
  const heading = snap.view === 'index' ? 'Todos os guias' : snap.view === 'read' && guide ? guide.name : 'Ajuda guiada';

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    if (body.current) body.current.scrollTop = 0;
  }, [snap.view, snap.reading]);

  // Enquanto a ajuda está aberta, uma janela obrigatória ou mudança de sessão tem prioridade.
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root) return;
    let frame = 0;
    const watch = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; tour.helpStillValid(); });
    });
    watch.observe(root, { childList: true, subtree: true });
    window.addEventListener('storage', tour.helpStillValid);
    return () => {
      watch.disconnect();
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('storage', tour.helpStillValid);
    };
  }, []);

  return (
    <>
      <div className="tbt-fundo" />
      <section role="dialog" aria-modal="true" aria-labelledby="tbt-ajuda-titulo" className="tbt-painel">
        <header>
          {snap.view !== 'home' && (
            <button type="button" className="tbt-icone" aria-label="Voltar na ajuda" onClick={() => tour.show(snap.view === 'read' ? 'index' : 'home')}>
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          )}
          <h2 id="tbt-ajuda-titulo" ref={title} tabIndex={-1}>{heading}</h2>
          <button type="button" className="tbt-icone" aria-label="Fechar ajuda" onClick={tour.close}><X size={20} aria-hidden="true" /></button>
        </header>
        <div className="tbt-rolagem" data-tb-scroll="" ref={body}>
          {snap.view === 'home' && <Home snap={snap} here={here} />}
          {snap.view === 'index' && <Index snap={snap} />}
          {snap.view === 'read' && guide && <Reading snap={snap} guide={guide} />}
        </div>
      </section>
    </>
  );
};

export const TourHelp: React.FC<{ snap: TourSnapshot }> = ({ snap }) => (
  <TourLayer onEscape={tour.close}><HelpDialog snap={snap} /></TourLayer>
);
