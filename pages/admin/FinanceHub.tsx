// 🎮 Finance Hub - Pagamentos, Comprovantes e Gamificação Unificados
import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    DollarSign, Check, X, Search, Eye,
    CheckCircle2, Clock, AlertTriangle, Receipt, Image, FileText,
    Trophy, Star, Flame, Target, TrendingUp, Award, Zap, Crown,
    RefreshCw, Gift, Medal, Sparkles, ArrowUpRight, ArrowDownRight, Calculator
} from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { PaymentReceipt } from '../../types';
import { useToast } from '../../components/Toast';
import { ReceiptReconciliation } from '../../components/admin/ReceiptReconciliation';
import { brl, cartao, corpo, dataHora, evento, mostrar, reais, type Origem } from '../../components/admin/investigacao/loja';
import { avisarDinheiro, useIndicadores, useVivo } from '../../components/admin/investigacao/useIndicadores';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';
import { AtualizadoEm } from '../../components/admin/investigacao/AtualizadoEm';

type TabType = 'overview' | 'payments' | 'receipts' | 'reconciliation' | 'ranking';

interface ClientRanking { clienteId: string; cliente: string; pagamentos: number; emDia: number; semVencimento: number; sequencia: number; valor: number; pontos: number }
/** Comprovante como a lista mostra. `amount` nulo: o cliente não informou o valor. */
type Comprovante = PaymentReceipt & { dueDate?: string | null };
const nivel = (pagamentos: number) => Math.min(10, Math.floor(pagamentos / 2) + 1);
const CARDS = ['recebido_bruto', 'comprovantes_pendentes', 'comprovantes_a_conferir', 'comprovantes_aprovados', 'online_revisao', 'sem_prova'];

