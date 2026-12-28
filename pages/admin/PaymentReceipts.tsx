// 💳 Payment Receipts Management - Gestão de Comprovantes de Pagamento
// Admin pode aprovar ou rejeitar comprovantes enviados pelos clientes

import React, { useState, useEffect } from 'react';
import { Receipt, Check, X, Eye, Clock, Filter, Download, Search, AlertCircle, CheckCircle, XCircle, Image, FileText, RefreshCw } from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { PaymentReceipt } from '../../types';
import { useToast } from '../../components/Toast';
import { autoNotificationService } from '../../services/autoNotificationService';
import { getApiBaseUrl } from '../../services/runtimeConfig';

const resolveMediaUrl = (url?: string | null) => {
    if (!url) return '';
    if (url.startsWith('/uploads/')) return `${getApiBaseUrl().replace(/\/api\/?$/, '')}${url}`;
    return url;
};

const isPdfReceipt = (url?: string | null, type?: string | null) => {
    const lowerUrl = String(url || '').toLowerCase();
    const lowerType = String(type || '').toLowerCase();
    return lowerType.includes('pdf') || lowerUrl.startsWith('data:application/pdf') || lowerUrl.includes('.pdf');
};

export const PaymentReceipts: React.FC = () => {
    const { addToast } = useToast();
    const [receipts, setReceipts] = useState<PaymentReceipt[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedReceipt, setSelectedReceipt] = useState<PaymentReceipt | null>(null);
    const [rejectionReason, setRejectionReason] = useState('');
    const [processing, setProcessing] = useState<string | null>(null);
    const [isDischarge, setIsDischarge] = useState(false);
    const [approvalAmount, setApprovalAmount] = useState('');
    const [receiptImgFailed, setReceiptImgFailed] = useState(false);

    useEffect(() => {
        loadReceipts();
    }, [filter]);

    const loadReceipts = async () => {
        setLoading(true);
        try {
            const { data } = await api.get(`/payment-receipts${filter !== 'ALL' ? '?status=' + filter : ''}`);

            if (data) {
                setReceipts((data as any[]).map((r: any) => ({
                    id: r.id,
                    installmentId: r.installment_id || r.installmentId || '',
                    loanId: r.loan_id || r.loanId || '',
                    customerId: r.customer_id || r.customerId || '',
                    customerName: r.customer_name || r.customerName || '',
                    amount: r.amount,
                    receiptUrl: resolveMediaUrl(r.receipt_url || r.receiptUrl || ''),
                    receiptType: isPdfReceipt(r.receipt_url || r.receiptUrl, r.receipt_type || r.receiptType) ? 'PDF' : 'IMAGE',
                    status: r.status,
                    submittedAt: r.createdAt || r.created_at || r.submitted_at || r.submittedAt || '',
                    reviewedAt: r.reviewed_at || r.reviewedAt || null,
                    reviewedBy: r.reviewed_by || r.reviewedBy || null,
                    rejectionReason: r.rejection_reason || r.rejectionReason || null
                })));
            } else {
                setReceipts([]);
            }
        } catch (err) {
            console.error('Error loading receipts:', err);
        }
        setLoading(false);
    };

    const handleApprove = async (receipt: PaymentReceipt) => {
        const amount = Number(approvalAmount || receipt.amount || 0);
        if (!Number.isFinite(amount) || amount <= 0) {
            addToast('Informe o valor pago antes de aprovar', 'warning');
            return;
        }

        setProcessing(receipt.id);
        try {
            await api.put(`/payment-receipts/${receipt.id}/approve`, { isDischarge, amount });

            // Enviar notificação e atualizar score
            try {
                await autoNotificationService.onPaymentConfirmed(
                    '',
                    amount,
                    true,
                    false
                );
            } catch { /* notification optional */ }

            addToast(isDischarge ? 'Contrato quitado com sucesso!' : 'Pagamento aprovado! Recorrência baixada.', 'success');
            setSelectedReceipt(null);
            setIsDischarge(false);
            setApprovalAmount('');
            loadReceipts();
        } catch (err) {
            console.error('Error approving:', err);
            addToast('Erro ao aprovar pagamento', 'error');
        }
        setProcessing(null);
    };

    const handleReject = async (receipt: PaymentReceipt) => {
        if (!rejectionReason.trim()) {
            addToast('Informe o motivo da rejeição', 'warning');
            return;
        }

        setProcessing(receipt.id);
        try {
            await api.put(`/payment-receipts/${receipt.id}/reject`, {
                notes: rejectionReason
            });

            addToast('Comprovante rejeitado', 'info');
            setSelectedReceipt(null);
            setRejectionReason('');
            loadReceipts();
        } catch (err) {
            console.error('Error rejecting:', err);
            addToast('Erro ao rejeitar comprovante', 'error');
        }
        setProcessing(null);
    };

    const filteredReceipts = receipts.filter(r =>
        r.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        r.installmentId.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'PENDING':
                return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-yellow-900/30 text-sinal-yellow-400"><Clock size={12} /> Pendente</span>;
            case 'APPROVED':
                return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-green-900/30 text-sinal-green-400"><CheckCircle size={12} /> Aprovado</span>;
            case 'REJECTED':
                return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-red-900/30 text-sinal-red-400"><XCircle size={12} /> Rejeitado</span>;
            default:
                return null;
        }
    };

    return (
        <div className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                        <Receipt size={32} /> Comprovantes de Pagamento
                    </h1>
                    <p className="text-z-apagado mt-1">Aprove ou rejeite os comprovantes enviados pelos clientes</p>
                </div>
                <Button variant="secondary" onClick={loadReceipts}>
                    <RefreshCw size={18} /> Atualizar
                </Button>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
                <div
                    className={`bg-z-cartao border rounded-xl p-6 cursor-pointer transition-all ${filter === 'ALL' ? 'border-acento-ouro' : 'border-z-divisoria hover:border-z-borda-forte'}`}
                    onClick={() => setFilter('ALL')}
                >
                    <p className="text-z-secundario text-sm">Total</p>
                    <p className="text-2xl font-bold text-tinta">{receipts.length}</p>
                </div>
                <div
                    className={`bg-z-cartao border rounded-xl p-6 cursor-pointer transition-all ${filter === 'PENDING' ? 'border-yellow-500' : 'border-z-divisoria hover:border-z-borda-forte'}`}
                    onClick={() => setFilter('PENDING')}
                >
                    <p className="text-z-secundario text-sm flex items-center gap-2"><Clock size={14} className="text-sinal-yellow-500" /> Pendentes</p>
                    <p className="text-2xl font-bold text-sinal-yellow-400">
                        {receipts.filter(r => r.status === 'PENDING').length}
                    </p>
                </div>
                <div
                    className={`bg-z-cartao border rounded-xl p-6 cursor-pointer transition-all ${filter === 'APPROVED' ? 'border-green-500' : 'border-z-divisoria hover:border-z-borda-forte'}`}
                    onClick={() => setFilter('APPROVED')}
                >
                    <p className="text-z-secundario text-sm flex items-center gap-2"><CheckCircle size={14} className="text-sinal-green-500" /> Aprovados</p>
                    <p className="text-2xl font-bold text-sinal-green-400">
                        {receipts.filter(r => r.status === 'APPROVED').length}
                    </p>
                </div>
                <div
                    className={`bg-z-cartao border rounded-xl p-6 cursor-pointer transition-all ${filter === 'REJECTED' ? 'border-red-500' : 'border-z-divisoria hover:border-z-borda-forte'}`}
                    onClick={() => setFilter('REJECTED')}
                >
                    <p className="text-z-secundario text-sm flex items-center gap-2"><XCircle size={14} className="text-sinal-red-500" /> Rejeitados</p>
                    <p className="text-2xl font-bold text-sinal-red-400">
                        {receipts.filter(r => r.status === 'REJECTED').length}
                    </p>
                </div>
            </div>

            {/* Search */}
            <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                <div className="flex gap-4 mb-6">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" size={20} />
                        <input
                            type="text"
                            placeholder="Buscar por cliente..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg pl-10 pr-4 py-3 text-tinta focus:border-acento-foco outline-none"
                        />
                    </div>
                </div>

                {/* List */}
                {loading ? (
                    <div className="text-center py-12 text-z-apagado">
                        <RefreshCw size={32} className="mx-auto mb-4 animate-spin" />
                        <p>Carregando comprovantes...</p>
                    </div>
                ) : filteredReceipts.length === 0 ? (
                    <div className="text-center py-12 text-z-apagado">
                        <Receipt size={48} className="mx-auto mb-4 opacity-50" />
                        <p>Nenhum comprovante encontrado</p>
                    </div>
                ) : (
                    <div className="space-y-4">
                        {filteredReceipts.map(receipt => (
                            <div
                                key={receipt.id}
                                className={`bg-base-poco border rounded-xl p-6 hover:border-acento-ouro/50 transition-colors ${receipt.status === 'PENDING' ? 'border-yellow-500/30' : 'border-z-divisoria'
                                    }`}
                            >
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                                    <div className="flex items-center gap-4">
                                        <div className={`p-3 rounded-lg ${receipt.receiptType === 'IMAGE'
                                            ? 'bg-blue-500/20 text-sinal-blue-400'
                                            : 'bg-red-500/20 text-sinal-red-400'
                                            }`}>
                                            {receipt.receiptType === 'IMAGE' ? <Image size={24} /> : <FileText size={24} />}
                                        </div>
                                        <div>
                                            <p className="font-bold text-tinta">{receipt.customerName}</p>
                                            <p className="text-acento-ouro font-bold">
                                                {receipt.amount != null ? `R$ ${receipt.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Valor a confirmar'}
                                            </p>
                                            <p className="text-xs text-z-apagado mt-1">
                                                Enviado em {new Date(receipt.submittedAt).toLocaleString('pt-BR')}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-4">
                                        {getStatusBadge(receipt.status)}

                                        <Button
                                            size="sm"
                                            variant="secondary"
                                            onClick={() => {
                                                setSelectedReceipt(receipt);
                                                setApprovalAmount(receipt.amount ? String(receipt.amount) : '');
                                                setReceiptImgFailed(false);
                                            }}
                                        >
                                            <Eye size={16} /> Analisar
                                        </Button>
                                    </div>
                                </div>

                                {receipt.status === 'REJECTED' && receipt.rejectionReason && (
                                    <div className="mt-4 p-3 bg-sinal-red-900/20 border border-sinal-red-700/30 rounded-lg">
                                        <p className="text-xs text-sinal-red-400">
                                            <AlertCircle size={12} className="inline mr-1" />
                                            Motivo: {receipt.rejectionReason}
                                        </p>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Receipt Modal */}
            {selectedReceipt && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
                        <div className="p-6 border-b border-z-divisoria flex justify-between items-center">
                            <h2 className="text-xl font-bold text-tinta">Analisar Comprovante</h2>
                            <button onClick={() => { setSelectedReceipt(null); setApprovalAmount(''); }} className="text-z-apagado hover:text-tinta">
                                <X size={24} />
                            </button>
                        </div>

                        <div className="p-6 space-y-6">
                            {/* Client Info */}
                            <div className="grid grid-cols-2 gap-4">
                                <div className="bg-base-poco p-4 rounded-xl border border-z-divisoria">
                                    <p className="text-xs text-z-apagado mb-1">Cliente</p>
                                    <p className="text-tinta font-bold">{selectedReceipt.customerName}</p>
                                </div>
                                <div className="bg-base-poco p-4 rounded-xl border border-z-divisoria">
                                    <p className="text-xs text-z-apagado mb-1">Valor</p>
                                    <p className="text-acento-ouro font-bold text-lg">
                                        {selectedReceipt.amount != null ? `R$ ${selectedReceipt.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Valor a confirmar'}
                                    </p>
                                </div>
                            </div>

                            {/* Receipt Preview */}
                            <div>
                                <p className="text-sm text-z-secundario mb-2">Comprovante Enviado</p>
                                <div className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                    {selectedReceipt.receiptType === 'IMAGE' && !receiptImgFailed ? (
                                        <img
                                            src={selectedReceipt.receiptUrl}
                                            alt="Comprovante"
                                            onError={() => setReceiptImgFailed(true)}
                                            className="max-w-full max-h-96 mx-auto rounded-lg"
                                        />
                                    ) : (
                                        <div className="text-center py-8">
                                            <FileText size={48} className="mx-auto text-sinal-red-400 mb-4" />
                                            {receiptImgFailed && <p className="text-sinal-red-400 text-sm mb-3">Falha ao carregar imagem.</p>}
                                            <a
                                                href={selectedReceipt.receiptUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="text-acento-ouro hover:underline"
                                            >
                                                Abrir arquivo
                                            </a>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Actions */}
                            {selectedReceipt.status === 'PENDING' && (
                                <div className="space-y-4">
                                    <div>
                                        <label className="block text-sm text-z-secundario mb-2">
                                            Valor pago confirmado pelo comprovante
                                        </label>
                                        <input
                                            type="number"
                                            min="0"
                                            step="0.01"
                                            value={approvalAmount}
                                            onChange={(e) => setApprovalAmount(e.target.value)}
                                            placeholder="Ex: 300.00"
                                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                        />
                                        <p className="text-xs text-z-apagado mt-1">Obrigatório para comprovantes recebidos via WhatsApp.</p>
                                    </div>

                                    <div>
                                        <label className="block text-sm text-z-secundario mb-2">
                                            Motivo da rejeição (opcional)
                                        </label>
                                        <textarea
                                            value={rejectionReason}
                                            onChange={(e) => setRejectionReason(e.target.value)}
                                            placeholder="Informe o motivo caso rejeite o comprovante..."
                                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none h-20 resize-none"
                                        />
                                    </div>

                                    {/* Checkbox Quitação Total */}
                                    <div className="bg-base-poco border border-z-borda rounded-lg p-4">
                                        <label className="flex items-center gap-3 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={isDischarge}
                                                onChange={(e) => setIsDischarge(e.target.checked)}
                                                className="w-5 h-5 rounded border-z-campo-600 text-acento-ouro focus:ring-acento-foco focus:ring-offset-0 bg-z-apoio"
                                            />
                                            <div>
                                                <p className="text-tinta font-semibold">✅ Quitação Total</p>
                                                <p className="text-xs text-z-secundario">Marque se este pagamento quita o contrato completamente</p>
                                            </div>
                                        </label>
                                    </div>

                                    <div className="flex gap-4">
                                        <Button
                                            variant="danger"
                                            className="flex-1"
                                            onClick={() => handleReject(selectedReceipt)}
                                            isLoading={processing === selectedReceipt.id}
                                        >
                                            <X size={18} /> Rejeitar
                                        </Button>
                                        <Button
                                            className="flex-1 bg-sinal-green-600 hover:bg-sinal-green-700"
                                            onClick={() => handleApprove(selectedReceipt)}
                                            isLoading={processing === selectedReceipt.id}
                                        >
                                            <Check size={18} /> {isDischarge ? 'Quitar Contrato' : 'Aprovar Pagamento'}
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {selectedReceipt.status !== 'PENDING' && (
                                <div className={`p-4 rounded-xl ${selectedReceipt.status === 'APPROVED'
                                    ? 'bg-sinal-green-900/20 border border-sinal-green-700/30'
                                    : 'bg-sinal-red-900/20 border border-sinal-red-700/30'
                                    }`}>
                                    <p className={`font-bold ${selectedReceipt.status === 'APPROVED' ? 'text-sinal-green-400' : 'text-sinal-red-400'
                                        }`}>
                                        {selectedReceipt.status === 'APPROVED' ? 'Pagamento Aprovado' : 'Comprovante Rejeitado'}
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
            )}
        </div>
    );
};

export default PaymentReceipts;
