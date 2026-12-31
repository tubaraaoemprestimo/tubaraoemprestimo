import { api } from './apiClient';

const urlBase64ToUint8Array = (base64String: string) => {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding)
        .replace(/-/g, '+')
        .replace(/_/g, '/');

    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);

    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
};

export type ResultadoInscricao = { ok: true; endpoint: string } | { ok: false; motivo: 'SEM_SUPORTE' | 'NEGADO' | 'SEM_CONFIGURACAO' | 'FALHOU' };

export const webPushService = {
    /** Inscreve este aparelho na conta da sessão. Só dá certo quando o servidor confirma o registro. */
    async inscrever(): Promise<ResultadoInscricao> {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) return { ok: false, motivo: 'SEM_SUPORTE' };
        if (Notification.permission === 'denied') return { ok: false, motivo: 'NEGADO' };
        try {
            const registration = await navigator.serviceWorker.ready;
            const { data: vapidData } = await api.get<{ publicKey: string }>('/push/vapid-key');
            if (!vapidData?.publicKey) return { ok: false, motivo: 'SEM_CONFIGURACAO' };
            const chave = urlBase64ToUint8Array(vapidData.publicKey);
            let subscription = await registration.pushManager.getSubscription();
            // Inscrição feita com outra chave do servidor não recebe mais nada: renova.
            const antiga = subscription?.options?.applicationServerKey;
            if (subscription && antiga && String(new Uint8Array(antiga)) !== String(chave)) { await subscription.unsubscribe(); subscription = null; }
            subscription = subscription || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chave });
            const { endpoint, keys } = subscription.toJSON();
            if (!endpoint || !keys) return { ok: false, motivo: 'FALHOU' };
            const { data } = await api.post<any>('/push/register', { endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent: navigator.userAgent });
            return data ? { ok: true, endpoint } : { ok: false, motivo: 'FALHOU' };
        } catch {
            return { ok: false, motivo: Notification.permission === 'denied' ? 'NEGADO' : 'FALHOU' };
        }
    },
    async subscribe() { await webPushService.inscrever(); }
};