export const FinanceHub: React.FC = () => {
    const { addToast } = useToast();
    const [searchParams] = useSearchParams();
    const [activeTab, setActiveTab] = useState<TabType>('overview');
    const [loading, setLoading] = useState(true);

    // Dados
    const [receipts, setReceipts] = useState<Comprovante[]>([]);
    const [loadError, setLoadError] = useState('');
    const q = useIndicadores(CARDS), ranking = useVivo<{ criterio: string; total: number; itens: ClientRanking[] }>('/indicadores/ranking?tipo=pagadores');
    const rankings = ranking.dados?.itens || [];

    // Filtros
    const [paymentFilter, setPaymentFilter] = useState<'all' | 'pending' | 'confirmed'>('all');
    const [receiptFilter, setReceiptFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
    const [searchTerm, setSearchTerm] = useState('');

    // Modal comprovante
    const [selectedReceipt, setSelectedReceipt] = useState<PaymentReceipt | null>(null);
    const [rejectionReason, setRejectionReason] = useState('');
    const [processing, setProcessing] = useState<string | null>(null);

    // Read tab from URL on mount and when URL changes
    useEffect(() => {
        const tabParam = searchParams.get('tab');
        if (tabParam === 'overview' || tabParam === 'payments' || tabParam === 'receipts' || tabParam === 'reconciliation' || tabParam === 'ranking') {
            setActiveTab(tabParam);
        }
    }, [searchParams]);

    useEffect(() => {
        loadAllData();
    }, []);

    const loadAllData = async () => {
        setLoading(true);
        void q.atualizar(); void ranking.atualizar();
        // Uma leitura só: pagamentos e comprovantes da tela são o mesmo registro, no mesmo instante.
        const { data, error } = await api.get<any[]>('/payment-receipts');
        if (error || !data) setLoadError('A lista de comprovantes não atualizou. O que está na tela pode ser antigo.');
        else {
            setLoadError('');
            setReceipts(data.map((r: any) => ({
                id: r.id, installmentId: r.installmentId || '', loanId: r.loanId || '', customerId: r.customerId || '', customerName: r.customerName || '', amount: r.amount,
                receiptUrl: r.receiptUrl || '', receiptType: r.receiptType || 'IMAGE', status: r.status, submittedAt: r.createdAt || '', reviewedAt: r.reviewedAt || null, reviewedBy: r.reviewedBy || null,
                rejectionReason: r.rejectionReason || r.rejection_reason || null, dueDate: r.installmentDueDate || null
            }) as Comprovante));
        }
        setLoading(false);
    };

    const getBadges = (count: number, onTime: number): string[] => {
        const badges: string[] = [];
        if (count >= 1) badges.push('🌟 Primeiro Pagamento');
        if (count >= 5) badges.push('💎 Cliente Fiel');
        if (count >= 10) badges.push('👑 Cliente VIP');
        if (onTime >= 3) badges.push('⚡ Pagador Pontual');
        if (onTime >= 6) badges.push('🔥 Seis em dia');
        return badges;
    };

    const v = (id: string) => { const i = q.i(id); return i ? mostrar(i.valor, i.unidade) : q.erro ? 'Indisponível' : '...'; };
    const doPagador = (c: ClientRanking): Origem => evento('clientes', c.clienteId, c.cliente);

    // Handlers de comprovante
    // O servidor procura o pagamento na InfinitePay. Sem confirmação no valor exato, nada muda e nada é lançado.
    const handleCheckReceipt = async (receipt: PaymentReceipt, quitacao = false) => {
        setProcessing(receipt.id);
        const { data, error } = await api.put<{ amount: number }>(`/payment-receipts/${receipt.id}/approve`, { isDischarge: quitacao });
        if (error) addToast(error.error || 'Não foi possível consultar o pagamento', 'warning');
        else {
            addToast(`Pagamento de R$ ${Number(data?.amount).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} confirmado pela InfinitePay e baixado.`, 'success');
            setSelectedReceipt(null);
            avisarDinheiro();
            loadAllData();
        }
        setProcessing(null);
    };

    const handleRejectReceipt = async (receipt: PaymentReceipt) => {
        if (!rejectionReason.trim()) {
            addToast('Informe o motivo da rejeição', 'warning');
            return;
        }

        setProcessing(receipt.id);
        const { error } = await api.put(`/payment-receipts/${receipt.id}/reject`, { notes: rejectionReason });
        if (error) addToast(error.error || 'Não foi possível rejeitar', 'error');
        else {
            addToast('Comprovante rejeitado', 'info');
            setSelectedReceipt(null);
            setRejectionReason('');
            loadAllData();
        }
        setProcessing(null);
    };

    const filteredPayments = receipts.filter(p => {
        const isApproved = p.status === 'APPROVED';
        if (paymentFilter === 'pending' && p.status !== 'PENDING') return false;
        if (paymentFilter === 'confirmed' && !isApproved) return false;
        if (searchTerm && !p.customerName.toLowerCase().includes(searchTerm.toLowerCase())) return false;
        return true;
    });

    const filteredReceipts = receipts.filter(r => {
        if (receiptFilter !== 'ALL' && r.status !== receiptFilter) return false;
        if (searchTerm && !r.customerName.toLowerCase().includes(searchTerm.toLowerCase())) return false;
        return true;
    });

    const getLevelIcon = (level: number) => {
        if (level >= 8) return <Crown className="text-sinal-yellow-400" size={20} />;
        if (level >= 5) return <Trophy className="text-sinal-yellow-500" size={20} />;
        if (level >= 3) return <Medal className="text-sinal-orange-400" size={20} />;
        return <Star className="text-z-secundario" size={20} />;
    };

    const tabs = [
        { id: 'overview', label: 'Visão Geral', icon: <TrendingUp size={18} /> },
        { id: 'payments', label: 'Pagamentos', icon: <DollarSign size={18} />, badge: undefined },
        { id: 'receipts', label: 'Comprovantes', icon: <Receipt size={18} />, badge: q.i('comprovantes_a_conferir')?.valor ?? undefined },
        { id: 'reconciliation', label: 'Conciliação', icon: <CheckCircle2 size={18} /> },
        { id: 'ranking', label: 'Ranking', icon: <Trophy size={18} /> },
    ] as const;

    return (
        <div data-tb-ctx={`admin.financeiro.${activeTab}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            {/* Header */}
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                        <Sparkles size={32} /> Central Financeira
                    </h1>
                    <p className="text-z-apagado mt-1">Pagamentos, Comprovantes e Gamificação</p>
                </div>
                <div data-tb-tour="admin.financeiro.acoes" className="flex gap-2">
                    <Button variant="secondary" onClick={loadAllData}>
                        <RefreshCw size={18} className={loading ? 'animate-spin' : ''} /> Atualizar
                    </Button>
                </div>
            </div>

            {/* Tabs */}
            <div data-tb-tour="admin.financeiro.abas" data-ui="tabs" className="flex gap-2 mb-6 overflow-x-auto pb-2">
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
                            <span className="ml-1 px-2 py-0.5 text-xs rounded-full bg-sinal-red-500 text-white">
                                {tab.badge}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* Overview Tab */}
            {activeTab === 'overview' && (
                <div className="space-y-6">
                    <AtualizadoEm corte={q.dados?.corte} erro={q.erro || loadError} carregando={q.carregando || loading} onAtualizar={loadAllData} />
                    {/* KPIs Principais */}
                    <div data-tb-tour="admin.financeiro.totais" data-ui="totals" className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div {...cartao('admin.financeiro.recebido', q.origem('recebido_bruto'))} className="bg-gradient-to-br from-green-500/20 to-sinal-green-900/10 border border-green-500/30 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-2">
                                <CheckCircle2 className="text-sinal-green-400" size={20} />
                                <span className="text-z-secundario text-sm">Recebido de clientes</span>
                            </div>
                            <p className="text-2xl font-bold text-tinta">
                                {v('recebido_bruto')}
                            </p>
                            <p className="text-xs text-z-secundario">{q.i('sem_prova')?.quantidade ? `${v('sem_prova')} sem comprovante` : 'desde o primeiro registro'}</p>
                        </div>

                        <div {...cartao('admin.financeiro.pendente', q.origem('comprovantes_pendentes'))} className="bg-gradient-to-br from-yellow-500/20 to-sinal-yellow-900/10 border border-yellow-500/30 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-2">
                                <Clock className="text-sinal-yellow-400" size={20} />
                                <span className="text-z-secundario text-sm">Em comprovantes a conferir</span>
                            </div>
                            <p className="text-2xl font-bold text-tinta">
                                {v('comprovantes_pendentes')}
                            </p>
                            <p className="text-xs text-z-secundario">não é dinheiro confirmado</p>
                        </div>

                        <div {...cartao('admin.financeiro.a_conferir', q.origem('comprovantes_a_conferir'))} className="bg-gradient-to-br from-blue-500/20 to-sinal-blue-900/10 border border-blue-500/30 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-2">
                                <Receipt className="text-sinal-blue-400" size={20} />
                                <span className="text-z-secundario text-sm">Comprovantes</span>
                            </div>
                            <p className="text-2xl font-bold text-tinta">{v('comprovantes_a_conferir')}</p>
                            <p className="text-xs text-z-apagado">aguardando análise</p>
                        </div>

                        <div {...cartao('admin.financeiro.top_cliente', () => ({ titulo: 'Cliente em primeiro no ranking', valor: rankings[0]?.cliente || 'Sem dados', definicao: ranking.dados?.criterio || 'Ranking por comprovantes aprovados.', fonte: 'Comprovantes aprovados (GET /indicadores/ranking)', periodo: 'Todo o histórico registrado', registros: rankings.map((c, i) => ({ id: c.clienteId, titulo: `${i + 1}º ${c.cliente}`, detalhe: `${c.pagamentos} pagamento(s), ${c.emDia} em dia, ${reais(c.valor)}`, valor: `${c.pontos} pontos`, evento: { familia: 'clientes', id: c.clienteId } })) }))} className="bg-gradient-to-br from-purple-500/20 to-sinal-purple-900/10 border border-purple-500/30 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-2">
                                <Trophy className="text-sinal-purple-400" size={20} />
                                <span className="text-z-secundario text-sm">Top Cliente</span>
                            </div>
                            <p className="text-lg font-bold text-tinta truncate">{rankings[0]?.cliente || (ranking.erro ? 'Indisponível' : 'Sem dados')}</p>
                        </div>
                    </div>

                    <div className="grid gap-3 text-sm md:grid-cols-2">
                        <div {...cartao('admin.financeiro.comprovantes_aprovados', q.origem('comprovantes_aprovados'))} className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 rounded-xl border border-z-divisoria px-4 py-2"><span className="text-z-secundario">Comprovantes aprovados, já dentro do recebido</span><b className="tabular-nums">{v('comprovantes_aprovados')}</b></div>
                        <div {...cartao('admin.financeiro.online_revisao', q.origem('online_revisao'))} className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 rounded-xl border border-z-divisoria px-4 py-2"><span className="text-z-secundario">Pagamentos online em conferência, fora do recebido</span><b className="tabular-nums">{v('online_revisao')}</b></div>
                    </div>

                    {/* Gamification Banner */}
                    <div className="bg-gradient-to-r from-acento-ouro/20 via-purple-500/20 to-blue-500/20 border border-acento-ouro/30 rounded-2xl p-6">
                        <div className="flex items-center gap-4">
                            <div className="p-4 bg-acento-marca-suave/20 rounded-2xl">
                                <Flame className="text-acento-marca" size={40} />
                            </div>
                            <div className="flex-1">
                                <h3 className="text-xl font-bold text-tinta mb-1">🎮 Sistema de Gamificação Ativo!</h3>
                                <p className="text-z-secundario">
                                    Clientes ganham pontos e sobem de nível a cada pagamento em dia.
                                    Veja o ranking e premie os melhores!
                                </p>
                            </div>
                            <Button onClick={() => setActiveTab('ranking')} className="bg-acento text-base-sobre-destaque">
                                <Trophy size={18} /> Ver Ranking
                            </Button>
                        </div>
                    </div>

                    {/* Últimas Atividades */}
                    <div data-tb-tour="admin.financeiro.recentes" className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Últimos Pagamentos */}
                        <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                                <DollarSign className="text-sinal-green-400" size={20} /> Últimos Pagamentos
                            </h3>
                            <div className="space-y-3">
                                {receipts.filter(r => r.status === 'APPROVED').sort((a, b) => String(b.reviewedAt || b.submittedAt).localeCompare(String(a.reviewedAt || a.submittedAt))).slice(0, 5).map(p => (
                                    <div key={p.id} {...cartao('admin.financeiro.pagamento_recente', evento('comprovantes', p.id))} className="flex items-center justify-between gap-3 p-3 bg-base-poco rounded-xl border border-z-divisoria">
                                        <div className="min-w-0">
                                            <p className="font-bold text-tinta break-words">{p.customerName || 'Sem cliente identificado'}</p>
                                            <p className="text-xs text-z-secundario">Confirmado em {dataHora(p.reviewedAt || p.submittedAt)}</p>
                                        </div>
                                        <p className="shrink-0 text-right font-bold text-sinal-green-400 tabular-nums">{p.amount != null ? brl(p.amount) : 'Sem valor'}</p>
                                    </div>
                                ))}
                                {!receipts.some(r => r.status === 'APPROVED') && (
                                    <p className="text-center text-z-secundario py-4">{loadError || (loading ? 'Carregando...' : 'Nenhum pagamento confirmado')}</p>
                                )}
                            </div>
                        </div>

                        {/* Últimos Comprovantes */}
                        <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-lg font-bold text-tinta mb-4 flex items-center gap-2">
                                <Receipt className="text-sinal-blue-400" size={20} /> Últimos Comprovantes
                            </h3>
                            <div className="space-y-3">
                                {receipts.slice(0, 5).map(r => (
                                    <div
                                        key={r.id}
                                        className="flex items-center justify-between p-3 bg-base-poco rounded-xl border border-z-divisoria cursor-pointer hover:border-acento-ouro/50"
                                        onClick={() => setSelectedReceipt(r)}
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className={`p-2 rounded-lg ${r.receiptType === 'IMAGE' ? 'bg-blue-500/20' : 'bg-red-500/20'}`}>
                                                {r.receiptType === 'IMAGE' ? <Image size={16} className="text-sinal-blue-400" /> : <FileText size={16} className="text-sinal-red-400" />}
                                            </div>
                                            <div>
                                                <p className="font-bold text-tinta">{r.customerName}</p>
                                                <p className="text-xs text-z-apagado">
                                                    {new Date(r.submittedAt).toLocaleDateString('pt-BR')}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="text-right">
                                            <p className="font-bold text-acento-ouro">
                                                {r.amount != null ? `R$ ${r.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Valor a confirmar'}
                                            </p>
                                            <VerDetalhes chave="admin.financeiro.comprovante" origem={evento('comprovantes', r.id)} rotulo={`comprovante de ${r.customerName}`} />
                                            {r.status === 'PENDING' && <span className="text-xs text-sinal-yellow-400">Analisar</span>}
                                            {r.status === 'APPROVED' && <span className="text-xs text-sinal-green-400">Aprovado</span>}
                                            {r.status === 'REJECTED' && <span className="text-xs text-sinal-red-400">Rejeitado</span>}
                                        </div>
                                    </div>
                                ))}
                                {receipts.length === 0 && (
                                    <p className="text-center text-z-apagado py-4">Nenhum comprovante enviado</p>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Payments Tab */}
            {activeTab === 'payments' && (
                <div className="space-y-6">
                    {/* Filtros */}
                    <div data-tb-tour="admin.financeiro.filtros" className="flex flex-wrap gap-4">
                        <div className="flex gap-2">
                            {(['all', 'pending', 'confirmed'] as const).map(f => (
                                <button
                                    key={f}
                                    onClick={() => setPaymentFilter(f)}
                                    className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${paymentFilter === f
                                        ? 'bg-acento text-base-sobre-destaque'
                                        : 'bg-z-apoio text-z-secundario hover:bg-z-trilho'
                                        }`}
                                >
                                    {f === 'all' ? 'Todos' : f === 'pending' ? 'Pendentes' : 'Confirmados'}
                                </button>
                            ))}
                        </div>
                        <div className="relative flex-1 max-w-xs">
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

                    {/* Lista de Pagamentos */}
                    <div data-tb-tour="admin.financeiro.lista" className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                        {loading ? (
                            <div className="p-8 text-center text-z-apagado">Carregando...</div>
                        ) : filteredPayments.length === 0 ? (
                            <div className="p-8 text-center text-z-apagado">Nenhum pagamento encontrado</div>
                        ) : (
                            <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto">
                                <table className="w-full">
                                    <thead className="bg-z-poco-suave">
                                        <tr className="border-b border-z-divisoria">
                                            <th className="text-left p-4 text-z-secundario text-sm">Cliente</th>
                                            <th className="text-left p-4 text-z-secundario text-sm">Tipo</th>
                                            <th className="text-left p-4 text-z-secundario text-sm">Valor</th>
                                            <th className="text-left p-4 text-z-secundario text-sm">Enviado e confirmado</th>
                                            <th className="text-left p-4 text-z-secundario text-sm">Status</th>
                                            <th className="text-right p-4 text-z-secundario text-sm">Ações</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredPayments.map(payment => {
                                            const p = payment;
                                            const isApproved = p.status === 'APPROVED';
                                            return (
                                            <tr key={p.id} {...corpo('admin.financeiro.pagamento', evento('comprovantes', p.id))} className="border-b border-z-divisoria/50 hover:bg-z-apoio/30">
                                                <td className="p-4">
                                                    <p className="font-bold text-tinta">{p.customerName || 'Desconhecido'}</p>
                                                </td>
                                                <td className="p-4">
                                                    <span className="px-2 py-1 rounded text-xs font-bold bg-sinal-blue-900/30 text-sinal-blue-400">
                                                        Comprovante
                                                    </span>
                                                </td>
                                                <td className="p-4 font-bold text-sinal-green-400">
                                                    {p.amount != null ? brl(p.amount) : 'Sem valor'}
                                                </td>
                                                <td className="p-4 text-z-secundario">
                                                    {dataHora(p.submittedAt)}{isApproved && p.reviewedAt && <span className="block text-xs">confirmado em {dataHora(p.reviewedAt)}</span>}
                                                </td>
                                                <td className="p-4">
                                                    {isApproved ? (
                                                        <span className="flex items-center gap-1 text-sinal-green-400 text-sm">
                                                            <CheckCircle2 size={14} /> Confirmado
                                                        </span>
                                                    ) : p.status === 'REJECTED' ? (
                                                        <span className="flex items-center gap-1 text-sinal-red-400 text-sm">
                                                            <X size={14} /> Rejeitado
                                                        </span>
                                                    ) : (
                                                        <span className="flex items-center gap-1 text-sinal-yellow-400 text-sm">
                                                            <Clock size={14} /> Pendente
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="p-4 text-right">
                                                    <div className="flex items-center justify-end gap-2">
                                                        <VerDetalhes chave="admin.financeiro.pagamento" origem={evento('comprovantes', p.id)} rotulo={`pagamento de ${p.customerName || 'cliente não identificado'}`} />
                                                        {!isApproved && p.status !== 'REJECTED' && (
                                                            <Button size="sm" variant="secondary" onClick={() => setSelectedReceipt(p)}>
                                                                <Eye size={16} /> Conferir
                                                            </Button>
                                                        )}
                                                    </div>
                                                </td>
                                            </tr>
                                        );})}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Receipts Tab */}
            {activeTab === 'receipts' && (
                <div className="space-y-6">
                    {/* Filtros */}
                    <div data-tb-tour="admin.financeiro.filtros" data-ui="totals" className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map(f => (
                            <div
                                key={f}
                                onClick={() => setReceiptFilter(f)}
                                className={`bg-z-cartao border rounded-xl p-4 cursor-pointer transition-all ${receiptFilter === f
                                    ? f === 'PENDING' ? 'border-yellow-500' :
                                        f === 'APPROVED' ? 'border-green-500' :
                                            f === 'REJECTED' ? 'border-red-500' : 'border-acento-ouro'
                                    : 'border-z-divisoria hover:border-z-borda-forte'
                                    }`}
                            >
                                <p className="text-z-secundario text-sm">
                                    {f === 'ALL' ? 'Todos' : f === 'PENDING' ? 'Pendentes' : f === 'APPROVED' ? 'Aprovados' : 'Rejeitados'}
                                </p>
                                <p className="text-2xl font-bold text-tinta">
                                    {f === 'ALL' ? receipts.length : receipts.filter(r => r.status === f).length}
                                </p>
                                <VerDetalhes chave={`admin.financeiro.filtro_${f.toLowerCase()}`} origem={{ indicador: ({ ALL: 'comprovantes_total', PENDING: 'comprovantes_a_conferir', APPROVED: 'comprovantes_aprovados', REJECTED: 'comprovantes_recusados' })[f] }} rotulo={({ ALL: 'todos os comprovantes', PENDING: 'comprovantes pendentes', APPROVED: 'comprovantes aprovados', REJECTED: 'comprovantes rejeitados' })[f]} className="-ml-2" />
                            </div>
                        ))}
                    </div>

                    {/* Lista */}
                    <div data-tb-tour="admin.financeiro.lista" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <div className="relative mb-6">
                            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type="text"
                                placeholder="Buscar cliente..."
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-3 bg-base-campo border border-z-campo-700 rounded-lg text-tinta focus:border-acento-foco outline-none"
                            />
                        </div>

                        <div className="space-y-4">
                            {filteredReceipts.map(receipt => (
                                <div
                                    key={receipt.id}
                                    onClick={() => setSelectedReceipt(receipt)}
                                    className={`bg-base-poco border rounded-xl p-4 cursor-pointer hover:border-acento-ouro/50 transition-colors ${receipt.status === 'PENDING' ? 'border-yellow-500/30' : 'border-z-divisoria'
                                        }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-4">
                                            <div className={`p-3 rounded-lg ${receipt.receiptType === 'IMAGE' ? 'bg-blue-500/20' : 'bg-red-500/20'}`}>
                                                {receipt.receiptType === 'IMAGE' ? <Image size={24} className="text-sinal-blue-400" /> : <FileText size={24} className="text-sinal-red-400" />}
                                            </div>
                                            <div>
                                                <p className="font-bold text-tinta">{receipt.customerName}</p>
                                                <p className="text-acento-ouro font-bold">
                                                    {receipt.amount != null ? `R$ ${receipt.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Valor a confirmar'}
                                                </p>
                                                <p className="text-xs text-z-apagado">
                                                    {new Date(receipt.submittedAt).toLocaleString('pt-BR')}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-4">
                                            {receipt.status === 'PENDING' && (
                                                <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-yellow-900/30 text-sinal-yellow-400">
                                                    <Clock size={12} /> Pendente
                                                </span>
                                            )}
                                            {receipt.status === 'APPROVED' && (
                                                <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-green-900/30 text-sinal-green-400">
                                                    <CheckCircle2 size={12} /> Aprovado
                                                </span>
                                            )}
                                            {receipt.status === 'REJECTED' && (
                                                <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-red-900/30 text-sinal-red-400">
                                                    <X size={12} /> Rejeitado
                                                </span>
                                            )}
                                            <VerDetalhes chave="admin.financeiro.comprovante" origem={evento('comprovantes', receipt.id)} rotulo={`comprovante de ${receipt.customerName}`} />
                                            <Button size="sm" variant="secondary">
                                                <Eye size={16} /> Analisar
                                            </Button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                            {filteredReceipts.length === 0 && (
                                <p className="text-center text-z-apagado py-8">Nenhum comprovante encontrado</p>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {activeTab === 'reconciliation' && <ReceiptReconciliation />}

            {/* Ranking Tab */}
            {activeTab === 'ranking' && (
                <div className="space-y-6">
                    {/* Banner Gamificação */}
                    <div className="bg-gradient-to-r from-yellow-500/20 via-orange-500/20 to-red-500/20 border border-yellow-500/30 rounded-2xl p-8 text-center">
                        <Trophy className="mx-auto text-sinal-yellow-400 mb-4" size={48} />
                        <h2 className="text-2xl font-bold text-tinta mb-2">🏆 Ranking de Clientes</h2>
                        <p className="text-z-secundario">
                            {ranking.dados?.criterio || ranking.erro || 'Carregando...'}
                        </p>
                    </div>

                    {/* Top 3 */}
                    {rankings.length >= 3 && (
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {rankings.slice(0, 3).map((client, index) => (
                                <div
                                    key={client.clienteId} {...cartao('admin.financeiro.podio', doPagador(client))}
                                    className={`relative bg-z-cartao border rounded-2xl p-6 text-center ${index === 0
                                        ? 'border-yellow-500 bg-gradient-to-b from-yellow-500/10 to-transparent'
                                        : index === 1
                                            ? 'border-z-borda-400 bg-gradient-to-b from-zinc-400/10 to-transparent'
                                            : 'border-orange-600 bg-gradient-to-b from-orange-600/10 to-transparent'
                                        }`}
                                >
                                    <div className={`absolute -top-4 left-1/2 -translate-x-1/2 w-8 h-8 rounded-full flex items-center justify-center text-lg font-bold ${index === 0 ? 'bg-sinal-yellow-500 text-black' :
                                        index === 1 ? 'bg-zinc-400 text-black' : 'bg-sinal-orange-600 text-white'
                                        }`}>
                                        {index + 1}
                                    </div>

                                    <div className="mt-4 mb-4">
                                        {index === 0 && <Crown className="mx-auto text-sinal-yellow-400" size={40} />}
                                        {index === 1 && <Trophy className="mx-auto text-z-secundario" size={36} />}
                                        {index === 2 && <Medal className="mx-auto text-sinal-orange-500" size={32} />}
                                    </div>

                                    <h3 className="text-lg font-bold text-tinta mb-1">{client.cliente}</h3>
                                    <p className="text-2xl font-bold text-acento-ouro">{client.pontos} pts</p>

                                    <div className="mt-4 flex items-center justify-center gap-2 text-sm text-z-secundario">
                                        <Flame className="text-sinal-orange-400" size={14} />
                                        <span>{client.sequencia} em dia seguidos</span>
                                    </div>

                                    <div className="mt-2 text-sm text-z-apagado">
                                        Nível {nivel(client.pagamentos)} • {client.pagamentos} pagamentos
                                    </div>

                                    {getBadges(client.pagamentos, client.emDia).length > 0 && (
                                        <div className="mt-3 flex flex-wrap justify-center gap-1">
                                            {getBadges(client.pagamentos, client.emDia).slice(0, 2).map((badge, i) => (
                                                <span key={i} className="text-xs px-2 py-1 bg-z-apoio rounded-full">
                                                    {badge}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Lista Completa */}
                    <div data-tb-tour="admin.financeiro.ranking" className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                        <div className="p-4 border-b border-z-divisoria">
                            <h3 className="font-bold text-tinta">Ranking Completo</h3>
                        </div>
                        <div className="divide-y divide-z-divisoria">
                            {rankings.map((client, index) => (
                                <div key={client.clienteId} {...cartao('admin.financeiro.ranking', doPagador(client))} className="flex items-center gap-4 p-4 hover:bg-z-apoio/30">
                                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${index < 3 ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-secundario'
                                        }`}>
                                        {index + 1}
                                    </div>
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2">
                                            <p className="font-bold text-tinta">{client.cliente}</p>
                                            {getLevelIcon(nivel(client.pagamentos))}
                                            <span className="text-xs text-z-apagado">Nível {nivel(client.pagamentos)}</span>
                                        </div>
                                        <p className="text-xs text-z-apagado">
                                            {client.pagamentos} pagamentos • {client.emDia} em dia{client.semVencimento > 0 && ` • ${client.semVencimento} sem vencimento registrado`}
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <p className="font-bold text-acento-ouro">{client.pontos} pts</p>
                                        <div className="flex items-center gap-1 text-xs text-sinal-orange-400">
                                            <Flame size={12} /> {client.sequencia} em sequência
                                        </div>
                                    </div>
                                </div>
                            ))}
                            {rankings.length === 0 && (
                                <p className="text-center text-z-apagado py-8">
                                    Nenhum cliente com pagamentos confirmados ainda
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Badges Legend */}
                    <div data-tb-tour="admin.financeiro.conquistas" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="font-bold text-tinta mb-4 flex items-center gap-2">
                            <Award className="text-acento-marca" size={20} /> Conquistas Disponíveis
                        </h3>
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                            <div className="bg-base-poco p-3 rounded-xl border border-z-divisoria text-center">
                                <span className="text-2xl">🌟</span>
                                <p className="text-xs text-tinta mt-1">Primeiro Pagamento</p>
                            </div>
                            <div className="bg-base-poco p-3 rounded-xl border border-z-divisoria text-center">
                                <span className="text-2xl">💎</span>
                                <p className="text-xs text-tinta mt-1">Cliente Fiel</p>
                                <p className="text-[10px] text-z-apagado">5+ pagamentos</p>
                            </div>
                            <div className="bg-base-poco p-3 rounded-xl border border-z-divisoria text-center">
                                <span className="text-2xl">👑</span>
                                <p className="text-xs text-tinta mt-1">Cliente VIP</p>
                                <p className="text-[10px] text-z-apagado">10+ pagamentos</p>
                            </div>
                            <div className="bg-base-poco p-3 rounded-xl border border-z-divisoria text-center">
                                <span className="text-2xl">⚡</span>
                                <p className="text-xs text-tinta mt-1">Pagador Pontual</p>
                                <p className="text-[10px] text-z-apagado">3+ em dia</p>
                            </div>
                            <div className="bg-base-poco p-3 rounded-xl border border-z-divisoria text-center">
                                <span className="text-2xl">🔥</span>
                                <p className="text-xs text-tinta mt-1">Sequência de Fogo</p>
                                <p className="text-[10px] text-z-apagado">6+ em dia seguidos</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal Comprovante */}
            {
                selectedReceipt && (
                    <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-4">
                        <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
                            <div className="p-6 border-b border-z-divisoria flex justify-between items-center">
                                <h2 className="text-xl font-bold text-tinta">Analisar Comprovante</h2>
                                <button onClick={() => setSelectedReceipt(null)} className="text-z-apagado hover:text-tinta">
                                    <X size={24} />
                                </button>
                            </div>

                            <div className="p-6 space-y-6">
                                <div className="grid grid-cols-2 gap-4">
                                    <div {...cartao('admin.financeiro.analise_cliente', evento('clientes', selectedReceipt.customerId, selectedReceipt.customerName))} className="bg-base-poco p-4 rounded-xl border border-z-divisoria">
                                        <p className="text-xs text-z-apagado mb-1">Cliente</p>
                                        <p className="text-tinta font-bold">{selectedReceipt.customerName}</p>
                                    </div>
                                    <div {...cartao('admin.financeiro.analise_valor', evento('comprovantes', selectedReceipt.id))} className="bg-base-poco p-4 rounded-xl border border-z-divisoria">
                                        <p className="text-xs text-z-apagado mb-1">Valor</p>
                                        <p className="text-acento-ouro font-bold text-lg">
                                            {selectedReceipt.amount != null ? `R$ ${selectedReceipt.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Valor a confirmar'}
                                        </p>
                                    </div>
                                </div>

                                <div>
                                    <p className="text-sm text-z-secundario mb-2">Comprovante Enviado</p>
                                    <div className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                        {selectedReceipt.receiptType === 'IMAGE' ? (
                                            <img
                                                src={selectedReceipt.receiptUrl}
                                                alt="Comprovante"
                                                className="max-w-full max-h-96 mx-auto rounded-lg"
                                            />
                                        ) : (
                                            <div className="text-center py-8">
                                                <FileText size={48} className="mx-auto text-sinal-red-400 mb-4" />
                                                <a
                                                    href={selectedReceipt.receiptUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="text-acento-ouro hover:underline"
                                                >
                                                    Visualizar PDF
                                                </a>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {selectedReceipt.status === 'PENDING' && (
                                    <div className="space-y-4">
                                        <div>
                                            <label className="block text-sm text-z-secundario mb-2">
                                                Motivo (obrigatório para rejeitar)
                                            </label>
                                            <textarea
                                                value={rejectionReason}
                                                onChange={e => setRejectionReason(e.target.value)}
                                                placeholder="Informe o motivo caso rejeite..."
                                                className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none h-20 resize-none"
                                            />
                                        </div>

                                        <div className="flex flex-col gap-3">
                                            <div className="flex gap-3">
                                                <Button
                                                    variant="danger"
                                                    className="flex-1"
                                                    onClick={() => handleRejectReceipt(selectedReceipt)}
                                                    isLoading={processing === selectedReceipt.id}
                                                >
                                                    <X size={18} /> Rejeitar
                                                </Button>
                                                <Button
                                                    className="flex-1 bg-sinal-green-600 hover:bg-sinal-green-700"
                                                    onClick={() => handleCheckReceipt(selectedReceipt)}
                                                    isLoading={processing === selectedReceipt.id}
                                                >
                                                    <Check size={18} /> Conferir recorrência
                                                </Button>
                                            </div>
                                            <Button
                                                variant="secondary"
                                                onClick={() => handleCheckReceipt(selectedReceipt, true)}
                                                isLoading={processing === selectedReceipt.id}
                                            >
                                                Conferir quitação
                                            </Button>
                                            <p className="text-xs text-z-secundario text-center">
                                                O comprovante não dá baixa. A baixa sai quando a InfinitePay confirma o valor exato da cobrança.
                                            </p>
                                        </div>
                                    </div>
                                )}

                                {selectedReceipt.status !== 'PENDING' && (
                                    <div className={`p-4 rounded-xl ${selectedReceipt.status === 'APPROVED'
                                        ? 'bg-sinal-green-900/20 border border-sinal-green-700/30'
                                        : 'bg-sinal-red-900/20 border border-sinal-red-700/30'
                                        }`}>
                                        <p className={`font-bold ${selectedReceipt.status === 'APPROVED' ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>
                                            {selectedReceipt.status === 'APPROVED' ? '✅ Pagamento Aprovado' : '❌ Comprovante Rejeitado'}
                                        </p>
                                        {selectedReceipt.reviewedAt && (
                                            <p className="text-xs text-z-apagado mt-1">
                                                Analisado em {new Date(selectedReceipt.reviewedAt).toLocaleString('pt-BR')}
                                            </p>
                                        )}
                                        {selectedReceipt.rejectionReason && (
                                            <p className="text-sm text-sinal-red-300 mt-2">
                                                Motivo: {selectedReceipt.rejectionReason}
                                            </p>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                )
            }
        </div >
    );
};

export default FinanceHub;
