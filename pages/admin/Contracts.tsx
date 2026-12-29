
import React, { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CustomerQuickAccess } from '../../components/admin/CustomerQuickAccess';
import { cartao, corpo, evento, type DaTela, type Origem, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';
import {
  FileText, Search, X, ChevronDown, ChevronUp, Eye, DollarSign,
  Edit2, CheckCircle, Clock, AlertTriangle, RefreshCw, Save, Upload,
  Filter, Hourglass, CheckCircle2, XCircle, Image, ExternalLink, PhoneCall
} from 'lucide-react';
import { apiService } from '../../services/apiService';
import { getApiBaseUrl } from '../../services/runtimeConfig';
import { Button } from '../../components/Button';
import { useToast } from '../../components/Toast';
import {
  getProfileType,
  getDisplayMode,
  countAmortizingPaid,
  getInterestState,
  INTEREST_STATE_LABEL,
} from '../../utils/modalityDisplay';

interface ContractInstallment {
  id: string;
  dueDate: string;
  amount?: number;
  status: 'OPEN' | 'PAID' | 'LATE' | 'AWAITING_CONFIRMATION';
  paidAt?: string;
  proofUrl?: string;
  isInterestPayment?: boolean;
  lateFeeAmount?: number;
  fineAccumulated?: number;
  daysOverdue?: number;
  totalAmount?: number;
}

interface ContractListSummary {
  paidCount: number;
  totalCount: number;
  hasOverdueDebt: boolean;
  interestState: 'EM_DIA' | 'EM_ABERTO' | 'ATRASADO';
  maxDaysOverdue?: number;
}

interface PaymentReceipt {
  id: string;
  installmentId: string;
  customerId?: string;
  loanId?: string;
  receiptUrl?: string;
  proofUrl?: string;
  amount?: number;
  status: 'PENDING' | 'AWAITING_CONFIRMATION' | 'APPROVED' | 'REJECTED' | string;
  notes?: string;
  reviewedAt?: string;
  createdAt?: string;
  submittedAt?: string;
  customerName?: string;
  installmentDueDate?: string;
  installmentAmount?: number;
}

interface PendingProof {
  installmentId: string;
  loanId: string;
  amount: number;
  dueDate: string;
  proofUrl: string;
  submittedAt: string;
  customer: { id: string; name: string; phone: string; cpf: string } | null;
}

interface Contract {
  id: string;
  amount: number;
  principalAmount: number;
  remainingAmount: number;
  installmentsCount: number;
  totalInstallments: number;
  dailyInstallmentAmount?: number;
  status: string;
  startDate: string;
  createdAt: string;
  daysOverdue: number;
  nextPaymentDate?: string;
  lastPaymentDate?: string;
  paymentFrequency: string;
  interestRate?: number;
  adminNotes?: string;
  isService: boolean;
  isInvestment: boolean;
  isLoan: boolean;
  pixReceiptUrl?: string;
  installments?: ContractInstallment[];
  installmentsSummary?: ContractListSummary;
  paymentReceipts?: PaymentReceipt[];
  customer: {
    id: string;
    name: string;
    cpf: string;
    phone: string;
    email: string;
    address?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
    zipCode?: string;
  };
  loanRequest?: {
    profileType?: string;
    monthlyRate?: number;
    contractMonths?: number;
  };
}

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  ACTIVE: { label: 'Ativo', color: 'bg-sinal-green-900 text-sinal-green-300' },
  DEFAULT: { label: 'Inadimplente', color: 'bg-sinal-red-900 text-sinal-red-300' },
  COMPLETED: { label: 'Quitado', color: 'bg-z-trilho text-z-tinta-300' },
  CANCELLED: { label: 'Cancelado', color: 'bg-sinal-orange-900 text-sinal-orange-300' },
  PAID: { label: 'Pago', color: 'bg-sinal-blue-900 text-sinal-blue-300' },
};

// Contratos encerrados: sem próximo vencimento e sem ações financeiras.
const CLOSED_STATUSES = new Set(['COMPLETED', 'CANCELLED', 'PAID']);

const FREQ_LABELS: Record<string, string> = {
  DAILY: 'Diária',
  WEEKLY: 'Semanal',
  MONTHLY: 'Mensal',
};

// Badges de modalidade — cores específicas por profileType
const PROFILE_BADGE: Record<string, { label: string; color: string }> = {
  AUTONOMO:         { label: '🏪 Comércio/Giro',    color: 'bg-yellow-500/20 text-sinal-yellow-300 border border-yellow-500/40' },
  CLT:              { label: '🏢 CLT',               color: 'bg-blue-500/20 text-sinal-blue-300 border border-blue-500/40' },
  GARANTIA:         { label: '🔒 Garantia',          color: 'bg-green-500/20 text-sinal-green-300 border border-green-500/40' },
  GARANTIA_VEICULO: { label: '🚗 Garantia Veículo',  color: 'bg-emerald-500/20 text-sinal-emerald-300 border border-emerald-500/40' },
  LIMPA_NOME:       { label: '✨ Limpa Nome',        color: 'bg-purple-500/20 text-sinal-purple-300 border border-purple-500/40' },
  MOTO:             { label: '🏍️ Moto',              color: 'bg-orange-500/20 text-sinal-orange-300 border border-orange-500/40' },
  INVESTIDOR:       { label: '📈 Investidor',        color: 'bg-pink-500/20 text-sinal-pink-300 border border-pink-500/40' },
};

// Filtros de modalidade
const MODALITY_FILTERS = [
  { value: 'ALL',       label: 'Todas' },
  { value: 'AUTONOMO',  label: '🏪 Comércio' },
  { value: 'CLT',       label: '🏢 CLT' },
  { value: 'GARANTIA',  label: '🔒 Garantia' },
  { value: 'LIMPA_NOME',label: '✨ Limpa Nome' },
  { value: 'MOTO',      label: '🏍️ Moto' },
  { value: 'INVESTIDOR',label: '📈 Investidor' },
];

const PAGE_SIZE = 50;
// Valor ausente vira "—" em vez de derrubar a tela inteira.
const fmt = (v?: number | null) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '—');
const installmentTotal = (inst: ContractInstallment) => inst.totalAmount ?? (Number(inst.amount || 0) + Number(inst.lateFeeAmount || 0));
const fmtDate = (d?: string) => d ? new Date(d).toLocaleDateString('pt-BR') : '—';
const fmtAddress = (customer?: Contract['customer']) => {
  const cityState = [customer?.city, customer?.state].filter(Boolean).join(' - ');
  const parts = [customer?.address, customer?.neighborhood, cityState, customer?.zipCode ? `CEP ${customer.zipCode}` : ''].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
};
const STATUS_FILTER_STORAGE_KEY = 'tubarao.admin.contracts.statusFilter';
const SEARCH_STORAGE_KEY = 'tubarao.admin.contracts.search';
const TYPE_STORAGE_KEY = 'tubarao.admin.contracts.type';
const MODALITY_STORAGE_KEY = 'tubarao.admin.contracts.modality';
const getInitialStatusFilter = () => {
  if (typeof window === 'undefined') return 'ALL';
  return sessionStorage.getItem(STATUS_FILTER_STORAGE_KEY) || 'ALL';
};
const onlyDigits = (value?: string | null) => (value || '').replace(/\D/g, '');
const whatsappHref = (phone?: string | null) => {
  const digits = onlyDigits(phone);
  if (!digits) return null;
  return `https://wa.me/${digits.startsWith('55') ? digits : `55${digits}`}`;
};
const resolveMediaUrl = (url?: string | null) => {
  if (!url) return '';
  if (url.startsWith('/uploads/')) return `${getApiBaseUrl().replace(/\/api\/?$/, '')}${url}`;
  return url;
};
const isPendingReceipt = (status?: string) => ['PENDING', 'AWAITING_CONFIRMATION'].includes((status || '').toUpperCase());
const receiptMediaUrl = (receipt: Partial<PaymentReceipt> & { url?: string; receipt_url?: string; proof_url?: string }) => resolveMediaUrl(receipt.receiptUrl || receipt.receipt_url || receipt.proofUrl || receipt.proof_url || receipt.url || '');
const isImageUrl = (url?: string) => !!url && (url.startsWith('data:image') || /\.(jpg|jpeg|png|webp|gif)(\?|$)/i.test(url));

const ReceiptMediaPreview: React.FC<{ url: string; alt: string; className?: string }> = ({ url, alt, className }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  if (!url) return null;

  const link = (
    <a href={url} target="_blank" rel="noopener noreferrer"
      className="flex items-center justify-center gap-2 rounded-lg border border-sinal-amber-700/30 bg-base-rebaixo/40 p-3 text-xs text-sinal-amber-300 hover:bg-base-rebaixo/60">
      <FileText size={18} /> Abrir Comprovante em Nova Aba
    </a>
  );

  if (!isImageUrl(url) || failed) return link;

  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-sinal-amber-700/30 bg-base-poco">
      <img
        src={url}
        alt={alt}
        onError={() => setFailed(true)}
        className={className || 'max-h-[300px] w-full max-w-full object-contain'}
      />
    </a>
  );
};

