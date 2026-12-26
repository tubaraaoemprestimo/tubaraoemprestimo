import type { Recurso, TourGuide, TourStep } from './types';

// Máquina de estados pura da visita. Não conhece DOM, rota, armazenamento nem a aplicação.

export type VisitPhase =
  | 'idle' | 'preparing' | 'active' | 'paused' | 'skipped' | 'done' | 'unavailable';

export interface VisitState {
  phase: VisitPhase;
  guideId: string | null;
  context: string | null;
  steps: TourStep[];
  index: number;
}

export type VisitAction =
  | { type: 'PREPARE'; guideId: string; context: string }
  | { type: 'START'; steps: TourStep[]; from?: string }
  | { type: 'NEXT' } | { type: 'BACK' } | { type: 'PAUSE' } | { type: 'SKIP' } | { type: 'FINISH' } | { type: 'RESET' };

export const IDLE: VisitState = { phase: 'idle', guideId: null, context: null, steps: [], index: 0 };

export function visitReducer(state: VisitState, action: VisitAction): VisitState {
  switch (action.type) {
    case 'PREPARE':
      return { phase: 'preparing', guideId: action.guideId, context: action.context, steps: [], index: 0 };
    case 'START': {
      if (state.phase !== 'preparing') return state;
      if (!action.steps.length) return { ...state, phase: 'unavailable' };
      const at = action.from ? action.steps.findIndex(s => s.id === action.from) : 0;
      return { ...state, phase: 'active', steps: action.steps, index: Math.max(0, at) };
    }
    case 'RESET':
      return IDLE;
    default:
  }
  if (state.phase === 'preparing' && action.type === 'PAUSE') return IDLE;
  if (state.phase !== 'active') return state;
  switch (action.type) {
    case 'NEXT': return state.index < state.steps.length - 1 ? { ...state, index: state.index + 1 } : state;
    case 'BACK': return state.index > 0 ? { ...state, index: state.index - 1 } : state;
    case 'PAUSE': return { ...state, phase: 'paused' };
    case 'SKIP': return { ...state, phase: 'skipped' };
    // Concluir só existe no último passo: chegar ao fim nunca acontece por engano.
    case 'FINISH': return state.index === state.steps.length - 1 ? { ...state, phase: 'done' } : state;
    default: return state;
  }
}

/** Tira guia, passo e janela de uma parte que a pessoa não tem. Vale para início, índice, busca e leitura. */
export function guiasPermitidos(guides: TourGuide[], tem: (r: Recurso) => boolean): TourGuide[] {
  const ok = (x: { recurso?: Recurso[] }) => !x.recurso || x.recurso.some(tem);
  return guides.filter(ok).map(g => {
    const tidos = (g.recurso ?? []).filter(tem), name = tidos.length === 1 && g.nomeCom?.[tidos[0]] || g.name;
    return name === g.name && g.steps.every(ok) && (g.windows ?? []).every(ok) ? g
      : { ...g, name, steps: g.steps.filter(ok), ...(g.windows ? { windows: g.windows.filter(ok) } : {}) };
  });
}

/** Passos que valem agora. `has` informa se a região está visível no contexto autorizado. */
export function eligibleSteps(guide: TourGuide, has: (target: string) => boolean): TourStep[] {
  return guide.steps.filter(s => !s.target || s.missing !== 'omit' || has(s.target));
}
