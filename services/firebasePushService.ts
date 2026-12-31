// Permissão e aparelho das notificações.
// O servidor só envia por Web Push (VAPID próprio). O registro do Firebase trocava o Service Worker do aplicativo e a chave da inscrição,
// e o aparelho deixava de receber: por isso o caminho daqui passou a ser o mesmo webPushService.

import { api } from './apiClient';
import { webPushService } from './webPushService';

// Get current user
const getCurrentUser = (): { id: string; email: string } | null => {
    try {
        const user = JSON.parse(localStorage.getItem('tubarao_user') || '{}');
        return user.id ? user : null;
    } catch {
        return null;
    }
};

export const firebasePushService = {
    /** Pede a permissão e inscreve este aparelho na conta da sessão. Devolve o endereço só quando o servidor registrou. */
    requestPermissionAndGetToken: async (): Promise<string | null> => {
        if (!getCurrentUser() || !('Notification' in window)) return null;
        if (await Notification.requestPermission() !== 'granted') return null;
        const r = await webPushService.inscrever();
        return r.ok === true ? r.endpoint : null;
    },

    // ============================================
    // SERVER-SIDE (via API)
    // ============================================

    /**
     * Send push notification via API
     */
    sendPush: async (options: {
        to: string | string[];  // User email(s) or 'all'
        title: string;
        body: string;
        icon?: string;
        data?: Record<string, string>;
        link?: string;
    }): Promise<{ success: boolean; sent: number; failed: number }> => {
        try {
            const { data, error } = await api.post<any>('/push/send', {
                to: options.to,
                notification: {
                    title: options.title,
                    body: options.body,
                    icon: options.icon || '/Logo.png'
                },
                data: {
                    ...options.data,
                    link: options.link || '/'
                }
            });

            if (error) {
                console.error('[FCM] Send error:', error);
                return { success: false, sent: 0, failed: 0 };
            }

            const result = data as any;
            console.log('[FCM] Send result:', result);

            return {
                success: result.success || false,
                sent: result.sent || 0,
                failed: result.failed || 0
            };
        } catch (error) {
            console.error('[FCM] Send error:', error);
            return { success: false, sent: 0, failed: 0 };
        }
    },

    // ============================================
    // NOTIFICATION HELPERS
    // ============================================

    /**
     * Notify about new loan request (to admin)
     */
    notifyNewRequest: async (clientName: string, amount: number): Promise<void> => {
        await firebasePushService.sendPush({
            to: 'admin', // Special keyword to send to all admins
            title: '📝 Nova Solicitação',
            body: `${clientName} solicitou R$ ${amount.toLocaleString('pt-BR')}`,
            link: '/admin/requests'
        });
    },

    /**
     * Notify loan approval (to client)
     */
    notifyLoanApproved: async (clientEmail: string, amount: number): Promise<void> => {
        await firebasePushService.sendPush({
            to: clientEmail,
            title: '✅ Empréstimo Aprovado!',
            body: `Seu empréstimo de R$ ${amount.toLocaleString('pt-BR')} foi aprovado!`,
            link: '/client/contracts'
        });
    },

    /**
     * Notify loan rejection (to client)
     */
    notifyLoanRejected: async (clientEmail: string): Promise<void> => {
        await firebasePushService.sendPush({
            to: clientEmail,
            title: '❌ Solicitação Não Aprovada',
            body: 'Infelizmente sua solicitação não foi aprovada neste momento.',
            link: '/client/dashboard'
        });
    },

    /**
     * Notify installment due (to client)
     */
    notifyInstallmentDue: async (clientEmail: string, amount: number, dueDate: string): Promise<void> => {
        const date = new Date(dueDate).toLocaleDateString('pt-BR');
        await firebasePushService.sendPush({
            to: clientEmail,
            title: '⚠️ Recorrência Vencendo',
            body: `Sua recorrência de R$ ${amount.toLocaleString('pt-BR')} vence em ${date}`,
            link: '/client/contracts'
        });
    },

    /**
     * Notify installment overdue (to client)
     */
    notifyInstallmentOverdue: async (clientEmail: string, amount: number, daysLate: number): Promise<void> => {
        await firebasePushService.sendPush({
            to: clientEmail,
            title: '🚨 Recorrência em Atraso',
            body: `Você tem uma recorrência de R$ ${amount.toLocaleString('pt-BR')} atrasada há ${daysLate} dias`,
            link: '/client/contracts'
        });
    },

    /**
     * Notify payment confirmed (to client and admin)
     */
    notifyPaymentConfirmed: async (clientEmail: string, clientName: string, amount: number): Promise<void> => {
        // Notify client
        await firebasePushService.sendPush({
            to: clientEmail,
            title: '💰 Pagamento Confirmado',
            body: `Seu pagamento de R$ ${amount.toLocaleString('pt-BR')} foi confirmado!`,
            link: '/client/contracts'
        });

        // Notify admin
        await firebasePushService.sendPush({
            to: 'admin',
            title: '💰 Pagamento Recebido',
            body: `${clientName} pagou R$ ${amount.toLocaleString('pt-BR')}`,
            link: '/admin/customers'
        });
    },

    /**
     * Notify document request (to client)
     */
    notifyDocumentRequest: async (clientEmail: string, docDescription: string): Promise<void> => {
        await firebasePushService.sendPush({
            to: clientEmail,
            title: '📋 Documento Solicitado',
            body: `Por favor, envie: ${docDescription}`,
            link: '/client/dashboard'
        });
    },

    // ============================================
    // UTILITY
    // ============================================

    /**
     * Check if push notifications are supported and enabled
     */
    isSupported: (): boolean => {
        return 'Notification' in window && 'serviceWorker' in navigator;
    },

    /**
     * Get current notification permission status
     */
    getPermissionStatus: (): 'granted' | 'denied' | 'default' | 'unsupported' => {
        if (!('Notification' in window)) return 'unsupported';
        return Notification.permission;
    },
};

export default firebasePushService;
