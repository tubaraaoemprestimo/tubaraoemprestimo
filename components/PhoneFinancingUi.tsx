// Peças visuais compartilhadas do módulo Financiamento de Celulares / MDM.
import React from 'react';
import { Loader2, AlertCircle } from 'lucide-react';

export const inputCls =
    'w-full bg-z-cartao border border-z-campo-700 rounded-lg px-3 py-2.5 text-tinta placeholder-z-apagado focus:outline-none focus:border-acento-foco focus-visible:ring-2 focus-visible:ring-acento-foco/40 disabled:opacity-50';

export const cardCls = 'bg-base-cartao-1a1a1a border border-z-divisoria rounded-2xl p-4';

export const Field: React.FC<{ id: string; label: string; error?: string | null; hint?: string; children: React.ReactNode }> = ({ id, label, error, hint, children }) => (
    <div className="space-y-1">
        <label htmlFor={id} className="block text-sm font-medium text-z-tinta-300">{label}</label>
        {children}
        {hint && !error && <p className="text-xs text-z-apagado">{hint}</p>}
        {error && <p id={`${id}-error`} role="alert" className="text-xs text-sinal-red-400">{error}</p>}
    </div>
);

export const ErrorBox: React.FC<{ message: string | null | undefined; onRetry?: () => void }> = ({ message, onRetry }) =>
    message ? (
        <div role="alert" className="flex items-start gap-2 p-3 rounded-xl border border-red-500/40 bg-sinal-red-950/30 text-sm text-sinal-red-200">
            <AlertCircle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span className="flex-1">{message}</span>
            {onRetry && <button type="button" onClick={onRetry} className="underline font-semibold">Tentar novamente</button>}
        </div>
    ) : null;

export const Loading: React.FC<{ label?: string }> = ({ label = 'Carregando...' }) => (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-z-secundario text-sm">
        <Loader2 size={18} className="animate-spin" aria-hidden="true" /> {label}
    </div>
);

const TONE: Record<string, string> = {
    green: 'bg-green-500/15 text-sinal-green-300 border-green-500/30',
    red: 'bg-red-500/15 text-sinal-red-300 border-red-500/30',
    yellow: 'bg-yellow-500/15 text-sinal-yellow-200 border-yellow-500/30',
    blue: 'bg-blue-500/15 text-sinal-blue-300 border-blue-500/30',
    zinc: 'bg-z-apoio text-z-tinta-300 border-z-borda',
};

const STATUS_TONE: Record<string, keyof typeof TONE> = {
    approved: 'green', active: 'green', paid: 'green', PAID: 'green', acknowledged: 'green', generated: 'green', delivered: 'green', paid_off: 'green',
    rejected: 'red', cancelled: 'red', failed: 'red', FAILED: 'red', overdue: 'red', expired: 'red',
    under_review: 'yellow', awaiting_documents: 'yellow', contract_pending: 'yellow', awaiting_down_payment: 'yellow', requested: 'yellow', legal_template_pending: 'yellow', pending: 'yellow', PENDING: 'yellow',
    submitted: 'blue', ready_for_handover: 'blue', queued: 'blue', dispatched: 'blue', authorized: 'blue',
};

export const Badge: React.FC<{ status?: string | null; children: React.ReactNode }> = ({ status, children }) => (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-xs font-semibold ${TONE[STATUS_TONE[status || ''] || 'zinc']}`}>{children}</span>
);

export const Row: React.FC<{ label: string; value: React.ReactNode; strong?: boolean }> = ({ label, value, strong }) => (
    <div className="flex justify-between gap-3 py-1.5 text-sm">
        <span className="text-z-secundario">{label}</span>
        <span className={`text-right ${strong ? 'font-bold text-acento-ouro' : 'text-tinta'}`}>{value}</span>
    </div>
);
