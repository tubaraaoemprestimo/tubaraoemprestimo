
import React, { useState, useEffect } from 'react';
import {
    Users, TrendingUp, DollarSign, CheckCircle, Clock, XCircle,
    Search, Filter, Eye, ChevronDown, Award, BarChart3, Wallet,
    UserPlus, AlertTriangle, ArrowUpRight, RefreshCw, Copy, Handshake
} from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { useToast } from '../../components/Toast';
import { brl, cartao, corpo, dataHora, type DaTela, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

interface Partner {
    id: string;
    name: string;
    email: string;
    phone: string;
    cpf: string;
    isPartner: boolean;
    partnerScore: number;
    referralCode: string;
    createdAt: string;
    _count?: {
        commissions: number;
        referrals: number;
    };
    commissions?: PartnerCommission[];
    totalEarned?: number;
    totalPending?: number;
    totalPaid?: number;
}

interface PartnerCommission {
    id: string;
    partnerId: string;
    loanRequestId: string;
    contractId: string;
    totalCommission: number;
    commissionAmount: number;
    installmentsReleased: number;
    releasedPercent: number;
    release1Amount?: number;
    release1At?: string;
    release2Amount?: number;
    release2At?: string;
    release3Amount?: number;
    release3At?: string;
    status: string;
    cancelReason?: string;
    paidAt?: string;
    paymentMethod?: string;
    createdAt: string;
    loanRequest?: {
        clientName: string;
        amount: number;
        profileType: string;
        status: string;
    };
}

interface PartnerStats {
    totalPartners: number;
    totalCommissions: number;
    totalPaid: number;
    totalPending: number;
    averageScore: number;
}

export const Partners: React.FC = () => {
    const { addToast } = useToast();
    const [partners, setPartners] = useState<Partner[]>([]);
    const [stats, setStats] = useState<PartnerStats>({
        totalPartners: 0, totalCommissions: 0, totalPaid: 0, totalPending: 0, averageScore: 0
    });
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedPartner, setSelectedPartner] = useState<Partner | null>(null);
    const [commissions, setCommissions] = useState<PartnerCommission[]>([]);
    const [filterStatus, setFilterStatus] = useState<string>('ALL');
    const [payingCommission, setPayingCommission] = useState<string | null>(null);
    const [paymentMethod, setPaymentMethod] = useState('PIX');
    const [paymentReference, setPaymentReference] = useState('');

    useEffect(() => {
        loadPartners();
    }, []);

    const loadPartners = async () => {
        setLoading(true);
        try {
            const { data, error } = await api.get<any>('/partners');
            if (!error && data) {
                setPartners(data.partners || []);
                setStats(data.stats || stats);
            }
        } catch (err) {
            console.error('Error loading partners:', err);
        } finally {
            setLoading(false);
        }
    };

    const loadPartnerCommissions = async (partnerId: string) => {
        try {
            const { data, error } = await api.get<any>(`/partners/${partnerId}/commissions`);
            if (!error && data) {
                setCommissions(data.commissions || []);
            }
        } catch (err) {
            console.error('Error loading commissions:', err);
        }
    };

    const togglePartnerStatus = async (userId: string, isPartner: boolean) => {
        try {
            const { error } = await api.post(`/partners/${userId}/toggle`, { isPartner });
            if (!error) {
                addToast(isPartner ? 'Parceiro ativado!' : 'Parceiro desativado.', 'success');
                loadPartners();
            }
        } catch (err) {
            addToast('Erro ao atualizar parceiro', 'error');
        }
    };

    const markCommissionPaid = async (commissionId: string) => {
        try {
            const { error } = await api.post(`/partners/commissions/${commissionId}/pay`, { paymentMethod, paymentReference });
            if (!error) {
                addToast('Comissão marcada como paga!', 'success');
                setPayingCommission(null);
                setPaymentReference('');
                if (selectedPartner) loadPartnerCommissions(selectedPartner.id);
                loadPartners();
            }
        } catch (err) {
            addToast('Erro ao marcar pagamento', 'error');
        }
    };

    const filteredPartners = partners.filter(p => {
        if (searchTerm && !p.name.toLowerCase().includes(searchTerm.toLowerCase()) && !p.email.toLowerCase().includes(searchTerm.toLowerCase())) return false;
        return true;
    });

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'PAID': return 'bg-sinal-green-900/30 text-sinal-green-400 border-sinal-green-700';
            case 'PARTIAL': return 'bg-sinal-yellow-900/30 text-sinal-yellow-400 border-sinal-yellow-700';
            case 'PENDING': return 'bg-sinal-blue-900/30 text-sinal-blue-400 border-sinal-blue-700';
            case 'CANCELLED': return 'bg-sinal-red-900/30 text-sinal-red-400 border-sinal-red-700';
            default: return 'bg-z-apoio text-z-secundario border-z-borda';
        }
    };

    const getStatusLabel = (status: string) => {
        switch (status) {
            case 'PAID': return 'Pago';
            case 'PARTIAL': return 'Parcial';
            case 'PENDING': return 'Pendente';
            case 'CANCELLED': return 'Cancelado';
            default: return status;
        }
    };

    // Investigação: os mesmos registros e valores que os cards usam.
    const FONTE = 'Parceiros e comissões (GET /partners)';
    const FONTE_COMISSOES = 'Comissões do parceiro (GET /partners/:id/commissions)';
    const FALHA = 'Se a consulta falhar, o número aparece como zero ou fica o anterior.';
    const LIBERADO = 'Comissão sem nenhuma recorrência liberada conta zero neste número. Parceiro desativado que já teve comissão entra no total e não aparece na lista.';
    const PAGA_SOZINHA = 'O sistema marca a comissão como paga ao liberar a 3ª parte, sem prova de que o repasse foi feito.';
    const registroParceiro = (p: Partner, valor: string, soma?: number): Registro => ({
        id: p.id, titulo: p.name, detalhe: `Código ${p.referralCode || 'não gerado'}`, situacao: p.isPartner ? 'Ativo' : 'Inativo', valor, soma,
        campos: [['Indicações', p._count?.referrals || 0], ['Comissões', p._count?.commissions || 0], ['Comissão já liberada', brl(p.totalEarned || 0)], ['Pendente', brl(p.totalPending || 0)], ['Pago', brl(p.totalPaid || 0)], ['Score', p.partnerScore || 0]],
    });
    const origemDoParceiro = (p: Partner): DaTela => ({
        titulo: p.name, valor: brl(p.totalEarned || 0), definicao: 'Comissão já liberada para este parceiro.', fonte: FONTE, periodo: 'Todo o histórico',
        aviso: (p.totalPending || 0) > 0 ? 'O valor pendente mostrado na linha já está dentro do total liberado. Os dois não se somam.' : undefined,
        campos: [['Código de indicação', p.referralCode || 'Não gerado'], ['Indicações', p._count?.referrals || 0], ['Comissões registradas', p._count?.commissions || 0], ['Pendente', brl(p.totalPending || 0)], ['Pago', brl(p.totalPaid || 0)], ['Score', p.partnerScore || 0], ['Situação', p.isPartner ? 'Ativo' : 'Inativo'], ['Cadastro', dataHora(p.createdAt)]],
    });
    const saldoDaComissao = (c: PartnerCommission) => c.totalCommission - (c.release1Amount || 0) - (c.release2Amount || 0) - (c.release3Amount || 0);
    const registroComissao = (c: PartnerCommission, valor: number, soma?: number): Registro => ({
        id: c.id, titulo: c.loanRequest?.clientName || 'Cliente', detalhe: `${c.installmentsReleased}/3 liberadas`, quando: c.createdAt, situacao: getStatusLabel(c.status), valor: brl(valor), soma,
        evento: { familia: 'pedidos', id: c.loanRequestId, titulo: c.loanRequest?.clientName },
    });
    const avisoComissoes = selectedPartner && commissions.some(c => c.partnerId !== selectedPartner.id)
        ? 'As comissões na tela ainda são do parceiro aberto antes. Aguarde a consulta ou abra de novo.'
        : 'Se a consulta falhar, a tela mantém as comissões carregadas antes.';
    const origemDaComissao = (c: PartnerCommission): DaTela => ({
        titulo: `Comissão de ${c.loanRequest?.clientName || 'cliente'}`, valor: brl(c.totalCommission), definicao: 'Valor total da comissão desta indicação, liberado em três partes.', fonte: FONTE_COMISSOES, periodo: 'Posição de agora',
        campos: [['Situação', getStatusLabel(c.status)], ['Partes liberadas', `${c.installmentsReleased} de 3`], ['Já liberado', brl(c.commissionAmount)], ['Valor da solicitação', c.loanRequest ? brl(c.loanRequest.amount) : 'Indisponível'], ['Criada em', dataHora(c.createdAt)], ['Paga em', c.paidAt ? dataHora(c.paidAt) : null], ['Forma de pagamento', c.paymentMethod], ['Motivo do cancelamento', c.cancelReason]],
        registros: [
            { id: `pedido-${c.loanRequestId}`, titulo: 'Solicitação indicada', detalhe: c.loanRequest?.clientName, evento: { familia: 'pedidos', id: c.loanRequestId } },
            ...(c.contractId ? [{ id: `contrato-${c.contractId}`, titulo: 'Contrato', detalhe: c.loanRequest?.clientName, evento: { familia: 'contratos' as const, id: c.contractId } }] : []),
        ],
    });
    const origemDaParte = (c: PartnerCommission, n: 1 | 2 | 3): DaTela => {
        const parte = n === 1 ? 0.4 : 0.3, valor = [c.release1Amount, c.release2Amount, c.release3Amount][n - 1], quando = [c.release1At, c.release2At, c.release3At][n - 1];
        return {
            titulo: `${n}ª Recorrência (${parte * 100}%)`, valor: brl(valor || c.totalCommission * parte), definicao: `Parte da comissão liberada quando o cliente paga a ${n}ª recorrência.`, fonte: FONTE_COMISSOES, periodo: 'Posição de agora',
            aviso: valor ? undefined : `Estimativa: ${parte * 100}% do total da comissão. O sistema ainda não gravou o valor liberado desta parte.`,
            campos: [['Total da comissão', brl(c.totalCommission)], ['Percentual', `${parte * 100}%`], ['Liberada em', quando ? dataHora(quando) : 'Ainda não liberada'], ['Situação da comissão', getStatusLabel(c.status)]],
            registros: [registroComissao(c, c.totalCommission)],
        };
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-base-fundo flex items-center justify-center">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-acento"></div>
            </div>
        );
    }

    return (
        <div data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta">
            {/* Header */}
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-3">
                        <Handshake size={32} /> Parceiros Tubarão
                    </h1>
                    <p className="text-z-secundario text-sm mt-1">Gerenciamento de Representantes Comerciais</p>
                </div>
                <Button onClick={loadPartners} variant="secondary" className="bg-z-cartao border border-z-divisoria">
                    <RefreshCw size={16} className="mr-2" /> Atualizar
                </Button>
            </div>

            {/* Stats Cards */}
            <div data-tb-tour="admin.parceiros.totais" className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
                <div {...cartao('admin.parceiros.ativos', () => ({
                    titulo: 'Parceiros Ativos', valor: String(stats.totalPartners), definicao: 'Pessoas marcadas como parceiras agora.', fonte: FONTE, periodo: 'Posição de agora', exclui: ['Parceiros desativados.'], aviso: FALHA,
                    total: stats.totalPartners, registros: partners.map(p => registroParceiro(p, `${p._count?.referrals || 0} indicação(ões)`, 1)),
                }))} className="bg-gradient-to-br from-z-cartao to-z-poco-suave border border-z-divisoria rounded-2xl p-4">
                    <Users size={20} className="text-acento-marca mb-2" />
                    <p className="text-2xl font-bold">{stats.totalPartners}</p>
                    <p className="text-xs text-z-apagado">Parceiros Ativos</p>
                </div>
                <div {...cartao('admin.parceiros.comissoes', () => ({
                    titulo: 'Total Comissões', valor: brl(stats.totalCommissions || 0), definicao: 'Soma do que já foi liberado em todas as comissões. Não é o total combinado com os parceiros.', fonte: FONTE, periodo: 'Todo o histórico',
                    inclui: ['Comissões pendentes, parciais, pagas e canceladas, pelo valor já liberado.'], aviso: `${LIBERADO} ${FALHA}`,
                    total: stats.totalCommissions || 0, formatar: brl, registros: partners.map(p => registroParceiro(p, brl(p.totalEarned || 0), p.totalEarned || 0)),
                }))} className="bg-gradient-to-br from-z-cartao to-z-poco-suave border border-z-divisoria rounded-2xl p-4">
                    <DollarSign size={20} className="text-sinal-emerald-400 mb-2" />
                    <p className="text-2xl font-bold text-sinal-emerald-400">R$ {(stats.totalCommissions || 0).toLocaleString()}</p>
                    <p className="text-xs text-z-apagado">Total Comissões</p>
                </div>
                <div {...cartao('admin.parceiros.pago', () => ({
                    titulo: 'Total Pago', valor: brl(stats.totalPaid || 0), definicao: 'Soma do valor liberado das comissões com situação paga.', fonte: FONTE, periodo: 'Todo o histórico',
                    inclui: ['Comissões com situação paga.'], exclui: ['Partes já liberadas de comissões parciais.'], aviso: `${PAGA_SOZINHA} ${LIBERADO} ${FALHA}`,
                    total: stats.totalPaid || 0, formatar: brl, registros: partners.map(p => registroParceiro(p, brl(p.totalPaid || 0), p.totalPaid || 0)),
                }))} className="bg-gradient-to-br from-z-cartao to-z-poco-suave border border-z-divisoria rounded-2xl p-4">
                    <CheckCircle size={20} className="text-sinal-green-400 mb-2" />
                    <p className="text-2xl font-bold text-sinal-green-400">R$ {(stats.totalPaid || 0).toLocaleString()}</p>
                    <p className="text-xs text-z-apagado">Total Pago</p>
                </div>
                <div {...cartao('admin.parceiros.pendente', () => ({
                    titulo: 'Pendente', valor: brl(stats.totalPending || 0), definicao: 'Soma do valor já liberado das comissões pendentes e parciais, ainda não marcadas como pagas.', fonte: FONTE, periodo: 'Posição de agora',
                    inclui: ['Comissões pendentes e parciais, pelo valor já liberado.'], exclui: ['Partes que ainda dependem de pagamento do cliente.'], aviso: `${LIBERADO} O card Pendente dentro do parceiro usa outra conta: o que falta liberar. ${FALHA}`,
                    total: stats.totalPending || 0, formatar: brl, registros: partners.map(p => registroParceiro(p, brl(p.totalPending || 0), p.totalPending || 0)),
                }))} className="bg-gradient-to-br from-z-cartao to-z-poco-suave border border-z-divisoria rounded-2xl p-4">
                    <Clock size={20} className="text-sinal-yellow-400 mb-2" />
                    <p className="text-2xl font-bold text-sinal-yellow-400">R$ {(stats.totalPending || 0).toLocaleString()}</p>
                    <p className="text-xs text-z-apagado">Pendente</p>
                </div>
                <div {...cartao('admin.parceiros.score', () => ({
                    titulo: 'Score Médio', valor: (stats.averageScore || 0).toFixed(1), definicao: 'Soma dos scores dividida pela quantidade de parceiros ativos.', fonte: FONTE, periodo: 'Posição de agora', inclui: ['Parceiros com score zero também entram na média.'],
                    aviso: `A escala do score não é uniforme: o parceiro ativado começa com 50, mas depois da primeira liberação o sistema grava no score o valor liberado em reais. ${FALHA}`,
                    campos: [['Soma dos scores', partners.reduce((s, p) => s + (p.partnerScore || 0), 0)], ['Parceiros', partners.length]], registros: partners.map(p => registroParceiro(p, `Score ${p.partnerScore || 0}`)),
                }))} className="bg-gradient-to-br from-z-cartao to-z-poco-suave border border-z-divisoria rounded-2xl p-4">
                    <Award size={20} className="text-sinal-purple-400 mb-2" />
                    <p className="text-2xl font-bold text-sinal-purple-400">{(stats.averageScore || 0).toFixed(1)}</p>
                    <p className="text-xs text-z-apagado">Score Médio</p>
                </div>
            </div>

            {/* Search */}
            <div data-tb-tour="admin.parceiros.busca" className="mb-6">
                <div className="relative">
                    <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-z-apagado" />
                    <input
                        type="text"
                        value={searchTerm}
                        onChange={e => setSearchTerm(e.target.value)}
                        placeholder="Buscar parceiros por nome ou email..."
                        className="w-full bg-z-cartao border border-z-campo-800 rounded-xl pl-12 pr-4 py-3 text-tinta placeholder-z-apagado focus:border-acento-foco outline-none"
                    />
                </div>
            </div>

            {/* Partners List */}
            <div data-tb-tour="admin.parceiros.lista" className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden shadow-xl">
                <div className="overflow-x-auto">
                    <table className="w-full text-left min-w-[700px]">
                        <thead className="bg-z-poco-suave text-z-secundario">
                            <tr>
                                <th className="p-4 font-medium">Parceiro</th>
                                <th className="p-4 font-medium">Código</th>
                                <th className="p-4 font-medium">Indicações</th>
                                <th className="p-4 font-medium">Comissões</th>
                                <th className="p-4 font-medium">Score</th>
                                <th className="p-4 font-medium">Status</th>
                                <th className="p-4 font-medium">Ações</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-z-divisoria">
                            {filteredPartners.length === 0 ? (
                                <tr>
                                    <td colSpan={7} className="p-8 text-center text-z-apagado">
                                        <Users className="mx-auto mb-3 opacity-30" size={48} />
                                        <p>Nenhum parceiro encontrado.</p>
                                        <p className="text-xs mt-1">Para cadastrar um parceiro, edite o perfil do cliente e ative a flag "Parceiro".</p>
                                    </td>
                                </tr>
                            ) : (
                                filteredPartners.map(partner => (
                                    <tr key={partner.id} {...corpo('admin.parceiros.linha', () => origemDoParceiro(partner))} className="hover:bg-z-apoio/50 transition-colors">
                                        <td className="p-4">
                                            <div className="font-medium text-tinta">{partner.name}</div>
                                            <div className="text-xs text-z-apagado">{partner.email}</div>
                                            {partner.phone && <div className="text-xs text-z-sutil">{partner.phone}</div>}
                                        </td>
                                        <td className="p-4">
                                            <span className="font-mono text-acento-ouro bg-acento-ouro/10 px-2 py-1 rounded text-sm">
                                                {partner.referralCode || '—'}
                                            </span>
                                        </td>
                                        <td className="p-4">
                                            <span className="text-tinta font-bold">{partner._count?.referrals || 0}</span>
                                        </td>
                                        <td className="p-4">
                                            <div className="text-sinal-emerald-400 font-bold text-sm">
                                                R$ {(partner.totalEarned || 0).toLocaleString()}
                                            </div>
                                            {(partner.totalPending || 0) > 0 && (
                                                <div className="text-sinal-yellow-400 text-xs">
                                                    + R$ {(partner.totalPending || 0).toLocaleString()} pendente
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-4">
                                            <div className="flex items-center gap-2">
                                                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${(partner.partnerScore || 0) >= 80 ? 'bg-sinal-green-900/50 text-sinal-green-400' :
                                                    (partner.partnerScore || 0) >= 50 ? 'bg-sinal-yellow-900/50 text-sinal-yellow-400' :
                                                        'bg-sinal-red-900/50 text-sinal-red-400'
                                                    }`}>
                                                    {partner.partnerScore || 0}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="p-4">
                                            <span className={`px-2 py-1 rounded-full text-xs font-bold ${partner.isPartner ? 'bg-sinal-emerald-900/30 text-sinal-emerald-400' : 'bg-z-apoio text-z-apagado'
                                                }`}>
                                                {partner.isPartner ? '✅ Ativo' : '❌ Inativo'}
                                            </span>
                                        </td>
                                        <td className="p-4 flex gap-2">
                                            <Button variant="secondary" size="sm" className="py-1 px-3" onClick={() => {
                                                setSelectedPartner(partner);
                                                loadPartnerCommissions(partner.id);
                                            }}>
                                                <Eye size={14} className="mr-1" /> Ver
                                            </Button>
                                            <Button
                                                variant={partner.isPartner ? 'danger' : 'gold'}
                                                size="sm"
                                                className={`py-1 px-3 ${!partner.isPartner ? 'bg-sinal-emerald-600 hover:bg-sinal-emerald-700' : ''}`}
                                                onClick={() => togglePartnerStatus(partner.id, !partner.isPartner)}
                                            >
                                                {partner.isPartner ? 'Desativar' : 'Ativar'}
                                            </Button>
                                            <VerDetalhes chave="admin.parceiros.linha" origem={() => origemDoParceiro(partner)} rotulo={partner.name} className="shrink-0" />
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Partner Detail Modal */}
            {selectedPartner && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-hidden flex flex-col shadow-2xl animate-in fade-in zoom-in duration-200">
                        {/* Modal Header */}
                        <div className="flex justify-between items-center p-6 border-b border-z-divisoria bg-z-poco-suave">
                            <div>
                                <h2 className="text-xl font-bold text-tinta flex items-center gap-2">
                                    <Handshake size={24} className="text-acento-marca" />
                                    {selectedPartner.name}
                                </h2>
                                <p className="text-z-secundario text-sm mt-1">
                                    Código: <span className="text-acento-ouro font-mono">{selectedPartner.referralCode || 'N/A'}</span>
                                    {' '}• Score: <span className="text-tinta font-bold">{selectedPartner.partnerScore || 0}</span>
                                </p>
                            </div>
                            <button onClick={() => setSelectedPartner(null)} className="p-2 hover:bg-z-apoio rounded-full text-z-apagado hover:text-tinta">
                                <XCircle size={24} />
                            </button>
                        </div>

                        {/* Modal Content */}
                        <div className="flex-1 overflow-y-auto p-6 space-y-6">
                            {/* Stats Row */}
                            <div className="grid grid-cols-4 gap-4">
                                <div {...cartao('admin.parceiro.indicacoes', () => ({
                                    titulo: 'Indicações', valor: String(selectedPartner._count?.referrals || 0), definicao: 'Solicitações enviadas com a indicação deste parceiro.', fonte: FONTE, periodo: 'Todo o histórico', inclui: ['Solicitações em qualquer situação.'],
                                    aviso: 'A lista de solicitações indicadas não é carregada nesta tela. As que geraram comissão aparecem no card Comissões.',
                                    campos: [['Parceiro', selectedPartner.name], ['Código de indicação', selectedPartner.referralCode || 'Não gerado']],
                                }))} className="bg-base-poco rounded-xl p-4 border border-z-divisoria">
                                    <p className="text-xs text-z-apagado">Indicações</p>
                                    <p className="text-xl font-bold text-tinta">{selectedPartner._count?.referrals || 0}</p>
                                </div>
                                <div {...cartao('admin.parceiro.comissoes', () => ({
                                    titulo: 'Comissões', valor: String(commissions.length), definicao: 'Quantidade de comissões registradas para o parceiro, em qualquer situação.', fonte: FONTE_COMISSOES, periodo: 'Todo o histórico', aviso: avisoComissoes,
                                    total: commissions.length, registros: commissions.map(c => registroComissao(c, c.totalCommission, 1)),
                                }))} className="bg-base-poco rounded-xl p-4 border border-z-divisoria">
                                    <p className="text-xs text-z-apagado">Comissões</p>
                                    <p className="text-xl font-bold text-acento-ouro">{commissions.length}</p>
                                </div>
                                <div {...cartao('admin.parceiro.pago', () => {
                                    const pagas = commissions.filter(c => c.status === 'PAID'), total = pagas.reduce((s, c) => s + c.totalCommission, 0);
                                    return { titulo: 'Total Pago', valor: brl(total), definicao: 'Soma do valor total das comissões marcadas como pagas.', fonte: FONTE_COMISSOES, periodo: 'Todo o histórico', exclui: ['Partes liberadas de comissões ainda não pagas.'],
                                        aviso: `${PAGA_SOZINHA} Aqui entra o valor total da comissão. O card Total Pago da tela principal soma o valor liberado, e os dois podem divergir. ${avisoComissoes}`, total, formatar: brl, registros: pagas.map(c => registroComissao(c, c.totalCommission, c.totalCommission)) };
                                })} className="bg-base-poco rounded-xl p-4 border border-z-divisoria">
                                    <p className="text-xs text-z-apagado">Total Pago</p>
                                    <p className="text-xl font-bold text-sinal-green-400">
                                        R$ {commissions.filter(c => c.status === 'PAID').reduce((s, c) => s + c.totalCommission, 0).toLocaleString()}
                                    </p>
                                </div>
                                <div {...cartao('admin.parceiro.pendente', () => {
                                    const abertas = commissions.filter(c => c.status !== 'PAID' && c.status !== 'CANCELLED'), total = abertas.reduce((s, c) => s + saldoDaComissao(c), 0);
                                    return { titulo: 'Pendente', valor: brl(total), definicao: 'Valor total das comissões em aberto menos as partes já liberadas.', fonte: FONTE_COMISSOES, periodo: 'Posição de agora', exclui: ['Comissões pagas e canceladas.'],
                                        aviso: `Mostra o que falta liberar. O card Pendente da tela principal mostra o que já foi liberado e não foi pago. ${avisoComissoes}`, total, formatar: brl, registros: abertas.map(c => registroComissao(c, saldoDaComissao(c), saldoDaComissao(c))) };
                                })} className="bg-base-poco rounded-xl p-4 border border-z-divisoria">
                                    <p className="text-xs text-z-apagado">Pendente</p>
                                    <p className="text-xl font-bold text-sinal-yellow-400">
                                        R$ {commissions.filter(c => c.status !== 'PAID' && c.status !== 'CANCELLED').reduce((s, c) => s + (c.totalCommission - (c.release1Amount || 0) - (c.release2Amount || 0) - (c.release3Amount || 0)), 0).toLocaleString()}
                                    </p>
                                </div>
                            </div>

                            {/* Commissions Filter */}
                            <div className="flex gap-2">
                                {['ALL', 'PENDING', 'PARTIAL', 'PAID', 'CANCELLED'].map(s => (
                                    <button
                                        key={s}
                                        onClick={() => setFilterStatus(s)}
                                        className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${filterStatus === s ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-secundario hover:text-tinta'
                                            }`}
                                    >
                                        {s === 'ALL' ? 'Todas' : getStatusLabel(s)}
                                    </button>
                                ))}
                            </div>

                            {/* Commissions Table */}
                            <div className="space-y-3">
                                <h3 className="text-sm font-bold text-acento-ouro uppercase tracking-wide">Comissões</h3>
                                {commissions.length === 0 ? (
                                    <div className="text-center py-8 text-z-apagado">
                                        <Wallet className="mx-auto mb-2 opacity-30" size={40} />
                                        <p>Nenhuma comissão registrada.</p>
                                    </div>
                                ) : (
                                    commissions
                                        .filter(c => filterStatus === 'ALL' || c.status === filterStatus)
                                        .map(commission => (
                                            <div key={commission.id} {...corpo('admin.parceiro.comissao', () => origemDaComissao(commission))} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                                <div className="flex justify-between items-start mb-3">
                                                    <div>
                                                        <p className="font-bold text-tinta">{commission.loanRequest?.clientName || 'Cliente'}</p>
                                                        <p className="text-xs text-z-apagado">
                                                            {commission.loanRequest?.profileType || 'N/A'} • R$ {(commission.loanRequest?.amount || 0).toLocaleString()}
                                                        </p>
                                                        <VerDetalhes chave="admin.parceiro.comissao" origem={() => origemDaComissao(commission)} rotulo={`comissão de ${commission.loanRequest?.clientName || 'cliente'}`} className="-ml-2" />
                                                    </div>
                                                    <span className={`px-2 py-1 rounded-full text-xs font-bold border ${getStatusColor(commission.status)}`}>
                                                        {getStatusLabel(commission.status)}
                                                    </span>
                                                </div>

                                                {/* Release Progress */}
                                                <div className="grid grid-cols-3 gap-2 mb-3">
                                                    <div {...cartao('admin.parceiro.parte_1', () => origemDaParte(commission, 1))} className={`p-2 rounded-lg text-center border ${commission.release1At? 'bg-sinal-green-900/20 border-sinal-green-700/30' : 'bg-z-cartao border-z-borda/30'}`}>
                                                        <p className="text-[10px] text-z-secundario">1ª Recorrência (40%)</p>
                                                        <p className={`text-sm font-bold ${commission.release1At ? 'text-sinal-green-400' : 'text-z-apagado'}`}>
                                                            R$ {(commission.release1Amount || (commission.totalCommission * 0.4)).toFixed(0)}
                                                        </p>
                                                        {commission.release1At && <p className="text-[9px] text-sinal-green-600">✓ {new Date(commission.release1At).toLocaleDateString('pt-BR')}</p>}
                                                    </div>
                                                    <div {...cartao('admin.parceiro.parte_2', () => origemDaParte(commission, 2))} className={`p-2 rounded-lg text-center border ${commission.release2At? 'bg-sinal-green-900/20 border-sinal-green-700/30' : 'bg-z-cartao border-z-borda/30'}`}>
                                                        <p className="text-[10px] text-z-secundario">2ª Recorrência (30%)</p>
                                                        <p className={`text-sm font-bold ${commission.release2At ? 'text-sinal-green-400' : 'text-z-apagado'}`}>
                                                            R$ {(commission.release2Amount || (commission.totalCommission * 0.3)).toFixed(0)}
                                                        </p>
                                                        {commission.release2At && <p className="text-[9px] text-sinal-green-600">✓ {new Date(commission.release2At).toLocaleDateString('pt-BR')}</p>}
                                                    </div>
                                                    <div {...cartao('admin.parceiro.parte_3', () => origemDaParte(commission, 3))} className={`p-2 rounded-lg text-center border ${commission.release3At? 'bg-sinal-green-900/20 border-sinal-green-700/30' : 'bg-z-cartao border-z-borda/30'}`}>
                                                        <p className="text-[10px] text-z-secundario">3ª Recorrência (30%)</p>
                                                        <p className={`text-sm font-bold ${commission.release3At ? 'text-sinal-green-400' : 'text-z-apagado'}`}>
                                                            R$ {(commission.release3Amount || (commission.totalCommission * 0.3)).toFixed(0)}
                                                        </p>
                                                        {commission.release3At && <p className="text-[9px] text-sinal-green-600">✓ {new Date(commission.release3At).toLocaleDateString('pt-BR')}</p>}
                                                    </div>
                                                </div>

                                                {/* Total and Pay Button */}
                                                <div className="flex justify-between items-center pt-2 border-t border-z-divisoria">
                                                    <div>
                                                        <span className="text-xs text-z-apagado">Total: </span>
                                                        <span className="font-bold text-acento-ouro">R$ {commission.totalCommission.toFixed(2)}</span>
                                                        <span className="text-xs text-z-sutil ml-2">
                                                            ({commission.installmentsReleased}/3 liberadas)
                                                        </span>
                                                    </div>
                                                    {commission.status !== 'PAID' && commission.status !== 'CANCELLED' && (
                                                        <>
                                                            {payingCommission === commission.id ? (
                                                                <div className="flex items-center gap-2">
                                                                    <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)}
                                                                        className="bg-z-apoio border border-z-campo-700 rounded px-2 py-1 text-tinta text-xs">
                                                                        <option value="PIX">PIX</option>
                                                                        <option value="TED">TED</option>
                                                                        <option value="CASH">Dinheiro</option>
                                                                    </select>
                                                                    <input
                                                                        value={paymentReference}
                                                                        onChange={e => setPaymentReference(e.target.value)}
                                                                        placeholder="Ref. (opcional)"
                                                                        className="bg-z-apoio border border-z-campo-700 rounded px-2 py-1 text-tinta text-xs w-28"
                                                                    />
                                                                    <Button size="sm" className="bg-sinal-green-600 hover:bg-sinal-green-700 py-1 px-2 text-xs" onClick={() => markCommissionPaid(commission.id)}>
                                                                        ✓ Pagar
                                                                    </Button>
                                                                    <button onClick={() => setPayingCommission(null)} className="text-z-apagado hover:text-tinta text-xs">✕</button>
                                                                </div>
                                                            ) : (
                                                                <Button size="sm" variant="secondary" className="py-1 px-3 text-xs" onClick={() => setPayingCommission(commission.id)}>
                                                                    <Wallet size={12} className="mr-1" /> Marcar Pago
                                                                </Button>
                                                            )}
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                        ))
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
