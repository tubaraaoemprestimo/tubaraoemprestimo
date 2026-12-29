// 📊 Central de Análises - Relatórios, Auditoria, Geolocalização e Open Finance
import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    BarChart3, FileText, MapPin, Landmark, Search, Filter,
    RefreshCw, Download, Eye, Trash2, Calendar, Clock,
    TrendingUp, TrendingDown, DollarSign, Users, Target,
    ChevronRight, ExternalLink, Navigation2, Play, CheckCircle,
    XCircle, AlertTriangle, PieChart, CreditCard, Shield, X
} from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { apiService } from '../../services/apiService';
import { auditService } from '../../services/adminService';
import { geolocationService } from '../../services/geolocationService';
import { openFinanceService } from '../../services/openFinanceService';
import { locationTrackingService, CustomerLocation } from '../../services/locationTrackingService';
import { useToast } from '../../components/Toast';
import { ReportsPanel } from '../../components/ReportsPanel';
import { AuditLog, Customer, CreditScore, IncomeAnalysis } from '../../types';
import { cartao, corpo, evento, dataHora, type DaTela, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

type TabType = 'reports' | 'audit' | 'geo' | 'openfinance';

const inputStyle = "w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none transition-colors";

const actionColors: Record<string, string> = {
    CREATE: 'text-sinal-green-400 bg-sinal-green-900/30',
    UPDATE: 'text-sinal-blue-400 bg-sinal-blue-900/30',
    DELETE: 'text-sinal-red-400 bg-sinal-red-900/30',
    APPROVE: 'text-sinal-green-400 bg-sinal-green-900/30',
    REJECT: 'text-sinal-red-400 bg-sinal-red-900/30',
    LOGIN: 'text-sinal-purple-400 bg-sinal-purple-900/30',
    EXPORT: 'text-acento-ouro bg-sinal-yellow-900/30',
};

const actionLabels: Record<string, string> = {
    CREATE: 'Criou',
    UPDATE: 'Atualizou',
    DELETE: 'Excluiu',
    APPROVE: 'Aprovou',
    REJECT: 'Rejeitou',
    LOGIN: 'Login',
    EXPORT: 'Exportou',
};

export const AnalyticsHub: React.FC = () => {
    const { addToast } = useToast();
    const [searchParams] = useSearchParams();
    const [activeTab, setActiveTab] = useState<TabType>('reports');
    const [loading, setLoading] = useState(true);

    // Audit
    const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
    const [auditFilter, setAuditFilter] = useState<string>('all');
    const [auditSearch, setAuditSearch] = useState('');

    // Geolocation
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [customerLocations, setCustomerLocations] = useState<CustomerLocation[]>([]);
    const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

    // Open Finance
    const [analysisResults, setAnalysisResults] = useState<{
        score: CreditScore;
        income: IncomeAnalysis;
    } | null>(null);
    const [selectedCustomerForAnalysis, setSelectedCustomerForAnalysis] = useState<Customer | null>(null);
    const [isAnalyzing, setIsAnalyzing] = useState(false);

    // Search
    const [searchTerm, setSearchTerm] = useState('');

    // Read tab from URL on mount and when URL changes
    useEffect(() => {
        const tabParam = searchParams.get('tab');
        if (tabParam === 'reports' || tabParam === 'audit' || tabParam === 'geo' || tabParam === 'openfinance') {
            setActiveTab(tabParam);
        }
    }, [searchParams]);

    useEffect(() => {
        loadAllData();
    }, []);

    const loadAllData = async () => {
        setLoading(true);
        try {
            // Audit logs
            const logs = await auditService.getAll();
            setAuditLogs(logs);

            // Customers
            const customersData = await apiService.getCustomers();
            setCustomers(customersData);

            // Customer locations
            const locations = await locationTrackingService.getAllLocations();
            setCustomerLocations(locations);

        } catch (error) {
            console.error('Error loading data:', error);
        }
        setLoading(false);
    };

    // Audit handlers
    const handleExportAudit = () => {
        const csv = auditLogs.map(log =>
            `${new Date(log.timestamp).toLocaleString()},${log.userName},${log.action},${log.entity},${log.entityId}`
        ).join('\n');
        const blob = new Blob([`Data,Usuário,Ação,Entidade,ID\n${csv}`], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `audit_logs_${new Date().toISOString().split('T')[0]}.csv`;
        a.click();
        addToast('Exportado com sucesso!', 'success');
    };

    const handleClearLogs = async () => {
        if (!confirm('Limpar todos os logs?')) return;
        await auditService.clear();
        addToast('Logs limpos', 'success');
        loadAllData();
    };

    // Geolocation handlers
    const openInGoogleMaps = (lat: number, lng: number, name?: string) => {
        const url = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}${name ? `&query_place_id=${encodeURIComponent(name)}` : ''}`;
        window.open(url, '_blank');
    };

    const openInWaze = (lat: number, lng: number) => {
        window.open(`https://www.waze.com/ul?ll=${lat},${lng}&navigate=yes`, '_blank');
    };

    const getCustomerLocation = (email: string) => {
        return customerLocations.find(l => l.customerEmail === email);
    };

    // Open Finance handlers
    const handlePerformAnalysis = async () => {
        if (!selectedCustomerForAnalysis) return;
        setIsAnalyzing(true);

        try {
            const [score, income] = await Promise.all([
                openFinanceService.calculateCreditScore(selectedCustomerForAnalysis.cpf),
                openFinanceService.analyzeIncome(selectedCustomerForAnalysis.cpf)
            ]);
            setAnalysisResults({ score, income });
        } catch (error) {
            addToast('Erro na análise', 'error');
        }
        setIsAnalyzing(false);
    };

    const getRecommendationBadge = (recommendation: 'APPROVE' | 'REVIEW' | 'DENY') => {
        switch (recommendation) {
            case 'APPROVE': return <span className="px-3 py-1 rounded-full text-sm font-bold bg-sinal-green-900/30 text-sinal-green-400 flex items-center gap-1"><CheckCircle size={14} /> Aprovar</span>;
            case 'REVIEW': return <span className="px-3 py-1 rounded-full text-sm font-bold bg-sinal-yellow-900/30 text-sinal-yellow-400 flex items-center gap-1"><AlertTriangle size={14} /> Revisar</span>;
            case 'DENY': return <span className="px-3 py-1 rounded-full text-sm font-bold bg-sinal-red-900/30 text-sinal-red-400 flex items-center gap-1"><XCircle size={14} /> Negar</span>;
        }
    };

    // Stats
    const stats = {
        totalLogs: auditLogs.length,
        todayLogs: auditLogs.filter(l => new Date(l.timestamp).toDateString() === new Date().toDateString()).length,
        customersWithLocation: customerLocations.length,
        totalCustomers: customers.length
    };

    const filteredLogs = auditLogs.filter(log => {
        if (auditFilter !== 'all' && log.action !== auditFilter) return false;
        if (auditSearch && !log.userName.toLowerCase().includes(auditSearch.toLowerCase()) &&
            !log.entity.toLowerCase().includes(auditSearch.toLowerCase())) return false;
        return true;
    });

    const customersWithLocation = customers.filter(c => getCustomerLocation(c.email));
    const filteredCustomers = searchTerm
        ? customers.filter(c => c.name.toLowerCase().includes(searchTerm.toLowerCase()) || c.cpf.includes(searchTerm))
        : customers;

    const tabs = [
        { id: 'reports', label: 'Relatórios', icon: <BarChart3 size={18} /> },
        { id: 'audit', label: 'Auditoria', icon: <FileText size={18} />, badge: stats.todayLogs },
        { id: 'geo', label: 'Geolocalização', icon: <MapPin size={18} />, badge: stats.customersWithLocation },
        { id: 'openfinance', label: 'Open Finance', icon: <Landmark size={18} /> },
    ] as const;

    // Detalhe dos cards: as mesmas listas que a tela carregou.
    const SEM_TRILHA = 'A tela pede os registros de auditoria num endereço que não existe no servidor, e por isso o resultado era sempre zero. Isso não quer dizer que ninguém mexeu no sistema.';
    const detalheDosLogs = (titulo: string, definicao: string, periodo: string): DaTela => ({ titulo, valor: 'Indisponível', definicao, fonte: 'Auditoria (GET /finance/audit-log, inexistente)', periodo, aviso: SEM_TRILHA });
    const detalheDasLocalizacoes = (): DaTela => ({
        titulo: 'Clientes com localização', valor: String(stats.customersWithLocation), definicao: 'Cadastros com latitude e longitude gravadas.', fonte: 'Localizações dos clientes (GET /customers/locations)', periodo: 'Última posição gravada de cada cliente',
        aviso: 'A aba Geolocalização mostra só os 12 primeiros. Se a consulta falhar, a tela mostra zero.', campos: [['Total de cadastros', customers.length]], total: customerLocations.length,
        registros: customerLocations.map((l, i): Registro => {
            const cliente = customers.find(c => c.email === l.customerEmail);
            return { id: `${l.customerEmail}-${i}`, titulo: cliente?.name || l.customerName || 'Cliente sem nome', detalhe: [l.city, l.state].filter(Boolean).join(', ') || 'Cidade não informada', quando: l.updatedAt, soma: 1, evento: cliente ? { familia: 'clientes', id: cliente.id } : undefined };
        })
    });
    const detalheDosClientes = (): DaTela => {
        const importados = customers.filter(c => c.email?.endsWith('@whatsapp.lead')).length;
        return {
            titulo: 'Total de clientes', valor: String(stats.totalCustomers), definicao: 'Todos os cadastros de cliente, com ou sem contrato.', fonte: 'Clientes (GET /customers)', periodo: 'Todo o histórico',
            inclui: ['Contatos importados do WhatsApp que ainda não são clientes.'], aviso: 'Se a consulta falhar, a tela mostra zero.', campos: [['Contatos importados do WhatsApp', importados], ['Demais cadastros', customers.length - importados]], total: customers.length,
            registros: customers.map((c): Registro => ({ id: c.id, titulo: c.name, detalhe: c.email?.endsWith('@whatsapp.lead') ? 'Contato importado do WhatsApp' : undefined, quando: c.joinedAt, situacao: c.status, soma: 1, evento: { familia: 'clientes', id: c.id } }))
        };
    };
    // O texto do registro pode trazer CPF: fica fora do detalhe.
    const detalheDoLog = (l: AuditLog): DaTela => ({
        titulo: `${actionLabels[l.action] || l.action} ${l.entity}`, valor: actionLabels[l.action] || l.action, definicao: `Ação registrada por ${l.userName}.`, fonte: 'Auditoria guardada neste navegador', periodo: dataHora(l.timestamp),
        aviso: 'O texto completo do registro fica fora daqui porque pode trazer CPF.', campos: [['Usuário', l.userName], ['Ação', actionLabels[l.action] || l.action], ['Item', l.entity], ['Data', dataHora(l.timestamp)]]
    });
    const detalheDaAnalise = (titulo: string, definicao: string): DaTela => ({
        titulo, valor: 'Indisponível', definicao, fonte: 'Análise de Open Finance desta tela', periodo: 'Análise atual', aviso: 'O cálculo que esta tela chama não existe no sistema. Não há dado confiável para mostrar.',
        registros: selectedCustomerForAnalysis ? [{ id: selectedCustomerForAnalysis.id, titulo: selectedCustomerForAnalysis.name, detalhe: 'Cliente escolhido', evento: { familia: 'clientes', id: selectedCustomerForAnalysis.id } }] : undefined
    });
    const detalheDaRenda = () => detalheDaAnalise('Análise de renda', 'Deveria reunir renda média, estabilidade, tendência e fontes de renda.');

    return (
        <div data-tb-ctx={`admin.analises.${activeTab}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            {/* Header */}
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                        <BarChart3 size={32} /> Central de Análises
                    </h1>
                    <p className="text-z-apagado mt-1">Relatórios, Auditoria, Geolocalização e Open Finance</p>
                </div>
                <div className="flex gap-2">
                    <Button variant="secondary" onClick={loadAllData}>
                        <RefreshCw size={18} className={loading ? 'animate-spin' : ''} /> Atualizar
                    </Button>
                </div>
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div {...cartao('admin.analises.logs_hoje', () => detalheDosLogs('Logs de hoje', 'Deveria contar as ações registradas hoje.', 'Hoje'))} className="bg-gradient-to-br from-blue-500/20 to-sinal-blue-900/10 border border-blue-500/30 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <FileText size={16} className="text-sinal-blue-400" />
                        <span className="text-z-secundario text-sm">Logs Hoje</span>
                    </div>
                    <p className="text-base xl:text-2xl font-bold text-sinal-blue-400 break-words">Indisponível</p>
                </div>
                <div {...cartao('admin.analises.logs_total', () => detalheDosLogs('Total de logs', 'Deveria contar todas as ações registradas.', 'Todo o histórico'))} className="bg-gradient-to-br from-purple-500/20 to-sinal-purple-900/10 border border-purple-500/30 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <FileText size={16} className="text-sinal-purple-400" />
                        <span className="text-z-secundario text-sm">Total Logs</span>
                    </div>
                    <p className="text-base xl:text-2xl font-bold text-sinal-purple-400 break-words">Indisponível</p>
                </div>
                <div {...cartao('admin.analises.com_localizacao', detalheDasLocalizacoes)} className="bg-gradient-to-br from-green-500/20 to-sinal-green-900/10 border border-green-500/30 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <MapPin size={16} className="text-sinal-green-400" />
                        <span className="text-z-secundario text-sm">Com Localização</span>
                    </div>
                    <p className="text-2xl font-bold text-sinal-green-400">{stats.customersWithLocation}</p>
                </div>
                <div {...cartao('admin.analises.total_clientes', detalheDosClientes)} className="bg-gradient-to-br from-acento-ouro/20 to-sinal-yellow-900/10 border border-acento-ouro/30 rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Users size={16} className="text-acento-marca" />
                        <span className="text-z-secundario text-sm">Total Clientes</span>
                    </div>
                    <p className="text-2xl font-bold text-acento-ouro">{stats.totalCustomers}</p>
                </div>
            </div>

            {/* Tabs */}
            <div data-tb-tour="admin.analises.abas" data-ui="tabs" className="flex gap-2 mb-6 overflow-x-auto pb-2">
                {tabs.map(tab => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as TabType)}
                        className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === tab.id
                            ? 'bg-acento text-base-sobre-destaque'
                            : 'bg-z-cartao text-z-secundario hover:bg-z-apoio'
                            }`}
                    >
                        {tab.icon}
                        {tab.label}
                        {tab.badge !== undefined && tab.badge > 0 && (
                            <span className={`ml-1 px-2 py-0.5 text-xs rounded-full ${activeTab === tab.id ? 'bg-base-rebaixo/20 text-black' : 'bg-z-apoio text-z-tinta-300'}`}>
                                {tab.badge}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* Reports Tab */}
            {activeTab === 'reports' && (
                <ReportsPanel />
            )}

            {/* Audit Tab */}
            {activeTab === 'audit' && (
                <div className="space-y-6">
                    <div className="flex flex-wrap gap-4 items-center justify-between">
                        <div data-tb-tour="admin.analises.eventos" className="flex gap-2 flex-wrap">
                            {['all', 'CREATE', 'UPDATE', 'DELETE', 'APPROVE', 'REJECT', 'LOGIN'].map(action => (
                                <button
                                    key={action}
                                    onClick={() => setAuditFilter(action)}
                                    className={`px-3 py-1.5 rounded-lg text-sm font-bold transition-all ${auditFilter === action
                                        ? 'bg-acento text-base-sobre-destaque'
                                        : 'bg-z-apoio text-z-secundario hover:bg-z-trilho'
                                        }`}
                                >
                                    {action === 'all' ? 'Todos' : actionLabels[action] || action}
                                </button>
                            ))}
                        </div>
                        <div className="flex gap-2">
                            <div className="relative">
                                <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                                <input
                                    type="text"
                                    placeholder="Buscar..."
                                    value={auditSearch}
                                    onChange={e => setAuditSearch(e.target.value)}
                                    className="pl-10 pr-4 py-2 bg-z-cartao border border-z-campo-700 rounded-lg text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <Button variant="secondary" onClick={handleExportAudit}>
                                <Download size={18} /> CSV
                            </Button>
                            <Button variant="danger" onClick={handleClearLogs}>
                                <Trash2 size={18} />
                            </Button>
                        </div>
                    </div>

                    <div data-tb-tour="admin.analises.registros" className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                        <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto">
                            <table className="w-full">
                                <thead className="bg-z-poco-suave border-b border-z-divisoria">
                                    <tr>
                                        <th className="text-left p-4 text-z-secundario text-sm">Data</th>
                                        <th className="text-left p-4 text-z-secundario text-sm">Usuário</th>
                                        <th className="text-left p-4 text-z-secundario text-sm">Ação</th>
                                        <th className="text-left p-4 text-z-secundario text-sm">Entidade</th>
                                        <th className="text-left p-4 text-z-secundario text-sm">Detalhes</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-z-divisoria">
                                    {filteredLogs.slice(0, 50).map(log => (
                                        <tr key={log.id} {...corpo('admin.analises.registro', () => detalheDoLog(log))} className="hover:bg-z-apoio/30">
                                            <td className="p-4 text-z-apagado text-sm whitespace-nowrap">
                                                <p>{new Date(log.timestamp).toLocaleString('pt-BR')}</p>
                                                <VerDetalhes chave="admin.analises.registro" origem={() => detalheDoLog(log)} rotulo={`registro de ${log.userName}`} className="-ml-2" />
                                            </td>
                                            <td className="p-4 font-bold text-tinta">{log.userName}</td>
                                            <td className="p-4">
                                                <span className={`px-2 py-1 rounded text-xs font-bold ${actionColors[log.action] || 'bg-z-apoio text-z-secundario'}`}>
                                                    {actionLabels[log.action] || log.action}
                                                </span>
                                            </td>
                                            <td className="p-4 text-z-tinta-300">{log.entity}</td>
                                            <td className="p-4 text-z-apagado text-sm max-w-xs truncate">
                                                {log.details ? JSON.stringify(log.details).slice(0, 50) : '-'}
                                            </td>
                                        </tr>
                                    ))}
                                    {filteredLogs.length === 0 && (
                                        <tr>
                                            <td colSpan={5} className="p-8 text-center text-z-apagado">
                                                <FileText size={48} className="mx-auto mb-4 opacity-50" />
                                                <p>Nenhum log encontrado</p>
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}

            {/* Geolocation Tab */}
            {activeTab === 'geo' && (
                <div className="space-y-6">
                    <div data-tb-tour="admin.analises.busca" className="flex justify-between items-center">
                        <div className="relative flex-1 max-w-md">
                            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type="text"
                                placeholder="Buscar cliente..."
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-2 bg-z-cartao border border-z-campo-700 rounded-lg text-tinta focus:border-acento-foco outline-none"
                            />
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {customersWithLocation.slice(0, 12).map(customer => {
                            const location = getCustomerLocation(customer.email);
                            return (
                                <div key={customer.id} {...corpo('admin.analises.cliente_no_mapa', evento('clientes', customer.id, customer.name))} className="bg-z-cartao border border-z-divisoria rounded-xl p-4 hover:border-acento-ouro/50 transition-colors">
                                    <div className="flex items-center gap-3 mb-3">
                                        <div className="w-10 h-10 bg-gradient-to-br from-acento to-acento-yellow-600 rounded-full flex items-center justify-center text-base-sobre-destaque font-bold">
                                            {customer.name.charAt(0)}
                                        </div>
                                        <div>
                                            <p className="font-bold text-tinta">{customer.name}</p>
                                            <p className="text-xs text-z-apagado">{customer.phone}</p>
                                        </div>
                                    </div>
                                    {location && (
                                        <div className="space-y-2">
                                            <p className="text-sm text-z-secundario flex items-center gap-1">
                                                <MapPin size={14} className="text-acento-marca" />
                                                {location.city}, {location.state}
                                            </p>
                                            <p className="text-xs text-z-apagado">
                                                Última atualização: {location.updatedAt ? new Date(location.updatedAt).toLocaleDateString('pt-BR') : 'N/A'}
                                            </p>
                                            <div className="flex gap-2 mt-3">
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    onClick={() => openInGoogleMaps(location.latitude, location.longitude, customer.name)}
                                                >
                                                    <MapPin size={14} /> Maps
                                                </Button>
                                                <Button
                                                    size="sm"
                                                    variant="secondary"
                                                    onClick={() => openInWaze(location.latitude, location.longitude)}
                                                >
                                                    <Navigation2 size={14} /> Waze
                                                </Button>
                                            </div>
                                        </div>
                                    )}
                                    <VerDetalhes chave="admin.analises.cliente_no_mapa" origem={evento('clientes', customer.id, customer.name)} rotulo={customer.name} className="mt-1 -ml-2" />
                                </div>
                            );
                        })}
                        {customersWithLocation.length === 0 && (
                            <div className="col-span-full text-center py-12 text-z-apagado">
                                <MapPin size={48} className="mx-auto mb-4 opacity-50" />
                                <p>Nenhum cliente com localização registrada</p>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Open Finance Tab */}
            {activeTab === 'openfinance' && (
                <div className="space-y-6">
                    {/* Customer Selection */}
                    <div data-tb-tour="admin.analises.cliente" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                            <Users size={20} className="text-acento-marca" /> Selecionar Cliente para Análise
                        </h3>
                        <div className="flex gap-4">
                            <div className="flex-1">
                                <select
                                    value={selectedCustomerForAnalysis?.id || ''}
                                    onChange={e => {
                                        const customer = customers.find(c => c.id === e.target.value);
                                        setSelectedCustomerForAnalysis(customer || null);
                                        setAnalysisResults(null);
                                    }}
                                    className={inputStyle}
                                >
                                    <option value="">Selecione um cliente...</option>
                                    {customers.map(c => (
                                        <option key={c.id} value={c.id}>{c.name} - {c.cpf}</option>
                                    ))}
                                </select>
                            </div>
                            <Button
                                onClick={handlePerformAnalysis}
                                disabled={!selectedCustomerForAnalysis || isAnalyzing}
                            >
                                {isAnalyzing ? <RefreshCw size={18} className="animate-spin" /> : <Target size={18} />}
                                Analisar
                            </Button>
                        </div>
                    </div>

                    {/* Analysis Results */}
                    {analysisResults && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                            {/* Credit Score */}
                            <div {...cartao('admin.analises.score_credito', () => detalheDaAnalise('Score de crédito', 'Deveria mostrar a nota de crédito do cliente.'))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                                <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                                    <Shield size={20} className="text-acento-marca" /> Score de Crédito
                                </h3>
                                <div className="text-center mb-6">
                                    <div className="relative w-32 h-32 mx-auto">
                                        <svg className="w-full h-full transform -rotate-90">
                                            <circle cx="64" cy="64" r="56" fill="none" stroke="rgb(var(--t-grafico-trilho))" strokeWidth="12" />
                                            <circle
                                                cx="64" cy="64" r="56" fill="none"
                                                stroke={analysisResults.score.score >= 700 ? 'rgb(var(--t-grafico-verde))' : analysisResults.score.score >= 500 ? 'rgb(var(--t-grafico-amarelo))' : '#ef4444'}
                                                strokeWidth="12"
                                                strokeDasharray={`${(analysisResults.score.score / 1000) * 352} 352`}
                                                strokeLinecap="round"
                                            />
                                        </svg>
                                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                                            <span className="text-sm font-bold text-tinta">Indisponível</span>
                                        </div>
                                    </div>
                                </div>
                                <div className="flex justify-center">
                                    {getRecommendationBadge(analysisResults.score.recommendation)}
                                </div>
                                <div className="mt-6 space-y-3">
                                    {analysisResults.score.factors.map((factor, i) => (
                                        <div key={i} className="flex items-center justify-between">
                                            <span className="text-z-secundario text-sm">{factor.name}</span>
                                            <div className="flex items-center gap-2">
                                                <div className="w-24 h-2 bg-z-apoio rounded-full overflow-hidden">
                                                    <div
                                                        className="h-full bg-acento rounded-full"
                                                        style={{ width: `${(factor.impact / 100) * 100}%` }}
                                                    />
                                                </div>
                                                <span className="text-xs text-z-apagado w-8">{factor.impact}%</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Income Analysis */}
                            <div {...corpo('admin.analises.renda', detalheDaRenda)} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                                <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                                    <DollarSign size={20} className="text-acento-marca" /> Análise de Renda
                                </h3>
                                <VerDetalhes chave="admin.analises.renda" origem={detalheDaRenda} rotulo="análise de renda" className="-ml-2 mb-2" />
                                <div className="space-y-4">
                                    <div {...cartao('admin.analises.renda_media', () => detalheDaAnalise('Renda média mensal', 'Deveria mostrar a renda média do cliente por mês.'))} className="bg-base-poco rounded-xl p-4">
                                        <p className="text-z-secundario text-sm">Renda Média Mensal</p>
                                        <p className="text-2xl font-bold text-acento-ouro">Indisponível</p>
                                    </div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div {...cartao('admin.analises.renda_estabilidade', () => detalheDaAnalise('Estabilidade da renda', 'Deveria mostrar quanto a renda varia de um mês para outro.'))} className="bg-base-poco rounded-xl p-4">
                                            <p className="text-z-secundario text-sm">Estabilidade</p>
                                            <p className="text-xl font-bold text-tinta">Indisponível</p>
                                        </div>
                                        <div {...cartao('admin.analises.renda_tendencia', () => detalheDaAnalise('Tendência da renda', 'Deveria mostrar se a renda sobe, cai ou fica estável.'))} className="bg-base-poco rounded-xl p-4">
                                            <p className="text-z-secundario text-sm">Tendência</p>
                                            <p className="font-bold text-tinta">Indisponível</p>
                                        </div>
                                    </div>
                                    <div {...cartao('admin.analises.renda_fontes', () => detalheDaAnalise('Fontes de renda', 'Deveria listar de onde vem a renda do cliente.'))} className="bg-base-poco rounded-xl p-4">
                                        <p className="text-z-secundario text-sm mb-2">Fontes de Renda</p>
                                        <p className="font-bold text-tinta">Indisponível</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {!analysisResults && !isAnalyzing && (
                        <div className="text-center py-12 text-z-apagado">
                            <Landmark size={64} className="mx-auto mb-4 opacity-50" />
                            <p className="text-lg">Selecione um cliente para realizar a análise Open Finance</p>
                            <p className="text-sm mt-2">A análise inclui score de crédito e verificação de renda</p>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

export default AnalyticsHub;
