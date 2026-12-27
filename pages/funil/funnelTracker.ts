// ─────────────────────────────────────────────────────────────────────────────
// Hook centralizado de tracking para o funil de vendas.
// Usa fire-and-forget: nunca bloqueia a UX independente de erros de rede.
// ─────────────────────────────────────────────────────────────────────────────

import { getApiBaseUrl } from '../../services/runtimeConfig';

// O endereço api. é o do WhatsApp e responde 404 para o funil; os eventos se perdiam.
const API_BASE = getApiBaseUrl();

export type FunnelEventType =
  | 'STEP_VIEW'
  | 'CLICK_YES'
  | 'CLICK_NO'
  | 'VIDEO_PLAY'
  | 'VIDEO_COMPLETE';

interface TrackPayload {
  sessionId: string;
  step:      number;
  eventType: FunnelEventType;
  metadata?: Record<string, unknown>;
}

interface PurchasePayload {
  sessionId:   string;
  step:        number;
  productName: string;
  amount:      number;
  gatewayRef?: string;
}

function post(endpoint: string, body: object) {
  fetch(`${API_BASE}/funil/${endpoint}`, {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify(body),
  }).catch(() => {/* tracking nunca quebra a UX */});
}

export function track(payload: TrackPayload) {
  post('track', payload);
}

/** Chamado no toque em "quero", antes do pagamento. Conta como interesse: registrar como compra somaria receita que não entrou. */
export function trackPurchase({ sessionId, step, productName, amount }: PurchasePayload) {
  track({ sessionId, step, eventType: 'CLICK_YES', metadata: { productName, amount } });
}

export function getOrCreateSessionId(): string {
  if (typeof window === 'undefined') return '';
  const key = 'funnel_session_id';
  let sid = localStorage.getItem(key);
  if (!sid) {
    sid = crypto.randomUUID();
    localStorage.setItem(key, sid);
  }
  return sid;
}
