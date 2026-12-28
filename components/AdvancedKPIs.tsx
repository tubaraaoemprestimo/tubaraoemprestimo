import { recurrenceCount } from '../utils/recurrence';

// 📊 Advanced KPIs Dashboard Component
// Dashboard com métricas avançadas, projeções e funil de conversão

import React, { useState, useEffect } from 'react';
import {
    AreaChart, Area, BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
    XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';
import {
    TrendingUp, TrendingDown, DollarSign, Users, Target, AlertTriangle,
    CheckCircle, Clock, XCircle, ArrowUpRight, ArrowDownRight, Zap,
    Calendar, RefreshCw, Percent
} from 'lucide-react';
import { apiService } from '../services/apiService';
import { api } from '../services/apiClient';
import { LoanStatus, GoalsSettings } from '../types';

interface KPIData {
    totalLent: number;
    totalReceived: number;
    totalPending: number;
    totalDefaulted: number;
    registeredClients: number;
    activeClients: number;
    newClientsThisMonth: number;
    approvalRate: number;
    defaultRate: number;
    avgLoanAmount: number;
    avgInstallments: number;
    projectedRevenue: number;
    monthlyGrowth: number;
}

// Dados zerados como default - serão preenchidos com dados reais do banco
const emptyMonthlyData = [
    { name: 'Jan', emprestado: 0, recebido: 0, clientes: 0 },
    { name: 'Fev', emprestado: 0, recebido: 0, clientes: 0 },
    { name: 'Mar', emprestado: 0, recebido: 0, clientes: 0 },
    { name: 'Abr', emprestado: 0, recebido: 0, clientes: 0 },
    { name: 'Mai', emprestado: 0, recebido: 0, clientes: 0 },
    { name: 'Jun', emprestado: 0, recebido: 0, clientes: 0 },
    { name: 'Jul', emprestado: 0, recebido: 0, clientes: 0 },
];

const emptyProjectionData = [
    { name: 'Jul', real: 0, projetado: 0 },
    { name: 'Ago', real: null, projetado: 0 },
    { name: 'Set', real: null, projetado: 0 },
    { name: 'Out', real: null, projetado: 0 },
    { name: 'Nov', real: null, projetado: 0 },
    { name: 'Dez', real: null, projetado: 0 },
];

const emptyFunnelData = [
    { name: 'Visitantes', value: 0, color: 'rgb(var(--t-grafico-azul))' },
    { name: 'Simulações', value: 0, color: 'rgb(var(--t-grafico-roxo))' },
    { name: 'Cadastros', value: 0, color: 'rgb(var(--t-grafico-ouro))' },
    { name: 'Aprovados', value: 0, color: 'rgb(var(--t-grafico-verde))' },
];

const emptyStatusDistribution = [
    { name: 'Aprovados', value: 0, color: 'rgb(var(--t-grafico-verde))' },
    { name: 'Pendentes', value: 0, color: 'rgb(var(--t-grafico-amarelo))' },
    { name: 'Rejeitados', value: 0, color: 'rgb(var(--t-grafico-vermelho))' },
    { name: 'Quitados', value: 0, color: 'rgb(var(--t-grafico-azul))' },
];

export const AdvancedKPIs: React.FC = () => {
    const [kpis, setKpis] = useState<KPIData>({
        totalLent: 0,
        totalReceived: 0,
        totalPending: 0,
        totalDefaulted: 0,
        registeredClients: 0,
        activeClients: 0,
        newClientsThisMonth: 0,
        approvalRate: 0,
        defaultRate: 0,
        avgLoanAmount: 0,
        avgInstallments: 0,
        projectedRevenue: 0,
        monthlyGrowth: 0
    });
    const [goals, setGoals] = useState<GoalsSettings | null>(null);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    useEffect(() => {
        loadKPIs();
    }, []);

    const loadKPIs = async () => {
        setLoading(true);
        setLoadError(null);
        try {
            // GET /loans retorna todos os contratos e parcelas para ADMIN.
            // /loans/admin/all é paginado e omite installments e customerId.
            const [requestResult, customerResult, loanResult, goalsData] = await Promise.all([
                api.get<any[]>('/loan-requests'),
                api.get<any[]>('/customers'),
                api.get<any[]>('/loans'),
                apiService.getGoalsSettings()
            ]);
            if ([requestResult, customerResult, loanResult].some(r => r.error || !Array.isArray(r.data))) {
                throw new Error('Não foi possível carregar os indicadores. Tente novamente.');
            }
            const requests = requestResult.data!;
            const customers = customerResult.data!;
            const loans = loanResult.data!;

            setGoals(goalsData);

            const approved = requests.filter(r => r.status === LoanStatus.APPROVED);
            const rejected = requests.filter(r => r.status === LoanStatus.REJECTED);
            const pending = requests.filter(r => r.status === LoanStatus.PENDING);

            const totalLent = loans.reduce((acc, l) => acc + Number(l.amount || 0), 0);
            // Juros pagos não amortizam o principal; somar parcelas pagas.
            const totalReceived = loans.reduce((acc, l) => acc + (l.installments || [])
                .filter((i: any) => i.status === 'PAID')
                .reduce((sum: number, i: any) => sum + Number(i.amount || 0), 0), 0);

            // Calculate late installments
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            let lateAmount = 0;
            loans.forEach(loan => {
                if (['COMPLETED', 'CANCELLED', 'PAID'].includes(loan.status)) return;
                (loan.installments || []).forEach((inst: any) => {
                    const isDuePast = inst.dueDate && new Date(inst.dueDate) < today;
                    if ((inst.status === 'LATE' || (['OPEN', 'AWAITING_CONFIRMATION'].includes(inst.status) && isDuePast)) && inst.amount) {
                        lateAmount += Number(inst.amount);
                    }
                });
            });

            // Calculate projected revenue from goals
            const projections = Array.isArray(goalsData?.projections) ? goalsData.projections : [];
            const projectedRevenue = projections.reduce((acc, p) => acc + (p?.target || 0), 0) / 12;

            // Clientes cadastrados = total de customers no sistema
            const registeredClients = customers.length;

            // Clientes ativos = customers com loan ACTIVE ou solicitação em andamento
            const activeRequestStatuses = ['PENDING', 'WAITING_DOCS', 'PENDING_ACCEPTANCE', 'APPROVED', 'ACTIVE'];
            const activeClientIds = new Set<string>();
            loans.forEach(l => { if (l.status === 'ACTIVE' && l.customerId) activeClientIds.add(l.customerId); });
            requests.forEach(r => { if (activeRequestStatuses.includes(r.status) && r.customerId) activeClientIds.add(r.customerId); });

            setKpis({
                totalLent: totalLent,
                totalReceived: totalReceived,
                totalPending: pending.reduce((a, r) => a + r.amount, 0),
                totalDefaulted: lateAmount,
                registeredClients,
                activeClients: activeClientIds.size,
                newClientsThisMonth: customers.filter(c => {
                    const joinDate = new Date(c.joinedAt);
                    const now = new Date();
                    return joinDate.getMonth() === now.getMonth() && joinDate.getFullYear() === now.getFullYear();
                }).length,
                approvalRate: requests.length > 0 ? Math.round((approved.length / requests.length) * 100) : 0,
                defaultRate: totalLent > 0 ? Number(((lateAmount / totalLent) * 100).toFixed(1)) : 0,
                avgLoanAmount: loans.length > 0 ? Math.round(totalLent / loans.length) : 0,
                avgInstallments: loans.length > 0 ? Math.round(loans.reduce((a, l) => a + (l.installments || []).length, 0) / loans.length) : 0,
                projectedRevenue: projectedRevenue || 0,
                monthlyGrowth: goalsData?.expectedGrowthRate || 0
            });
        } catch (error) {
            console.error('Error loading KPIs:', error);
            setLoadError('Não foi possível carregar os indicadores. Tente novamente.');
        } finally {
            setLoading(false);
        }
    };

    const formatCurrency = (value: number) => {
        if (value >= 1000000) return `R$ ${(value / 1000000).toFixed(1)}M`;
        if (value >= 1000) return `R$ ${(value / 1000).toFixed(0)}K`;
        return `R$ ${value.toLocaleString()}`;
    };

    if (loading) return <p role="status" className="text-z-secundario">Carregando indicadores...</p>;
    if (loadError) return (
        <div role="alert" className="space-y-3 text-sinal-red-400">
            <p>{loadError}</p>
            <button type="button" onClick={loadKPIs} className="underline">Tentar novamente</button>
        </div>
    );

    return (
        <div data-ui="advanced" className="space-y-6">
            {/* Top KPI Cards */}
            <div data-tb-tour="admin.painel.indicadores" data-ui="metric-strip" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <KPICard
                    title="Total Emprestado"
                    value={formatCurrency(kpis.totalLent)}
                    trend="acumulado"
                    trendUp={true}
                    icon={DollarSign}
                    color="gold"
                />
                <KPICard
                    title="Total Recebido"
                    value={formatCurrency(kpis.totalReceived)}
                    trend="recorrências pagas"
                    trendUp={true}
                    icon={CheckCircle}
                    color="green"
                />
                <KPICard
                    title="Clientes Cadastrados"
                    value={kpis.registeredClients.toString()}
                    trend={`+${kpis.newClientsThisMonth} este mês`}
                    trendUp={true}
                    icon={Users}
                    color="blue"
                />
                <KPICard
                    title="Clientes Ativos"
                    value={kpis.activeClients.toString()}
                    trend="ativos agora"
                    trendUp={true}
                    icon={Zap}
                    color="gold"
                />
                <KPICard
                    title="Taxa Inadimplência"
                    value={`${kpis.defaultRate}%`}
                    trend="valor vencido / emprestado"
                    trendUp={false}
                    icon={AlertTriangle}
                    color="red"
                    invertTrend
                />
            </div>

            {/* Secondary KPIs */}
            <div data-ui="totals" className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <MiniKPI
                    label="Taxa de Aprovação"
                    value={`${kpis.approvalRate}%`}
                    icon={Percent}
                    color="text-sinal-green-400"
                />
                <MiniKPI
                    label="Ticket Médio"
                    value={formatCurrency(kpis.avgLoanAmount)}
                    icon={Target}
                    color="text-acento-ouro"
                />
                <MiniKPI
                    label="Recorrências Médias"
                    value={`${recurrenceCount(kpis.avgInstallments)}`}
                    icon={Calendar}
                    color="text-sinal-blue-400"
                />
                <MiniKPI
                    label="Projeção Dez"
                    value={formatCurrency(kpis.projectedRevenue)}
                    icon={TrendingUp}
                    color="text-sinal-purple-400"
                />
            </div>

            {/* Charts Row 1 */}
            <div data-tb-tour="admin.painel.tendencias" data-ui="charts" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Volume Mensal */}
                <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <h3 className="text-lg font-bold text-tinta mb-1">Volume Mensal</h3>
                    <p className="text-z-apagado text-sm mb-6">Emprestado vs Recebido</p>
                    <div className="h-[280px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={emptyMonthlyData}>
                                <defs>
                                    <linearGradient id="colorEmprestado" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="rgb(var(--t-grafico-ouro))" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="rgb(var(--t-grafico-ouro))" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorRecebido" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="rgb(var(--t-grafico-verde))" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="rgb(var(--t-grafico-verde))" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" vertical={false} />
                                <XAxis dataKey="name" stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                                <YAxis stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} tickFormatter={(v) => `${v / 1000}K`} />
                                <Tooltip
                                    contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                                    formatter={(value: number) => [`R$ ${value.toLocaleString()}`, '']}
                                />
                                <Area type="monotone" dataKey="emprestado" stroke="rgb(var(--t-grafico-ouro))" strokeWidth={2} fillOpacity={1} fill="url(#colorEmprestado)" name="Emprestado" />
                                <Area type="monotone" dataKey="recebido" stroke="rgb(var(--t-grafico-verde))" strokeWidth={2} fillOpacity={1} fill="url(#colorRecebido)" name="Recebido" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                {/* Projeção */}
                <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <h3 className="text-lg font-bold text-tinta mb-1 flex items-center gap-2">
                        <Zap className="text-sinal-purple-400" size={20} />
                        Projeção de Receita
                    </h3>
                    <p className="text-z-apagado text-sm mb-6">Configurado em Configurações &gt; Metas</p>
                    <div className="h-[280px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={(Array.isArray(goals?.projections) ? goals.projections : []).map((p, i) => ({
                                name: p.month,
                                projetado: p.target,
                                real: i < 7 ? emptyMonthlyData[i]?.emprestado : null
                            })) || emptyProjectionData}>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" vertical={false} />
                                <XAxis dataKey="name" stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                                <YAxis stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} tickFormatter={(v) => `${v / 1000}K`} />
                                <Tooltip
                                    contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                                    formatter={(value: number) => value ? [`R$ ${value.toLocaleString()}`, ''] : ['-', '']}
                                />
                                <Line type="monotone" dataKey="real" stroke="rgb(var(--t-grafico-ouro))" strokeWidth={3} dot={{ fill: 'rgb(var(--t-grafico-ouro))', r: 6 }} name="Real" />
                                <Line type="monotone" dataKey="projetado" stroke="rgb(var(--t-grafico-roxo))" strokeWidth={2} strokeDasharray="5 5" dot={{ fill: 'rgb(var(--t-grafico-roxo))', r: 4 }} name="Meta" />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>

            {/* Charts Row 2 */}
            <div data-tb-tour="admin.painel.funil" data-ui="insights" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Funil de Conversão */}
                <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <h3 className="text-lg font-bold text-tinta mb-6">Funil de Conversão</h3>
                    <div className="space-y-4">
                        {emptyFunnelData.map((item, index) => {
                            const percentage = emptyFunnelData[0].value > 0 ? (item.value / emptyFunnelData[0].value) * 100 : 0;
                            const conversionRate = index > 0
                                ? (emptyFunnelData[index - 1].value > 0 ? (item.value / emptyFunnelData[index - 1].value) * 100 : 0).toFixed(0)
                                : '100';

                            return (
                                <div key={item.name}>
                                    <div className="flex justify-between items-center mb-1">
                                        <span className="text-z-secundario text-sm">{item.name}</span>
                                        <div className="flex items-center gap-2">
                                            <span className="text-tinta font-bold">{item.value}</span>
                                            {index > 0 && (
                                                <span className="text-xs text-z-apagado">({conversionRate}%)</span>
                                            )}
                                        </div>
                                    </div>
                                    <div className="h-8 bg-z-apoio rounded-lg overflow-hidden">
                                        <div
                                            className="h-full rounded-lg transition-all duration-1000 ease-out flex items-center justify-end pr-2"
                                            style={{
                                                width: `${percentage}%`,
                                                backgroundColor: item.color,
                                                opacity: 0.8
                                            }}
                                        >
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    <div className="mt-4 pt-4 border-t border-z-divisoria">
                        <div className="flex justify-between text-sm">
                            <span className="text-z-apagado">Taxa de Conversão Total</span>
                            <span className="text-acento-ouro font-bold">8.5%</span>
                        </div>
                    </div>
                </div >

                {/* Distribuição de Status */}
                < div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6" >
                    <h3 className="text-lg font-bold text-tinta mb-6">Status dos Empréstimos</h3>
                    <div className="h-[200px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie
                                    data={emptyStatusDistribution}
                                    cx="50%"
                                    cy="50%"
                                    innerRadius={50}
                                    outerRadius={80}
                                    paddingAngle={3}
                                    dataKey="value"
                                >
                                    {emptyStatusDistribution.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={entry.color} />
                                    ))}
                                </Pie>
                                <Tooltip
                                    contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                                    formatter={(value: number) => [`${value}%`, '']}
                                />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="grid grid-cols-2 gap-2 mt-4">
                        {emptyStatusDistribution.map((item) => (
                            <div key={item.name} className="flex items-center gap-2">
                                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: item.color }}></div>
                                <span className="text-xs text-z-secundario">{item.name}</span>
                                <span className="text-xs text-tinta font-bold ml-auto">{item.value}%</span>
                            </div>
                        ))}
                    </div>
                </div >

                {/* Crescimento de Clientes */}
                < div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6" >
                    <h3 className="text-lg font-bold text-tinta mb-6">Novos Clientes</h3>
                    <div className="h-[200px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={emptyMonthlyData}>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" vertical={false} />
                                <XAxis dataKey="name" stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                                <YAxis stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                                <Tooltip
                                    contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                                />
                                <Bar dataKey="clientes" fill="rgb(var(--t-grafico-azul))" radius={[4, 4, 0, 0]} name="Clientes" />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="mt-4 pt-4 border-t border-z-divisoria flex justify-between">
                        <div>
                            <p className="text-z-apagado text-xs">Total Acumulado</p>
                            <p className="text-tinta font-bold text-lg">{kpis.activeClients} clientes</p>
                        </div>
                        <div className="text-right">
                            <p className="text-z-apagado text-xs">Crescimento</p>
                            <p className="text-sinal-green-400 font-bold text-lg flex items-center gap-1 justify-end">
                                <TrendingUp size={16} /> +{kpis.monthlyGrowth}%
                            </p>
                        </div>
                    </div>
                </div >
            </div >

            {/* Meta vs Realizado */}
            < div data-tb-tour="admin.painel.metas" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6" >
                <h3 className="text-lg font-bold text-tinta mb-6 flex items-center gap-2">
                    <Target className="text-acento-marca" size={20} />
                    Meta vs Realizado - {goals?.goalPeriod || 'período não definido'}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <GoalProgress
                        label="Volume Emprestado"
                        current={kpis.totalLent}
                        goal={goals?.monthlyLoanGoal || 600000}
                        color="rgb(var(--t-grafico-ouro))"
                    />
                    <GoalProgress
                        label="Novos Clientes"
                        current={kpis.activeClients}
                        goal={goals?.monthlyClientGoal || 60}
                        color="rgb(var(--t-grafico-azul))"
                    />
                    <GoalProgress
                        label="Taxa de Aprovação"
                        current={kpis.approvalRate}
                        goal={goals?.monthlyApprovalRateGoal || 75}
                        color="rgb(var(--t-grafico-verde))"
                        isPercentage
                    />
                </div>
            </div >
        </div >
    );
};

