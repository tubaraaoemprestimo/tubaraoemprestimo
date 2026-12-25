import type { Box } from './position';

// Leitura da tela. Só nomes de atributos, dimensões e camadas: nunca texto, valor de campo ou dado de cliente.

const appRoot = () => document.getElementById('root');

export function isVisible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  const css = getComputedStyle(el);
  return css.visibility !== 'hidden' && css.display !== 'none' && Number(css.opacity) !== 0;
}

export function readMarkers(): string[] {
  const nodes = appRoot()?.querySelectorAll('[data-tb-ctx]') ?? [];
  return [...nodes].filter(isVisible).map(n => n.getAttribute('data-tb-ctx') || '');
}

/** Região visível e única. Ambígua (duas visíveis) conta como ausente: melhor explicar sem destaque. */
export function findRegion(target: string): HTMLElement | null {
  const nodes = appRoot()?.querySelectorAll<HTMLElement>(`[data-tb-tour~="${target}"]`) ?? [];
  const shown = [...nodes].filter(isVisible);
  return shown.length === 1 ? shown[0] : null;
}

/** Existe pelo menos uma região visível com este nome (usado para decidir se o passo faz sentido). */
export function hasRegion(target: string): boolean {
  const nodes = appRoot()?.querySelectorAll(`[data-tb-tour~="${target}"]`) ?? [];
  return [...nodes].some(isVisible);
}

/** Janela da própria aplicação cobrindo a tela (modal, prompt, bloqueio). A ajuda nunca disputa com ela. */
export function appDialogOpen(): boolean {
  const inside = appRoot()?.querySelectorAll('[role="dialog"],[role="alertdialog"],.fixed.inset-0') ?? [];
  // Algumas janelas da aplicação são montadas direto no body.
  const outside = [...document.body.children].filter(n => n !== appRoot() && !n.matches('[data-tb-layer],.tbt-aviso'));
  return [...inside, ...outside].some(n => {
    const css = getComputedStyle(n);
    if (css.pointerEvents === 'none' || css.position !== 'fixed' || !isVisible(n)) return false;
    const r = n.getBoundingClientRect();
    return Number(css.zIndex) >= 40 && r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9;
  });
}

/** Campo em edição cujo `blur` grava ou envia algo. Mover o foco aqui teria efeito de negócio. */
export function riskyFieldFocused(): boolean {
  return !!(document.activeElement as HTMLElement | null)?.closest?.('[data-tb-blur]');
}

/** Tela ainda carregando: esqueleto ou indicador grande. Ícones pequenos que giram o tempo todo não contam. */
export function isBusy(): boolean {
  const area = document.querySelector('#root main') ?? appRoot();
  const loading = area?.querySelectorAll('.animate-spin,.animate-pulse.bg-zinc-800.rounded-md,[aria-busy="true"]') ?? [];
  return [...loading].some(n => isVisible(n) && (!n.matches('.animate-spin') || parseFloat(getComputedStyle(n).width) >= 22)); // largura sem a rotação
}

export function viewBox(): Box {
  const v = window.visualViewport;
  return v ? { x: v.offsetLeft, y: v.offsetTop, w: v.width, h: v.height } : { x: 0, y: 0, w: innerWidth, h: innerHeight };
}

/** Caixa da região, ou null quando outra camada da tela está por cima dela (ex.: menu aberto). */
export function regionBox(el: HTMLElement): Box | null {
  const r = el.getBoundingClientRect();
  const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1);
  const y = Math.min(Math.max(r.top + Math.min(r.height / 2, 24), 1), innerHeight - 1);
  const inside = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
  if (inside) {
    const top = document.elementsFromPoint(x, y).find(n => appRoot()?.contains(n));
    if (top && !el.contains(top) && !top.contains(el)) return null;
  }
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

export type ScrollMemory = Map<Element, number>;

/** Traz a região para a faixa livre rolando só o contêiner mais próximo. Guarda a posição para devolver depois. */
export function revealRegion(el: HTMLElement, memory: ScrollMemory): void {
  let box: Element | null = el.parentElement;
  while (box && box !== document.body) {
    const y = getComputedStyle(box).overflowY;
    if ((y === 'auto' || y === 'scroll') && box.scrollHeight > box.clientHeight + 1) break;
    box = box.parentElement;
  }
  const scroller = box && box !== document.body ? box : document.scrollingElement;
  if (!scroller || getComputedStyle(el).position === 'fixed' || el.closest('.fixed')) return;
  const frameTop = scroller === document.scrollingElement ? 0 : scroller.getBoundingClientRect().top;
  const top = el.getBoundingClientRect().top - frameTop;
  const wanted = innerWidth < 768 ? 84 : 96;
  const comfortable = top >= 64 && top <= Math.min(innerHeight * 0.3, 260);
  if (comfortable) return;
  if (!memory.has(scroller)) memory.set(scroller, scroller.scrollTop);
  scroller.scrollTop += top - wanted;
}

export function restoreScroll(memory: ScrollMemory): void {
  memory.forEach((y, el) => { if (el.isConnected) el.scrollTop = y; });
  memory.clear();
}
