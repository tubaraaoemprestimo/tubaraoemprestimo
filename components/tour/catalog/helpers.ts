import type { TourStep, TourWindow } from '../types';

/** Passo sempre exibido. Com `target`, destaca a região quando ela está visível. */
export const step = (id: string, title: string, text: string, target?: string, extra: Partial<TourStep> = {}): TourStep =>
  ({ id, title, text, ...(target ? { target } : {}), ...extra });

/** Passo que só existe quando a região está na tela (oferta, pendência, lista vazia). */
export const when = (target: string, id: string, title: string, text: string, extra: Partial<TourStep> = {}): TourStep =>
  ({ id, title, text, target, missing: 'omit', ...extra });

/** Passo cuja região faz parte fixa do contexto. Sumir dela é regressão e aparece nos testes. */
export const must = (target: string, id: string, title: string, text: string, extra: Partial<TourStep> = {}): TourStep =>
  ({ id, title, text, target, required: true, ...extra });

export const win = (id: string, title: string, text: string, extra: Partial<TourWindow> = {}): TourWindow => ({ id, title, text, ...extra });