// KPI Card Component
const KPICard: React.FC<{
    title: string;
    value: string;
    trend: string;
    trendUp: boolean;
    icon: React.ElementType;
    color: 'gold' | 'green' | 'blue' | 'red';
    invertTrend?: boolean;
}> = ({ title, value, trend, trendUp, icon: Icon, color, invertTrend }) => {
    const colorMap = {
        gold: 'from-acento-ouro/20 to-sinal-yellow-900/10 border-acento-ouro/30',
        green: 'from-green-500/20 to-sinal-green-900/10 border-green-500/30',
        blue: 'from-blue-500/20 to-sinal-blue-900/10 border-blue-500/30',
        red: 'from-red-500/20 to-sinal-red-900/10 border-red-500/30',
    };

    const iconColorMap = {
        gold: 'text-acento-ouro',
        green: 'text-sinal-green-400',
        blue: 'text-sinal-blue-400',
        red: 'text-sinal-red-400',
    };

    const isPositive = invertTrend ? !trendUp : trendUp;

    return (
        <div className={`bg-gradient-to-br ${colorMap[color]} border rounded-2xl p-5 hover:scale-[1.02] transition-transform`}>
            <div className={`p-2 bg-z-cartao/50 rounded-lg ${iconColorMap[color]} w-fit mb-3`}>
                <Icon size={20} />
            </div>
            <p className="text-z-secundario text-sm mb-1">{title}</p>
            <p className="text-2xl font-bold text-tinta mb-2">{value}</p>
            <div className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full ${isPositive ? 'bg-sinal-green-900/50 text-sinal-green-400' : 'bg-sinal-red-900/50 text-sinal-red-400'}`}>
                {isPositive ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
                <span>{trend}</span>
            </div>
        </div>
    );
};

// Mini KPI Component
const MiniKPI: React.FC<{
    label: string;
    value: string;
    icon: React.ElementType;
    color: string;
}> = ({ label, value, icon: Icon, color }) => (
    <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4 flex items-center gap-3">
        <div className={`p-2 bg-z-apoio rounded-lg ${color}`}>
            <Icon size={16} />
        </div>
        <div>
            <p className="text-z-apagado text-xs">{label}</p>
            <p className="text-tinta font-bold">{value}</p>
        </div>
    </div>
);

// Goal Progress Component
const GoalProgress: React.FC<{
    label: string;
    current: number;
    goal: number;
    color: string;
    isPercentage?: boolean;
}> = ({ label, current, goal, color, isPercentage }) => {
    const percentage = Math.min((current / goal) * 100, 100);
    const formatValue = (v: number) => {
        if (isPercentage) return `${v}%`;
        if (v >= 1000) return `R$ ${(v / 1000).toFixed(0)}K`;
        return v.toString();
    };

    return (
        <div>
            <div className="flex justify-between items-center mb-2">
                <span className="text-z-secundario text-sm">{label}</span>
                <span className="text-tinta font-bold">
                    {formatValue(current)} <span className="text-z-apagado font-normal">/ {formatValue(goal)}</span>
                </span>
            </div>
            <div className="h-3 bg-z-apoio rounded-full overflow-hidden">
                <div
                    className="h-full rounded-full transition-all duration-1000 ease-out"
                    style={{ width: `${percentage}%`, backgroundColor: color }}
                />
            </div>
            <div className="flex justify-between mt-1">
                <span className="text-xs text-z-apagado">{percentage.toFixed(0)}% alcançado</span>
                <span className="text-xs text-z-apagado">Faltam {formatValue(goal - current)}</span>
            </div>
        </div>
    );
};
