import { recurrenceCount } from '../../utils/recurrence';
// ⭐ Score & Renegotiation - Score de clientes e simulador de renegociação
import React, { useState, useEffect } from 'react';
import { Star, TrendingUp, TrendingDown, Calculator, RefreshCw, Users, AlertTriangle, CheckCircle, Zap, Target, DollarSign, Percent, Clock, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { scoreService, renegotiationService } from '../../services/adminService';
import { apiService } from '../../services/apiService';
import { ClientScore, RenegotiationProposal, Customer, Loan } from '../../types';
import { useToast } from '../../components/Toast';
import { cartao, corpo, evento, brl, dia, dataHora, type DaTela } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

export const ScorePage: React.FC = () => {
    const { addToast } = useToast();
    const [activeTab, setActiveTab] = useState<'scores' | 'simulator' | 'proposals'>('scores');
    const [customers, setCustomers] = useState<Customer[]>([]);
    const [loans, setLoans] = useState<Loan[]>([]);
    const [scores, setScores] = useState<ClientScore[]>([]);
    const [proposals, setProposals] = useState<RenegotiationProposal[]>([]);
    const [isCalculating, setIsCalculating] = useState(false);

    // Simulator state
    const [selectedCustomerId, setSelectedCustomerId] = useState('');
    const [selectedLoanId, setSelectedLoanId] = useState('');
    const [discountPercent, setDiscountPercent] = useState(10);
    const [newInstallments, setNewInstallments] = useState(12);
    const [interestRate, setInterestRate] = useState(5);
    const [simulationResult, setSimulationResult] = useState<RenegotiationProposal | null>(null);

    useEffect(() => {
        loadData();
    }, []);

    const loadData = async () => {
        const [customersData, loansData] = await Promise.all([
            apiService.getCustomers(),
            apiService.getClientLoans()
        ]);
        setCustomers(customersData);
        setLoans(loansData);
        setScores(scoreService.getAllScores());
        setProposals(renegotiationService.getAll());
    };

    const handleCalculateAllScores = async () => {
        setIsCalculating(true);
        for (const customer of customers) {
            const customerLoans = loans.filter(l => l.id.startsWith(customer.id));
            scoreService.calculate(customer, customerLoans);
        }
        setScores(scoreService.getAllScores());
        setIsCalculating(false);
        addToast(`Scores calculados para ${customers.length} clientes`, 'success');
    };

    const handleSimulate = () => {
        if (!selectedCustomerId || !selectedLoanId) {
            addToast('Selecione cliente e empréstimo', 'warning');
            return;
        }

        const customer = customers.find(c => c.id === selectedCustomerId);
        const loan = loans.find(l => l.id === selectedLoanId);

        if (!customer || !loan) return;

        const proposal = renegotiationService.calculateProposal(
            customer,
            loan,
            discountPercent,
            newInstallments,
            interestRate
        );

        setSimulationResult(proposal);
    };

    const handleSaveProposal = () => {
        if (!simulationResult) return;
        renegotiationService.save(simulationResult);
        addToast('Proposta salva com sucesso!', 'success');
        setSimulationResult(null);
        loadData();
    };

    const getScoreColor = (level: ClientScore['level']) => {
        const colors: Record<ClientScore['level'], string> = {
            EXCELLENT: 'text-sinal-green-400 bg-sinal-green-900/30',
            GOOD: 'text-sinal-blue-400 bg-sinal-blue-900/30',
            REGULAR: 'text-sinal-yellow-400 bg-sinal-yellow-900/30',
            BAD: 'text-sinal-orange-400 bg-sinal-orange-900/30',
            CRITICAL: 'text-sinal-red-400 bg-sinal-red-900/30'
        };
        return colors[level];
    };

    const getScoreLabel = (level: ClientScore['level']) => {
        const labels: Record<ClientScore['level'], string> = {
            EXCELLENT: 'Excelente',
            GOOD: 'Bom',
            REGULAR: 'Regular',
            BAD: 'Ruim',
            CRITICAL: 'Crítico'
        };
        return labels[level];
    };

    const customerLoans = selectedCustomerId
        ? loans.filter(l => l.id.startsWith(selectedCustomerId))
        : [];

    // Detalhe dos cards: a mesma lista e a mesma conta que a tela usa.
    const FONTE_SCORE = 'Conta feita neste navegador com os clientes (GET /customers)';
    const AVISO_SCORE = 'O score existe só neste navegador, depois de "Recalcular Todos". A conta não encontra os contratos do cliente, por isso não mede pagamentos nem atrasos reais.';
    const nomeDoCliente = (id: string) => customers.find(c => c.id === id)?.name || 'Cliente não encontrado';
    const detalheDoNivel = (level: ClientScore['level']): DaTela => {
        const lista = scores.filter(s => s.level === level);
        return {
            titulo: `Score ${getScoreLabel(level).toLowerCase()}`, valor: String(lista.length), definicao: 'Clientes cujo último score calculado ficou neste nível.', fonte: FONTE_SCORE,
            periodo: 'Último cálculo feito neste navegador', aviso: AVISO_SCORE, total: lista.length,
            registros: lista.map(s => ({ id: s.customerId, titulo: nomeDoCliente(s.customerId), quando: s.lastUpdate, valor: String(s.score), soma: 1, evento: { familia: 'clientes' as const, id: s.customerId } }))
        };
    };
    const detalheDoScore = (s: ClientScore): DaTela => ({
        titulo: `Score de ${nomeDoCliente(s.customerId)}`, valor: String(s.score), fonte: FONTE_SCORE, periodo: `Calculado em ${dataHora(s.lastUpdate)}`,
        definicao: 'Nota de 0 a 1000. Parte de 500 e soma ou tira pontos por pagamentos, atrasos, tempo de cadastro e contratos ativos.',
        aviso: `${AVISO_SCORE} O limite sugerido é uma tabela fixa por nível.`,
        campos: [
            ['Nível', getScoreLabel(s.level)], ['Meses de cadastro', s.factors.relationshipMonths], ['Contratos ativos no cadastro', s.factors.activeLoans],
            ['Contratos encontrados pela conta', s.factors.totalLoans],
            ['Pagas em dia / pagas', s.factors.totalLoans ? `${s.factors.onTimePayments} / ${s.factors.paymentHistory}` : 'Indisponível'],
            ['Atrasos', s.factors.totalLoans ? s.factors.latePayments : 'Indisponível'], ['Limite sugerido', brl(s.suggestedLimit)]
        ],
        registros: [{ id: s.customerId, titulo: nomeDoCliente(s.customerId), detalhe: 'Ficha do cliente', evento: { familia: 'clientes', id: s.customerId } }]
    });
    const ROTULO_PROPOSTA: Record<string, string> = { PENDING: 'Pendente', ACCEPTED: 'Aceita', REJECTED: 'Rejeitada', EXPIRED: 'Expirada' };
    const vinculosDaProposta = (p: RenegotiationProposal) => [
        { id: p.customerId, titulo: p.customerName, detalhe: 'Cliente', evento: { familia: 'clientes' as const, id: p.customerId } },
        { id: p.originalLoanId, titulo: `Contrato final ${p.originalLoanId.slice(-4)}`, detalhe: 'Contrato de origem', valor: brl(p.originalAmount), evento: { familia: 'contratos' as const, id: p.originalLoanId } }
    ];
    const camposDaProposta = (p: RenegotiationProposal): [string, string | number][] => [
        ['Dívida original', brl(p.remainingAmount)], ['Desconto', `${brl(p.proposal.discount)} (${p.proposal.discountPercent}%)`], ['Nova dívida', brl(p.proposal.newAmount)],
        ['Novas recorrências', `${recurrenceCount(p.proposal.newInstallments)} de ${brl(p.proposal.newInstallmentValue)}`], ['Juros digitados', `${p.proposal.interestRate}%`], ['Dias em atraso', p.daysOverdue]
    ];
    const daSimulacao = (p: RenegotiationProposal, titulo: string, valor: string, definicao: string, aviso?: string): DaTela => ({
        titulo, valor, definicao, fonte: 'Simulação feita neste navegador com o contrato escolhido (GET /loans)', periodo: 'Simulação atual', aviso, campos: camposDaProposta(p), registros: vinculosDaProposta(p)
    });
    const SEM_JUROS = 'A taxa de juros digitada não entra na conta.';
    const detalheDaProposta = (p: RenegotiationProposal): DaTela => ({
        titulo: `Proposta para ${p.customerName}`, valor: brl(p.proposal.newAmount), definicao: 'Nova dívida proposta depois do desconto.', fonte: 'Propostas salvas neste navegador', periodo: `Criada em ${dataHora(p.createdAt)}`,
        aviso: `A proposta existe só no navegador de quem criou e não muda para Expirada sozinha. ${SEM_JUROS}`,
        campos: [['Situação', ROTULO_PROPOSTA[p.status] || p.status], ['Válida até', dia(p.expiresAt)], ...camposDaProposta(p)], registros: vinculosDaProposta(p)
    });

    return (
        <div data-tb-ctx={`admin.score.${activeTab}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                    <Star size={32} /> Score & Renegociação
                </h1>
                {activeTab === 'scores' && (
                    <Button onClick={handleCalculateAllScores} isLoading={isCalculating}>
                        <RefreshCw size={18} /> Recalcular Todos
                    </Button>
                )}
            </div>

            {/* Tabs */}
            <div data-tb-tour="admin.score.abas" data-ui="tabs" className="flex gap-2 mb-8 bg-z-cartao/50 p-1 rounded-xl w-fit border border-z-divisoria">
                {(['scores', 'simulator', 'proposals'] as const).map(tab => (
                    <button
                        key={tab}
                        onClick={() => setActiveTab(tab)}
                        className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${activeTab === tab ? 'bg-acento text-base-sobre-destaque' : 'text-z-secundario hover:text-tinta'
                            }`}
                    >
                        {tab === 'scores' ? 'Scores' : tab === 'simulator' ? 'Simulador' : 'Propostas'}
                    </button>
                ))}
            </div>

            {activeTab === 'scores' && (
                <>
                    {/* Score Distribution */}
                    <div data-tb-tour="admin.score.niveis" className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
                        {(['EXCELLENT', 'GOOD', 'REGULAR', 'BAD', 'CRITICAL'] as const).map(level => (
                            <div key={level} {...cartao(`admin.score.nivel_${level.toLowerCase()}`, () => detalheDoNivel(level))} className={`rounded-xl p-4 ${getScoreColor(level)}`}>
                                <p className="text-sm opacity-70">{getScoreLabel(level)}</p>
                                <p className="text-2xl font-bold">{scores.filter(s => s.level === level).length}</p>
                            </div>
                        ))}
                    </div>

                    {/* Score List */}
                    <div data-tb-tour="admin.score.lista" className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                        <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto">
                            <table className="w-full">
                                <thead>
                                    <tr className="border-b border-z-divisoria bg-z-apoio/50">
                                        <th className="text-left py-4 px-6 text-z-secundario font-medium">Cliente</th>
                                        <th className="text-center py-4 px-6 text-z-secundario font-medium">Score</th>
                                        <th className="text-center py-4 px-6 text-z-secundario font-medium">Nível</th>
                                        <th className="text-center py-4 px-6 text-z-secundario font-medium">Pagamentos</th>
                                        <th className="text-center py-4 px-6 text-z-secundario font-medium">Atrasos</th>
                                        <th className="text-right py-4 px-6 text-z-secundario font-medium">Limite Sugerido</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {scores.length === 0 ? (
                                        <tr>
                                            <td colSpan={6} className="text-center py-12 text-z-apagado">
                                                <Star size={48} className="mx-auto mb-4 opacity-50" />
                                                <p>Clique em "Recalcular Todos" para gerar os scores</p>
                                            </td>
                                        </tr>
                                    ) : (
                                        scores.sort((a, b) => b.score - a.score).map(score => {
                                            const customer = customers.find(c => c.id === score.customerId);
                                            return (
                                                <tr key={score.customerId} {...corpo('admin.score.cliente', () => detalheDoScore(score))} className="border-b border-z-divisoria/50 hover:bg-z-apoio/30">
                                                    <td className="py-4 px-6">
                                                        <p className="font-bold text-tinta">{customer?.name || 'N/A'}</p>
                                                        <p className="text-xs text-z-apagado">{score.factors.relationshipMonths} meses de relacionamento</p>
                                                        <VerDetalhes chave="admin.score.cliente" origem={() => detalheDoScore(score)} rotulo={`score de ${customer?.name || 'cliente'}`} className="-ml-2" />
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        <div className="inline-flex items-center gap-2">
                                                            <div className="w-16 h-2 bg-z-apoio rounded-full overflow-hidden">
                                                                <div
                                                                    className={`h-full ${score.level === 'EXCELLENT' ? 'bg-green-400' :
                                                                        score.level === 'GOOD' ? 'bg-blue-400' :
                                                                            score.level === 'REGULAR' ? 'bg-yellow-400' :
                                                                                score.level === 'BAD' ? 'bg-orange-400' : 'bg-red-400'}`}
                                                                    style={{ width: `${score.score / 10}%` }}
                                                                />
                                                            </div>
                                                            <span className="font-bold text-tinta">{score.score}</span>
                                                        </div>
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        <span className={`text-xs px-3 py-1 rounded-full ${getScoreColor(score.level)}`}>
                                                            {getScoreLabel(score.level)}
                                                        </span>
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        {score.factors.totalLoans ? <>
                                                            <span className="text-sinal-green-400">{score.factors.onTimePayments}</span>
                                                            <span className="text-z-apagado"> / </span>
                                                            <span className="text-tinta">{score.factors.paymentHistory}</span>
                                                        </> : <span className="text-z-apagado">Indisponível</span>}
                                                    </td>
                                                    <td className="py-4 px-6 text-center">
                                                        {!score.factors.totalLoans ? (
                                                            <span className="text-z-apagado">Indisponível</span>
                                                        ) : score.factors.latePayments > 0 ? (
                                                            <span className="text-sinal-red-400">{score.factors.latePayments}</span>
                                                        ) : (
                                                            <CheckCircle className="text-sinal-green-400 mx-auto" size={18} />
                                                        )}
                                                    </td>
                                                    <td className="py-4 px-6 text-right font-bold text-acento-ouro">
                                                        R$ {score.suggestedLimit.toLocaleString()}
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            )}

            {activeTab === 'simulator' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                    {/* Simulator Form */}
                    <div data-tb-tour="admin.score.dados" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h2 className="text-xl font-bold text-tinta mb-6 flex items-center gap-2">
                            <Calculator size={24} className="text-acento-marca" />
                            Simulador de Renegociação
                        </h2>

                        <div className="space-y-6">
                            <div>
                                <label className="block text-sm text-z-secundario mb-2">Cliente</label>
                                <select
                                    value={selectedCustomerId}
                                    onChange={(e) => { setSelectedCustomerId(e.target.value); setSelectedLoanId(''); }}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                >
                                    <option value="">Selecione um cliente</option>
                                    {customers.filter(c => c.totalDebt > 0).map(c => (
                                        <option key={c.id} value={c.id}>{c.name} - Dívida: R$ {c.totalDebt.toLocaleString()}</option>
                                    ))}
                                </select>
                            </div>

                            {selectedCustomerId && (
                                <div>
                                    <label className="block text-sm text-z-secundario mb-2">Empréstimo</label>
                                    <select
                                        value={selectedLoanId}
                                        onChange={(e) => setSelectedLoanId(e.target.value)}
                                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                    >
                                        <option value="">Selecione um empréstimo</option>
                                        {customerLoans.map(l => (
                                            <option key={l.id} value={l.id}>
                                                R$ {l.amount.toLocaleString()} - Restante: R$ {l.remainingAmount.toLocaleString()}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="grid grid-cols-3 gap-4">
                                <div>
                                    <label className="block text-sm text-z-secundario mb-2">Desconto (%)</label>
                                    <input
                                        type="number"
                                        value={discountPercent}
                                        onChange={(e) => setDiscountPercent(Number(e.target.value))}
                                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                        min={0}
                                        max={50}
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm text-z-secundario mb-2">Recorrências</label>
                                    <input
                                        type="number"
                                        value={newInstallments}
                                        onChange={(e) => setNewInstallments(Number(e.target.value))}
                                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                        min={1}
                                        max={48}
                                    />
                                </div>
                                <div>
                                    <label className="block text-sm text-z-secundario mb-2">Juros (%)</label>
                                    <input
                                        type="number"
                                        value={interestRate}
                                        onChange={(e) => setInterestRate(Number(e.target.value))}
                                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                        min={0}
                                        step={0.5}
                                    />
                                </div>
                            </div>

                            <Button onClick={handleSimulate} className="w-full">
                                <Zap size={18} /> Simular Proposta
                            </Button>
                        </div>
                    </div>

                    {/* Simulation Result */}
                    <div data-tb-tour="admin.score.resultado" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h2 className="text-xl font-bold text-tinta mb-6 flex items-center gap-2">
                            <Target size={24} className="text-acento-marca" />
                            Resultado da Simulação
                        </h2>

                        {!simulationResult ? (
                            <div className="text-center py-12 text-z-apagado">
                                <Calculator size={48} className="mx-auto mb-4 opacity-50" />
                                <p>Preencha os dados e clique em "Simular"</p>
                            </div>
                        ) : (
                            <div className="space-y-6">
                                <div {...cartao('admin.score.simulacao_cliente', evento('clientes', simulationResult.customerId, simulationResult.customerName))} className="bg-base-poco rounded-xl p-4">
                                    <p className="text-z-secundario text-sm">Cliente</p>
                                    <p className="text-xl font-bold text-tinta">{simulationResult.customerName}</p>
                                    <p className="text-sm text-sinal-red-400">{simulationResult.daysOverdue} dias em atraso</p>
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div {...cartao('admin.score.simulacao_divida', () => daSimulacao(simulationResult, 'Dívida original', brl(simulationResult.remainingAmount), 'Saldo que resta no contrato escolhido, antes do desconto.'))} className="bg-base-poco rounded-xl p-4">
                                        <p className="text-z-secundario text-sm">Dívida Original</p>
                                        <p className="text-xl font-bold text-tinta line-through">
                                            R$ {simulationResult.remainingAmount.toLocaleString()}
                                        </p>
                                    </div>
                                    <div {...cartao('admin.score.simulacao_nova_divida', () => daSimulacao(simulationResult, 'Nova dívida', brl(simulationResult.proposal.newAmount), 'Dívida original menos o desconto.', SEM_JUROS))} className="bg-sinal-green-900/30 rounded-xl p-4 border border-green-500/30">
                                        <p className="text-sinal-green-400 text-sm">Nova Dívida</p>
                                        <p className="text-xl font-bold text-sinal-green-400">
                                            R$ {simulationResult.proposal.newAmount.toLocaleString()}
                                        </p>
                                    </div>
                                </div>

                                <div {...cartao('admin.score.simulacao_economia', () => daSimulacao(simulationResult, 'Economia do cliente', brl(simulationResult.proposal.discount), 'Dívida original vezes o percentual de desconto digitado.'))} className="bg-acento-ouro/10 border border-acento-ouro/30 rounded-xl p-4 text-center">
                                    <p className="text-acento-ouro text-sm">Economia do Cliente</p>
                                    <p className="text-3xl font-bold text-acento-ouro">
                                        R$ {simulationResult.proposal.discount.toLocaleString()}
                                    </p>
                                    <p className="text-sm text-z-secundario">
                                        ({simulationResult.proposal.discountPercent}% de desconto)
                                    </p>
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div {...cartao('admin.score.simulacao_recorrencias', () => daSimulacao(simulationResult, 'Novas recorrências', `${recurrenceCount(simulationResult.proposal.newInstallments)} de ${brl(simulationResult.proposal.newInstallmentValue)}`, 'Nova dívida dividida pela quantidade de recorrências digitada.', SEM_JUROS))} className="bg-base-poco rounded-xl p-4">
                                        <p className="text-z-secundario text-sm">Novas Recorrências</p>
                                        <p className="text-xl font-bold text-tinta">
                                            {recurrenceCount(simulationResult.proposal.newInstallments)} de R$ {simulationResult.proposal.newInstallmentValue.toLocaleString()}
                                        </p>
                                    </div>
                                    <div {...cartao('admin.score.simulacao_validade', () => daSimulacao(simulationResult, 'Válido até', dia(simulationResult.expiresAt), 'Sete dias depois da simulação. O prazo é sempre o mesmo.'))} className="bg-base-poco rounded-xl p-4">
                                        <p className="text-z-secundario text-sm">Válido até</p>
                                        <p className="text-xl font-bold text-tinta">
                                            {new Date(simulationResult.expiresAt).toLocaleDateString('pt-BR')}
                                        </p>
                                    </div>
                                </div>

                                <Button onClick={handleSaveProposal} className="w-full">
                                    <CheckCircle size={18} /> Salvar Proposta
                                </Button>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {activeTab === 'proposals' && (
                <div data-tb-tour="admin.score.propostas" className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                    <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto">
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-z-divisoria bg-z-apoio/50">
                                    <th className="text-left py-4 px-6 text-z-secundario font-medium">Cliente</th>
                                    <th className="text-center py-4 px-6 text-z-secundario font-medium">Dívida Original</th>
                                    <th className="text-center py-4 px-6 text-z-secundario font-medium">Nova Proposta</th>
                                    <th className="text-center py-4 px-6 text-z-secundario font-medium">Desconto</th>
                                    <th className="text-center py-4 px-6 text-z-secundario font-medium">Status</th>
                                    <th className="text-center py-4 px-6 text-z-secundario font-medium">Validade</th>
                                </tr>
                            </thead>
                            <tbody>
                                {proposals.length === 0 ? (
                                    <tr>
                                        <td colSpan={6} className="text-center py-12 text-z-apagado">
                                            Nenhuma proposta criada
                                        </td>
                                    </tr>
                                ) : (
                                    proposals.map(proposal => (
                                        <tr key={proposal.id} {...corpo('admin.score.proposta', () => detalheDaProposta(proposal))} className="border-b border-z-divisoria/50 hover:bg-z-apoio/30">
                                            <td className="py-4 px-6 font-bold text-tinta">
                                                <p>{proposal.customerName}</p>
                                                <VerDetalhes chave="admin.score.proposta" origem={() => detalheDaProposta(proposal)} rotulo={`proposta de ${proposal.customerName}`} className="-ml-2" />
                                            </td>
                                            <td className="py-4 px-6 text-center text-z-secundario">
                                                R$ {proposal.remainingAmount.toLocaleString()}
                                            </td>
                                            <td className="py-4 px-6 text-center text-sinal-green-400">
                                                R$ {proposal.proposal.newAmount.toLocaleString()}
                                            </td>
                                            <td className="py-4 px-6 text-center">
                                                <span className="bg-acento-ouro/20 text-acento-ouro px-2 py-1 rounded text-sm">
                                                    -{proposal.proposal.discountPercent}%
                                                </span>
                                            </td>
                                            <td className="py-4 px-6 text-center">
                                                <span className={`px-3 py-1 rounded-full text-xs ${proposal.status === 'PENDING' ? 'bg-sinal-yellow-900/50 text-sinal-yellow-400' :
                                                        proposal.status === 'ACCEPTED' ? 'bg-sinal-green-900/50 text-sinal-green-400' :
                                                            proposal.status === 'REJECTED' ? 'bg-sinal-red-900/50 text-sinal-red-400' :
                                                                'bg-z-apoio text-z-secundario'
                                                    }`}>
                                                    {proposal.status === 'PENDING' ? 'Pendente' :
                                                        proposal.status === 'ACCEPTED' ? 'Aceita' :
                                                            proposal.status === 'REJECTED' ? 'Rejeitada' : 'Expirada'}
                                                </span>
                                            </td>
                                            <td className="py-4 px-6 text-center text-z-secundario">
                                                {new Date(proposal.expiresAt).toLocaleDateString('pt-BR')}
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
};
