// 🤖 Central de IA - Chatbot e Logs Unificados
import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Bot, Save, MessageSquare, Settings2, Brain, Clock, TestTube,
    Send, History, User, Trash2, RefreshCw, Search, Phone, Calendar,
    ChevronDown, ChevronUp, ExternalLink, Terminal, Zap, AlertCircle,
    CheckCircle, Filter, Download, Eye, X, ToggleLeft, ToggleRight, UserCheck, BarChart3
} from 'lucide-react';
import { Button } from '../../components/Button';
import { aiChatbotService } from '../../services/aiChatbotService';
import { apiService } from '../../services/apiService';
import { useToast } from '../../components/Toast';
import { Central } from '../../components/admin/central/Central';
import { AjustesDaCentral, IndicadoresDaCentral, RespostasRapidas } from '../../components/admin/central/Ajustes';
import { Opcao } from '../../components/admin/central/comum';
import { api } from '../../services/apiClient';
import { InteractionLog } from '../../types';
import { cartao, corpo, dataHora, type DaTela } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

const ABAS = ['conversations', 'quick-replies', 'indicators', 'inbox-settings', 'config', 'logs', 'test'] as const;
type TabType = typeof ABAS[number];

interface ChatbotConfig {
  id: string;
  enabled: boolean;
  provider: 'gemini' | 'perplexity' | 'openai' | 'anthropic' | 'groq' | 'grok' | 'nvidia' | 'zai' | 'openrouter';
  geminiApiKey: string;
  perplexityApiKey: string;
  openaiApiKey: string;
  anthropicApiKey: string;
  groqApiKey: string;
  grokApiKey: string;
  nvidiaApiKey: string;
  zaiApiKey: string;
  openrouterApiKey: string;
  systemPrompt: string;
  welcomeMessage: string;
  fallbackMessage: string;
  transferKeywords: string;
  autoReplyEnabled: boolean;
  workingHoursOnly: boolean;
  workingHoursStart: string;
  workingHoursEnd: string;
  maxMessagesPerChat: number;
}

interface ChatHistoryItem {
    id: string;
    phone: string;
    customer_id: string | null;
    role: 'user' | 'assistant';
    message: string;
    created_at: string;
}

interface ConversationGroup {
    phone: string;
    messages: ChatHistoryItem[];
    lastMessage: string;
    lastMessageTime: string;
    customerName?: string;
}

const defaultConfig: ChatbotConfig = {
  id: '',
  enabled: false,
  provider: 'gemini',
  geminiApiKey: '',
  perplexityApiKey: '',
  openaiApiKey: '',
  anthropicApiKey: '',
  groqApiKey: '',
  grokApiKey: '',
  nvidiaApiKey: '',
  zaiApiKey: '',
  openrouterApiKey: '',
  systemPrompt: `Você é o assistente virtual da TUBARÃO EMPRÉSTIMOS, uma empresa de crédito com garantia de veículo.

Regras:
- Seja objetivo e profissional
- Responda apenas o que foi perguntado
- Se não souber, responda: [TRANSFERIR]
- Português Brasil`,
  welcomeMessage: 'Olá! 👋 Sou o assistente virtual da TUBARÃO EMPRÉSTIMOS. Como posso ajudar?',
  fallbackMessage: 'Desculpe, não entendi. Vou transferir para um atendente.',
  transferKeywords: 'atendente,humano,pessoa',
  autoReplyEnabled: true,
  workingHoursOnly: false,
  workingHoursStart: '08:00',
  workingHoursEnd: '18:00',
  maxMessagesPerChat: 50
};

const inputStyle = "w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none transition-colors";

