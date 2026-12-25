import { apiService } from '../../services/apiService';
import { temCapacidade } from '../../services/operacao360';
import { CLOSE_SHIELD_MS, INVITE_VERSION, SETTLE_LIMIT_MS, TOUR_ENABLED } from './config';
import { allowedArea, pickContext } from './context';
import { appDialogOpen, hasRegion, isBusy, readMarkers, restoreScroll, riskyFieldFocused, type ScrollMemory } from './dom';
import { eligibleSteps, guiasPermitidos, IDLE, visitReducer, type VisitAction, type VisitState } from './engine';
import { accountKey, emptyPrefs, readPrefs, writePrefs } from './storage';
import type { GuideStatus, InviteStatus, TourArea, TourGuide, TourPrefs } from './types';

// Coordenador único da ajuda. Só lê a tela e a sessão; não navega, não clica e não consulta servidor.

export type HelpView = 'closed' | 'home' | 'index' | 'read' | 'visit' | 'notice';

export interface TourSnapshot {
  view: HelpView;
  area: TourArea | null;
  context: string | null;
  guides: TourGuide[];
  /** Guia aberto para leitura. */
  reading: string | null;
  visit: VisitState;
  prefs: TourPrefs;
  notice: string | null;
  invite: boolean;
  /** Guia que a pessoa pediu para continuar quando chegasse à tela. */
  waiting: string | null;
  arrived: boolean;
  shield: boolean;
}

const INITIAL: TourSnapshot = {
  view: 'closed', area: null, context: null, guides: [], reading: null, visit: IDLE,
  prefs: emptyPrefs(), notice: null, invite: false, waiting: null, arrived: false, shield: false,
};

const INVITE_ROUTES: Record<string, TourArea> = { '/admin': 'admin', '/client/dashboard': 'cliente' };

const loaders: Record<TourArea, () => Promise<{ GUIDES: TourGuide[] }>> = {
  acesso: () => import('./catalog/acesso'),
  cliente: () => import('./catalog/cliente'),
  admin: () => import('./catalog/admin'),
};

let snap = INITIAL;
let location = { pathname: '', search: '' };
let account: string | null = null;
let persistent = false;
let triggers = 0;
let run = 0; // invalida qualquer espera antiga
let shieldTimer = 0;
let inviteTimer = 0;
let arriveTimer = 0;
let opener: HTMLElement | null = null;
const scroll: ScrollMemory = new Map();
const listeners = new Set<() => void>();
const cache: Partial<Record<TourArea, TourGuide[]>> = {};

function set(patch: Partial<TourSnapshot>) {
  snap = { ...snap, ...patch };
  listeners.forEach(fn => fn());
}

function session() {
  const user = apiService.auth.getUser() as { id?: string; role?: string } | null;
  const area = allowedArea(location.pathname, user?.role);
  return { area, account: area && area !== 'acesso' ? accountKey(user?.id) : null };
}

function dispatch(action: VisitAction) {
  set({ visit: visitReducer(snap.visit, action) });
}

/** Sincroniza perfil e conta. Trocar de conta descarta tudo o que era visível da anterior. */
function syncSession(): TourArea | null {
  const now = session();
  if (now.area !== snap.area || now.account !== account) {
    account = now.account;
    const stored = now.area ? readPrefs(now.area, account) : { prefs: emptyPrefs(), persistent: false };
    persistent = stored.persistent;
    const waiting = now.area === snap.area ? snap.waiting : null;
    set({ area: now.area, prefs: stored.prefs, guides: guiasPermitidos((now.area && cache[now.area]) || [], temCapacidade), waiting, arrived: false, context: null });
  }
  return now.area;
}

const currentContext = () => pickContext(location.pathname, readMarkers());

function record(id: string, status: GuideStatus, step?: string) {
  const guide = snap.guides.find(g => g.id === id);
  if (!guide || !snap.area) return;
  // Rever e parar no meio não apaga uma conclusão já registrada nesta versão.
  const before = snap.prefs.guides[id];
  if (before?.status === 'done' && before.version === guide.version && status !== 'done') return;
  const prefs = { ...snap.prefs, guides: { ...snap.prefs.guides, [id]: { status, version: guide.version, ...(step ? { step } : {}) } } };
  set({ prefs });
  writePrefs(snap.area, account, prefs);
}

function saveInvite(status: InviteStatus) {
  if (!snap.area) return;
  const prefs = { ...snap.prefs, invite: { status, version: INVITE_VERSION } };
  set({ prefs, invite: false });
  writePrefs(snap.area, account, prefs);
}

function giveFocusBack() {
  const target = opener?.isConnected ? opener
    : [...document.querySelectorAll<HTMLElement>('[data-tb-help]')].find(b => b.offsetParent !== null) ?? null;
  opener = null;
  // Espera o fundo deixar de ser inerte antes de devolver o foco, sem rolar a página.
  requestAnimationFrame(() => { if (snap.view === 'closed') target?.focus({ preventScroll: true }); });
}