export const Contracts: React.FC = () => {
  const { addToast } = useToast();
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(() => sessionStorage.getItem(SEARCH_STORAGE_KEY) || '');
  const [statusFilter, setStatusFilter] = useState(getInitialStatusFilter);
  const [typeFilter, setTypeFilter] = useState(() => sessionStorage.getItem(TYPE_STORAGE_KEY) || 'ALL');
  const [modalityFilter, setModalityFilter] = useState(() => sessionStorage.getItem(MODALITY_STORAGE_KEY) || 'ALL');
  const [page, setPage] = useState(1);
  const [totalContracts, setTotalContracts] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Detail modal
  const [selected, setSelected] = useState<Contract | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [expandedInstallments, setExpandedInstallments] = useState(false);

  // Edit modal
  const [editOpen, setEditOpen] = useState(false);
  const [editData, setEditData] = useState({ adminNotes: '', dailyInstallmentAmount: '', nextPaymentDate: '' });
  const [saving, setSaving] = useState(false);

  // Payment modal
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [partialPaymentOpen, setPartialPaymentOpen] = useState(false);
  const [selectedInstallment, setSelectedInstallment] = useState<ContractInstallment | null>(null);
  const [paymentData, setPaymentData] = useState({ amount: '', paymentMethod: 'PIX', receiptUrl: '', notes: '' });
  const [payoffBalance, setPayoffBalance] = useState<any | null>(null);
  const [detailPayoffBalance, setDetailPayoffBalance] = useState<any | null>(null);
  const [loadingPayoffBalance, setLoadingPayoffBalance] = useState(false);
  const [loadingDetailPayoffBalance, setLoadingDetailPayoffBalance] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);

  // P1: Baixa Manual e Quitação Total
  const [processingBaixa, setProcessingBaixa] = useState<Set<string>>(new Set());
  const [settlingAll, setSettlingAll] = useState(false);

  // Comprovantes pendentes (AWAITING_CONFIRMATION)
  const [pendingProofs, setPendingProofs] = useState<PendingProof[]>([]);
  const [loadingProofs, setLoadingProofs] = useState(false);
  const [proofPreview, setProofPreview] = useState<PendingProof | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [processingProof, setProcessingProof] = useState(false);

  // PaymentReceipts (fluxo novo) do contrato aberto em detalhes
  const [loanReceipts, setLoanReceipts] = useState<any[]>([]);
  const [receiptPreview, setReceiptPreview] = useState<any | null>(null);
  const [approvingReceipt, setApprovingReceipt] = useState(false);
  const [receiptRejectReason, setReceiptRejectReason] = useState('');
  const [receiptApproveAmount, setReceiptApproveAmount] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    const result = await apiService.getAdminLoans({
      status: statusFilter !== 'ALL' ? statusFilter : undefined,
      type: typeFilter !== 'ALL' ? typeFilter : undefined,
      modality: !search && modalityFilter !== 'ALL' ? modalityFilter : undefined,
      search: search || undefined,
      page,
      limit: PAGE_SIZE
    });
    setContracts(result.items || []);
    setTotalContracts(result.total || 0);
    setTotalPages(result.totalPages || 1);
    setLoading(false);
  }, [statusFilter, typeFilter, modalityFilter, search, page]);

  const loadPendingProofs = useCallback(async () => {
    setLoadingProofs(true);
    try {
      const data = await apiService.getPendingProofs();
      setPendingProofs(data);
    } catch {
      // silently fail
    } finally {
      setLoadingProofs(false);
    }
  }, []);

  const handleConfirmProof = async (proof: PendingProof) => {
    setProcessingProof(true);
    try {
      await apiService.confirmProof(proof.loanId, proof.installmentId);
      addToast('Pagamento confirmado com sucesso!', 'success');
      setProofPreview(null);
      loadPendingProofs();
      load();
    } catch (err: any) {
      addToast(err.message || 'Erro ao confirmar', 'error');
    } finally {
      setProcessingProof(false);
    }
  };

  const handleRejectProof = async (proof: PendingProof) => {
    setProcessingProof(true);
    try {
      await apiService.rejectProof(proof.loanId, proof.installmentId, rejectReason || undefined);
      addToast('Comprovante rejeitado.', 'info');
      setProofPreview(null);
      setRejectReason('');
      loadPendingProofs();
    } catch (err: any) {
      addToast(err.message || 'Erro ao rejeitar', 'error');
    } finally {
      setProcessingProof(false);
    }
  };

  // Backend já entrega filtros aplicados. Evita filtrar depois da paginação e quebrar totais.
  const filteredContracts = contracts;

  useEffect(() => {
    setPage(1);
  }, [statusFilter, typeFilter, modalityFilter, search]);

  useEffect(() => {
    sessionStorage.setItem(STATUS_FILTER_STORAGE_KEY, statusFilter);
    sessionStorage.setItem(SEARCH_STORAGE_KEY, search);
    sessionStorage.setItem(TYPE_STORAGE_KEY, typeFilter);
    sessionStorage.setItem(MODALITY_STORAGE_KEY, modalityFilter);
  }, [statusFilter, search, typeFilter, modalityFilter]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    loadPendingProofs();
  }, [loadPendingProofs]);

  const openDetails = async (c: Contract) => {
    setSelected(c);
    setDetailsOpen(true);
    setExpandedInstallments(false);
    setLoanReceipts([]); // Reset para evitar flash de dados do contrato anterior
    setDetailPayoffBalance(null);
    setDetailsLoading(true);
    setLoadingDetailPayoffBalance(true);

    const [detailsResult, payoffResult] = await Promise.allSettled([
      apiService.getAdminLoanDetails(c.id),
      apiService.getLoanPayoffBalance(c.id),
    ]);

    if (detailsResult.status === 'fulfilled' && detailsResult.value) {
      setSelected(detailsResult.value);
      setLoanReceipts(detailsResult.value.paymentReceipts || []);
    }
    if (payoffResult.status === 'fulfilled') {
      setDetailPayoffBalance(payoffResult.value);
    }
    setDetailsLoading(false);
    setLoadingDetailPayoffBalance(false);
  };

  // Link direto vindo da ficha do cliente: #/admin/contracts?loan=<id>
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const loanId = new URLSearchParams(location.search).get('loan');
    if (!loanId) return;
    openDetails({ id: loanId } as Contract);
    navigate('/admin/contracts', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // Ficha do cliente dentro do contrato: contato do titular e documentos de identificação.
  const [customerInfo, setCustomerInfo] = useState<any | null>(null);
  const [customerInfoLoading, setCustomerInfoLoading] = useState(false);
  const toggleCustomerInfo = async () => {
    if (customerInfo) { setCustomerInfo(null); return; }
    const id = selected?.customer?.id;
    if (!id) return;
    setCustomerInfoLoading(true);
    try { setCustomerInfo(await apiService.getCustomer(id)); }
    catch (e: any) { addToast(e.message || 'Erro ao carregar ficha do cliente', 'error'); }
    finally { setCustomerInfoLoading(false); }
  };
  useEffect(() => { setCustomerInfo(null); }, [selected?.id]);

  const reloadLoanReceipts = useCallback(async () => {
    if (!selected) return;
    try {
      const details = await apiService.getAdminLoanDetails(selected.id);
      if (details) {
        setSelected(details);
        setLoanReceipts(details.paymentReceipts || []);
      }
    } catch {
      // ignore
    }
  }, [selected]);

  const handleApproveReceiptFromDetails = async (
    receipt: any,
    mode: 'INTEREST_ONLY' | 'AMORTIZATION' | 'DISCHARGE'
  ) => {
    setApprovingReceipt(true);
    try {
      const amount = Number(receiptApproveAmount || receipt.amount || 0);
      if (!Number.isFinite(amount) || amount <= 0) {
        addToast('Informe o valor pago antes de aprovar', 'warning');
        return;
      }
      await apiService.approvePaymentReceipt(receipt.id, {
        isDischarge: mode === 'DISCHARGE',
        isInterestOnly: mode === 'INTEREST_ONLY',
        amount
      });
      const msgMap = {
        INTEREST_ONLY: 'Juros aprovado — principal mantido, próxima recorrência de juros gerada.',
        AMORTIZATION: 'Amortização aprovada — principal abatido.',
        DISCHARGE: 'Quitação total aprovada — contrato encerrado.'
      };
      addToast(msgMap[mode], 'success');
      setReceiptPreview(null);
      setReceiptApproveAmount('');
      // Recarrega detalhes + receipts + lista
      await reloadLoanReceipts();
      load();
    } catch (err: any) {
      addToast(err.message || 'Erro ao aprovar comprovante', 'error');
    } finally {
      setApprovingReceipt(false);
    }
  };

  const handleRejectReceiptFromDetails = async (receipt: any) => {
    setApprovingReceipt(true);
    try {
      await apiService.rejectPaymentReceipt(receipt.id, receiptRejectReason || undefined);
      addToast('Comprovante rejeitado.', 'info');
      setReceiptPreview(null);
      setReceiptRejectReason('');
      setReceiptApproveAmount('');
      reloadLoanReceipts();
    } catch (err: any) {
      addToast(err.message || 'Erro ao rejeitar', 'error');
    } finally {
      setApprovingReceipt(false);
    }
  };

  const openEdit = (c: Contract) => {
    setSelected(c);
    setEditData({
      adminNotes: c.adminNotes || '',
      dailyInstallmentAmount: c.dailyInstallmentAmount ? String(c.dailyInstallmentAmount) : '',
      nextPaymentDate: c.nextPaymentDate ? c.nextPaymentDate.split('T')[0] : ''
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await apiService.editAdminLoan(selected.id, {
        adminNotes: editData.adminNotes || undefined,
        dailyInstallmentAmount: editData.dailyInstallmentAmount ? parseFloat(editData.dailyInstallmentAmount) : undefined,
        nextPaymentDate: editData.nextPaymentDate || undefined
      });
      addToast('Contrato atualizado!', 'success');
      setEditOpen(false);
      load();
    } catch (err: any) {
      addToast(err.message || 'Erro ao salvar', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openPayment = (c: Contract, inst: ContractInstallment) => {
    setSelected(c);
    setSelectedInstallment(inst);
    setPaymentData({ amount: String(installmentTotal(inst)), paymentMethod: 'PIX', receiptUrl: '', notes: '' });
    setPaymentOpen(true);
  };

  const openPartialPayment = async (c: Contract) => {
    setSelected(c);
    setSelectedInstallment(null);
    setPaymentData({ amount: '', paymentMethod: 'PIX', receiptUrl: '', notes: '' });
    setPayoffBalance(null);
    setPartialPaymentOpen(true);
    setLoadingPayoffBalance(true);
    try {
      const balance = await apiService.getLoanPayoffBalance(c.id);
      setPayoffBalance(balance);
      if (balance?.cycleChargeBalance > 0) {
        setPaymentData(d => ({ ...d, amount: String(balance.cycleChargeBalance) }));
      }
    } catch (err: any) {
      addToast(err.message || 'Erro ao calcular saldo', 'error');
    } finally {
      setLoadingPayoffBalance(false);
    }
  };

  const handleReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      addToast('Arquivo muito grande. Máximo 5MB.', 'error');
      return;
    }

    setUploadingReceipt(true);
    try {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = reader.result as string;
        setPaymentData(d => ({ ...d, receiptUrl: base64 }));
        addToast('Comprovante carregado!', 'success');
        setUploadingReceipt(false);
      };
      reader.onerror = () => {
        addToast('Erro ao ler arquivo', 'error');
        setUploadingReceipt(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      addToast('Erro ao fazer upload', 'error');
      setUploadingReceipt(false);
    }
  };

  const handleRegisterPayment = async () => {
    if (!selected || !selectedInstallment) return;
    if (!paymentData.amount) { addToast('Informe o valor pago', 'warning'); return; }
    setRegistering(true);
    try {
      await apiService.registerManualPayment(selected.id, {
        installmentId: selectedInstallment.id,
        amount: parseFloat(paymentData.amount),
        paymentMethod: paymentData.paymentMethod,
        receiptUrl: paymentData.receiptUrl || undefined,
        notes: paymentData.notes || undefined
      });
      addToast('Pagamento registrado!', 'success');
      setPaymentOpen(false);
      setDetailsOpen(false);
      setStatusFilter('ACTIVE');
      load();
    } catch (err: any) {
      addToast(err.message || 'Erro ao registrar', 'error');
    } finally {
      setRegistering(false);
    }
  };

  const handleRegisterPartialPayment = async () => {
    if (!selected) return;
    if (!paymentData.amount) { addToast('Informe o valor pago', 'warning'); return; }
    setRegistering(true);
    try {
      const result = await apiService.registerPartialPayment(selected.id, {
        amount: parseFloat(paymentData.amount),
        paymentMethod: paymentData.paymentMethod,
        receiptUrl: paymentData.receiptUrl || undefined,
        notes: paymentData.notes || undefined
      });
      const wf = result?.waterfall;
      addToast(`Pagamento parcial registrado: juros ${fmt(wf?.appliedToInterest || 0)}, multas ${fmt(wf?.appliedToFees || 0)}, principal ${fmt(wf?.appliedToPrincipal || 0)}`, 'success');
      setPartialPaymentOpen(false);
      setDetailsOpen(false);
      setStatusFilter('ACTIVE');
      load();
    } catch (err: any) {
      addToast(err.message || 'Erro ao registrar pagamento parcial', 'error');
    } finally {
      setRegistering(false);
    }
  };


  // P1: Handler para Baixa Manual (marca parcela como PAID diretamente)
  const handleManualMarkPaid = async (inst: ContractInstallment) => {
    if (!selected) return;
    if (!window.confirm(`Confirmar baixa manual da recorrência ${fmt(inst.amount)}?`)) return;
    
    setProcessingBaixa(prev => new Set(prev).add(inst.id));
    try {
      await apiService.registerManualPayment(selected.id, {
        installmentId: inst.id,
        amount: inst.amount,
        paymentMethod: 'MANUAL',
        notes: 'Baixa manual pelo admin'
      });
      addToast('Recorrência marcada como paga!', 'success');
      const updated = await apiService.getAdminLoanDetails(selected.id);
      setSelected(updated);
      setStatusFilter(updated.status === 'COMPLETED' || updated.status === 'PAID' ? updated.status : 'ACTIVE');
      load();
    } catch (err: any) {
      addToast(err.message || 'Erro ao dar baixa', 'error');
    } finally {
      setProcessingBaixa(prev => {
        const next = new Set(prev);
        next.delete(inst.id);
        return next;
      });
    }
  };

  // P1: Handler para Quitação Total (marca TODAS as parcelas pendentes como PAID)
  const handleSettleAll = async () => {
    if (!selected) return;
    const pending = (selected.installments || []).filter(i => i.status === 'OPEN' || i.status === 'LATE' || i.status === 'AWAITING_CONFIRMATION');
    if (pending.length === 0) {
      addToast('Não há recorrências pendentes para quitar', 'info');
      return;
    }
    
    const totalPending = pending.reduce((sum, i) => sum + i.amount, 0);
    // Quitação encerra o contrato (saldo zera) e não tem botão de desfazer.
    // Pagamento só de juros (CLT/Garantia) é "Baixa ✓" na cobrança ou comprovante "Juros do Mês".
    const typed = window.prompt(
      `ATENÇÃO: QUITAÇÃO TOTAL encerra o contrato e zera o saldo (${fmt(selected.remainingAmount)}).\n` +
      `Use só se o cliente pagou TUDO. Se pagou apenas os juros do mês, cancele e use "Baixa ✓" na cobrança.\n\n` +
      `${pending.length} cobrança(s) em aberto: ${fmt(totalPending)}.\n\nDigite QUITAR para confirmar:`
    );
    if ((typed || '').trim().toUpperCase() !== 'QUITAR') {
      addToast('Quitação cancelada.', 'info');
      return;
    }
    
    setSettlingAll(true);
    try {
      await apiService.settleAllInstallments(selected.id);
      addToast('Contrato quitado com sucesso!', 'success');
      setDetailsOpen(false);
      setStatusFilter('COMPLETED');
      load();
    } catch (err: any) {
      addToast(err.message || 'Erro ao quitar contrato', 'error');
    } finally {
      setSettlingAll(false);
    }
  };

  const getProfileBadge = (c: Contract) => {
    const pt = c.loanRequest?.profileType;
    if (pt && PROFILE_BADGE[pt]) return PROFILE_BADGE[pt];
    if (c.isService) return PROFILE_BADGE['LIMPA_NOME'];
    if (c.isInvestment) return PROFILE_BADGE['INVESTIDOR'];
    return { label: '💼 Empréstimo', color: 'bg-z-trilho/60 text-z-tinta-300 border border-z-borda-forte/40' };
  };

  // Conta apenas parcelas amortizadoras pagas (exclui pagamentos de juros de rolagem).
  // Conceitualmente válido só para MOTO — a decisão de exibir é feita por profileType.
  // Array.isArray: o mock do modo demo devolve `installments` como número.
  const instList = (c: Contract) => (Array.isArray(c.installments) ? c.installments : []);
  const paidCount = (c: Contract) => c.installmentsSummary?.paidCount ?? countAmortizingPaid(instList(c));
  const totalCount = (c: Contract) => c.installmentsSummary?.totalCount ?? c.totalInstallments ?? c.installmentsCount;
  const interestState = (c: Contract) => c.installmentsSummary?.interestState ?? getInterestState(instList(c));
  const selectedPaymentReceipts = loanReceipts.length > 0 ? loanReceipts : (selected?.paymentReceipts || []);

  // ── Investigação: de onde vem cada número ──
  const registroContrato = (c: Contract): Registro => ({ id: c.id, titulo: c.customer?.name || 'Sem nome', detalhe: `Contrato final ${c.id.slice(-4)}`, quando: c.startDate, situacao: c.status, valor: fmt(c.amount), evento: { familia: 'contratos', id: c.id } });
  // Sem filtro, ou só com "Ativo", é o mesmo conceito do servidor: abre a lista inteira. Com outro filtro, o navegador só tem a página atual.
  const origemTotal = (): Origem => (!search && typeFilter === 'ALL' && modalityFilter === 'ALL' && (statusFilter === 'ALL' || statusFilter === 'ACTIVE')
    ? { indicador: statusFilter === 'ACTIVE' ? 'contratos_ativos' : 'contratos_total', filtro: { periodo: 'tudo' } }
    : {
      titulo: 'Contratos nesta busca', valor: String(totalContracts), definicao: 'Contratos que passam nos filtros escolhidos nesta tela.', fonte: 'Contratos (GET /loans/admin/all)', periodo: 'Posição de agora',
      aviso: [totalPages > 1 && `Aqui estão só os ${contracts.length} contratos da página ${page} de ${totalPages}. Mude de página para ver os outros.`, search && modalityFilter !== 'ALL' && 'Com busca preenchida, a modalidade não é aplicada: o total é de todas as modalidades.', !contracts.length && 'Se a consulta falhar, a tela também mostra zero.'].filter(Boolean).join(' ') || undefined,
      campos: [['Situação', statusFilter === 'ALL' ? 'Todas' : STATUS_LABELS[statusFilter]?.label || statusFilter], ['Tipo', ({ ALL: 'Todos', LOAN: 'Empréstimos', SERVICE: 'Limpa Nome', INVESTMENT: 'Investidor' } as Record<string, string>)[typeFilter] || typeFilter], ['Modalidade', search ? 'Não aplicada durante a busca' : MODALITY_FILTERS.find(f => f.value === modalityFilter)?.label], ['Texto na busca', search ? 'Sim' : null]],
      total: totalPages > 1 ? undefined : totalContracts, registros: contracts.map(c => ({ ...registroContrato(c), soma: totalPages > 1 ? undefined : 1 })),
    });
  const doCliente = (chave: string) => (selected?.customer?.id ? cartao(chave, evento('clientes', selected.customer.id, selected.customer.name)) : {});
  const doContrato = (chave: string, o: Omit<DaTela, 'fonte'> & { fonte?: string }) => cartao(chave, (): Origem => ({ fonte: 'Contrato aberto (GET /loans/:id/admin-details)', periodo: 'Posição da última leitura deste contrato', registros: selected ? [registroContrato(selected)] : [], ...o }));
  const registroParcela = (i: ContractInstallment, soma?: number): Registro => ({ id: i.id, titulo: `${i.isInterestPayment ? 'Juros' : 'Recorrência'} de ${fmtDate(i.dueDate)}`, situacao: i.status, valor: fmt(soma ?? installmentTotal(i)), soma, evento: { familia: 'parcelas', id: i.id } });
  const parcelasAbertas = selected ? instList(selected).filter(i => ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'].includes(i.status)) : [];
  const quitacao = (b: any): Origem => ({
    titulo: 'Dívida Total Atualizada', valor: b ? fmt(b.totalPayoffBalance || 0) : 'Indisponível', definicao: 'Principal em aberto mais juros e multas já lançados nas cobranças em aberto.', fonte: 'Saldo para quitação (GET /loans/:id/payoff-balance)', periodo: 'Posição de quando esta janela foi aberta',
    aviso: b ? undefined : 'O saldo ainda não carregou ou a consulta falhou. Reabra o contrato para tentar de novo.',
    campos: b ? [['Principal', fmt(b.principalBalance || 0)], ['Juros', fmt(b.interestBalance || 0)], ['Multas', fmt(b.feeBalance || 0)], ['Cobrança atual', fmt(b.cycleChargeBalance || 0)]] : undefined, registros: b ? parcelasAbertas.map(i => registroParcela(i)) : undefined,
  });
  const parteDaQuitacao = (nome: string, titulo: string, valor: number, definicao: string, extra: Partial<DaTela> = {}) => cartao(`admin.contratos.${nome}`, (): Origem => ({ titulo, valor: fmt(valor), definicao, fonte: 'Saldo para quitação (GET /loans/:id/payoff-balance)', periodo: 'Posição de quando esta janela foi aberta', ...extra }));
  const jurosAbertos = parcelasAbertas.filter(i => i.isInterestPayment || getDisplayMode(getProfileType(selected)) === 'SALDO_JUROS');
  const origemRecorrencias = (): Origem => {
    const parcelas = selected ? instList(selected) : [], modo = getDisplayMode(getProfileType(selected)), contagem = modo === 'PARCELAS' || modo === 'SALDO_DIARIAS';
    return {
      titulo: 'Recorrências do contrato', valor: modo === 'PARCELAS' ? `${paidCount(selected!)}/${totalCount(selected!)} pagas` : fmt(selected!.remainingAmount), definicao: modo === 'PARCELAS' ? 'Recorrências pagas sobre o total do contrato.' : 'Principal que ainda falta neste contrato, sem juros e multas do dia.', fonte: 'Contrato aberto (GET /loans/:id/admin-details)', periodo: 'Posição da última leitura deste contrato',
      exclui: contagem ? ['Pagamento só de juros não conta como recorrência paga.'] : undefined,
      campos: [['Saldo', fmt(selected!.remainingAmount)], ...(contagem ? [['Pagas', `${paidCount(selected!)} de ${totalCount(selected!)}`]] : []), ...(modo === 'SALDO_JUROS' ? [['Juros do mês', INTEREST_STATE_LABEL[interestState(selected!)]]] : [])] as DaTela['campos'], registros: parcelas.map(i => registroParcela(i)),
    };
  };
  const pendentes = selectedPaymentReceipts.filter(r => isPendingReceipt(r.status));
  const origemComprovantes = (): Origem => ({ titulo: 'Comprovantes do cliente pendentes', valor: String(pendentes.length), definicao: 'Comprovantes deste contrato que a equipe ainda não conferiu. Não é dinheiro confirmado.', fonte: 'Contrato aberto (GET /loans/:id/admin-details)', periodo: 'Posição da última leitura deste contrato', campos: [['Todos os comprovantes do contrato', selectedPaymentReceipts.length]], total: pendentes.length, registros: pendentes.map((r): Registro => ({ id: r.id, titulo: `Comprovante final ${String(r.id).slice(-4)}`, quando: r.submittedAt || r.createdAt, situacao: r.status, valor: r.amount != null ? fmt(r.amount) : 'Valor a confirmar', soma: 1, evento: { familia: 'comprovantes', id: r.id } })) });

  return (
    <div data-ui="portfolio" className="p-4 md:p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div data-ui="page-heading" className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-tinta flex items-center gap-2">
            <FileText className="text-acento-marca" /> Contratos
          </h1>
          <p {...cartao('admin.contratos.total', origemTotal)} className="text-z-secundario text-sm mt-1">
            {totalContracts} contrato(s) · página {page} de {totalPages}
            {modalityFilter !== 'ALL' && <span className="ml-1 text-sinal-yellow-400">· filtrando por {MODALITY_FILTERS.find(f => f.value === modalityFilter)?.label}</span>}
          </p>
        </div>
        <button onClick={load} className="flex items-center gap-2 text-z-secundario hover:text-tinta text-sm">
          <RefreshCw size={16} /> Atualizar
        </button>
      </div>

      {/* Filters */}
      <div data-tb-tour="admin.contratos.filtros" data-ui="filters" className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
          <input
            type="text"
            placeholder="Buscar por nome, CPF ou telefone..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-z-cartao border border-z-campo-700 rounded-lg pl-9 pr-4 py-2 text-sm text-tinta focus:border-acento-foco outline-none"
          />
        </div>

        <div className="flex bg-z-cartao rounded-lg p-1 border border-z-divisoria">
          {['ALL', 'ACTIVE', 'DEFAULT', 'COMPLETED', 'CANCELLED'].map(s => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1 rounded-md text-xs transition-colors ${statusFilter === s ? 'bg-acento text-base-sobre-destaque font-bold' : 'text-z-secundario hover:text-tinta'}`}
            >
              {s === 'ALL' ? 'Todos' : STATUS_LABELS[s]?.label || s}
            </button>
          ))}
        </div>

        <div className="flex bg-z-cartao rounded-lg p-1 border border-z-divisoria">
          {[['ALL', 'Todos'], ['LOAN', 'Empréstimos'], ['SERVICE', 'Limpa Nome'], ['INVESTMENT', 'Investidor']].map(([v, l]) => (
            <button
              key={v}
              onClick={() => setTypeFilter(v)}
              className={`px-3 py-1 rounded-md text-xs transition-colors ${typeFilter === v ? 'bg-blue-600 text-white font-bold' : 'text-z-secundario hover:text-tinta'}`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {/* Filtro de Modalidade — linha separada com destaque */}
      <div data-tb-tour="admin.contratos.modalidade" className="flex items-center gap-2 flex-wrap">
        <span className="flex items-center gap-1 text-xs text-z-apagado shrink-0">
          <Filter size={12} /> Modalidade:
        </span>
        {MODALITY_FILTERS.map(f => (
          <button
            key={f.value}
            onClick={() => setModalityFilter(f.value)}
            className={`alvo-filtro px-3 py-1 rounded-full text-xs font-semibold transition-all ${
              modalityFilter === f.value
                ? 'bg-acento text-base-sobre-destaque shadow-md shadow-yellow-500/20'
                : 'bg-z-cartao text-z-secundario hover:text-tinta border border-z-divisoria hover:border-z-borda-forte'
            }`}
          >
            {f.label}
          </button>
        ))}
        {modalityFilter !== 'ALL' && (
          <span {...cartao('admin.contratos.modalidade', origemTotal)} className="text-xs text-z-apagado ml-2">
            {totalContracts} contrato(s)
          </span>
        )}
      </div>

      {/* ===== SEÇÃO: Comprovantes Aguardando Validação ===== */}
      {(loadingProofs || pendingProofs.length > 0) && (
        <div data-tb-tour="admin.contratos.comprovantes" className="bg-sinal-amber-950/20 border border-sinal-amber-700/40 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-sinal-amber-400 flex items-center gap-2">
              <Hourglass size={18} />
              Comprovantes Aguardando Validação
              {pendingProofs.length > 0 && (
                <span className="bg-amber-500 text-black text-xs font-black px-2 py-0.5 rounded-full">{pendingProofs.length}</span>
              )}
            </h2>
            <button onClick={loadPendingProofs} className="text-z-apagado hover:text-tinta text-xs flex items-center gap-1">
              <RefreshCw size={12} /> Atualizar
            </button>
          </div>

          {loadingProofs ? (
            <p className="text-z-apagado text-sm">Carregando...</p>
          ) : (
            <div className="space-y-2">
              {pendingProofs.map(proof => (
                <div key={proof.installmentId} {...corpo('admin.contratos.comprovante_a_validar', evento('parcelas', proof.installmentId))} className="bg-z-poco-suave border border-sinal-amber-700/30 rounded-lg p-3 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="font-bold text-tinta text-sm">{proof.customer?.name || '—'}</p>
                    <p className="text-xs text-z-apagado">{proof.customer?.cpf} · {proof.customer?.phone}</p>
                    <p className="text-xs text-z-secundario mt-1">
                      Recorrência de <span className="text-sinal-amber-400 font-bold">{fmt(proof.amount)}</span>
                      · Vence {fmtDate(proof.dueDate)}
                      · Enviado {fmtDate(proof.submittedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {proof.proofUrl && (
                      <a href={proof.proofUrl} target="_blank" rel="noopener noreferrer"
                        className="flex items-center gap-1 px-2 py-1.5 bg-z-apoio hover:bg-z-trilho rounded-lg text-xs text-z-tinta-300 transition-colors">
                        <Image size={12} /> Ver
                      </a>
                    )}
                    <button
                      onClick={() => { setProofPreview(proof); setRejectReason(''); }}
                      className="flex items-center gap-1 px-3 py-1.5 bg-sinal-amber-900/40 hover:bg-sinal-amber-900/70 border border-amber-600/40 rounded-lg text-xs text-sinal-amber-300 font-bold transition-colors"
                    >
                      Analisar
                    </button>
                    <VerDetalhes chave="admin.contratos.comprovante_a_validar" origem={evento('parcelas', proof.installmentId)} rotulo={proof.customer?.name} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div className="text-center py-12 text-z-apagado">Carregando...</div>
      ) : filteredContracts.length === 0 ? (
        <div className="text-center py-12 text-z-apagado">
          {modalityFilter !== 'ALL' ? `Nenhum contrato de ${MODALITY_FILTERS.find(f => f.value === modalityFilter)?.label} encontrado` : 'Nenhum contrato encontrado'}
        </div>
      ) : (
        <>
          <div data-tb-tour="admin.contratos.lista" className="space-y-2">
          {filteredContracts.map(c => {
            const status = STATUS_LABELS[c.status] || { label: c.status, color: 'bg-z-trilho text-z-tinta-300' };
            const paid = paidCount(c);
            const total = totalCount(c);
            const profileBadge = getProfileBadge(c);
            const displayMode = getDisplayMode(getProfileType(c));
            return (
              <div key={c.id} {...corpo('admin.contratos.contrato', evento('contratos', c.id, `Contrato de ${c.customer?.name || 'cliente sem nome'}`))} className={`bg-z-poco-suave border rounded-xl p-4 hover:border-z-borda-forte transition-colors ${c.loanRequest?.profileType === 'AUTONOMO' ? 'border-sinal-yellow-800/40 hover:border-sinal-yellow-700/60' : 'border-z-divisoria'}`}>
                {/* Em linha só com espaço (xl): no tablet o menu lateral espremia o nome até sumir. */}
                <div className="flex flex-col xl:flex-row xl:items-center gap-3">
                  {/* Cliente */}
                  <div className="flex-1 min-w-0 xl:min-w-[220px]">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-tinta truncate">{c.customer?.name || '—'}</p>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${status.color}`}>{status.label}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${profileBadge.color}`}>{profileBadge.label}</span>
                      {c.paymentFrequency === 'DAILY' && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-sinal-yellow-900/30 text-sinal-yellow-400 border border-yellow-600/30 font-semibold">⚡ Diário</span>
                      )}
                    </div>
                    <p className="text-xs text-z-apagado mt-0.5">{c.customer?.cpf} · {c.customer?.phone}</p>
                  </div>

                  {/* Valores */}
                  <div className="grid grid-cols-3 gap-4 text-sm">
                    <div>
                      <p className="text-xs text-z-apagado">Valor</p>
                      <p className="font-bold text-tinta">{fmt(c.amount)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-z-apagado">Restante</p>
                      <p className={`font-bold ${c.remainingAmount > 0 ? 'text-sinal-yellow-400' : 'text-sinal-green-400'}`}>{fmt(c.remainingAmount)}</p>
                    </div>
                    {displayMode === 'PARCELAS' ? (
                      <div>
                        <p className="text-xs text-z-apagado">Recorrências</p>
                        <p className="font-bold text-tinta">{paid}/{total} <span className="text-xs text-z-apagado">pagas</span></p>
                      </div>
                    ) : displayMode === 'SALDO_JUROS' ? (
                      <div>
                        <p className="text-xs text-z-apagado">Juros do mês</p>
                        {CLOSED_STATUSES.has(c.status) ? <p className="font-bold text-z-secundario">Encerrado</p> : (() => {
                          const state = interestState(c);
                          const color = state === 'ATRASADO' ? 'text-sinal-red-400' : state === 'EM_ABERTO' ? 'text-sinal-yellow-400' : 'text-sinal-green-400';
                          return <p className={`font-bold ${color}`}>{INTEREST_STATE_LABEL[state]}</p>;
                        })()}
                      </div>
                    ) : displayMode === 'SALDO_DIARIAS' ? (
                      <div>
                        <p className="text-xs text-z-apagado">Diárias</p>
                        <p className="font-bold text-tinta">{paid}<span className="text-xs text-z-apagado">/{total} pagas</span></p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-xs text-z-apagado">Saldo</p>
                        <p className={`font-bold ${c.remainingAmount > 0 ? 'text-sinal-yellow-400' : 'text-sinal-green-400'}`}>{fmt(c.remainingAmount)}</p>
                      </div>
                    )}
                  </div>

                  {/* Vencimento / Atraso. Encerrado não tem próximo vencimento: a data gravada é histórica. */}
                  <div className="text-sm">
                    {CLOSED_STATUSES.has(c.status) ? (
                      <div className="flex items-center gap-1 text-z-secundario">
                        <CheckCircle size={14} />
                        <span>{c.status === 'CANCELLED' ? 'Cancelado' : `Quitado${c.lastPaymentDate ? ` em ${fmtDate(c.lastPaymentDate)}` : ''}`}</span>
                      </div>
                    ) : c.daysOverdue > 0 ? (
                      <div className="flex items-center gap-1 text-sinal-red-400">
                        <AlertTriangle size={14} />
                        <span className="font-bold">{c.daysOverdue}d atraso</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 text-z-secundario">
                        <Clock size={14} />
                        <span>Próx: {fmtDate(c.nextPaymentDate)}</span>
                      </div>
                    )}
                    <p className="text-xs text-z-sutil">{FREQ_LABELS[c.paymentFrequency] || c.paymentFrequency}</p>
                  </div>

                  {/* Ações */}
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <button
                      onClick={() => openDetails(c)}
                      className="flex items-center gap-1 px-3 py-1.5 bg-z-apoio hover:bg-z-trilho rounded-lg text-xs text-tinta transition-colors"
                    >
                      <Eye size={14} /> Detalhes
                    </button>
                    <button
                      onClick={() => openEdit(c)}
                      className="flex items-center gap-1 px-3 py-1.5 bg-z-apoio hover:bg-z-trilho rounded-lg text-xs text-tinta transition-colors"
                    >
                      <Edit2 size={14} /> Editar
                    </button>
                    <VerDetalhes chave="admin.contratos.contrato" origem={evento('contratos', c.id, `Contrato de ${c.customer?.name || 'cliente sem nome'}`)} rotulo={`contrato de ${c.customer?.name || 'cliente sem nome'}`} />
                  </div>
                </div>
              </div>
            );
          })}
          </div>
          <div className="flex flex-col items-center justify-between gap-3 pt-3 text-sm text-z-secundario md:flex-row">
            <Button
              variant="secondary"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page <= 1}
            >
              Anterior
            </Button>
            <span {...cartao('admin.contratos.pagina', origemTotal)}>Página {page} de {totalPages} · {totalContracts} contratos</span>
            <Button
              variant="secondary"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
            >
              Próxima
            </Button>
          </div>
        </>
      )}

      {/* ===== MODAL DETALHES ===== */}
      {detailsOpen && selected && (
        <div role="dialog" aria-modal="true" aria-label="Detalhes do contrato" className="fixed inset-0 bg-black/80 z-50 flex items-stretch md:items-center justify-center md:p-4">
          <div className="bg-z-poco-suave md:border border-z-divisoria md:rounded-2xl w-full max-w-2xl h-full md:h-auto md:max-h-[90vh] overflow-y-auto overscroll-contain">
            <div className="sticky top-0 z-10 bg-z-nivel flex items-center justify-between gap-2 px-3 py-3 md:p-5 border-b border-z-divisoria" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
              <button onClick={() => setDetailsOpen(false)} aria-label="Voltar para a lista" className="md:hidden min-h-[44px] rounded-lg bg-z-apoio px-3 text-sm text-tinta">← Voltar</button>
              <h2 className="font-bold text-lg flex-1 truncate">{selected.customer?.name || 'Detalhes do Contrato'}</h2>
              <button onClick={() => setDetailsOpen(false)} aria-label="Fechar" className="hidden md:block text-z-secundario hover:text-tinta"><X size={20} /></button>
            </div>

            <div className="p-3 md:p-5 space-y-5" style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
              {selected.customer?.id && (
                <div>
                  <button type="button" onClick={toggleCustomerInfo} disabled={customerInfoLoading} aria-expanded={!!customerInfo}
                    className="min-h-[48px] w-full rounded-xl bg-acento font-bold text-base-sobre-destaque disabled:opacity-60">
                    {customerInfoLoading ? 'Carregando ficha...' : customerInfo ? 'Ocultar ficha do cliente' : 'Ficha do cliente: contato e documentos'}
                  </button>
                  {customerInfo && (
                    <div className="mt-3">
                      <CustomerQuickAccess customer={customerInfo} renderDoc={(url, label) => (
                        <a href={url} target="_blank" rel="noopener noreferrer" className="min-h-[40px] inline-flex items-center rounded-lg bg-z-apoio px-3 text-xs text-z-tinta-200 hover:bg-z-trilho">{label}</a>
                      )} />
                    </div>
                  )}
                </div>
              )}
              {detailsLoading && (
                <div className="rounded-lg border border-z-borda bg-z-cartao p-3 text-sm text-z-tinta-300">
                  Carregando detalhes completos...
                </div>
              )}
              {/* Cliente */}
              <div className="grid grid-cols-2 gap-3">
                <div {...doCliente('admin.contratos.cliente')} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Cliente</p>
                  <p className="font-bold">{selected.customer?.name}</p>
                </div>
                <div {...doCliente('admin.contratos.cpf')} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">CPF</p>
                  <p className="font-bold">{selected.customer?.cpf}</p>
                </div>
                <div {...(selected.customer?.id ? corpo('admin.contratos.telefone', evento('clientes', selected.customer.id, selected.customer.name)) : {})} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Telefone</p>
                  {whatsappHref(selected.customer?.phone) ? (
                    <a
                      href={whatsappHref(selected.customer?.phone)!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-2 rounded-lg bg-sinal-green-600 px-3 py-2 text-sm font-bold text-white transition-colors hover:bg-sinal-green-700"
                      aria-label={`Abrir WhatsApp de ${selected.customer?.name || 'cliente'}`}
                    >
                      <PhoneCall size={14} />
                      {selected.customer?.phone || 'WhatsApp'}
                    </a>
                  ) : (
                    <p className="font-bold text-z-apagado">Sem telefone</p>
                  )}
                  {selected.customer?.id && <VerDetalhes chave="admin.contratos.telefone" origem={evento('clientes', selected.customer.id, selected.customer.name)} rotulo={`cadastro de ${selected.customer.name}`} />}
                </div>
                <div {...doContrato('admin.contratos.principal', { titulo: 'Valor Principal', valor: fmt(selected.principalAmount || selected.amount), definicao: 'Valor emprestado neste contrato.', campos: [['Valor do contrato', fmt(selected.amount)], ['Falta pagar do principal', fmt(selected.remainingAmount)]] })} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Valor Principal</p>
                  <p className="font-bold text-acento-ouro">{fmt(selected.principalAmount || selected.amount)}</p>
                </div>
                <div {...doContrato('admin.contratos.restante', { titulo: 'Valor Restante', valor: fmt(selected.remainingAmount), definicao: 'Principal que ainda falta neste contrato.', exclui: ['Juros e multas: estão na Dívida Total Atualizada.'], campos: [['Valor principal', fmt(selected.principalAmount || selected.amount)]] })} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Valor Restante</p>
                  <p className={`font-bold ${selected.remainingAmount > 0 ? 'text-sinal-yellow-400' : 'text-sinal-green-400'}`}>{fmt(selected.remainingAmount)}</p>
                </div>
                <div {...doContrato('admin.contratos.frequencia', { titulo: 'Frequência', valor: FREQ_LABELS[selected.paymentFrequency] || selected.paymentFrequency || 'Não informada', definicao: 'De quanto em quanto tempo este contrato cobra.', campos: [['Próximo vencimento gravado', fmtDate(selected.nextPaymentDate)]] })} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Frequência</p>
                  <p className="font-bold">{FREQ_LABELS[selected.paymentFrequency] || selected.paymentFrequency}</p>
                </div>
                <div {...doContrato('admin.contratos.valor_recorrencia', { titulo: 'Valor da Recorrência', valor: selected.dailyInstallmentAmount ? fmt(selected.dailyInstallmentAmount) : 'Não informado', definicao: 'Valor de cada recorrência gravado no contrato. Pode ser mudado em Editar Contrato.', aviso: 'As recorrências já criadas guardam valor próprio, que pode ser diferente deste.', registros: instList(selected).map(i => registroParcela(i)) })} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Valor da Recorrência</p>
                  <p className="font-bold">{selected.dailyInstallmentAmount ? fmt(selected.dailyInstallmentAmount) : '—'}</p>
                </div>
                <div {...doContrato('admin.contratos.taxa', { titulo: 'Taxa de Juros', valor: selected.interestRate ? `${selected.interestRate}%` : 'Não informada', definicao: 'Taxa mensal gravada no contrato.', aviso: selected.interestRate && selected.interestRate <= 1 ? 'Esta taxa parece gravada como fração: no cálculo, 0,3 vale 30%.' : !selected.interestRate ? 'Sem taxa no contrato, o cálculo usa a do cliente ou a do sistema.' : undefined })} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Taxa de Juros</p>
                  <p className="font-bold">{selected.interestRate ? `${selected.interestRate}%` : '—'}</p>
                </div>
                <div {...doContrato('admin.contratos.inicio', { titulo: 'Início', valor: fmtDate(selected.startDate), definicao: 'Data de início gravada no contrato.', campos: [['Contrato criado no sistema em', fmtDate(selected.createdAt)], ['Último pagamento gravado', fmtDate(selected.lastPaymentDate)]] })} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Início</p>
                  <p className="font-bold">{fmtDate(selected.startDate)}</p>
                </div>
                <div {...doCliente('admin.contratos.endereco')} className="bg-z-cartao p-3 rounded-lg col-span-2">
                  <p className="text-xs text-z-apagado">Endereço</p>
                  <p className="font-bold text-sm text-tinta">{fmtAddress(selected.customer)}</p>
                </div>
              </div>

              {/* Saldo atualizado pela API */}
              <div {...corpo('admin.contratos.divida_total', () => quitacao(detailPayoffBalance))} className="rounded-xl border border-sinal-red-700/50 bg-sinal-red-950/30 p-4 shadow-lg shadow-red-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-bold uppercase tracking-wide text-sinal-red-300">Dívida Total Atualizada</p><VerDetalhes chave="admin.contratos.divida_total" origem={() => quitacao(detailPayoffBalance)} rotulo="dívida total atualizada" className="-my-3" /></div>
                {loadingDetailPayoffBalance ? (
                  <p className="mt-2 text-sm text-sinal-red-200 animate-pulse">Calculando juros e multas de hoje...</p>
                ) : detailPayoffBalance ? (
                  <>
                    <p className="mt-1 text-3xl font-black text-sinal-red-100">{fmt(detailPayoffBalance.totalPayoffBalance || 0)}</p>
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
                      <p {...parteDaQuitacao('quitacao_principal', 'Principal', detailPayoffBalance.principalBalance || 0, 'Valor emprestado que ainda não foi pago.', { registros: [registroContrato(selected)] })} className="rounded-lg bg-base-rebaixo/30 p-2 text-z-tinta-300">Principal<br /><span className="font-bold text-tinta">{fmt(detailPayoffBalance.principalBalance || 0)}</span></p>
                      <p {...parteDaQuitacao('quitacao_juros', 'Juros', detailPayoffBalance.interestBalance || 0, 'Soma das cobranças de juros em aberto.', { exclui: ['Multa e mora: estão em Multas.'], total: detailPayoffBalance.interestBalance || 0, formatar: fmt, registros: jurosAbertos.map(i => registroParcela(i, Number(i.amount || 0))) })} className="rounded-lg bg-base-rebaixo/30 p-2 text-z-tinta-300">Juros<br /><span className="font-bold text-sinal-yellow-300">{fmt(detailPayoffBalance.interestBalance || 0)}</span></p>
                      <p {...parteDaQuitacao('quitacao_multas', 'Multas', detailPayoffBalance.feeBalance || 0, 'Multa e mora já gravadas nas cobranças em aberto.', { aviso: 'O saldo usa a multa gravada no banco. A lista de recorrências calcula a multa até hoje, por isso os dois valores podem ser diferentes.', total: detailPayoffBalance.feeBalance || 0, formatar: fmt, registros: parcelasAbertas.filter(i => Number(i.lateFeeAmount || i.fineAccumulated || 0) > 0).map(i => registroParcela(i, Number(i.lateFeeAmount || i.fineAccumulated || 0))) })} className="rounded-lg bg-base-rebaixo/30 p-2 text-z-tinta-300">Multas<br /><span className="font-bold text-sinal-red-300">{fmt(detailPayoffBalance.feeBalance || 0)}</span></p>
                      <p {...parteDaQuitacao('quitacao_cobranca', 'Cobrança atual', detailPayoffBalance.cycleChargeBalance || 0, 'Juros mais multas em aberto, sem o principal.', { campos: [['Juros', fmt(detailPayoffBalance.interestBalance || 0)], ['Multas', fmt(detailPayoffBalance.feeBalance || 0)]], registros: jurosAbertos.map(i => registroParcela(i)) })} className="rounded-lg bg-base-rebaixo/30 p-2 text-z-tinta-300">Cobrança atual<br /><span className="font-bold text-acento-ouro">{fmt(detailPayoffBalance.cycleChargeBalance || 0)}</span></p>
                    </div>
                  </>
                ) : (
                  <p className="mt-2 text-sm text-sinal-red-200">Saldo atualizado indisponível. Reabra o modal ou use Registrar Pagamento Parcial/Avulso.</p>
                )}
              </div>

              {/* Notas Admin */}
              {selected.adminNotes && (
                <div {...doContrato('admin.contratos.observacoes', { titulo: 'Observações Admin', valor: 'Anotação interna', definicao: 'Texto escrito pela equipe em Editar Contrato. O cliente não vê.', aviso: 'Quem mudou e quando fica no histórico do contrato, logo abaixo.' })} className="bg-sinal-yellow-900/20 border border-sinal-yellow-700/40 rounded-lg p-3">
                  <p className="text-xs text-sinal-yellow-400 font-bold mb-1">Observações Admin</p>
                  <p className="text-sm text-tinta">{selected.adminNotes}</p>
                </div>
              )}

              {/* Comprovantes do contrato (PaymentReceipt) */}
              <div className="bg-sinal-amber-900/10 border border-sinal-amber-700/30 rounded-lg p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-sinal-amber-400 flex items-center gap-2">
                    <Image size={16} /> Comprovantes do Cliente
                    {selectedPaymentReceipts.filter(r => isPendingReceipt(r.status)).length > 0 && (
                      <span className="bg-amber-500 text-black text-xs font-black px-2 py-0.5 rounded-full">
                        {selectedPaymentReceipts.filter(r => isPendingReceipt(r.status)).length} pendente(s)
                      </span>
                    )}
                  </h3>
                  <VerDetalhes chave="admin.contratos.comprovantes_pendentes" origem={origemComprovantes} rotulo="comprovantes do contrato" className="-my-3" />
                </div>
                {selectedPaymentReceipts.length === 0 ? (
                  <p className="text-xs text-z-apagado">Nenhum comprovante enviado pelo cliente.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedPaymentReceipts.map((r) => {
                      const mediaUrl = receiptMediaUrl(r);
                      const pending = isPendingReceipt(r.status);
                      return (
                        <div key={r.id} {...corpo('admin.contratos.comprovante', evento('comprovantes', r.id))} className="bg-z-poco-suave border border-z-divisoria rounded-lg p-3 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1">
                                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                  pending ? 'bg-amber-500/20 text-sinal-amber-400' :
                                  r.status === 'APPROVED' ? 'bg-green-500/20 text-sinal-green-400' :
                                  'bg-red-500/20 text-sinal-red-400'
                                }`}>
                                  {pending ? '⏳ Pendente' : r.status === 'APPROVED' ? '✓ Aprovado' : '✗ Rejeitado'}
                                </span>
                                <span className="text-sm font-bold text-tinta">{r.amount != null ? fmt(r.amount) : 'Valor a confirmar'}</span>
                              </div>
                              <p className="text-xs text-z-apagado">
                                Enviado em {fmtDate(r.submittedAt || r.createdAt)}
                                {r.reviewedAt && ` · Revisado em ${fmtDate(r.reviewedAt)}`}
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              {mediaUrl && (
                                <a href={mediaUrl} target="_blank" rel="noopener noreferrer"
                                  className="text-xs bg-z-apoio hover:bg-z-trilho text-tinta px-3 py-1.5 rounded-lg flex items-center gap-1">
                                  <ExternalLink size={12} /> Ver
                                </a>
                              )}
                              {pending && (
                                <button
                                  onClick={() => { setReceiptPreview(r); setReceiptRejectReason(''); setReceiptApproveAmount(r.amount ? String(r.amount) : ''); }}
                                  className="text-xs bg-acento text-base-sobre-destaque px-3 py-1.5 rounded-lg font-bold hover:bg-yellow-500"
                                >
                                  Aprovar / Rejeitar
                                </button>
                              )}
                              <VerDetalhes chave="admin.contratos.comprovante" origem={evento('comprovantes', r.id)} rotulo={`comprovante enviado em ${fmtDate(r.submittedAt || r.createdAt)}`} />
                            </div>
                          </div>

                          {pending && mediaUrl && (
                            <ReceiptMediaPreview url={mediaUrl} alt="Comprovante pendente" className="max-h-[300px] w-full max-w-full object-contain" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Parcelas */}
              <div>
                <button
                  onClick={() => setExpandedInstallments(!expandedInstallments)}
                  className="flex items-center gap-2 w-full text-left font-bold text-acento-ouro mb-3"
                >
                  {expandedInstallments ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  {(() => {
                    const mode = getDisplayMode(getProfileType(selected));
                    const total = totalCount(selected);
                    if (mode === 'PARCELAS') {
                      return <>Recorrências ({paidCount(selected)}/{total} pagas)</>;
                    }
                    if (mode === 'SALDO_JUROS') {
                      const state = interestState(selected);
                      return <>Cobranças · Saldo {fmt(selected.remainingAmount)} · {INTEREST_STATE_LABEL[state]}</>;
                    }
                    if (mode === 'SALDO_DIARIAS') {
                      return <>Diárias ({paidCount(selected)}/{total} pagas) · Saldo {fmt(selected.remainingAmount)}</>;
                    }
                    return <>Cobranças · Saldo {fmt(selected.remainingAmount)}</>;
                  })()}
                </button>
                <VerDetalhes chave="admin.contratos.recorrencias" origem={origemRecorrencias} rotulo="recorrências do contrato" className="-mt-3 mb-2 -ml-2" />

                {expandedInstallments && (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {(selected.installments || []).map((inst, idx) => (
                      <div key={inst.id} {...corpo('admin.contratos.recorrencia', evento('parcelas', inst.id))} className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border ${inst.status === 'PAID' ? 'border-sinal-green-800 bg-sinal-green-900/10' : 'border-z-divisoria bg-z-cartao'}`}>
                        <div>
                          <p className="text-sm font-bold">#{idx + 1} — {fmt(installmentTotal(inst))}</p>
                          {Number(inst.lateFeeAmount || 0) > 0 && (
                            <p className="text-xs text-sinal-red-400">Base {fmt(inst.amount)} + atraso {fmt(Number(inst.lateFeeAmount || 0))}</p>
                          )}
                          <p className="text-xs text-z-apagado">
                            Vence: {fmtDate(inst.dueDate)}
                            {inst.paidAt && ` · Pago em: ${fmtDate(inst.paidAt)}`}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {inst.status === 'PAID' ? (
                            <CheckCircle size={16} className="text-sinal-green-400" />
                          ) : inst.status === 'AWAITING_CONFIRMATION' ? (
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-sinal-amber-400 flex items-center gap-1"><Hourglass size={12} /> Aguardando</span>
                              {inst.proofUrl && (
                                <a href={inst.proofUrl} target="_blank" rel="noopener noreferrer"
                                  className="text-xs text-z-secundario hover:text-tinta underline flex items-center gap-1">
                                  <ExternalLink size={10} /> Comprovante
                                </a>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleManualMarkPaid(inst)}
                                disabled={processingBaixa.has(inst.id)}
                                className="text-xs bg-sinal-green-600 text-white px-3 py-1 rounded-lg font-bold hover:bg-sinal-green-700 transition-colors disabled:opacity-50"
                              >
                                {processingBaixa.has(inst.id) ? '...' : 'Baixa ✓'}
                              </button>
                              <button
                                onClick={() => { setDetailsOpen(false); openPayment(selected, inst); }}
                                className="text-xs bg-acento text-base-sobre-destaque px-3 py-1 rounded-lg font-bold hover:bg-yellow-500 transition-colors"
                              >
                                Registrar
                              </button>
                            </div>
                          )}
                          <VerDetalhes chave="admin.contratos.recorrencia" origem={evento('parcelas', inst.id)} rotulo={`recorrência ${idx + 1}, vence em ${fmtDate(inst.dueDate)}`} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                <Button variant="secondary" onClick={() => setDetailsOpen(false)} className="w-full">Fechar</Button>
                {!CLOSED_STATUSES.has(selected.status) && (
                  <Button onClick={() => openPartialPayment(selected)} className="w-full bg-acento hover:bg-yellow-500 text-base-sobre-destaque">
                    <DollarSign size={16} /> Registrar Pagamento Parcial/Avulso
                  </Button>
                )}
                {!CLOSED_STATUSES.has(selected.status) && (selected.installments || []).some(i => i.status === 'OPEN' || i.status === 'LATE' || i.status === 'AWAITING_CONFIRMATION') && (
                  <Button
                    onClick={handleSettleAll}
                    disabled={settlingAll}
                    className="w-full bg-sinal-green-600 hover:bg-sinal-green-700 disabled:opacity-50"
                  >
                    {settlingAll ? 'Quitando...' : 'Quitação Total 🏁'}
                  </Button>
                )}
                <Button onClick={() => { setDetailsOpen(false); openEdit(selected); }} className="w-full">
                  <Edit2 size={16} /> Editar Contrato
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL APROVAR COMPROVANTE (PaymentReceipt do contrato) ===== */}
      {receiptPreview && (
        <div className="fixed inset-0 bg-black/90 z-[60] flex items-center justify-center p-4">
          <div className="bg-z-poco-suave border border-z-divisoria rounded-2xl w-full max-w-2xl max-h-[95vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b border-z-divisoria sticky top-0 bg-z-nivel z-10">
              <h2 className="font-bold text-lg text-tinta">Aprovar Comprovante</h2>
              <button onClick={() => { setReceiptPreview(null); setReceiptApproveAmount(''); }} className="text-z-secundario hover:text-tinta"><X size={20} /></button>
            </div>

            <div className="p-5 space-y-4">
              {/* Info */}
              <div className="grid grid-cols-2 gap-3">
                <div {...(receiptPreview.customerId || selected?.customer?.id ? cartao('admin.contratos.aprovar_cliente', evento('clientes', receiptPreview.customerId || selected!.customer.id, receiptPreview.customerName || selected?.customer?.name)) : {})} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Cliente</p>
                  <p className="font-bold text-tinta">{receiptPreview.customerName || selected?.customer?.name || '—'}</p>
                </div>
                <div {...cartao('admin.contratos.aprovar_valor', evento('comprovantes', receiptPreview.id))} className="bg-z-cartao p-3 rounded-lg">
                  <p className="text-xs text-z-apagado">Valor</p>
                  <p className="font-bold text-acento-ouro">{receiptPreview.amount != null ? fmt(receiptPreview.amount) : 'Valor a confirmar'}</p>
                </div>
              </div>

              {/* Preview do comprovante */}
              {receiptMediaUrl(receiptPreview) && (
                <div className="bg-base-poco rounded-lg p-2 border border-z-divisoria">
                  <ReceiptMediaPreview url={receiptMediaUrl(receiptPreview)} alt="Comprovante" />
                </div>
              )}

              {/* Aviso - tipo de pagamento */}
              <div className="bg-sinal-blue-900/20 border border-sinal-blue-700/40 rounded-lg p-3 text-xs text-sinal-blue-300">
                <strong>Como aprovar?</strong><br />
                • <span className="text-sinal-yellow-300 font-bold">Juros do Mês</span>: CLT/Garantia. Não abate do capital. Gera nova recorrência de juros para o próximo mês.<br />
                • <span className="text-sinal-green-300 font-bold">Amortização</span>: Comércio/Diário. Abate o valor pago do principal.<br />
                • <span className="text-acento-ouro font-bold">Quitação Total</span>: Encerra o contrato (remainingAmount = 0).
              </div>

              <div>
                <label className="block text-xs font-bold mb-1 text-z-secundario">Valor pago confirmado pelo comprovante</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={receiptApproveAmount}
                  onChange={e => setReceiptApproveAmount(e.target.value)}
                  placeholder="Ex: 300.00"
                  className="w-full bg-z-cartao border border-z-campo-800 rounded-lg px-3 py-2 text-sm text-tinta"
                />
                <p className="mt-1 text-xs text-z-apagado">Obrigatório para comprovante recebido via WhatsApp.</p>
              </div>

              {/* Motivo de rejeição */}
              <div>
                <label className="block text-xs font-bold mb-1 text-z-secundario">Motivo (se rejeitar):</label>
                <input
                  type="text"
                  value={receiptRejectReason}
                  onChange={e => setReceiptRejectReason(e.target.value)}
                  placeholder="Opcional — ex.: comprovante ilegível"
                  className="w-full bg-z-cartao border border-z-campo-800 rounded-lg px-3 py-2 text-sm text-tinta"
                />
              </div>

              {/* Botões de ação */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  disabled={approvingReceipt}
                  onClick={() => handleApproveReceiptFromDetails(receiptPreview, 'INTEREST_ONLY')}
                  className="bg-sinal-yellow-600 hover:bg-sinal-yellow-700 text-white px-4 py-3 rounded-lg font-bold text-sm disabled:opacity-50 transition-colors"
                >
                  💰 Somente Juros do Mês
                </button>
                <button
                  disabled={approvingReceipt}
                  onClick={() => handleApproveReceiptFromDetails(receiptPreview, 'AMORTIZATION')}
                  className="bg-sinal-green-600 hover:bg-sinal-green-700 text-white px-4 py-3 rounded-lg font-bold text-sm disabled:opacity-50 transition-colors"
                >
                  📉 Amortização (Diária)
                </button>
                <button
                  disabled={approvingReceipt}
                  onClick={() => handleApproveReceiptFromDetails(receiptPreview, 'DISCHARGE')}
                  className="bg-acento hover:bg-yellow-500 text-base-sobre-destaque px-4 py-3 rounded-lg font-bold text-sm disabled:opacity-50 transition-colors"
                >
                  🏁 Quitação Total
                </button>
                <button
                  disabled={approvingReceipt}
                  onClick={() => handleRejectReceiptFromDetails(receiptPreview)}
                  className="bg-sinal-red-600 hover:bg-sinal-red-700 text-white px-4 py-3 rounded-lg font-bold text-sm disabled:opacity-50 transition-colors"
                >
                  ✗ Rejeitar
                </button>
              </div>

              {approvingReceipt && (
                <p className="text-center text-xs text-z-secundario animate-pulse">Processando...</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL EDITAR ===== */}
      {editOpen && selected && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="bg-z-poco-suave border border-z-divisoria rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b border-z-divisoria">
              <h2 className="font-bold text-lg">Editar Contrato</h2>
              <button onClick={() => setEditOpen(false)} className="text-z-secundario hover:text-tinta"><X size={20} /></button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-bold mb-1">Valor da Recorrência/Diária (R$)</label>
                <input
                  type="number"
                  value={editData.dailyInstallmentAmount}
                  onChange={e => setEditData(d => ({ ...d, dailyInstallmentAmount: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none"
                  placeholder="Ex: 120.00"
                />
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Próximo Vencimento</label>
                <input
                  type="date"
                  value={editData.nextPaymentDate}
                  onChange={e => setEditData(d => ({ ...d, nextPaymentDate: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none"
                />
              </div>
              <div>
                <label className="block text-sm font-bold mb-1">Observações</label>
                <textarea
                  value={editData.adminNotes}
                  onChange={e => setEditData(d => ({ ...d, adminNotes: e.target.value }))}
                  rows={3}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none resize-none"
                  placeholder="Notas internas do contrato..."
                />
              </div>
              <div className="flex gap-3 pt-2">
                <Button variant="secondary" onClick={() => setEditOpen(false)} className="flex-1">Cancelar</Button>
                <Button onClick={handleSaveEdit} disabled={saving} className="flex-1">
                  <Save size={16} /> {saving ? 'Salvando...' : 'Salvar'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL ANALISAR COMPROVANTE ===== */}
      {proofPreview && (
        <div className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4">
          <div className="bg-z-poco-suave border border-sinal-amber-700/40 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b border-z-divisoria">
              <h2 className="font-bold text-lg flex items-center gap-2 text-sinal-amber-400">
                <Hourglass size={18} /> Validar Comprovante
              </h2>
              <button onClick={() => setProofPreview(null)} className="text-z-secundario hover:text-tinta"><X size={20} /></button>
            </div>
            <div className="p-5 space-y-4">
              {/* Cliente */}
              <div {...cartao('admin.contratos.validar_cliente', evento('parcelas', proofPreview.installmentId))} className="bg-z-cartao p-3 rounded-lg">
                <p className="text-xs text-z-apagado">Cliente</p>
                <p className="font-bold text-tinta">{proofPreview.customer?.name || '—'}</p>
                <p className="text-sm text-z-secundario">{proofPreview.customer?.cpf} · {proofPreview.customer?.phone}</p>
                <p className="text-sm text-sinal-amber-400 font-bold mt-1">Recorrência de {fmt(proofPreview.amount)} — Vence {fmtDate(proofPreview.dueDate)}</p>
              </div>

              {/* Preview da imagem */}
              {proofPreview.proofUrl ? (
                proofPreview.proofUrl.startsWith('data:image') || proofPreview.proofUrl.match(/\.(jpg|jpeg|png|gif|webp)/i) ? (
                  <div className="rounded-xl overflow-hidden border border-z-borda">
                    <img src={proofPreview.proofUrl} alt="Comprovante" className="w-full max-h-80 object-contain bg-base-poco" />
                  </div>
                ) : (
                  <a href={proofPreview.proofUrl} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-3 bg-z-cartao border border-z-borda rounded-lg p-4 hover:border-z-borda-extra transition-colors">
                    <FileText size={32} className="text-sinal-red-400 shrink-0" />
                    <div>
                      <p className="text-sm font-bold text-tinta">Abrir Comprovante</p>
                      <p className="text-xs text-z-apagado">Clique para visualizar o arquivo</p>
                    </div>
                    <ExternalLink size={16} className="text-z-apagado ml-auto" />
                  </a>
                )
              ) : (
                <p className="text-z-apagado text-sm text-center py-4">Sem comprovante anexado</p>
              )}

              {/* Campo para motivo de rejeição */}
              <div>
                <label className="block text-sm font-bold mb-1 text-z-tinta-300">Motivo da Rejeição (opcional)</label>
                <input
                  type="text"
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-red-500 outline-none text-sm"
                  placeholder="Ex: Imagem ilegível, valor incorreto..."
                />
              </div>

              {/* Botões */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  onClick={() => handleRejectProof(proofPreview)}
                  disabled={processingProof}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl bg-sinal-red-900/30 border border-sinal-red-700/50 hover:border-red-500 text-sinal-red-400 font-bold text-sm transition-all disabled:opacity-50"
                >
                  <XCircle size={18} /> {processingProof ? '...' : 'Rejeitar'}
                </button>
                <button
                  onClick={() => handleConfirmProof(proofPreview)}
                  disabled={processingProof}
                  className="flex items-center justify-center gap-2 py-3 rounded-xl bg-sinal-green-900/30 border border-sinal-green-700/50 hover:border-green-500 text-sinal-green-400 font-bold text-sm transition-all disabled:opacity-50"
                >
                  <CheckCircle2 size={18} /> {processingProof ? '...' : 'Confirmar Pago'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL PAGAMENTO PARCIAL / AVULSO ===== */}
      {partialPaymentOpen && selected && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="bg-z-poco-suave border border-z-divisoria rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b border-z-divisoria">
              <h2 className="font-bold text-lg">Registrar Pagamento Parcial/Avulso</h2>
              <button onClick={() => setPartialPaymentOpen(false)} className="text-z-secundario hover:text-tinta"><X size={20} /></button>
            </div>
            <div className="p-5 space-y-4">
              <div {...cartao('admin.contratos.parcial_saldo', (): Origem => ({ ...(quitacao(payoffBalance) as DaTela), registros: [registroContrato(selected)] }))} className="bg-z-cartao p-3 rounded-lg space-y-1">
                <p className="text-xs text-z-apagado">Cliente</p>
                <p className="font-bold">{selected.customer?.name}</p>
                {loadingPayoffBalance ? (
                  <p className="text-sm text-z-apagado animate-pulse">Calculando saldo...</p>
                ) : payoffBalance ? (
                  <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
                    <p className="text-z-secundario">Multas: <span className="text-sinal-red-400 font-bold">{fmt(payoffBalance.feeBalance || 0)}</span></p>
                    <p className="text-z-secundario">Juros: <span className="text-sinal-yellow-400 font-bold">{fmt(payoffBalance.interestBalance || 0)}</span></p>
                    <p className="text-z-secundario">Principal: <span className="text-tinta font-bold">{fmt(payoffBalance.principalBalance || 0)}</span></p>
                    <p className="text-z-secundario">Total: <span className="text-acento-ouro font-bold">{fmt(payoffBalance.totalPayoffBalance || 0)}</span></p>
                  </div>
                ) : (
                  <p className="text-sm text-sinal-red-400">Saldo não carregado</p>
                )}
              </div>

              <div className="bg-sinal-blue-900/20 border border-sinal-blue-700/40 rounded-lg p-3 text-xs text-sinal-blue-300">
                Aplicação automática: multas/mora → juros → principal. Registro fica rastreável em Transaction com contrato:{selected.id}.
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Valor Recebido (R$)</label>
                <input
                  type="number"
                  value={paymentData.amount}
                  onChange={e => setPaymentData(d => ({ ...d, amount: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Método</label>
                <select
                  value={paymentData.paymentMethod}
                  onChange={e => setPaymentData(d => ({ ...d, paymentMethod: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none"
                >
                  <option value="PIX">PIX</option>
                  <option value="DINHEIRO">Dinheiro</option>
                  <option value="TED">TED/Transferência</option>
                  <option value="CARTAO">Cartão</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Comprovante (PDF ou Imagem)</label>
                {!paymentData.receiptUrl ? (
                  <label className="flex flex-col items-center justify-center w-full h-28 border-2 border-dashed border-z-borda rounded-lg cursor-pointer hover:border-acento-ouro transition-colors bg-base-poco">
                    <Upload size={28} className="text-z-apagado mb-2" />
                    <span className="text-sm text-z-apagado">{uploadingReceipt ? 'Carregando...' : 'Clique para anexar PDF ou imagem'}</span>
                    <input type="file" accept="image/*,application/pdf" onChange={handleReceiptUpload} disabled={uploadingReceipt} className="hidden" />
                  </label>
                ) : (
                  <div className="bg-base-poco border border-z-borda rounded-lg p-3 flex items-center justify-between">
                    <span className="text-sm text-tinta">Comprovante anexado</span>
                    <button onClick={() => setPaymentData(d => ({ ...d, receiptUrl: '' }))} className="text-sinal-red-400 hover:text-sinal-red-300"><X size={18} /></button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Observações</label>
                <input
                  type="text"
                  value={paymentData.notes}
                  onChange={e => setPaymentData(d => ({ ...d, notes: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none"
                  placeholder="Ex: Pagamento parcial no balcão"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <Button variant="secondary" onClick={() => setPartialPaymentOpen(false)} className="flex-1">Cancelar</Button>
                <Button onClick={handleRegisterPartialPayment} disabled={registering || loadingPayoffBalance} className="flex-1">
                  <DollarSign size={16} /> {registering ? 'Registrando...' : 'Confirmar'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== MODAL PAGAMENTO MANUAL ===== */}
      {paymentOpen && selected && selectedInstallment && (
        <div className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4">
          <div className="bg-z-poco-suave border border-z-divisoria rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between p-5 border-b border-z-divisoria">
              <h2 className="font-bold text-lg">Registrar Pagamento</h2>
              <button onClick={() => setPaymentOpen(false)} className="text-z-secundario hover:text-tinta"><X size={20} /></button>
            </div>
            <div className="p-5 space-y-4">
              <div {...cartao('admin.contratos.pagamento_recorrencia', evento('parcelas', selectedInstallment.id))} className="bg-z-cartao p-3 rounded-lg">
                <p className="text-xs text-z-apagado">Cliente</p>
                <p className="font-bold">{selected.customer?.name}</p>
                <p className="text-sm text-acento-ouro">Recorrência de {fmt(installmentTotal(selectedInstallment))} · Vence {fmtDate(selectedInstallment.dueDate)}</p>
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Valor Recebido (R$)</label>
                <input
                  type="number"
                  value={paymentData.amount}
                  onChange={e => setPaymentData(d => ({ ...d, amount: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Método</label>
                <select
                  value={paymentData.paymentMethod}
                  onChange={e => setPaymentData(d => ({ ...d, paymentMethod: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none"
                >
                  <option value="PIX">PIX</option>
                  <option value="DINHEIRO">Dinheiro</option>
                  <option value="TED">TED/Transferência</option>
                  <option value="CARTAO">Cartão</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Comprovante (PDF ou Imagem)</label>
                {!paymentData.receiptUrl ? (
                  <label className="flex flex-col items-center justify-center w-full h-32 border-2 border-dashed border-z-borda rounded-lg cursor-pointer hover:border-acento-ouro transition-colors bg-base-poco">
                    <Upload size={32} className="text-z-apagado mb-2" />
                    <span className="text-sm text-z-apagado">
                      {uploadingReceipt ? 'Carregando...' : 'Clique para anexar PDF ou imagem'}
                    </span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      onChange={handleReceiptUpload}
                      disabled={uploadingReceipt}
                      className="hidden"
                    />
                  </label>
                ) : (
                  <div className="relative">
                    {paymentData.receiptUrl.includes('application/pdf') ? (
                      <div className="bg-base-poco border border-z-borda rounded-lg p-4 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <FileText size={24} className="text-sinal-red-400" />
                          <span className="text-sm text-tinta">Comprovante.pdf</span>
                        </div>
                        <button
                          onClick={() => setPaymentData(d => ({ ...d, receiptUrl: '' }))}
                          className="text-sinal-red-400 hover:text-sinal-red-300"
                        >
                          <X size={20} />
                        </button>
                      </div>
                    ) : (
                      <div className="relative">
                        <img src={paymentData.receiptUrl} alt="Preview" className="w-full h-48 object-cover rounded-lg border border-z-borda" />
                        <button
                          onClick={() => setPaymentData(d => ({ ...d, receiptUrl: '' }))}
                          className="absolute top-2 right-2 bg-sinal-red-600 text-white rounded-full p-1 hover:bg-sinal-red-700"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-bold mb-1">Observações</label>
                <input
                  type="text"
                  value={paymentData.notes}
                  onChange={e => setPaymentData(d => ({ ...d, notes: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta focus:border-acento-foco outline-none"
                  placeholder="Ex: Pago pessoalmente"
                />
              </div>

              <div className="flex gap-3 pt-2">
                <Button variant="secondary" onClick={() => setPaymentOpen(false)} className="flex-1">Cancelar</Button>
                <Button onClick={handleRegisterPayment} disabled={registering} className="flex-1">
                  <DollarSign size={16} /> {registering ? 'Registrando...' : 'Confirmar Pagamento'}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
