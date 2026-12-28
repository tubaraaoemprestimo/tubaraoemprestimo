
import React, { useState, useEffect } from 'react';
import {
    TrendingUp, DollarSign, CheckCircle, Clock, Users, Award, Copy, Share2,
    Wallet, ArrowUpRight, Gift, BarChart3, AlertTriangle, Handshake, Star, Trophy
} from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { useToast } from '../../components/Toast';

interface PartnerData {
    referralCode: string;
    partnerScore: number;
    totalCommissions: number;
    paidCommissions: number;
    pendingCommissions: number;
    cancelledCommissions: number;
    totalEarned: number;
    totalPending: number;
    totalPaid: number;
    clientsReferred: number;
    clientsApproved: number;
    defaultRate: number;
    monthlyStats: {
        month: string;
        contracts: number;
        earned: number;
    }[];
    recentCommissions: {
        id: string;
        clientName: string;
        profileType: string;
        amount: number;
        totalCommission: number;
        installmentsReleased: number;
        releasedPercent: number;
        status: string;
        createdAt: string;
    }[];
    bonuses: {
        id: string;
        month: string;
        contractsCount: number;
        bonusAmount: number;
        bonusTier: string;
        status: string;
    }[];
}

export const PartnerDashboard: React.FC = () => {
    const { addToast } = useToast();
    const [data, setData] = useState<PartnerData | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        loadData();
    }, []);

    const loadData = async () => {
        setLoading(true);
        try {
            const { data: result, error } = await api.get<PartnerData>('/partners/my-dashboard');
            if (!error && result) {
                setData(result);
            } else {
                setData(null);
            }
        } catch (err) {
            console.error('Error loading partner data:', err);
        } finally {
            setLoading(false);
        }
    };

    const copyCode = () => {
        if (data?.referralCode) {
            navigator.clipboard.writeText(data.referralCode);
            addToast('Código copiado!', 'success');
        }
    };

    const shareCode = async () => {
        if (!data?.referralCode) return;
        const shareText = `🦈 Use meu código ${data.referralCode} para solicitar um empréstimo na Tubarão Empréstimos! Acesse: https://www.tubaraoemprestimo.com.br`;
        if (navigator.share) {
            try {
                await navigator.share({ title: 'Tubarão Empréstimos', text: shareText });
                addToast('Compartilhado!', 'success');
            } catch { /* user cancelled */ }
        } else {
            navigator.clipboard.writeText(shareText);
            addToast('Link copiado!', 'success');
        }
    };

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'PAID': return 'text-sinal-green-400 bg-sinal-green-900/30';
            case 'PARTIAL': return 'text-sinal-yellow-400 bg-sinal-yellow-900/30';
            case 'PENDING': return 'text-sinal-blue-400 bg-sinal-blue-900/30';
            case 'CANCELLED': return 'text-sinal-red-400 bg-sinal-red-900/30';
            default: return 'text-z-secundario bg-z-apoio';
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-base-fundo flex items-center justify-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-acento"></div>
            </div>
        );
    }

    if (!data) {
        return (
            <div data-tb-ctx="cliente.parceiro.sem-vinculo" className="min-h-screen bg-base-fundo text-tinta flex items-center justify-center p-6">
                <div className="text-center max-w-md">
                    <Handshake size={64} className="mx-auto text-z-minimo mb-4" />
                    <h2 className="text-xl font-bold mb-2">Área do Parceiro</h2>
                    <p className="text-z-secundario text-sm">
                        Você ainda não é um Parceiro Tubarão. Entre em contato com a administração para se tornar um representante comercial.
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div data-tb-ctx="cliente.parceiro.painel" className="min-h-screen bg-base-fundo text-tinta font-sans pb-20">
            {/* Header */}
            <div className="bg-gradient-to-br from-acento-ouro/20 via-z-poco-suave to-base-fundo border-b border-acento-ouro/20 p-6">
                <div className="flex items-center gap-3 mb-3">
                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-acento to-acento-yellow-700 flex items-center justify-center">
                        <Handshake size={24} className="text-base-sobre-destaque" />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold">Parceiro Tubarão</h1>
                        <p className="text-z-secundario text-xs">Representante Comercial</p>
                    </div>
                </div>
                <div className="flex items-center gap-2 mt-2">
                    <div className={`px-3 py-1 rounded-full text-xs font-bold ${(data.partnerScore || 0) >= 80 ? 'bg-sinal-green-900/50 text-sinal-green-400' :
                        (data.partnerScore || 0) >= 50 ? 'bg-sinal-yellow-900/50 text-sinal-yellow-400' :
                            'bg-sinal-red-900/50 text-sinal-red-400'
                        }`}>
                        Score: {data.partnerScore || 0}
                    </div>
                    <div className="px-3 py-1 rounded-full text-xs font-bold bg-z-apoio text-z-tinta-300">
                        Inadimplência: {(data.defaultRate || 0).toFixed(1)}%
                    </div>
                </div>
            </div>

            <div className="max-w-xl mx-auto px-4 py-6 space-y-6">
                {/* Referral Code Card */}
                <div className="bg-gradient-to-r from-acento-ouro/20 to-z-cartao border border-acento-ouro/30 rounded-2xl p-6 text-center">
                    <Trophy className="mx-auto text-acento-marca mb-3" size={40} />
                    <h2 className="font-bold text-lg mb-2">Seu Código de Indicação</h2>
                    <div className="bg-base-poco rounded-xl p-4 mb-4 border border-acento-ouro/40">
                        <span className="text-3xl font-mono font-bold text-acento-ouro tracking-wider">{data.referralCode}</span>
                    </div>
                    <div className="flex gap-3">
                        <Button onClick={copyCode} variant="secondary" className="flex-1">
                            <Copy size={16} className="mr-2" /> Copiar
                        </Button>
                        <Button onClick={shareCode} className="flex-1 bg-acento text-base-sobre-destaque hover:bg-acento-b5942f">
                            <Share2 size={16} className="mr-2" /> Compartilhar
                        </Button>
                    </div>
                </div>

                {/* Stats Grid */}
                <div data-tb-tour="cliente.parceiro.totais" className="grid grid-cols-2 gap-4">
                    <div className="bg-gradient-to-br from-sinal-emerald-900/30 to-z-cartao border border-sinal-emerald-700/30 rounded-2xl p-4">
                        <DollarSign size={24} className="text-sinal-emerald-400 mb-2" />
                        <p className="text-2xl font-bold text-sinal-emerald-400">R$ {(data.totalEarned || 0).toLocaleString()}</p>
                        <p className="text-xs text-z-secundario">Total Ganho</p>
                    </div>
                    <div className="bg-gradient-to-br from-sinal-yellow-900/30 to-z-cartao border border-sinal-yellow-700/30 rounded-2xl p-4">
                        <Clock size={24} className="text-sinal-yellow-400 mb-2" />
                        <p className="text-2xl font-bold text-sinal-yellow-400">R$ {(data.totalPending || 0).toLocaleString()}</p>
                        <p className="text-xs text-z-secundario">Pendente</p>
                    </div>
                    <div className="bg-gradient-to-br from-sinal-green-900/30 to-z-cartao border border-sinal-green-700/30 rounded-2xl p-4">
                        <CheckCircle size={24} className="text-sinal-green-400 mb-2" />
                        <p className="text-2xl font-bold text-sinal-green-400">R$ {(data.totalPaid || 0).toLocaleString()}</p>
                        <p className="text-xs text-z-secundario">Recebido</p>
                    </div>
                    <div className="bg-gradient-to-br from-sinal-blue-900/30 to-z-cartao border border-sinal-blue-700/30 rounded-2xl p-4">
                        <Users size={24} className="text-sinal-blue-400 mb-2" />
                        <p className="text-2xl font-bold text-sinal-blue-400">{data.clientsReferred || 0}</p>
                        <p className="text-xs text-z-secundario">Clientes Indicados</p>
                    </div>
                </div>

                {/* Commission Rules */}
                <div data-tb-tour="cliente.parceiro.tabela" className="bg-z-cartao border border-z-divisoria rounded-2xl p-5">
                    <h3 className="font-bold text-sm text-acento-ouro uppercase tracking-wide mb-4 flex items-center gap-2">
                        <Award size={16} /> Tabela de Comissões
                    </h3>
                    <div className="space-y-2 text-sm">
                        <div className="flex justify-between bg-base-rebaixo/50 p-3 rounded-lg">
                            <span className="text-z-tinta-300">Empréstimo até R$ 3.000</span>
                            <span className="font-bold text-sinal-emerald-400">R$ 120</span>
                        </div>
                        <div className="flex justify-between bg-base-rebaixo/50 p-3 rounded-lg">
                            <span className="text-z-tinta-300">Empréstimo R$ 5.000+</span>
                            <span className="font-bold text-sinal-emerald-400">R$ 150</span>
                        </div>
                        <div className="flex justify-between bg-base-rebaixo/50 p-3 rounded-lg">
                            <span className="text-z-tinta-300">Empréstimo R$ 10.000+</span>
                            <span className="font-bold text-sinal-emerald-400">R$ 180</span>
                        </div>
                        <div className="flex justify-between bg-base-rebaixo/50 p-3 rounded-lg">
                            <span className="text-z-tinta-300">Financiamento Moto</span>
                            <span className="font-bold text-sinal-blue-400">R$ 250</span>
                        </div>
                        <div className="flex justify-between bg-base-rebaixo/50 p-3 rounded-lg">
                            <span className="text-z-tinta-300">Limpa Nome</span>
                            <span className="font-bold text-sinal-purple-400">R$ 50</span>
                        </div>
                        <div className="flex justify-between bg-base-rebaixo/50 p-3 rounded-lg">
                            <span className="text-z-tinta-300">Investidor</span>
                            <span className="font-bold text-acento-ouro">1% do valor</span>
                        </div>
                    </div>
                    <div className="mt-3 p-3 bg-z-apoio/50 rounded-lg border border-z-borda">
                        <p className="text-xs text-z-secundario">
                            <strong className="text-tinta">Liberação:</strong> 40% no 1º pagamento realizado • 30% no 2º • 30% no 3º.
                            Se o contrato for cancelado antes do 3º pagamento, o restante é cancelado.
                        </p>
                    </div>
                </div>

                {/* Recent Commissions */}
                <div data-tb-tour="cliente.parceiro.comissoes" className="bg-z-cartao border border-z-divisoria rounded-2xl p-5">
                    <h3 className="font-bold text-sm text-acento-ouro uppercase tracking-wide mb-4 flex items-center gap-2">
                        <Wallet size={16} /> Comissões Recentes
                    </h3>
                    {(data.recentCommissions?.length || 0) > 0 ? (
                        <div className="space-y-3">
                            {data.recentCommissions.map(c => (
                                <div key={c.id} className="bg-base-rebaixo/50 border border-z-divisoria rounded-xl p-4">
                                    <div className="flex justify-between items-start mb-2">
                                        <div>
                                            <p className="font-bold text-tinta text-sm">{c.clientName}</p>
                                            <p className="text-[10px] text-z-apagado">{c.profileType} • R$ {c.amount.toLocaleString()}</p>
                                        </div>
                                        <span className={`px-2 py-1 rounded-full text-[10px] font-bold ${getStatusColor(c.status)}`}>
                                            {c.status === 'PAID' ? 'Pago' : c.status === 'PARTIAL' ? 'Parcial' : c.status === 'PENDING' ? 'Pendente' : 'Cancelado'}
                                        </span>
                                    </div>
                                    <div className="flex justify-between items-center">
                                        <div className="flex gap-1">
                                            {[1, 2, 3].map(i => (
                                                <div key={i} className={`w-6 h-2 rounded-full ${i <= c.installmentsReleased ? 'bg-sinal-emerald-500' : 'bg-z-trilho'
                                                    }`} />
                                            ))}
                                        </div>
                                        <span className="text-sinal-emerald-400 font-bold text-sm">R$ {c.totalCommission.toFixed(0)}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="text-center py-6 text-z-apagado">
                            <Wallet className="mx-auto mb-2 opacity-30" size={40} />
                            <p className="text-sm">Nenhuma comissão ainda.</p>
                            <p className="text-xs">Indique clientes para começar a ganhar!</p>
                        </div>
                    )}
                </div>

                {/* Bonuses */}
                {(data.bonuses?.length || 0) > 0 && (
                    <div className="bg-gradient-to-br from-sinal-purple-900/20 to-z-cartao border border-sinal-purple-700/30 rounded-2xl p-5">
                        <h3 className="font-bold text-sm text-sinal-purple-400 uppercase tracking-wide mb-4 flex items-center gap-2">
                            <Gift size={16} /> Bônus de Performance
                        </h3>
                        <div className="space-y-3">
                            {data.bonuses.map(b => (
                                <div key={b.id} className="bg-base-rebaixo/50 border border-z-divisoria rounded-xl p-4 flex justify-between items-center">
                                    <div>
                                        <p className="font-bold text-tinta text-sm">{b.month}</p>
                                        <p className="text-xs text-z-apagado">{b.contractsCount} contratos • Tier: {b.bonusTier}</p>
                                    </div>
                                    <div className="text-right">
                                        <p className="font-bold text-sinal-purple-400">R$ {b.bonusAmount.toFixed(0)}</p>
                                        <span className={`text-[10px] px-2 py-0.5 rounded-full ${b.status === 'PAID' ? 'bg-sinal-green-900/50 text-sinal-green-400' : 'bg-sinal-yellow-900/50 text-sinal-yellow-400'
                                            }`}>
                                            {b.status === 'PAID' ? 'Pago' : 'Pendente'}
                                        </span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* Bonus Rules */}
                <div data-tb-tour="cliente.parceiro.metas" className="bg-z-cartao/50 border border-z-divisoria rounded-2xl p-5">
                    <h3 className="font-bold text-sm text-z-secundario uppercase tracking-wide mb-3 flex items-center gap-2">
                        <Star size={16} /> Metas Mensais
                    </h3>
                    <div className="space-y-2 text-sm">
                        <div className="flex items-center gap-3 p-3 bg-base-rebaixo/30 rounded-lg">
                            <div className="w-8 h-8 rounded-full bg-silver bg-z-trilho flex items-center justify-center text-z-tinta-300 font-bold text-xs">🥈</div>
                            <div className="flex-1">
                                <p className="text-z-tinta-300">{'>'}10 contratos + Inadimplência {'<'}10%</p>
                            </div>
                            <span className="font-bold text-sinal-emerald-400">R$ 500</span>
                        </div>
                        <div className="flex items-center gap-3 p-3 bg-base-rebaixo/30 rounded-lg">
                            <div className="w-8 h-8 rounded-full bg-acento-ouro/20 flex items-center justify-center text-acento-ouro font-bold text-xs">🥇</div>
                            <div className="flex-1">
                                <p className="text-z-tinta-300">{'>'}15 contratos + Inadimplência {'<'}5%</p>
                            </div>
                            <span className="font-bold text-acento-ouro">R$ 1.000</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