/** Fecha por vontade da pessoa: devolve foco e rolagem e absorve um possível segundo toque. */
function closeByUser() {
  run++;
  restoreScroll(scroll);
  window.clearTimeout(shieldTimer);
  set({ view: 'closed', reading: null, notice: null, visit: IDLE, shield: true });
  shieldTimer = window.setTimeout(() => set({ shield: false }), CLOSE_SHIELD_MS);
  giveFocusBack();
}

/** Some da frente porque a tela mudou. Não mexe em foco nem rolagem da nova situação. */
function interrupt() {
  run++;
  window.clearTimeout(shieldTimer);
  const { visit } = snap;
  if (visit.phase === 'active' && visit.guideId) record(visit.guideId, 'paused', visit.steps[visit.index]?.id);
  scroll.clear();
  opener = null;
  set({ view: 'closed', reading: null, notice: null, visit: IDLE, shield: false });
}

async function loadGuides(area: TourArea): Promise<TourGuide[]> {
  if (!cache[area]) cache[area] = (await loaders[area]()).GUIDES;
  return cache[area]!;
}

/** Espera curta pela tela estabilizar. Só observa durante a preparação e sempre termina. */
function settle(ready: () => boolean, token: number): Promise<boolean> {
  return new Promise(resolve => {
    const root = document.getElementById('root');
    if (ready() || !root) { resolve(token === run); return; }
    const finish = () => { observer.disconnect(); window.clearTimeout(limit); resolve(token === run); };
    const observer = new MutationObserver(() => { if (token !== run || ready()) finish(); });
    const limit = window.setTimeout(finish, SETTLE_LIMIT_MS);
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'data-tb-ctx', 'data-tb-tour'] });
  });
}

const NOTICE_FIELD = 'Você está em um campo que salva ao sair dele. Termine ou desfaça a edição e abra a ajuda de novo.';
const NOTICE_DIALOG = 'Há uma janela aberta. Conclua ou feche essa janela por conta própria e abra a ajuda de novo.';
const NOTICE_NONE = 'Esta tela ainda não tem um guia próprio. Veja "Todos os guias" para outros assuntos.';
const NOTICE_EMPTY = 'As partes explicadas neste guia não estão na tela agora. Leia o texto dele em "Todos os guias" ou tente quando a tela terminar de carregar.';
const NOTICE_LOAD = 'Não foi possível abrir a ajuda agora. O restante do aplicativo continua funcionando normalmente.';

export const guideForContext = (guides: TourGuide[], context: string | null) =>
  guides.find(g => !!context && g.contexts.includes(context)) ?? null;

