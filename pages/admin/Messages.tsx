// 📝 Templates & Mass Messaging - Gerenciamento de templates e disparo em massa
import React, { useState, useEffect } from 'react';
import { MessageSquare, Plus, Edit2, Trash2, Send, Users, CheckCircle, Clock, XCircle, X, Copy, Filter, PlayCircle } from 'lucide-react';
import { Button } from '../../components/Button';
import { templateService, massMessageService, conversationService } from '../../services/adminService';
import { whatsappService } from '../../services/whatsappService';
import { apiService } from '../../services/apiService';
import { MessageTemplate, MassMessage, Customer } from '../../types';
import { useToast } from '../../components/Toast';

export const MessagesPage: React.FC = () => {
    const { addToast } = useToast();
    const [activeTab, setActiveTab] = useState<'templates' | 'mass' | 'history'>('templates');
    const [templates, setTemplates] = useState<MessageTemplate[]>([]);
    const [massMessages, setMassMessages] = useState<MassMessage[]>([]);
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isMassModalOpen, setIsMassModalOpen] = useState(false);
    const [currentTemplate, setCurrentTemplate] = useState<Partial<MessageTemplate>>({});
    const [massMessageData, setMassMessageData] = useState({
        templateId: '',
        customMessage: '',
        selectedCustomers: [] as string[],
        filterStatus: 'ALL'
    });

    useEffect(() => {
        loadData();
    }, []);

    const loadData = async () => {
        const templatesData = await templateService.getAll();
        setTemplates(templatesData);
        setMassMessages(massMessageService.getAll());
        setCustomers(await apiService.getCustomers());
    };

    const handleSaveTemplate = async () => {
        if (!currentTemplate.name || !currentTemplate.content) {
            addToast('Preencha nome e conteúdo', 'warning');
            return;
        }

        if (currentTemplate.id) {
            await templateService.update(currentTemplate.id, currentTemplate);
            addToast('Template atualizado', 'success');
        } else {
            await templateService.save({
                name: currentTemplate.name,
                category: currentTemplate.category || 'CUSTOM',
                content: currentTemplate.content,
                isActive: true
            });
            addToast('Template criado', 'success');
        }
        setIsModalOpen(false);
        setCurrentTemplate({});
        loadData();
    };

    const handleDeleteTemplate = async (id: string) => {
        if (confirm('Excluir este template?')) {
            await templateService.delete(id);
            addToast('Template excluído', 'info');
            loadData();
        }
    };

    const handleSendMassMessage = async () => {
        if (massMessageData.selectedCustomers.length === 0) {
            addToast('Selecione pelo menos um destinatário', 'warning');
            return;
        }

        const template = templates.find(t => t.id === massMessageData.templateId);
        const message = massMessageData.templateId
            ? template?.content || ''
            : massMessageData.customMessage;

        if (!message) {
            addToast('Selecione um template ou digite uma mensagem', 'warning');
            return;
        }

        const mass = massMessageService.create(
            massMessageData.templateId || null,
            message,
            massMessageData.selectedCustomers
        );

        addToast(`Iniciando envio para ${massMessageData.selectedCustomers.length} destinatários...`, 'info');
        setIsMassModalOpen(false);

        let sent = 0;
        let failed = 0;

        for (const customerId of massMessageData.selectedCustomers) {
            const customer = customers.find(c => c.id === customerId);
            if (customer) {
                try {
                    // Replace variables
                    let finalMessage = message
                        .replace(/{nome}/g, customer.name?.split(' ')[0] || 'Cliente')
                        .replace(/{valor}/g, (customer.totalDebt || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 }))
                        .replace(/{vencimento}/g, '--/--');

                    // Adicionar link do app no final
                    const fullMessage = finalMessage +
                        `\n\n📱 *Acesse o App:*\nhttps://www.tubaraoemprestimo.com.br/\n\n_Tubarão Empréstimos 🦈_`;

                    // 📱 Enviar WhatsApp REAL
                    if (customer.phone) {
                        await whatsappService.sendMessage(customer.phone, fullMessage);
                    }

                    // 🔔 Criar Notificação na tela do cliente
                    if (customer.email) {
                        await apiService.createNotification(
                            customer.email,
                            template?.name || '📢 Nova Mensagem',
                            finalMessage.substring(0, 150) + (finalMessage.length > 150 ? '...' : ''),
                            'INFO'
                        );
                    }

                    // Log da conversa
                    conversationService.add({
                        customerId: customer.id,
                        direction: 'OUT',
                        channel: 'WHATSAPP',
                        content: finalMessage,
                        sentBy: 'Sistema',
                        status: 'SENT'
                    });

                    sent++;
                } catch (e) {
                    console.error('Erro ao enviar para', customer.name, e);
                    failed++;
                }
            }
        }

        massMessageService.updateProgress(mass.id, sent, failed, 'COMPLETED');
        addToast(`Envio concluído: ${sent} enviados, ${failed} falhas`, sent > 0 ? 'success' : 'error');

        setMassMessageData({ templateId: '', customMessage: '', selectedCustomers: [], filterStatus: 'ALL' });
        loadData();
    };

    const filteredCustomers = customers.filter(c => {
        if (massMessageData.filterStatus === 'ALL') return true;
        if (massMessageData.filterStatus === 'ACTIVE') return c.status === 'ACTIVE';
        if (massMessageData.filterStatus === 'DEBT') return c.totalDebt > 0;
        return true;
    });

    const getCategoryColor = (category: MessageTemplate['category']) => {
        const colors: Record<MessageTemplate['category'], string> = {
            REMINDER: 'bg-sinal-yellow-900/50 text-sinal-yellow-400',
            COLLECTION: 'bg-sinal-red-900/50 text-sinal-red-400',
            WELCOME: 'bg-sinal-green-900/50 text-sinal-green-400',
            APPROVAL: 'bg-sinal-blue-900/50 text-sinal-blue-400',
            REJECTION: 'bg-z-apoio text-z-secundario',
            PAYMENT: 'bg-sinal-purple-900/50 text-sinal-purple-400',
            CUSTOM: 'bg-acento-ouro/20 text-acento-ouro'
        };
        return colors[category];
    };

    return (
        <div className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                    <MessageSquare size={32} /> Central de Mensagens
                </h1>
                <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => setIsMassModalOpen(true)}>
                        <Send size={18} /> Disparo em Massa
                    </Button>
                    <Button onClick={() => { setCurrentTemplate({}); setIsModalOpen(true); }}>
                        <Plus size={18} /> Novo Template
                    </Button>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 mb-8 bg-z-cartao/50 p-1 rounded-xl w-fit border border-z-divisoria">
                {(['templates', 'mass', 'history'] as const).map(tab => (
                    <button
                        key={tab}
                        onClick={() => setActiveTab(tab)}
                        className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === tab ? 'bg-acento text-base-sobre-destaque' : 'text-z-secundario hover:text-tinta'
                            }`}
                    >
                        {tab === 'templates' ? 'Templates' : tab === 'mass' ? 'Disparos' : 'Histórico'}
                    </button>
                ))}
            </div>

            {activeTab === 'templates' && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {templates.map(template => (
                        <div key={template.id} className="bg-z-cartao border border-z-divisoria rounded-xl p-6 hover:border-acento-ouro/50 transition-colors">
                            <div className="flex justify-between items-start mb-4">
                                <div>
                                    <span className={`text-xs px-2 py-1 rounded-full ${getCategoryColor(template.category)}`}>
                                        {template.category}
                                    </span>
                                    <h3 className="font-bold text-tinta mt-2">{template.name}</h3>
                                </div>
                                <div className="flex gap-1">
                                    <button
                                        onClick={() => { setCurrentTemplate(template); setIsModalOpen(true); }}
                                        className="p-2 hover:bg-z-apoio rounded-lg"
                                    >
                                        <Edit2 size={16} className="text-z-secundario" />
                                    </button>
                                    <button
                                        onClick={() => handleDeleteTemplate(template.id)}
                                        className="p-2 hover:bg-sinal-red-900/50 rounded-lg"
                                    >
                                        <Trash2 size={16} className="text-z-secundario" />
                                    </button>
                                </div>
                            </div>
                            <p className="text-z-secundario text-sm mb-4 line-clamp-3">{template.content}</p>
                            <div className="flex flex-wrap gap-1">
                                {template.variables.map(v => (
                                    <span key={v} className="text-xs bg-z-apoio text-z-secundario px-2 py-1 rounded font-mono">{v}</span>
                                ))}
                            </div>
                        </div>
                    ))}
                </div>
            )}

            {activeTab === 'mass' && (
                <div className="space-y-4">
                    {massMessages.length === 0 ? (
                        <div className="text-center py-12 bg-z-cartao border border-z-divisoria rounded-2xl text-z-apagado">
                            <Send size={48} className="mx-auto mb-4 opacity-50" />
                            <p>Nenhum disparo em massa realizado</p>
                        </div>
                    ) : (
                        massMessages.map(msg => (
                            <div key={msg.id} className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                                <div className="flex items-center justify-between mb-4">
                                    <div className="flex items-center gap-3">
                                        {msg.status === 'COMPLETED' ? (
                                            <CheckCircle className="text-sinal-green-400" size={24} />
                                        ) : msg.status === 'FAILED' ? (
                                            <XCircle className="text-sinal-red-400" size={24} />
                                        ) : (
                                            <Clock className="text-sinal-yellow-400 animate-spin" size={24} />
                                        )}
                                        <div>
                                            <p className="font-bold text-tinta">{msg.recipients.length} destinatários</p>
                                            <p className="text-sm text-z-apagado">
                                                {new Date(msg.createdAt).toLocaleString('pt-BR')}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="text-right">
                                        <p className="text-sinal-green-400">{msg.sentCount} enviados</p>
                                        {msg.failedCount > 0 && <p className="text-sinal-red-400">{msg.failedCount} falhas</p>}
                                    </div>
                                </div>
                                <p className="text-z-secundario text-sm bg-base-poco p-3 rounded-lg">{msg.message.substring(0, 200)}...</p>
                            </div>
                        ))
                    )}
                </div>
            )}

            {activeTab === 'history' && (
                <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <p className="text-center text-z-apagado py-8">
                        Histórico de conversas disponível na página de cada cliente
                    </p>
                </div>
            )}

            {/* Template Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-lg p-6">
                        <div className="flex justify-between items-center mb-6">
                            <h2 className="text-xl font-bold text-acento-ouro">
                                {currentTemplate.id ? 'Editar Template' : 'Novo Template'}
                            </h2>
                            <button onClick={() => setIsModalOpen(false)} className="text-z-apagado hover:text-tinta">
                                <X size={24} />
                            </button>
                        </div>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm text-z-secundario mb-2">Nome</label>
                                <input
                                    value={currentTemplate.name || ''}
                                    onChange={(e) => setCurrentTemplate({ ...currentTemplate, name: e.target.value })}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm text-z-secundario mb-2">Categoria</label>
                                <select
                                    value={currentTemplate.category || 'CUSTOM'}
                                    onChange={(e) => setCurrentTemplate({ ...currentTemplate, category: e.target.value as any })}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                >
                                    <option value="REMINDER">Lembrete</option>
                                    <option value="COLLECTION">Cobrança</option>
                                    <option value="WELCOME">Boas-vindas</option>
                                    <option value="APPROVAL">Aprovação</option>
                                    <option value="REJECTION">Rejeição</option>
                                    <option value="PAYMENT">Pagamento</option>
                                    <option value="CUSTOM">Personalizado</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm text-z-secundario mb-2">Conteúdo</label>
                                <textarea
                                    value={currentTemplate.content || ''}
                                    onChange={(e) => setCurrentTemplate({ ...currentTemplate, content: e.target.value })}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none h-32 resize-none"
                                    placeholder="Use {nome}, {valor}, {vencimento} como variáveis..."
                                />
                            </div>
                            <Button onClick={handleSaveTemplate} className="w-full">Salvar Template</Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Mass Message Modal */}
            {isMassModalOpen && (
                <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-2xl flex flex-col" style={{ maxHeight: 'calc(100vh - 2rem)' }}>
                        {/* Header fixo */}
                        <div className="flex justify-between items-center px-6 py-4 border-b border-z-divisoria shrink-0">
                            <h2 className="text-xl font-bold text-acento-ouro">Disparo em Massa</h2>
                            <button onClick={() => setIsMassModalOpen(false)} className="text-z-apagado hover:text-tinta">
                                <X size={24} />
                            </button>
                        </div>

                        {/* Conteúdo rolável */}
                        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                            <div>
                                <label className="block text-sm text-z-secundario mb-2">Usar Template</label>
                                <select
                                    value={massMessageData.templateId}
                                    onChange={(e) => setMassMessageData({ ...massMessageData, templateId: e.target.value, customMessage: '' })}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                >
                                    <option value="">Mensagem Personalizada</option>
                                    {templates.filter(t => t.isActive).map(t => (
                                        <option key={t.id} value={t.id}>{t.name}</option>
                                    ))}
                                </select>
                            </div>

                            {!massMessageData.templateId && (
                                <div>
                                    <label className="block text-sm text-z-secundario mb-2">Mensagem Personalizada</label>
                                    <textarea
                                        value={massMessageData.customMessage}
                                        onChange={(e) => setMassMessageData({ ...massMessageData, customMessage: e.target.value })}
                                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none h-28 resize-none"
                                    />
                                </div>
                            )}

                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <label className="text-sm text-z-secundario">
                                        Destinatários <span className="text-z-sutil">({massMessageData.selectedCustomers.length} selecionado{massMessageData.selectedCustomers.length !== 1 ? 's' : ''})</span>
                                    </label>
                                    <div className="flex gap-2">
                                        <select
                                            value={massMessageData.filterStatus}
                                            onChange={(e) => setMassMessageData({ ...massMessageData, filterStatus: e.target.value })}
                                            className="bg-base-campo border border-z-campo-700 rounded-lg px-3 py-1 text-sm text-tinta"
                                        >
                                            <option value="ALL">Todos</option>
                                            <option value="ACTIVE">Ativos</option>
                                            <option value="DEBT">Com Dívida</option>
                                        </select>
                                        <button
                                            onClick={() => setMassMessageData({
                                                ...massMessageData,
                                                selectedCustomers: massMessageData.selectedCustomers.length === filteredCustomers.length
                                                    ? []
                                                    : filteredCustomers.map(c => c.id)
                                            })}
                                            className="text-xs bg-z-apoio text-z-secundario px-3 py-1 rounded-lg hover:bg-z-trilho"
                                        >
                                            {massMessageData.selectedCustomers.length === filteredCustomers.length ? 'Desmarcar' : 'Selecionar'} Todos
                                        </button>
                                    </div>
                                </div>
                                <div className="bg-base-poco border border-z-borda rounded-lg overflow-y-auto" style={{ maxHeight: '200px' }}>
                                    {filteredCustomers.map(customer => (
                                        <label
                                            key={customer.id}
                                            className="flex items-center gap-3 p-3 hover:bg-z-cartao cursor-pointer border-b border-z-divisoria last:border-0"
                                        >
                                            <input
                                                type="checkbox"
                                                checked={massMessageData.selectedCustomers.includes(customer.id)}
                                                onChange={(e) => {
                                                    setMassMessageData({
                                                        ...massMessageData,
                                                        selectedCustomers: e.target.checked
                                                            ? [...massMessageData.selectedCustomers, customer.id]
                                                            : massMessageData.selectedCustomers.filter(id => id !== customer.id)
                                                    });
                                                }}
                                                className="w-4 h-4 accent-acento"
                                            />
                                            <div className="flex-1 min-w-0">
                                                <p className="text-tinta text-sm truncate">{customer.name}</p>
                                                <p className="text-xs text-z-apagado">{customer.phone}</p>
                                            </div>
                                            {customer.totalDebt > 0 && (
                                                <span className="text-xs text-sinal-red-400 shrink-0">R$ {customer.totalDebt.toLocaleString()}</span>
                                            )}
                                        </label>
                                    ))}
                                </div>
                            </div>
                        </div>

                        {/* Footer fixo */}
                        <div className="px-6 py-4 border-t border-z-divisoria shrink-0">
                            <Button onClick={handleSendMassMessage} className="w-full">
                                <PlayCircle size={18} /> Enviar para {massMessageData.selectedCustomers.length} destinatário(s)
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