export const AIHub: React.FC = () => {
    const { addToast } = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [activeTab, setActiveTab] = useState<TabType>(() => (ABAS.includes(searchParams.get('tab') as TabType) ? searchParams.get('tab') as TabType : 'config'));
    const [loading, setLoading] = useState(true);

    // Config
    const [config, setConfig] = useState<ChatbotConfig>(defaultConfig);
    const [isSaving, setIsSaving] = useState(false);

    // Conversations
    const [conversations, setConversations] = useState<ConversationGroup[]>([]);
    const [selectedConversation, setSelectedConversation] = useState<ConversationGroup | null>(null);
    const [conversationSearch, setConversationSearch] = useState('');

    // Logs
    const [logs, setLogs] = useState<InteractionLog[]>([]);
    const [logSearch, setLogSearch] = useState('');

    // Test
    const [testMessage, setTestMessage] = useState('');
    const [testResponse, setTestResponse] = useState('');
    const [isTesting, setIsTesting] = useState(false);

    // Read tab from URL on mount and when URL changes
    useEffect(() => {
        const tabParam = searchParams.get('tab');
        setActiveTab(ABAS.includes(tabParam as TabType) ? tabParam as TabType : 'config');
    }, [searchParams]);

    // Dados do assistente: só quando uma área dele é aberta. A conversa não espera nem paga por eles.
    const precisaDaIA = ['config', 'logs', 'test'].includes(activeTab), carregou = React.useRef(false);
    useEffect(() => {
        if (precisaDaIA && !carregou.current) { carregou.current = true; loadAllData(); }
    }, [precisaDaIA]);

    const loadAllData = async () => {
        setLoading(true);
        try {
            // Load config
            const configData = await aiChatbotService.getConfig();
            if (configData) {
                setConfig(configData);
            }

            // Load conversations via API
            const { data: historyData } = await api.get('/chatbot/history-all');

            if (historyData) {
                const grouped: Record<string, ChatHistoryItem[]> = {};
                (historyData as any[]).forEach((item: ChatHistoryItem) => {
                    if (!grouped[item.phone]) grouped[item.phone] = [];
                    grouped[item.phone].push(item);
                });

                const convs: ConversationGroup[] = Object.entries(grouped).map(([phone, msgs]) => ({
                    phone,
                    messages: msgs.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
                    lastMessage: msgs[0].message,
                    lastMessageTime: msgs[0].created_at
                }));

                // Sort by last message time
                convs.sort((a, b) => new Date(b.lastMessageTime).getTime() - new Date(a.lastMessageTime).getTime());
                setConversations(convs);
            }

            // Load interaction logs
            const logsData = await apiService.getInteractionLogs();
            setLogs(logsData);

        } catch (error) {
            console.error('Error loading data:', error);
        }
        setLoading(false);
    };

    // Config handlers
    const handleSaveConfig = async () => {
        setIsSaving(true);
        const success = await aiChatbotService.saveConfig(config);
        if (success) {
            addToast('Configurações salvas!', 'success');
        } else {
            addToast('Erro ao salvar', 'error');
        }
        setIsSaving(false);
    };

    // Test handlers
    const handleTest = async () => {
        if (!testMessage.trim()) return;
        setIsTesting(true);
        setTestResponse('');

        try {
            // Usa endpoint do backend em vez de chamar API diretamente
            const response = await api.post('/chatbot/message', {
                phone: '5500000000000', // Número de teste
                message: testMessage,
                customerContext: 'Teste via Central IA'
            });
            setTestResponse(response?.data?.response || response?.data?.error || 'Sem resposta');
        } catch (error: any) {
            const errorMsg = error?.response?.data?.error || error?.message || 'Erro ao conectar com o servidor';
            setTestResponse('Erro: ' + errorMsg);
        }
        setIsTesting(false);
    };

    // Clear handlers
    const handleClearHistory = async (phone?: string) => {
        if (!confirm(phone ? `Limpar histórico de ${phone}?` : 'Limpar todo o histórico?')) return;

        try {
            const url = phone ? `/chatbot/history?phone=${encodeURIComponent(phone)}` : '/chatbot/history';
            await api.delete(url);
            addToast('Histórico limpo!', 'success');
            setSelectedConversation(null);
            loadAllData();
        } catch {
            addToast('Erro ao limpar histórico', 'error');
        }
    };

    // Format helpers
    const formatPhone = (phone: string) => {
        const clean = phone.replace(/\D/g, '');
        if (clean.length === 13) {
            return `+${clean.slice(0, 2)} (${clean.slice(2, 4)}) ${clean.slice(4, 9)}-${clean.slice(9)}`;
        }
        return phone;
    };

    const formatDate = (dateStr: string) => {
        const date = new Date(dateStr);
        const now = new Date();
        const diff = now.getTime() - date.getTime();
        const hours = Math.floor(diff / 3600000);
        const days = Math.floor(diff / 86400000);

        if (hours < 1) return 'Agora';
        if (hours < 24) return `${hours}h atrás`;
        if (days < 7) return `${days}d atrás`;
        return date.toLocaleDateString('pt-BR');
    };

    const getIntentColor = (intent: string) => {
        switch (intent) {
            case 'PAYMENT_PROMISE': return 'text-sinal-green-400 bg-sinal-green-900/30';
            case 'REQUEST_BOLETO': return 'text-sinal-blue-400 bg-sinal-blue-900/30';
            case 'SUPPORT': return 'text-sinal-red-400 bg-sinal-red-900/30';
            case 'GREETING': return 'text-sinal-purple-400 bg-sinal-purple-900/30';
            default: return 'text-z-secundario bg-z-apoio';
        }
    };

    // Stats
    const stats = {
        totalConversations: conversations.length,
        totalMessages: conversations.reduce((sum, c) => sum + c.messages.length, 0),
        todayMessages: conversations.reduce((sum, c) => {
            const today = new Date().toDateString();
            return sum + c.messages.filter(m => new Date(m.created_at).toDateString() === today).length;
        }, 0),
        logCount: logs.length
    };

    // Origem dos detalhes. Nunca leva o texto das mensagens nem as chaves de acesso.
    const FONTE_IA = 'Histórico do chatbot (GET /chatbot/history-all)';
    const AVISO_IA = 'Só entram as 500 mensagens mais recentes do chatbot. As conversas da Central WhatsApp não entram. Se a consulta falhar, aparece zero.';
    const telefoneFinal = (phone: string) => `Telefone final ${phone.replace(/\D/g, '').slice(-4) || 'não informado'}`;
    const deMensagens = (titulo: string, definicao: string, periodo: string, entra: (m: ChatHistoryItem) => boolean) => (): DaTela => {
        const lista = conversations.flatMap(c => c.messages).filter(entra).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
        return { titulo, valor: String(lista.length), definicao, fonte: FONTE_IA, periodo, aviso: AVISO_IA, total: lista.length, registros: lista.map(m => ({ id: m.id, titulo: m.role === 'user' ? 'Mensagem do cliente' : 'Resposta da IA', detalhe: telefoneFinal(m.phone), quando: m.created_at, soma: 1 })) };
    };
    // A rota devolve o registro de auditoria: tem ação e área, não tem mensagem, intenção nem resposta.
    const doLog = (l: InteractionLog) => (): DaTela => {
        const a = l as unknown as { action?: string; entity?: string };
        return {
            titulo: a.action || 'Registro', valor: l.userName || 'Sem usuário', definicao: 'Ação registrada na auditoria do sistema.', fonte: 'Auditoria (GET /finance/interactions)', periodo: dataHora(l.timestamp),
            aviso: l.message ? undefined : 'Mensagem, intenção e resposta não existem neste registro. Por isso aparecem como Indisponível na lista.', campos: [['Ação', a.action], ['Área', a.entity], ['Usuário', l.userName], ['Data e hora', dataHora(l.timestamp)], ['Intenção', l.intent]]
        };
    };
    const dosLogs = (): DaTela => ({
        titulo: 'Logs', valor: String(logs.length), definicao: 'Ações registradas na auditoria do sistema. Não são conversas do chatbot.', fonte: 'Auditoria (GET /finance/interactions)', periodo: 'Os 100 registros mais recentes', aviso: 'A consulta traz no máximo 100 registros, e a lista da tela mostra 50 por busca.',
        total: logs.length, registros: logs.map(l => ({ id: l.id, titulo: (l as unknown as { action?: string }).action || 'Registro', detalhe: l.userName, quando: l.timestamp, soma: 1, campos: doLog(l)().campos }))
    });

    const tabs = [
        { id: 'conversations', label: 'WhatsApp ao vivo', icon: <MessageSquare size={18} /> },
        { id: 'quick-replies', label: 'Respostas rápidas', icon: <Zap size={18} /> },
        { id: 'indicators', label: 'Indicadores', icon: <BarChart3 size={18} /> },
        { id: 'inbox-settings', label: 'Configurações', icon: <Settings2 size={18} /> },
        { id: 'config', label: 'Assistente de IA', icon: <Bot size={18} /> },
        { id: 'logs', label: 'Logs e diagnóstico', icon: <Terminal size={18} />, badge: stats.logCount },
        { id: 'test', label: 'Testar IA', icon: <TestTube size={18} /> },
    ] as const;
    const daIA = precisaDaIA;
    const irPara = (tab: TabType, filtro?: string) => setSearchParams({ tab, ...(filtro && { filtro }) });
    /** Áreas da Central no menu da conversa: fila e meus atendimentos são a mesma tela, já filtrada. */
    const areas = ({ fechar, aguardando }: { fechar: () => void; aguardando?: number }) => {
        const op = (rotulo: React.ReactNode, icone: React.ReactNode, tab: TabType, filtro?: string) => <Opcao icone={icone} onClick={() => { fechar(); irPara(tab, filtro); }}>{rotulo}</Opcao>;
        return <>
            {op('WhatsApp ao vivo', <MessageSquare size={17} />, 'conversations', 'all')}
            {op(aguardando ? `Fila de atendimento (${aguardando})` : 'Fila de atendimento', <Clock size={17} />, 'conversations', 'waiting')}
            {op('Meus atendimentos', <UserCheck size={17} />, 'conversations', 'mine')}
            <hr className="my-1 border-z-divisoria" />
            {tabs.slice(1).map(t => <React.Fragment key={t.id}>{op(t.label, t.icon, t.id)}</React.Fragment>)}
        </>;
    };

    const filteredConversations = conversations.filter(c =>
        c.phone.includes(conversationSearch) ||
        c.lastMessage.toLowerCase().includes(conversationSearch.toLowerCase())
    );

    const filteredLogs = logs.filter(l =>
        l.userName?.toLowerCase().includes(logSearch.toLowerCase()) ||
        l.message.toLowerCase().includes(logSearch.toLowerCase())
    );

    return (
        activeTab === 'conversations' ? <div data-tb-ctx={`admin.ia.${activeTab}`} data-ui="module" className="flex h-full min-h-0 flex-col overflow-hidden bg-base-fundo text-tinta"><Central secoes={areas} /></div> :
        <div data-tb-ctx={`admin.ia.${activeTab}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            {/* Header */}
            <div data-ui="page-heading" className="flex mb-6 flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                        <Bot size={32} /> Central de IA
                    </h1>
                    <p className="text-z-apagado mt-1">Atendimento no WhatsApp, assistente e registros</p>
                </div>
                {daIA && <div className="flex gap-2">
                    <Button variant="secondary" onClick={loadAllData}>
                        <RefreshCw size={18} className={loading ? 'animate-spin' : ''} /> Atualizar
                    </Button>
                </div>}
            </div>

            {/* KPIs */}
            {daIA && <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div {...cartao('admin.ia.conversas', () => ({
                    titulo: 'Conversas', valor: String(stats.totalConversations), definicao: 'Telefones diferentes que falaram com o chatbot.', fonte: FONTE_IA, periodo: 'As 500 mensagens mais recentes', aviso: AVISO_IA, total: stats.totalConversations,
                    registros: conversations.map(c => ({ id: c.phone, titulo: telefoneFinal(c.phone), detalhe: `${c.messages.length} mensagem(ns)`, quando: c.messages[c.messages.length - 1]?.created_at, soma: 1 }))
                }))} className="bg-gradient-to-br from-purple-500/20 to-sinal-purple-900/10 border border-purple-500/30 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <MessageSquare size={16} className="text-sinal-purple-400" />
                        <span className="text-z-secundario text-sm">Conversas</span>
                    </div>
                    <p className="text-2xl font-bold text-sinal-purple-400">{stats.totalConversations}</p>
                </div>
                <div {...cartao('admin.ia.mensagens_hoje', deMensagens('Mensagens Hoje', 'Mensagens de clientes e respostas da IA registradas hoje.', 'Hoje, pelo horário deste aparelho', m => new Date(m.created_at).toDateString() === new Date().toDateString()))} className="bg-gradient-to-br from-blue-500/20 to-sinal-blue-900/10 border border-blue-500/30 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Zap size={16} className="text-sinal-blue-400" />
                        <span className="text-z-secundario text-sm">Mensagens Hoje</span>
                    </div>
                    <p className="text-2xl font-bold text-sinal-blue-400">{stats.todayMessages}</p>
                </div>
                <div {...cartao('admin.ia.mensagens', deMensagens('Total Mensagens', 'Mensagens de clientes e respostas da IA que a tela carregou.', 'As 500 mensagens mais recentes', () => true))} className="bg-gradient-to-br from-green-500/20 to-sinal-green-900/10 border border-green-500/30 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <History size={16} className="text-sinal-green-400" />
                        <span className="text-z-secundario text-sm">Total Mensagens</span>
                    </div>
                    <p className="text-2xl font-bold text-sinal-green-400">{stats.totalMessages}</p>
                </div>
                <div {...cartao('admin.ia.status', () => ({
                    titulo: 'Status', valor: config.enabled ? 'Ativo' : 'Inativo', definicao: 'Diz se o chatbot responde sozinho.', fonte: 'Configuração do chatbot (GET /chatbot/config)', periodo: 'Posição de agora', aviso: 'O card acompanha o botão da aba Configurar mesmo antes de salvar. A mudança só vale depois de Salvar Configurações.',
                    campos: [['Provedor', config.provider], ['Só em horário comercial', config.workingHoursOnly ? 'Sim' : 'Não'], ['Horário comercial', `${config.workingHoursStart} às ${config.workingHoursEnd}`], ['Máximo de mensagens por conversa', config.maxMessagesPerChat]]
                }))} className="bg-gradient-to-br from-acento-ouro/20 to-sinal-yellow-900/10 border border-acento-ouro/30 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        {config.enabled ? <CheckCircle size={16} className="text-sinal-green-400" /> : <AlertCircle size={16} className="text-sinal-red-400" />}
                        <span className="text-z-secundario text-sm">Status</span>
                    </div>
                    <p className={`text-2xl font-bold ${config.enabled ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>
                        {config.enabled ? 'Ativo' : 'Inativo'}
                    </p>
                </div>
            </div>}

            {/* Tabs */}
            <div data-tb-tour="admin.ia.abas" data-ui="tabs" className="flex gap-2 mb-6 overflow-x-auto pb-2">
                {tabs.map(tab => (
                    <button
                        key={tab.id}
                        onClick={() => irPara(tab.id)}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === tab.id
                            ? 'bg-acento text-base-sobre-destaque'
                            : 'bg-z-cartao text-z-secundario hover:bg-z-apoio'
                            }`}
                    >
                        {tab.icon}
                        {tab.label}
                        {tab.badge !== undefined && tab.badge > 0 && (
                            <span className={`ml-1 px-2 py-0.5 text-xs rounded-full ${activeTab === tab.id ? 'bg-z-trilho text-tinta' : 'bg-z-apoio text-z-tinta-300'}`}>
                                {tab.badge}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* Config Tab */}
            {activeTab === 'config' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Main Settings */}
                    <div data-tb-tour="admin.ia.geral" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                            <Settings2 size={20} className="text-acento-marca" /> Configurações Gerais
                        </h3>
                        <div className="space-y-4">
                            {/* Enable Toggle */}
                            <div className="flex items-center justify-between p-4 bg-base-poco rounded-xl">
                                <div>
                                    <p className="font-bold text-tinta">Chatbot Ativo</p>
                                    <p className="text-xs text-z-apagado">Ativar respostas automáticas</p>
                                </div>
                                <button
                                    type="button" aria-label="Respostas automáticas da IA" aria-pressed={config.enabled}
                                    onClick={() => setConfig(prev => ({ ...prev, enabled: !prev.enabled }))}
                                    className={`p-2 rounded-lg transition-colors ${config.enabled ? 'bg-sinal-green-600 text-white' : 'bg-z-trilho'}`}
                                >
                                    {config.enabled ? <ToggleRight size={24} /> : <ToggleLeft size={24} />}
                                </button>
                            </div>

{/* Provider */}
        <div>
          <label className="block text-sm text-z-secundario mb-1">Provedor de IA</label>
          <select
            aria-label="Provedor de IA" value={config.provider}
            onChange={e => setConfig(prev => ({ ...prev, provider: e.target.value as any }))}
            className={inputStyle}
          >
            <option value="gemini">Google Gemini</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic (Claude)</option>
            <option value="perplexity">Perplexity</option>
            <option value="groq">Groq</option>
            <option value="grok">Grok (xAI)</option>
            <option value="nvidia">NVIDIA</option>
            <option value="zai">Z.AI</option>
            <option value="openrouter">OpenRouter</option>
          </select>
        </div>

        {/* API Key */}
        <div>
          <label className="block text-sm text-z-secundario mb-1">
            API Key ({config.provider})
          </label>
          <input
            type="password"
            value={(() => {
              switch (config.provider) {
                case 'gemini': return config.geminiApiKey;
                case 'openai': return config.openaiApiKey;
                case 'anthropic': return config.anthropicApiKey;
                case 'perplexity': return config.perplexityApiKey;
                case 'groq': return config.groqApiKey;
                case 'grok': return config.grokApiKey;
                case 'nvidia': return config.nvidiaApiKey;
                case 'zai': return config.zaiApiKey;
                case 'openrouter': return config.openrouterApiKey;
                default: return '';
              }
            })()}
            onChange={e => {
              const value = e.target.value;
              setConfig(prev => {
                const updates: Partial<ChatbotConfig> = {};
                switch (config.provider) {
                  case 'gemini': updates.geminiApiKey = value; break;
                  case 'openai': updates.openaiApiKey = value; break;
                  case 'anthropic': updates.anthropicApiKey = value; break;
                  case 'perplexity': updates.perplexityApiKey = value; break;
                  case 'groq': updates.groqApiKey = value; break;
                  case 'grok': updates.grokApiKey = value; break;
                  case 'nvidia': updates.nvidiaApiKey = value; break;
                  case 'zai': updates.zaiApiKey = value; break;
                  case 'openrouter': updates.openrouterApiKey = value; break;
                }
                return { ...prev, ...updates };
              });
            }}
            placeholder="sk-..."
            className={inputStyle}
          />
        </div>

                            {/* Working Hours */}
                            <div className="flex items-center justify-between p-4 bg-base-poco rounded-xl">
                                <div>
                                    <p className="font-bold text-tinta">Apenas Horário Comercial</p>
                                    <p className="text-xs text-z-apagado">{config.workingHoursStart} - {config.workingHoursEnd}</p>
                                </div>
                                <button
                                    type="button" aria-label="Responder só no horário comercial" aria-pressed={config.workingHoursOnly}
                                    onClick={() => setConfig(prev => ({ ...prev, workingHoursOnly: !prev.workingHoursOnly }))}
                                    className={`p-2 rounded-lg transition-colors ${config.workingHoursOnly ? 'bg-blue-600 text-white' : 'bg-z-trilho'}`}
                                >
                                    {config.workingHoursOnly ? <ToggleRight size={24} /> : <ToggleLeft size={24} />}
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Messages */}
                    <div data-tb-tour="admin.ia.mensagens" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                            <MessageSquare size={20} className="text-acento-marca" /> Mensagens
                        </h3>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm text-z-secundario mb-1">Mensagem de Boas-vindas</label>
                                <textarea
                                    aria-label="Mensagem de boas-vindas" value={config.welcomeMessage}
                                    onChange={e => setConfig(prev => ({ ...prev, welcomeMessage: e.target.value }))}
                                    className={`${inputStyle} h-20 resize-none`}
                                />
                            </div>
                            <div>
                                <label className="block text-sm text-z-secundario mb-1">Mensagem de Fallback</label>
                                <textarea
                                    aria-label="Mensagem de fallback" value={config.fallbackMessage}
                                    onChange={e => setConfig(prev => ({ ...prev, fallbackMessage: e.target.value }))}
                                    className={`${inputStyle} h-20 resize-none`}
                                />
                            </div>
                            <div>
                                <label className="block text-sm text-z-secundario mb-1">Palavras para Transferir</label>
                                <input
                                    type="text"
                                    value={config.transferKeywords}
                                    onChange={e => setConfig(prev => ({ ...prev, transferKeywords: e.target.value }))}
                                    placeholder="atendente,humano,pessoa"
                                    className={inputStyle}
                                />
                            </div>
                        </div>
                    </div>

                    {/* System Prompt */}
                    <div data-tb-tour="admin.ia.instrucoes" className="lg:col-span-2 bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                            <Brain size={20} className="text-acento-marca" /> Prompt do Sistema
                        </h3>
                        <textarea
                            value={config.systemPrompt}
                            onChange={e => setConfig(prev => ({ ...prev, systemPrompt: e.target.value }))}
                            className={`${inputStyle} h-64 resize-none font-mono text-sm`}
                            placeholder="Instruções para a IA..."
                        />
                        <div className="flex justify-end mt-4">
                            <Button onClick={handleSaveConfig} disabled={isSaving}>
                                {isSaving ? <RefreshCw size={18} className="animate-spin" /> : <Save size={18} />}
                                Salvar Configurações
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'inbox-settings' && <AjustesDaCentral />}
            {activeTab === 'quick-replies' && <RespostasRapidas />}
            {activeTab === 'indicators' && <IndicadoresDaCentral />}

            {/* Logs Tab */}
            {activeTab === 'logs' && (
                <div className="space-y-6">
                    <div data-tb-tour="admin.ia.busca" className="flex justify-between items-center">
                        <div className="relative flex-1 max-w-md">
                            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type="text"
                                placeholder="Buscar logs..."
                                value={logSearch}
                                onChange={e => setLogSearch(e.target.value)}
                                className="w-full pl-10 pr-4 py-2 bg-z-cartao border border-z-campo-700 rounded-lg text-tinta focus:border-acento-foco outline-none"
                            />
                        </div>
                        <VerDetalhes chave="admin.ia.logs" origem={dosLogs} rotulo="Logs" />
                    </div>

                    <div data-tb-tour="admin.ia.registros" className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-x-auto" tabIndex={0} role="region" aria-label="Registros da IA">
                        <table className="w-full">
                            <thead className="bg-z-poco-suave border-b border-z-divisoria">
                                <tr>
                                    <th className="text-left p-4 text-z-secundario text-sm">Data</th>
                                    <th className="text-left p-4 text-z-secundario text-sm">Usuário</th>
                                    <th className="text-left p-4 text-z-secundario text-sm">Mensagem</th>
                                    <th className="text-left p-4 text-z-secundario text-sm">Intenção</th>
                                    <th className="text-left p-4 text-z-secundario text-sm">Resposta</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-z-divisoria">
                                {filteredLogs.slice(0, 50).map(log => (
                                    <tr key={log.id} {...corpo('admin.ia.log', doLog(log))} className="hover:bg-z-apoio/30">
                                        <td className="p-4 text-z-apagado text-sm whitespace-nowrap">
                                            {new Date(log.timestamp).toLocaleString('pt-BR')}
                                            <br />
                                            <VerDetalhes chave="admin.ia.log" origem={doLog(log)} rotulo={`registro de ${dataHora(log.timestamp)}`} className="-ml-2" />
                                        </td>
                                        <td className="p-4 font-bold text-tinta">{log.userName}</td>
                                        <td className="p-4 text-z-tinta-300 max-w-xs truncate" title={log.message}>
                                            {log.message ? `"${log.message}"` : 'Indisponível'}
                                        </td>
                                        <td className="p-4">
                                            <span className={`px-2 py-1 rounded text-xs font-bold ${getIntentColor(log.intent)}`}>
                                                {log.intent || 'Indisponível'}
                                            </span>
                                        </td>
                                        <td className="p-4 text-z-secundario max-w-xs truncate">
                                            {log.reply || <span className="italic text-z-sutil">{log.message ? 'Sem resposta' : 'Indisponível'}</span>}
                                        </td>
                                    </tr>
                                ))}
                                {filteredLogs.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="p-8 text-center text-z-apagado">
                                            <Terminal size={48} className="mx-auto mb-4 opacity-50" />
                                            <p>Nenhum log encontrado</p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Test Tab */}
            {activeTab === 'test' && (
                <div className="max-w-2xl mx-auto">
                    <div data-tb-tour="admin.ia.teste" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                            <TestTube size={20} className="text-acento-marca" /> Testar Chatbot
                        </h3>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm text-z-secundario mb-1">Mensagem de teste</label>
                                <textarea
                                    value={testMessage}
                                    onChange={e => setTestMessage(e.target.value)}
                                    placeholder="Digite uma mensagem para testar..."
                                    className={`${inputStyle} h-24 resize-none`}
                                />
                            </div>
                            <Button onClick={handleTest} disabled={isTesting} className="w-full">
                                {isTesting ? <RefreshCw size={18} className="animate-spin" /> : <Send size={18} />}
                                Enviar Teste
                            </Button>

                            {testResponse && (
                                <div className="mt-6">
                                    <label className="block text-sm text-z-secundario mb-2">Resposta da IA:</label>
                                    <div className="bg-base-poco border border-acento-ouro/30 rounded-xl p-4">
                                        <div className="flex items-start gap-3">
                                            <div className="w-8 h-8 bg-acento rounded-full flex items-center justify-center shrink-0">
                                                <Bot size={16} className="text-base-sobre-destaque" />
                                            </div>
                                            <p className="text-tinta whitespace-pre-wrap">{testResponse}</p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AIHub;