export const tour = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  get: () => snap,
  scroll,

  /** Botão de ajuda montado = layout liberado pelas barreiras de acesso. Sem botão, a ajuda some. */
  registerTrigger() {
    if (!TOUR_ENABLED) return () => {};
    triggers++;
    if (triggers === 1) tour.planInvite();
    return () => {
      triggers--;
      // O menu remonta os botões no mesmo ciclo; só conta como saída se continuar sem nenhum.
      queueMicrotask(() => { if (triggers === 0) { window.clearTimeout(inviteTimer); if (snap.view !== 'closed') interrupt(); if (snap.invite) set({ invite: false }); } });
    };
  },

  onRoute(pathname: string, search: string) {
    if (!TOUR_ENABLED) return;
    if (location.pathname === pathname && location.search === search) return;
    location = { pathname, search };
    if (snap.view !== 'closed' || snap.shield) interrupt();
    if (snap.invite) set({ invite: false });
    syncSession();
    tour.planInvite();
    tour.checkArrival();
  },

  planInvite() {
    window.clearTimeout(inviteTimer);
    const area = INVITE_ROUTES[location.pathname];
    if (!area) return;
    inviteTimer = window.setTimeout(() => {
      if (triggers === 0 || syncSession() !== area || !persistent || snap.prefs.invite || snap.view !== 'closed' || appDialogOpen()) return;
      set({ invite: true });
    }, 1200);
  },

  checkArrival() {
    window.clearTimeout(arriveTimer);
    if (!snap.waiting) return;
    arriveTimer = window.setTimeout(() => {
      const guide = snap.guides.find(g => g.id === snap.waiting);
      set({ arrived: !!guide && guide.contexts.includes(currentContext() ?? '') });
    }, 600);
  },

  answerInvite(answer: 'start' | 'later' | 'never') {
    saveInvite(answer === 'start' ? 'accepted' : answer);
    if (answer === 'start') void tour.open().then(() => {
      const overview = snap.guides.find(g => g.overview);
      if (overview && snap.view === 'home') void tour.start(overview.id);
    });
  },

  async open(from?: HTMLElement | null) {
    if (!TOUR_ENABLED || snap.view !== 'closed') return;
    const area = syncSession();
    if (!area) return;
    if (riskyFieldFocused()) { set({ view: 'notice', notice: NOTICE_FIELD }); return; }
    if (appDialogOpen()) { set({ view: 'notice', notice: NOTICE_DIALOG }); return; }
    const token = ++run;
    opener = from ?? null;
    let guides: TourGuide[];
    try { guides = await loadGuides(area); }
    catch { if (token === run) set({ view: 'notice', notice: NOTICE_LOAD }); return; }
    if (token !== run || syncSession() !== area) return;
    window.clearTimeout(shieldTimer);
    set({ view: 'home', guides: guiasPermitidos(guides, temCapacidade), context: currentContext(), invite: false, shield: false, notice: null });
  },

  show(view: 'home' | 'index') { if (snap.view !== 'closed') set({ view, reading: null }); },
  read(id: string) { if (snap.view !== 'closed') set({ view: 'read', reading: id }); },
  close() {
    if (snap.view === 'closed') return;
    if (snap.view !== 'notice') { closeByUser(); return; }
    set({ view: 'closed', notice: null });
    // Aviso não mexe no foco de quem está editando; só recupera quando ele se perdeu.
    if (document.activeElement === document.body || document.activeElement?.closest('.tbt-aviso')) giveFocusBack();
  },
  waitFor(id: string) { set({ waiting: id, arrived: false }); closeByUser(); },

  /** Começa ou retoma um guia na tela atual. Nunca abre rota, aba ou janela. */
  async start(id: string, from?: string) {
    const area = syncSession();
    const guide = area ? snap.guides.find(g => g.id === id) : null;
    const context = currentContext();
    if (!guide || !context || (!guide.overview && !guide.contexts.includes(context))) { set({ view: 'notice', notice: NOTICE_NONE }); return; }
    if (appDialogOpen()) { set({ view: 'notice', notice: NOTICE_DIALOG }); return; }
    const token = ++run;
    set({ view: 'visit', reading: null, context, waiting: snap.waiting === id ? null : snap.waiting, arrived: false, visit: visitReducer(snap.visit, { type: 'PREPARE', guideId: id, context }) });
    const needed = guide.steps.filter(s => s.required && s.target).map(s => s.target!);
    const ok = await settle(() => !isBusy() && needed.every(hasRegion), token);
    if (!ok || !tour.stillValid()) return;
    dispatch({ type: 'START', steps: eligibleSteps(guide, hasRegion), from });
    if (snap.visit.phase === 'unavailable') set({ view: 'notice', visit: IDLE, notice: NOTICE_EMPTY });
  },

  /** Confere sessão, permissão, contexto e janelas a cada mudança. Falhou: sai da frente na hora. */
  stillValid(): boolean {
    if (snap.view !== 'visit') return false;
    const now = session();
    const guide = snap.guides.find(g => g.id === snap.visit.guideId);
    const same = now.area === snap.area && now.account === account && !!guide
      && (guide.overview || currentContext() === snap.visit.context);
    if (same && triggers > 0 && !appDialogOpen()) return true;
    interrupt();
    syncSession();
    return false;
  },

  /** O índice e a leitura também somem se a tela for bloqueada ou a sessão mudar. */
  helpStillValid() {
    if (snap.view !== 'home' && snap.view !== 'index' && snap.view !== 'read') return;
    const now = session();
    if (now.area !== snap.area || now.account !== account || triggers === 0 || appDialogOpen()) { interrupt(); syncSession(); }
  },

  next() { if (tour.stillValid()) dispatch({ type: 'NEXT' }); },
  back() { if (tour.stillValid()) dispatch({ type: 'BACK' }); },
  pause() {
    const { visit } = snap;
    if (visit.phase === 'active' && visit.guideId) record(visit.guideId, 'paused', visit.steps[visit.index]?.id);
    dispatch({ type: 'PAUSE' });
    closeByUser();
  },
  skip() {
    const id = snap.visit.guideId;
    dispatch({ type: 'SKIP' });
    if (id && snap.visit.phase === 'skipped') record(id, 'skipped');
    closeByUser();
  },
  finish() {
    if (!tour.stillValid()) return;
    const id = snap.visit.guideId;
    dispatch({ type: 'FINISH' });
    if (id && snap.visit.phase === 'done') { record(id, 'done'); closeByUser(); }
  },

  /** Zera só o progresso da ajuda deste perfil. A resposta ao convite é mantida. */
  resetProgress() {
    if (!snap.area) return;
    const prefs = { ...snap.prefs, guides: {} };
    set({ prefs, waiting: null, arrived: false });
    writePrefs(snap.area, account, prefs);
  },

  /** Falha interna: tira a ajuda da frente e deixa a página como estava. */
  fail() {
    run++;
    [shieldTimer, inviteTimer, arriveTimer].forEach(t => window.clearTimeout(t));
    restoreScroll(scroll);
    const root = document.getElementById('root');
    if (root) root.inert = false;
    set({ ...INITIAL });
  },

  /** Desmontagem do aplicativo (inclusive a dupla montagem do StrictMode). */
  dispose() {
    run++;
    [shieldTimer, inviteTimer, arriveTimer].forEach(t => window.clearTimeout(t));
    location = { pathname: '', search: '' };
    if (snap.view !== 'closed' || snap.shield || snap.invite) set({ view: 'closed', visit: IDLE, shield: false, invite: false, notice: null });
  },
};
