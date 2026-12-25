// Geometria pura do destaque e do cartão. Unidades em px da área visível.

export interface Box { x: number; y: number; w: number; h: number }
export interface Size { w: number; h: number }
export type Placement = 'right' | 'left' | 'bottom' | 'top' | 'center' | 'sheet-bottom' | 'sheet-top';
export interface Layout { placement: Placement; card: { x: number; y: number }; hole: Box | null }

export const MARGIN = 16;
const GAP = 14;
const PAD = 6;
const NARROW = 768;
const MIN_HOLE = 28;

export const isNarrow = (view: Size) => view.w < NARROW;

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

/** Recorta a região à faixa visível. Região alta demais mostra só o começo. */
function visiblePart(t: Box, view: Box, maxH: number): Box | null {
  const x1 = Math.max(t.x - PAD, view.x + 4), y1 = Math.max(t.y - PAD, view.y + 4);
  const x2 = Math.min(t.x + t.w + PAD, view.x + view.w - 4), y2 = Math.min(t.y + t.h + PAD, view.y + view.h - 4);
  const h = Math.min(y2 - y1, maxH);
  if (x2 - x1 < MIN_HOLE || h < MIN_HOLE) return null;
  return { x: x1, y: y1, w: x2 - x1, h };
}

export function layoutStep(target: Box | null, card: Size, view: Box): Layout {
  const center = (): Layout => ({
    placement: isNarrow(view) ? 'sheet-bottom' : 'center',
    hole: null,
    card: {
      x: isNarrow(view) ? view.x : view.x + Math.max(MARGIN, (view.w - card.w) / 2),
      y: isNarrow(view) ? view.y + view.h - card.h : view.y + Math.max(MARGIN, (view.h - card.h) / 2),
    },
  });
  if (!target) return center();

  if (isNarrow(view)) {
    const free = view.h - card.h - GAP;
    const below = visiblePart(target, { ...view, h: free }, free);
    if (below) return { placement: 'sheet-bottom', hole: below, card: { x: view.x, y: view.y + view.h - card.h } };
    const above = visiblePart(target, { ...view, y: view.y + card.h + GAP, h: free }, free);
    if (above) return { placement: 'sheet-top', hole: above, card: { x: view.x, y: view.y } };
    return center();
  }

  const hole = visiblePart(target, view, view.h * 0.55);
  if (!hole) return center();
  const maxX = view.x + view.w - card.w - MARGIN, maxY = view.y + view.h - card.h - MARGIN;
  const minX = view.x + MARGIN, minY = view.y + MARGIN;
  const alongY = clamp(hole.y, minY, maxY), alongX = clamp(hole.x, minX, maxX);
  if (hole.x + hole.w + GAP <= maxX) return { placement: 'right', hole, card: { x: hole.x + hole.w + GAP, y: alongY } };
  if (hole.x - GAP - card.w >= minX) return { placement: 'left', hole, card: { x: hole.x - GAP - card.w, y: alongY } };
  if (hole.y + hole.h + GAP <= maxY) return { placement: 'bottom', hole, card: { x: alongX, y: hole.y + hole.h + GAP } };
  if (hole.y - GAP - card.h >= minY) return { placement: 'top', hole, card: { x: alongX, y: hole.y - GAP - card.h } };
  // Região larga e alta: encolhe o destaque para o cartão caber embaixo, sem sobrepor.
  const room = maxY - GAP - hole.y;
  if (room >= MIN_HOLE * 2) return { placement: 'bottom', hole: { ...hole, h: Math.min(hole.h, room) }, card: { x: alongX, y: hole.y + Math.min(hole.h, room) + GAP } };
  return center();
}
