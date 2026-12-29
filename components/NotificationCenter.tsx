
// 🔔 Notification Center Component
// Centro de Notificações com Badge e Dropdown

import React, { useState, useEffect, useRef } from 'react';
import { Bell, X, Check, CheckCheck, Trash2, Settings, ExternalLink } from 'lucide-react';
import { notificationService, Notification } from '../services/notificationService';
import { useNavigate } from 'react-router-dom';
import { cartao, dataHora, type DaTela } from './admin/investigacao/loja';
import { VerDetalhes } from './admin/investigacao/Investigacao';

export const NotificationCenter: React.FC = () => {
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [isOpen, setIsOpen] = useState(false);
    const [unreadCount, setUnreadCount] = useState(0);
    const [userRole, setUserRole] = useState<string>('');
    const dropdownRef = useRef<HTMLDivElement>(null);
    const navigate = useNavigate();

    useEffect(() => {
        const user = JSON.parse(localStorage.getItem('tubarao_user') || '{}');
        setUserRole((user.role || '').toUpperCase());

        // Load initial (async)
        const loadNotifications = async () => {
            const data = await notificationService.getAll();
            setNotifications(data);
            const count = await notificationService.getUnreadCount();
            setUnreadCount(count);
        };
        loadNotifications();

        // Subscribe to updates
        const unsubscribe = notificationService.subscribe((updated) => {
            setNotifications(updated);
            setUnreadCount(updated.filter(n => !n.read).length);
        });

        // Request permission on mount
        notificationService.requestBrowserPermission();

        return unsubscribe;
    }, []);

    // Close dropdown when clicking outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };

        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const resolveActionUrl = (notification: Notification): string | null => {
        if (notification.actionUrl) return notification.actionUrl;

        if (userRole !== 'ADMIN') return null;

        const title = (notification.title || '').toLowerCase();
        const message = (notification.message || '').toLowerCase();
        const text = `${title} ${message}`;

        // Prioridade 1: Mensagens WhatsApp
        if (text.includes('whatsapp') || text.includes('mensagem')) {
            return '/admin/chatbot';
        }

        // Prioridade 2: Outras notificações
        if (text.includes('solicita')) return '/admin/requests';
        if (text.includes('parcela') || text.includes('recorrência') || text.includes('atraso') || text.includes('venc')) return '/admin/finance-hub';
        if (text.includes('acesso') || text.includes('biometr') || text.includes('antifraude') || text.includes('risco')) return '/admin/security-hub';

        return '/admin';
    };

    const handleNotificationClick = (notification: Notification) => {
        notificationService.markAsRead(notification.id);
        const url = resolveActionUrl(notification);
        if (url) {
            navigate(url);
            setIsOpen(false);
        }
    };

    const getTypeStyles = (type: Notification['type']) => {
        switch (type) {
            case 'success': return 'border-l-green-500 bg-sinal-green-900/10';
            case 'warning': return 'border-l-yellow-500 bg-sinal-yellow-900/10';
            case 'error': return 'border-l-red-500 bg-sinal-red-900/10';
            default: return 'border-l-blue-500 bg-sinal-blue-900/10';
        }
    };

    const formatTime = (timestamp: string) => {
        const date = new Date(timestamp);
        const now = new Date();
        const diffMs = now.getTime() - date.getTime();
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);

        if (diffMins < 1) return 'Agora';
        if (diffMins < 60) return `${diffMins}min`;
        if (diffHours < 24) return `${diffHours}h`;
        if (diffDays < 7) return `${diffDays}d`;
        return date.toLocaleDateString('pt-BR');
    };

    // Detalhe dos números: usado só no layout do admin, que é onde a janela de investigação mora.
    const FONTE = 'Notificações do administrador (GET /notifications)';
    const TIPO: Record<string, string> = { success: 'Sucesso', warning: 'Atenção', error: 'Erro', info: 'Informação' };
    const camposDoAviso = (n: Notification): [string, string][] => [['Mensagem', n.message], ['Tipo', TIPO[n.type] || 'Informação'], ['Leitura', n.read ? 'Lida' : 'Não lida'], ['Recebida em', dataHora(n.timestamp)]];
    const detalheDaLista = (titulo: string, valor: number, lista: Notification[], definicao: string, aviso: string): DaTela => ({
        titulo, valor: String(valor), definicao, fonte: FONTE, periodo: 'Posição de agora', aviso, total: valor,
        registros: lista.map(n => ({ id: n.id, titulo: n.title, detalhe: n.message, quando: n.timestamp, situacao: n.read ? 'Lida' : 'Não lida', soma: 1, campos: camposDoAviso(n) }))
    });
    const detalheNaoLidas = () => detalheDaLista('Notificações não lidas', unreadCount, notifications.filter(n => !n.read), 'Notificações ainda não marcadas como lidas.', 'O número vem do servidor e pode passar da lista, que traz só as 50 mais recentes. Se a consulta falhar, o sino fica sem número.');
    const detalheCarregadas = () => detalheDaLista('Notificações na lista', notifications.length, notifications, 'Notificações carregadas nesta lista, lidas e não lidas.', 'A lista traz no máximo 50. Pode haver mais no servidor.');
    const detalheDoAviso = (n: Notification): DaTela => ({
        titulo: n.title, valor: n.read ? 'Lida' : 'Não lida', definicao: 'Aviso gerado pelo sistema para a equipe.', fonte: FONTE, periodo: `Recebida em ${dataHora(n.timestamp)}`, campos: camposDoAviso(n),
        aviso: resolveActionUrl(n) === '/admin/chatbot' ? 'O atalho Abrir desta notificação leva a uma tela que não existe mais.' : undefined
    });

    return (
        <div data-ui="bell" className="relative" ref={dropdownRef}>
            {/* Bell Button */}
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="relative p-2 rounded-lg hover:bg-z-apoio transition-colors group"
                aria-label="Notificações"
            >
                <Bell size={22} className="text-z-secundario group-hover:text-tinta transition-colors" />

                {/* Badge */}
                {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[20px] h-5 flex items-center justify-center bg-sinal-red-500 text-white text-xs font-bold rounded-full px-1 animate-pulse">
                        {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                )}
            </button>

            {/* Dropdown */}
            {isOpen && (
                <div className="fixed inset-x-0 top-14 mx-2 sm:absolute sm:inset-x-auto sm:left-0 sm:top-full sm:mt-2 sm:mx-0 w-auto sm:w-[420px] lg:w-[480px] max-h-[80vh] bg-z-cartao border border-z-divisoria rounded-2xl shadow-2xl overflow-hidden z-[40] animate-in fade-in slide-in-from-top-2 duration-200 flex flex-col">
                    {/* Header */}
                    <div className="flex items-center justify-between p-4 border-b border-z-divisoria bg-z-poco-suave">
                        <h3 className="font-bold text-tinta flex items-center gap-2">
                            <Bell size={18} className="text-acento-marca" />
                            Notificações
                        </h3>
                        <div className="flex items-center gap-2">
                            {unreadCount > 0 && <VerDetalhes chave="admin.notificacoes.nao_lidas" origem={detalheNaoLidas} rotulo={`${unreadCount} notificações não lidas`} />}
                            {unreadCount > 0 && (
                                <button
                                    onClick={async () => {
                                        await notificationService.markAllAsRead();
                                        // Recarregar lista após marcar todas como lidas
                                        const updated = await notificationService.getAll();
                                        setNotifications(updated);
                                        setUnreadCount(0);
                                    }}
                                    className="text-xs text-z-secundario hover:text-acento-ouro flex items-center gap-1 transition-colors"
                                    title="Marcar todas como lidas"
                                >
                                    <CheckCheck size={14} />
                                    Ler todas
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Notifications List */}
                    <div className="flex-1 overflow-y-auto">
                        {notifications.length === 0 ? (
                            <div className="p-8 text-center">
                                <Bell size={40} className="mx-auto text-z-minimo mb-3" />
                                <p className="text-z-apagado text-sm">Nenhuma notificação</p>
                            </div>
                        ) : (
                            notifications.map((notification) => (
                                <div
                                    key={notification.id}
                                    className={`p-4 border-b border-z-divisoria border-l-4 cursor-pointer hover:bg-z-apoio/50 transition-colors ${getTypeStyles(notification.type)} ${!notification.read ? 'bg-z-apoio/30' : ''}`}
                                    onClick={() => handleNotificationClick(notification)}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 mb-1">
                                                <h4 className={`text-sm font-semibold ${!notification.read ? 'text-tinta' : 'text-z-secundario'}`}>
                                                    {notification.title}
                                                </h4>
                                                {!notification.read && (
                                                    <span className="w-2 h-2 rounded-full bg-acento flex-shrink-0"></span>
                                                )}
                                            </div>
                                            <p className="text-sm text-z-secundario leading-relaxed">{notification.message}</p>
                                            <div className="flex items-center justify-between mt-3">
                                                <span className="text-[10px] text-z-sutil uppercase">{formatTime(notification.timestamp)}</span>
                                                <VerDetalhes chave="admin.notificacoes.aviso" origem={() => detalheDoAviso(notification)} rotulo={notification.title} />
                                                {resolveActionUrl(notification) && (
                                                    <span className="text-xs text-acento-ouro flex items-center gap-1 font-medium">
                                                        Abrir <ExternalLink size={12} />
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        <button
                                            onClick={async (e) => {
                                                e.stopPropagation();
                                                await notificationService.delete(notification.id);
                                                // Recarregar lista após deletar
                                                const updated = await notificationService.getAll();
                                                setNotifications(updated);
                                                setUnreadCount(updated.filter(n => !n.read).length);
                                            }}
                                            className="p-1.5 text-z-sutil hover:text-sinal-red-500 hover:bg-sinal-red-900/20 transition-colors rounded-lg"
                                            title="Remover"
                                        >
                                            <X size={16} />
                                        </button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Footer */}
                    {notifications.length > 0 && (
                        <div className="p-3 border-t border-z-divisoria bg-z-poco-suave flex justify-between items-center">
                            <button
                                onClick={async () => {
                                    await notificationService.clearAll();
                                    // Limpar lista localmente
                                    setNotifications([]);
                                    setUnreadCount(0);
                                }}
                                className="text-xs text-z-apagado hover:text-sinal-red-500 flex items-center gap-1 transition-colors"
                            >
                                <Trash2 size={12} />
                                Limpar todas
                            </button>
                            <span {...cartao('admin.notificacoes.lista', detalheCarregadas)} className="text-xs text-z-sutil">
                                {notifications.length} notificação(ões)
                            </span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

// Export a simpler badge-only version for mobile
export const NotificationBadge: React.FC<{ onClick?: () => void }> = ({ onClick }) => {
    const [unreadCount, setUnreadCount] = useState(0);

    useEffect(() => {
        // Load initial (async)
        notificationService.getUnreadCount().then(setUnreadCount);

        const unsubscribe = notificationService.subscribe((updated) => {
            setUnreadCount(updated.filter(n => !n.read).length);
        });
        return unsubscribe;
    }, []);

    return (
        <button onClick={onClick} className="relative p-2">
            <Bell size={24} className="text-z-secundario" />
            {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center bg-sinal-red-500 text-white text-[10px] font-bold rounded-full px-1">
                    {unreadCount > 9 ? '9+' : unreadCount}
                </span>
            )}
        </button>
    );
};
