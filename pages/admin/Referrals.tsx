import React, { useState, useEffect } from 'react';
import { Gift, Check, X, Search, UserPlus, Clock, CheckCircle2, XCircle, DollarSign, RefreshCcw } from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { useToast } from '../../components/Toast';
import { Referral } from '../../types';

export const Referrals: React.FC = () => {
    const { addToast } = useToast();
    const [referrals, setReferrals] = useState<Referral[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
    const [search, setSearch] = useState('');
    const [processing, setProcessing] = useState<string | null>(null);

    // Configuração de bônus
    const [bonusAmount, setBonusAmount] = useState(50);

    useEffect(() => {
        loadReferrals();
        loadBonusConfig();
    }, []);

    const loadReferrals = async () => {
        setLoading(true);

        try {
            const { data } = await api.get('/referrals');

            if (data) {
                setReferrals((data as any[]).map((r: any) => ({
                    id: r.id,
                    referrerCustomerId: r.referrer_customer_id || r.referrerCustomerId,
                    referrerCode: r.referrer_code || r.referrerCode,
                    referrerName: r.referrer_name || r.referrerName,
                    referrerEmail: r.referrer_email || r.referrerEmail,
                    referredName: r.referred_name || r.referredName,
                    referredCpf: r.referred_cpf || r.referredCpf,
                    referredPhone: r.referred_phone || r.referredPhone,
                    referredEmail: r.referred_email || r.referredEmail,
                    status: r.status,
                    rejectionReason: r.rejection_reason || r.rejectionReason,
                    bonusAmount: r.bonus_amount || r.bonusAmount,
                    bonusPaidAt: r.bonus_paid_at || r.bonusPaidAt,
                    createdAt: r.created_at || r.createdAt,
                    approvedAt: r.approved_at || r.approvedAt,
                    approvedBy: r.approved_by || r.approvedBy
                })));
            } else {
                setReferrals([]);
            }
        } catch (error) {
            console.error('Error loading referrals:', error);
            setReferrals([]);
        }

        setLoading(false);
    };

    const loadBonusConfig = async () => {
        try {
            const { data } = await api.get('/communication/referral-bonus');
            if ((data as any)?.value) {
                setBonusAmount(Number((data as any).value) || 50);
            }
        } catch {
            // Use default
        }
    };

    const handleApprove = async (referral: Referral) => {
        setProcessing(referral.id);

        try {
            await api.put(`/referrals/${referral.id}`, {
                status: 'APPROVED',
                bonus_amount: bonusAmount,
                approved_at: new Date().toISOString()
            });
            addToast(`Indicação aprovada! Bônus de R$ ${bonusAmount} será creditado.`, 'success');
            loadReferrals();
        } catch {
            addToast('Erro ao aprovar indicação', 'error');
        }

        setProcessing(null);
    };

    const handleReject = async (referral: Referral, reason: string) => {
        setProcessing(referral.id);

        try {
            await api.put(`/referrals/${referral.id}`, {
                status: 'REJECTED',
                rejection_reason: reason
            });
            addToast('Indicação rejeitada.', 'info');
            loadReferrals();
        } catch {
            addToast('Erro ao rejeitar indicação', 'error');
        }

        setProcessing(null);
    };

    const handlePayBonus = async (referral: Referral) => {
        setProcessing(referral.id);

        try {
            await api.put(`/referrals/${referral.id}`, {
                status: 'BONUS_PAID',
                bonus_paid_at: new Date().toISOString()
            });
            addToast('Bônus marcado como pago!', 'success');
            loadReferrals();
        } catch {
            addToast('Erro ao marcar bônus como pago', 'error');
        }

        setProcessing(null);
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'PENDING':
                return <span className="px-3 py-1 bg-sinal-yellow-900/30 text-sinal-yellow-400 border border-sinal-yellow-700/50 rounded-full text-xs font-bold flex items-center gap-1"><Clock size={12} /> Pendente</span>;
            case 'APPROVED':
                return <span className="px-3 py-1 bg-sinal-green-900/30 text-sinal-green-400 border border-sinal-green-700/50 rounded-full text-xs font-bold flex items-center gap-1"><CheckCircle2 size={12} /> Aprovado</span>;
            case 'REJECTED':
                return <span className="px-3 py-1 bg-sinal-red-900/30 text-sinal-red-400 border border-sinal-red-700/50 rounded-full text-xs font-bold flex items-center gap-1"><XCircle size={12} /> Rejeitado</span>;
            case 'BONUS_PAID':
                return <span className="px-3 py-1 bg-sinal-purple-900/30 text-sinal-purple-400 border border-sinal-purple-700/50 rounded-full text-xs font-bold flex items-center gap-1"><DollarSign size={12} /> Bônus Pago</span>;
            default:
                return null;
        }
    };

    const filteredReferrals = referrals
        .filter(r => filter === 'ALL' || r.status === filter)
        .filter(r =>
            !search ||
            r.referrerName?.toLowerCase().includes(search.toLowerCase()) ||
            r.referredName?.toLowerCase().includes(search.toLowerCase()) ||
            r.referrerCode?.toLowerCase().includes(search.toLowerCase())
        );

    const stats = {
        total: referrals.length,
        pending: referrals.filter(r => r.status === 'PENDING').length,
        approved: referrals.filter(r => r.status === 'APPROVED').length,
        bonusPaid: referrals.filter(r => r.status === 'BONUS_PAID').length,
        totalBonus: referrals.filter(r => r.status === 'BONUS_PAID').reduce((sum, r) => sum + (r.bonusAmount || 0), 0)
    };

    return (
        <div className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-sinal-purple-400 flex items-center gap-2">
                        <Gift size={32} /> Indique e Ganhe
                    </h1>
                    <p className="text-z-secundario text-sm mt-1">Gerencie indicações e aprove bônus para clientes</p>
                </div>

                <Button onClick={loadReferrals} variant="secondary">
                    <RefreshCcw size={18} className="mr-2" /> Atualizar
                </Button>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <p className="text-z-apagado text-xs uppercase">Total</p>
                    <p className="text-2xl font-bold text-tinta">{stats.total}</p>
                </div>
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <p className="text-z-apagado text-xs uppercase">Pendentes</p>
                    <p className="text-2xl font-bold text-sinal-yellow-400">{stats.pending}</p>
                </div>
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <p className="text-z-apagado text-xs uppercase">Aprovados</p>
                    <p className="text-2xl font-bold text-sinal-green-400">{stats.approved}</p>
                </div>
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <p className="text-z-apagado text-xs uppercase">Bônus Pagos</p>
                    <p className="text-2xl font-bold text-sinal-purple-400">{stats.bonusPaid}</p>
                </div>
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <p className="text-z-apagado text-xs uppercase">Total Pago</p>
                    <p className="text-2xl font-bold text-acento-ouro">R$ {stats.totalBonus.toLocaleString('pt-BR')}</p>
                </div>
            </div>

            {/* Filters */}
            <div className="flex flex-col md:flex-row gap-4 mb-6">
                <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" size={20} />
                    <input
                        type="text"
                        placeholder="Buscar por nome ou código..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="w-full bg-z-cartao border border-z-campo-800 rounded-lg pl-10 pr-4 py-2 text-tinta focus:border-purple-500 outline-none"
                    />
                </div>

                <div className="flex gap-2">
                    {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map(f => (
                        <button
                            key={f}
                            onClick={() => setFilter(f)}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-colors ${filter === f
                                ? 'bg-purple-600 text-white'
                                : 'bg-z-apoio text-z-secundario hover:bg-z-trilho'
                                }`}
                        >
                            {f === 'ALL' ? 'Todos' : f === 'PENDING' ? 'Pendentes' : f === 'APPROVED' ? 'Aprovados' : 'Rejeitados'}
                        </button>
                    ))}
                </div>
            </div>

            {/* Table */}
            <div className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left min-w-[800px]">
                        <thead className="bg-z-poco-suave text-z-secundario text-sm uppercase tracking-wider">
                            <tr>
                                <th className="p-4">Indicador</th>
                                <th className="p-4">Código</th>
                                <th className="p-4">Indicado</th>
                                <th className="p-4">Data</th>
                                <th className="p-4">Status</th>
                                <th className="p-4">Bônus</th>
                                <th className="p-4 text-right">Ações</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-z-divisoria">
                            {loading ? (
                                <tr><td colSpan={7} className="p-8 text-center text-z-apagado">Carregando...</td></tr>
                            ) : filteredReferrals.length === 0 ? (
                                <tr><td colSpan={7} className="p-8 text-center text-z-apagado">Nenhuma indicação encontrada.</td></tr>
                            ) : (
                                filteredReferrals.map((ref) => (
                                    <tr key={ref.id} className="hover:bg-z-apoio/50 transition-colors">
                                        <td className="p-4">
                                            <div className="font-bold text-tinta">{ref.referrerName || 'Anônimo'}</div>
                                            <div className="text-xs text-z-apagado">{ref.referrerEmail}</div>
                                        </td>
                                        <td className="p-4">
                                            <span className="font-mono font-bold text-sinal-purple-400 bg-sinal-purple-900/30 px-2 py-1 rounded">
                                                {ref.referrerCode}
                                            </span>
                                        </td>
                                        <td className="p-4">
                                            <div className="font-bold text-tinta">{ref.referredName}</div>
                                            <div className="text-xs text-z-apagado">{ref.referredPhone}</div>
                                        </td>
                                        <td className="p-4 text-z-secundario text-sm">
                                            {new Date(ref.createdAt).toLocaleDateString('pt-BR')}
                                        </td>
                                        <td className="p-4">
                                            {getStatusBadge(ref.status)}
                                        </td>
                                        <td className="p-4">
                                            {ref.bonusAmount > 0 && (
                                                <span className="text-acento-ouro font-bold">R$ {ref.bonusAmount}</span>
                                            )}
                                        </td>
                                        <td className="p-4 text-right">
                                            <div className="flex justify-end gap-2">
                                                {ref.status === 'PENDING' && (
                                                    <>
                                                        <Button
                                                            size="sm"
                                                            onClick={() => handleApprove(ref)}
                                                            isLoading={processing === ref.id}
                                                            className="bg-sinal-green-600 hover:bg-sinal-green-700"
                                                        >
                                                            <Check size={16} />
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            variant="danger"
                                                            onClick={() => handleReject(ref, 'Indicação inválida')}
                                                            isLoading={processing === ref.id}
                                                        >
                                                            <X size={16} />
                                                        </Button>
                                                    </>
                                                )}
                                                {ref.status === 'APPROVED' && (
                                                    <Button
                                                        size="sm"
                                                        onClick={() => handlePayBonus(ref)}
                                                        isLoading={processing === ref.id}
                                                        className="bg-purple-600 hover:bg-purple-700"
                                                    >
                                                        <DollarSign size={16} className="mr-1" /> Pagar Bônus
                                                    </Button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};
