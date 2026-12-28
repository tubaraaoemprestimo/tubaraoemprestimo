// 💰 Financial Dashboard - Fluxo de Caixa, DRE, Ranking
import React, { useState, useEffect } from 'react';
import { DollarSign, TrendingUp, TrendingDown, BarChart2, PieChart, Users, Calendar, ArrowUpRight, ArrowDownRight, Download, Zap, Loader2 } from 'lucide-react';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart as RePieChart, Pie, Cell } from 'recharts';
import { apiService } from '../../services/apiService';
import { financialService, scoreService } from '../../services/adminService';
import { FinancialSummary, Customer, Loan, ClientScore } from '../../types';
import { Button } from '../../components/Button';
import { autoNotificationService } from '../../services/autoNotificationService';
import { useToast } from '../../components/Toast';

export const FinancePage: React.FC = () => {
    const [period, setPeriod] = useState<'month' | 'year'>('month');
    const [summary, setSummary] = useState<FinancialSummary | null>(null);
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [loans, setLoans] = useState<Loan[]>([]);
    const [viewMode, setViewMode] = useState<'overview' | 'cashflow' | 'ranking'>('overview');
    const [runningCollections, setRunningCollections] = useState(false);
    const { addToast } = useToast();

    useEffect(() => {
        loadData();
    }, [period]);

    const loadData = async () => {
        const [customersData, loansData] = await Promise.all([
            apiService.getCustomers(),
            apiService.getClientLoans()
        ]);
        setCustomers(customersData);
        setLoans(loansData);
        setSummary(financialService.getSummary(loansData, period));
    };

    const handleRunCollections = async () => {
        if (!confirm('Disparar cobranças automáticas para todas as recorrências vencidas e a vencer (regras configuradas)?\nIsso enviará WhatsApp, Email e Push.')) return;

        setRunningCollections(true);
        try {
            const result = await autoNotificationService.triggerManualCollections();
            if (result.success) {
                addToast(`Cobranças disparadas! Sucesso: ${result.results?.collections?.sent || 0}`, 'success');
            } else {
                throw new Error(result.error);
            }
        } catch (error: any) {
            console.error(error);
            addToast(`Erro ao disparar cobranças: ${error.message}`, 'error');
        } finally {
            setRunningCollections(false);
        }
    };

    const bestClients = financialService.getRanking(customers, 'best', 5);
    const worstClients = financialService.getRanking(customers, 'worst', 5);

    const formatCurrency = (value: number) => {
        if (value >= 1000000) return `R$ ${(value / 1000000).toFixed(1)}M`;
        if (value >= 1000) return `R$ ${(value / 1000).toFixed(0)}K`;
        return `R$ ${value.toLocaleString()}`;
    };

    const dreData = summary ? [
        { name: 'Receita', value: summary.revenue, color: 'rgb(var(--t-grafico-verde))' },
        { name: 'Despesas', value: summary.expenses, color: 'rgb(var(--t-grafico-vermelho))' },
        { name: 'Lucro', value: summary.profit, color: 'rgb(var(--t-grafico-ouro))' }
    ] : [];

    const flowData = summary ? [
        { name: 'Emprestado', value: summary.loansDisbursed, color: 'rgb(var(--t-grafico-azul))' },
        { name: 'Recebido', value: summary.paymentsReceived, color: 'rgb(var(--t-grafico-verde))' },
        { name: 'Inadimplente', value: summary.defaultedAmount, color: 'rgb(var(--t-grafico-vermelho))' }
    ] : [];

    return (
        <div data-tb-ctx={`admin.fluxo.${viewMode}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                    <DollarSign size={32} /> Dashboard Financeiro
                </h1>
                <div data-tb-tour="admin.fluxo.visoes" data-ui="tabs" className="flex gap-2">
                    {(['overview', 'cashflow', 'ranking'] as const).map(mode => (
                        <button
                            key={mode}
                            onClick={() => setViewMode(mode)}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${viewMode === mode ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-secundario hover:bg-z-trilho'
                                }`}
                        >
                            {mode === 'overview' ? 'Visão Geral' : mode === 'cashflow' ? 'Fluxo de Caixa' : 'Ranking'}
                        </button>
                    ))}
                </div>
            </div>

            {/* Actions Bar */}
            <div className="flex flex-wrap justify-between items-center mb-8 gap-4 bg-z-cartao/50 p-4 rounded-xl border border-z-divisoria">
                <div data-tb-tour="admin.fluxo.periodo" className="flex gap-2">
                    <button
                        onClick={() => setPeriod('month')}
                        className={`px-4 py-2 rounded-lg text-sm ${period === 'month' ? 'bg-acento text-base-sobre-destaque font-bold' : 'bg-z-apoio text-z-secundario'}`}
                    >
                        Este Mês
                    </button>
                    <button
                        onClick={() => setPeriod('year')}
                        className={`px-4 py-2 rounded-lg text-sm ${period === 'year' ? 'bg-acento text-base-sobre-destaque font-bold' : 'bg-z-apoio text-z-secundario'}`}
                    >
                        Este Ano
                    </button>
                </div>

                <div data-tb-tour="admin.fluxo.cobrancas" className="flex gap-2">
                    <Button
                        onClick={handleRunCollections}
                        isLoading={runningCollections}
                        className="bg-sinal-red-600 hover:bg-sinal-red-700 text-white"
                    >
                        {runningCollections ? <Loader2 size={16} className="animate-spin mr-2" /> : <Zap size={16} className="mr-2" />}
                        Disparar Cobranças
                    </Button>
                </div>
            </div>

            {
                viewMode === 'overview' && summary && (
                    <>
                        {/* Main KPIs */}
                        <div data-tb-tour="admin.fluxo.totais" data-ui="totals" className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                            <div className="bg-gradient-to-br from-green-500/20 to-sinal-green-900/10 border border-green-500/30 rounded-2xl p-6">
                                <div className="flex items-center gap-2 mb-2">
                                    <TrendingUp className="text-sinal-green-400" size={20} />
                                    <span className="text-z-secundario text-sm">Receita</span>
                                </div>
                                <p className="text-2xl font-bold text-tinta">{formatCurrency(summary.revenue)}</p>
                                <p className="text-xs text-sinal-green-400 mt-1 flex items-center gap-1">
                                    <ArrowUpRight size={12} /> +15% vs período anterior
                                </p>
                            </div>
                            <div className="bg-gradient-to-br from-red-500/20 to-sinal-red-900/10 border border-red-500/30 rounded-2xl p-6">
                                <div className="flex items-center gap-2 mb-2">
                                    <TrendingDown className="text-sinal-red-400" size={20} />
                                    <span className="text-z-secundario text-sm">Despesas</span>
                                </div>
                                <p className="text-2xl font-bold text-tinta">{formatCurrency(summary.expenses)}</p>
                                <p className="text-xs text-sinal-red-400 mt-1 flex items-center gap-1">
                                    <ArrowDownRight size={12} /> -5% vs período anterior
                                </p>
                            </div>
                            <div className="bg-gradient-to-br from-acento-ouro/20 to-sinal-yellow-900/10 border border-acento-ouro/30 rounded-2xl p-6">
                                <div className="flex items-center gap-2 mb-2">
                                    <DollarSign className="text-acento-marca" size={20} />
                                    <span className="text-z-secundario text-sm">Lucro</span>
                                </div>
                                <p className="text-2xl font-bold text-tinta">{formatCurrency(summary.profit)}</p>
                                <p className="text-xs text-acento-ouro mt-1">
                                    Margem: {summary.revenue > 0 ? ((summary.profit / summary.revenue) * 100).toFixed(1) : 0}%
                                </p>
                            </div>
                            <div className="bg-gradient-to-br from-blue-500/20 to-sinal-blue-900/10 border border-blue-500/30 rounded-2xl p-6">
                                <div className="flex items-center gap-2 mb-2">
                                    <BarChart2 className="text-sinal-blue-400" size={20} />
                                    <span className="text-z-secundario text-sm">Emprestado</span>
                                </div>
                                <p className="text-2xl font-bold text-tinta">{formatCurrency(summary.loansDisbursed)}</p>
                                <p className="text-xs text-sinal-blue-400 mt-1">{loans.length} empréstimos ativos</p>
                            </div>
                        </div>

                        {/* Charts */}
                        <div data-tb-tour="admin.fluxo.dre" className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
                            {/* DRE Chart */}
                            <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                                <h3 className="text-lg font-bold text-tinta mb-6">DRE Simplificado</h3>
                                <div className="h-[250px]">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={dreData} layout="vertical">
                                            <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" />
                                            <XAxis type="number" stroke="rgb(var(--t-grafico-eixo))" tickFormatter={(v) => formatCurrency(v)} />
                                            <YAxis type="category" dataKey="name" stroke="rgb(var(--t-grafico-eixo))" />
                                            <Tooltip
                                                contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                                                formatter={(value: number) => [formatCurrency(value), '']}
                                            />
                                            <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                                                {dreData.map((entry, index) => (
                                                    <Cell key={index} fill={entry.color} />
                                                ))}
                                            </Bar>
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>

                            {/* Flow Distribution */}
                            <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                                <h3 className="text-lg font-bold text-tinta mb-6">Distribuição do Fluxo</h3>
                                <div className="h-[250px]">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <RePieChart>
                                            <Pie
                                                data={flowData}
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={50}
                                                outerRadius={80}
                                                paddingAngle={3}
                                                dataKey="value"
                                                label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                                            >
                                                {flowData.map((entry, index) => (
                                                    <Cell key={index} fill={entry.color} />
                                                ))}
                                            </Pie>
                                            <Tooltip
                                                contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                                                formatter={(value: number) => [formatCurrency(value), '']}
                                            />
                                        </RePieChart>
                                    </ResponsiveContainer>
                                </div>
                                <div className="flex justify-center gap-4 mt-4">
                                    {flowData.map((item) => (
                                        <div key={item.name} className="flex items-center gap-2">
                                            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }} />
                                            <span className="text-xs text-z-secundario">{item.name}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </>
                )
            }

            {
                viewMode === 'cashflow' && summary && (
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-lg font-bold text-tinta mb-6">Fluxo de Caixa - Últimos 7 Dias</h3>
                        <div data-tb-tour="admin.fluxo.grafico" className="h-[400px]">
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={summary.cashFlow}>
                                    <defs>
                                        <linearGradient id="colorInflow" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="rgb(var(--t-grafico-verde))" stopOpacity={0.3} />
                                            <stop offset="95%" stopColor="rgb(var(--t-grafico-verde))" stopOpacity={0} />
                                        </linearGradient>
                                        <linearGradient id="colorOutflow" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="rgb(var(--t-grafico-vermelho))" stopOpacity={0.3} />
                                            <stop offset="95%" stopColor="rgb(var(--t-grafico-vermelho))" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" />
                                    <XAxis
                                        dataKey="date"
                                        stroke="rgb(var(--t-grafico-eixo))"
                                        tickFormatter={(v) => new Date(v).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                                    />
                                    <YAxis stroke="rgb(var(--t-grafico-eixo))" tickFormatter={(v) => formatCurrency(v)} />
                                    <Tooltip
                                        contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                                        formatter={(value: number) => [formatCurrency(value), '']}
                                        labelFormatter={(label) => new Date(label).toLocaleDateString('pt-BR')}
                                    />
                                    <Area type="monotone" dataKey="inflow" stroke="rgb(var(--t-grafico-verde))" strokeWidth={2} fillOpacity={1} fill="url(#colorInflow)" name="Entrada" />
                                    <Area type="monotone" dataKey="outflow" stroke="rgb(var(--t-grafico-vermelho))" strokeWidth={2} fillOpacity={1} fill="url(#colorOutflow)" name="Saída" />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>

                        {/* Cash Flow Table */}
                        <div data-tb-tour="admin.fluxo.tabela" data-ui="table" aria-label="Tabela com rolagem horizontal" className="mt-6 overflow-x-auto">
                            <table className="w-full text-sm">
                                <thead>
                                    <tr className="border-b border-z-divisoria">
                                        <th className="text-left py-3 text-z-secundario font-medium">Data</th>
                                        <th className="text-right py-3 text-z-secundario font-medium">Entradas</th>
                                        <th className="text-right py-3 text-z-secundario font-medium">Saídas</th>
                                        <th className="text-right py-3 text-z-secundario font-medium">Saldo</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {summary.cashFlow.map((day) => (
                                        <tr key={day.date} className="border-b border-z-divisoria/50">
                                            <td className="py-3 text-tinta">{new Date(day.date).toLocaleDateString('pt-BR')}</td>
                                            <td className="py-3 text-right text-sinal-green-400">{formatCurrency(day.inflow)}</td>
                                            <td className="py-3 text-right text-sinal-red-400">{formatCurrency(day.outflow)}</td>
                                            <td className={`py-3 text-right font-bold ${day.balance >= 0 ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>
                                                {formatCurrency(day.balance)}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )
            }

            {
                viewMode === 'ranking' && (
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Best Clients */}
                        <div data-tb-tour="admin.fluxo.pagadores" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-lg font-bold text-tinta mb-6 flex items-center gap-2">
                                <TrendingUp className="text-sinal-green-400" size={20} />
                                Top Pagadores
                            </h3>
                            <div className="space-y-4">
                                {bestClients.map((client, index) => (
                                    <div key={client.id} className="flex items-center gap-4 p-3 bg-base-poco rounded-xl">
                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold ${index === 0 ? 'bg-acento text-base-sobre-destaque' :
                                            index === 1 ? 'bg-zinc-400 text-black' :
                                                index === 2 ? 'bg-amber-700 text-white' :
                                                    'bg-z-apoio text-z-secundario'
                                            }`}>
                                            {index + 1}
                                        </div>
                                        <div className="flex-1">
                                            <p className="font-bold text-tinta">{client.name}</p>
                                            <p className="text-sm text-z-secundario">{client.activeLoansCount} empréstimo(s) ativo(s)</p>
                                        </div>
                                        <div className="text-right">
                                            <p className="font-bold text-sinal-green-400">{client.internalScore || 500}</p>
                                            <p className="text-xs text-z-apagado">score</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Worst Clients */}
                        <div data-tb-tour="admin.fluxo.risco" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-lg font-bold text-tinta mb-6 flex items-center gap-2">
                                <TrendingDown className="text-sinal-red-400" size={20} />
                                Clientes em Risco
                            </h3>
                            <div className="space-y-4">
                                {worstClients.map((client, index) => (
                                    <div key={client.id} className="flex items-center gap-4 p-3 bg-base-poco rounded-xl border border-sinal-red-900/30">
                                        <div className="w-8 h-8 rounded-full bg-sinal-red-900/50 flex items-center justify-center font-bold text-sinal-red-400">
                                            {index + 1}
                                        </div>
                                        <div className="flex-1">
                                            <p className="font-bold text-tinta">{client.name}</p>
                                            <p className="text-sm text-sinal-red-400">Dívida: R$ {client.totalDebt.toLocaleString()}</p>
                                        </div>
                                        <div className="text-right">
                                            <p className="font-bold text-sinal-red-400">{client.internalScore || 500}</p>
                                            <p className="text-xs text-z-apagado">score</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                )
            }
        </div >
    );
};
