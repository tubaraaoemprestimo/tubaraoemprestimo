import { recurrenceCount } from '../../utils/recurrence';



import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../services/apiClient';
import { Check, X, Eye, Maximize, Layers, Download, Filter, Video, Users, Phone, FileWarning, Send, AlertTriangle, MapPin, FileText, ExternalLink, Trash, Pause, Play, Bell, MessageSquare, CheckSquare, Square, Megaphone } from 'lucide-react';
import { Button } from '../../components/Button';
import { SupplementalReview } from '../../components/admin/SupplementalReview';
import { brl, cartao, corpo, dataHora, evento, type DaTela, type Origem, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';
import { apiService } from '../../services/apiService';
import { emailService } from '../../services/emailService';
import { LoanRequest, LoanStatus } from '../../types';
import { getApiBaseUrl } from '../../services/runtimeConfig';
import { ImageViewer } from '../../components/ImageViewer';
import { useToast } from '../../components/Toast';
import ConsultaCPFCard from '../../components/ConsultaCPFCard';

// Cores dos perfis para badges coloridas
const PROFILE_COLORS: Record<string, { bg: string; text: string; label: string }> = {
    CLT: { bg: 'bg-z-trilho-forte-gray', text: 'text-tinta', label: 'CLT' },
    AUTONOMO: { bg: 'bg-sinal-green-600', text: 'text-white', label: 'Comércio' },
    MOTO: { bg: 'bg-blue-600', text: 'text-white', label: 'Fin. Moto' },
    GARANTIA: { bg: 'bg-yellow-500', text: 'text-black', label: 'Garantia' },
    LIMPA_NOME: { bg: 'bg-purple-600', text: 'text-white', label: 'Limpa Nome' },
    GARANTIA_VEICULO: { bg: 'bg-yellow-500', text: 'text-black', label: 'Garantia' },
};

// Guias por tipo de serviço
const PROFILE_TABS = [
    { id: 'ALL', label: 'Todos', bg: 'bg-zinc-200', text: 'text-black', border: 'border-zinc-300', profileTypes: [] as string[] },
    { id: 'CLT', label: 'CLT', bg: 'bg-z-trilho-forte-gray', text: 'text-tinta', border: 'border-gray-600', profileTypes: ['CLT'] },
    { id: 'AUTONOMO', label: 'Comércio', bg: 'bg-sinal-green-600', text: 'text-white', border: 'border-green-600', profileTypes: ['AUTONOMO'] },
    { id: 'MOTO', label: 'Fin. Moto', bg: 'bg-blue-600', text: 'text-white', border: 'border-blue-600', profileTypes: ['MOTO'] },
    { id: 'GARANTIA', label: 'Garantia', bg: 'bg-yellow-500', text: 'text-black', border: 'border-yellow-500', profileTypes: ['GARANTIA', 'GARANTIA_VEICULO'] },
    { id: 'LIMPA_NOME', label: 'Limpa Nome', bg: 'bg-purple-600', text: 'text-white', border: 'border-purple-600', profileTypes: ['LIMPA_NOME'] },
];

// Abas de status crítico
const STATUS_TABS = [
    { id: 'ALL', label: 'Todos', statuses: [] as string[], badge: 'bg-zinc-700' },
    { id: 'PENDING_ANALYSIS', label: 'Em Análise', statuses: ['PENDING', 'WAITING_DOCS'], badge: 'bg-sinal-yellow-600' },
    { id: 'AWAITING_ACCEPTANCE', label: 'Aguardando Aceite', statuses: ['PENDING_ACCEPTANCE'], badge: 'bg-sinal-orange-600' },
    { id: 'ACCEPTED', label: 'Aceitas', statuses: ['APPROVED'], badge: 'bg-sinal-green-600' },
    { id: 'ACTIVE', label: 'Ativas', statuses: ['ACTIVE'], badge: 'bg-blue-600' },
    { id: 'PAUSED', label: 'Pausadas', statuses: ['PAUSED'], badge: 'bg-gray-600' },
    { id: 'REJECTED', label: 'Rejeitadas', statuses: ['REJECTED'], badge: 'bg-sinal-red-600' }
];

const getProfileBadge = (profileType: string | undefined) => {
    const config = PROFILE_COLORS[profileType || ''] || { bg: 'bg-z-trilho', text: 'text-tinta', label: profileType || 'N/A' };
    return (
        <span className={`px-2 py-0.5 rounded text-xs font-bold ${config.bg} ${config.text}`}>
            {config.label}
        </span>
    );
};

export const Requests: React.FC = () => {
    const { addToast } = useToast();
    const [requests, setRequests] = useState<LoanRequest[]>([]);
    const [selectedRequest, setSelectedRequest] = useState<LoanRequest | null>(null);
    const [viewingImage, setViewingImage] = useState<{ urls: string[]; title: string } | null>(null);
    const [processing, setProcessing] = useState<string | null>(null);

    // Document Request Modal
    const [isDocRequestOpen, setIsDocRequestOpen] = useState(false);
    const [docRequestDesc, setDocRequestDesc] = useState('');

    // Approval Modal with Counteroffer
    const [isApprovalModalOpen, setIsApprovalModalOpen] = useState(false);
    const [approvedAmount, setApprovedAmount] = useState('');
    const [approvedInterestRate, setApprovedInterestRate] = useState('');
    const [approvedBillingType, setApprovedBillingType] = useState<'DAILY' | 'MONTHLY'>('MONTHLY');
    const [approvedInstallments, setApprovedInstallments] = useState('');
    const [approvedCompanyPaymentDay, setApprovedCompanyPaymentDay] = useState('');
    const [fixedInstallmentAmount, setFixedInstallmentAmount] = useState('');

    // Contract Activation Modal (FASE 2)
    const [isActivationModalOpen, setIsActivationModalOpen] = useState(false);
    const [contractData, setContractData] = useState({
        principalAmount: '',
        dailyInstallmentAmount: '',
        fixedInstallmentAmount: '',
        totalInstallments: '',
        firstPaymentDate: '',
        pixReceiptUrl: '',
        interestRate: '',
        paymentFrequency: 'MONTHLY',
        dueDay: '',
        adminNotes: ''
    });
    const [uploadingPix, setUploadingPix] = useState(false);

    // PIX Receipt Modal
    const [isPixModalOpen, setIsPixModalOpen] = useState(false);
    const [pixUploadUrl, setPixUploadUrl] = useState('');
    const [uploadingPixDedicated, setUploadingPixDedicated] = useState(false);
    const [attachingPix, setAttachingPix] = useState(false);

    // Send Access Modal
    const [isSendAccessOpen, setIsSendAccessOpen] = useState(false);
    const [sendAccessTarget, setSendAccessTarget] = useState<LoanRequest | null>(null);
    const [sendingAccess, setSendingAccess] = useState(false);

    // Editing Values
    const [isEditing, setIsEditing] = useState(false);
    const [editAmount, setEditAmount] = useState<string>('');
    const [editInstallments, setEditInstallments] = useState<string>('');

    // Filters
    const [filterStatus, setFilterStatus] = useState<string>('ALL');
    const [filterProfile, setFilterProfile] = useState<string>('ALL');
    const navigate = useNavigate();
    // Contagem de propostas de celular em aberto (módulo separado). null = módulo desligado.
    const [phoneApplicationsCount, setPhoneApplicationsCount] = useState<number | null>(null);
    useEffect(() => {
        api.get<{ applications: { status: string }[] }>('/admin/phone-financing/applications').then(({ data, error }) => {
            if (!error && data?.applications) setPhoneApplicationsCount(data.applications.filter(a => ['submitted', 'under_review', 'awaiting_documents'].includes(a.status)).length);
        }).catch(() => {});
    }, []);
    const [filterStatusTab, setFilterStatusTab] = useState<string>('ALL');

    // Delete Modal
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [deleteReason, setDeleteReason] = useState('');
    const [deleting, setDeleting] = useState(false);

    // Notifications
    const [adminNotifications, setAdminNotifications] = useState<any[]>([]);
    const [showNotifications, setShowNotifications] = useState(false);

    // ── Seleção múltipla & Broadcast ──────────────────────────────────────────
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const [isBroadcastOpen, setIsBroadcastOpen] = useState(false);
    const [broadcastType, setBroadcastType] = useState<'offer' | 'preapproved' | 'coupon' | 'custom'>('offer');
    const [broadcastMessage, setBroadcastMessage] = useState('');
    const [isSendingBroadcast, setIsSendingBroadcast] = useState(false);

    const BROADCAST_TEMPLATES = {
        offer: `Olá, {nome}! 🦈 Temos uma oferta exclusiva pra você! Fale com a gente agora e garanta condições especiais de empréstimo. Não perca essa oportunidade! 💰\n\nTubarão Empréstimos 🦈\nhttps://www.tubaraoemprestimo.com.br/`,
        preapproved: `Oi, {nome}! 🎉 Seu empréstimo está PRÉ-APROVADO! Entre em contato agora para finalizar e receber seu dinheiro. Condições especiais por tempo limitado!\n\nTubarão Empréstimos 🦈\nhttps://www.tubaraoemprestimo.com.br/`,
        coupon: `{nome}, surpresa pra você! 🎁 Você ganhou um CUPOM ESPECIAL de desconto nas taxas do seu empréstimo. Use antes que expire! Fale conosco agora.\n\nTubarão Empréstimos 🦈\nhttps://www.tubaraoemprestimo.com.br/`,
        custom: ''
    };

    const handleToggleSelect = (id: string) => {
        setSelectedIds(prev =>
            prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
        );
    };

    const handleSelectAll = () => {
        if (selectedIds.length === filteredRequests.length) {
            setSelectedIds([]);
        } else {
            setSelectedIds(filteredRequests.map(r => r.id));
        }
    };

    const handleOpenBroadcast = () => {
        if (selectedIds.length === 0) {
            addToast('Selecione pelo menos um cliente', 'warning');
            return;
        }
        setBroadcastType('offer');
        setBroadcastMessage(BROADCAST_TEMPLATES.offer);
        setIsBroadcastOpen(true);
    };

    const handleBroadcastTypeChange = (type: typeof broadcastType) => {
        setBroadcastType(type);
        if (type !== 'custom') {
            setBroadcastMessage(BROADCAST_TEMPLATES[type]);
        } else {
            setBroadcastMessage('');
        }
    };

    const handleSendBroadcast = async () => {
        if (!broadcastMessage.trim()) {
            addToast('Digite uma mensagem', 'warning');
            return;
        }
        setIsSendingBroadcast(true);
        try {
            const result = await apiService.sendBroadcast(selectedIds, broadcastMessage, broadcastType);
            addToast(`✅ Disparo iniciado para ${result.total} clientes!`, 'success');
            setIsBroadcastOpen(false);
            setSelectedIds([]);
        } catch (err: any) {
            addToast(err.message || 'Erro ao enviar', 'error');
        } finally {
            setIsSendingBroadcast(false);
        }
    };

    useEffect(() => {
        loadRequests();
        loadNotifications();
        const interval = setInterval(loadNotifications, 30000); // Poll a cada 30s
        return () => clearInterval(interval);
    }, []);

    const loadRequests = async () => {
        const data = await apiService.getRequests();
        setRequests(data);
    };

    const loadNotifications = async () => {
        try {
            const notifs = await apiService.getAdminNotifications();
            setAdminNotifications(notifs);
        } catch (error) {
            console.error('Erro ao carregar notificações:', error);
        }
    };

    const handleDelete = async () => {
        if (!selectedRequest) return;
        setDeleting(true);
        try {
            await apiService.deleteRequest(selectedRequest.id, deleteReason);
            addToast('Solicitação excluída', 'success');
            setIsDeleteModalOpen(false);
            setDeleteReason('');
            setSelectedRequest(null);
            loadRequests();
        } catch (err: any) {
            addToast(err.message || 'Erro ao excluir', 'error');
        } finally {
            setDeleting(false);
        }
    };

    const handlePause = async () => {
        if (!selectedRequest) return;
        try {
            await apiService.pauseRequest(selectedRequest.id, 'Pausado pelo admin');
            addToast('Solicitação pausada', 'success');
            setSelectedRequest(null);
            loadRequests();
        } catch (err: any) {
            addToast(err.message || 'Erro ao pausar', 'error');
        }
    };

    const handleResume = async () => {
        if (!selectedRequest) return;
        try {
            await apiService.resumeRequest(selectedRequest.id);
            addToast('Solicitação retomada', 'success');
            setSelectedRequest(null);
            loadRequests();
        } catch (err: any) {
            addToast(err.message || 'Erro ao retomar', 'error');
        }
    };

    const handleNotificationClick = async (notif: any) => {
        try {
            // Marcar como lida (não bloqueia o fluxo)
            apiService.markNotificationRead(notif.id).then(() => loadNotifications()).catch(() => {});
            setShowNotifications(false);

            const reqId = notif.requestId || notif.request_id;
            if (!reqId) {
                // Sem requestId — apenas fecha o painel
                return;
            }

            // Resetar TODOS os filtros para garantir que a solicitação apareça
            setFilterProfile('ALL');
            setFilterStatusTab('ALL');
            setFilterStatus('ALL');

            // Recarregar lista fresca do banco
            const freshData = await apiService.getRequests();
            setRequests(freshData);

            // Encontrar a solicitação pelo ID
            const target = freshData.find((r: any) => r.id === reqId);
            if (target) {
                setSelectedRequest(target);
            } else {
                addToast('Solicitação não encontrada', 'warning');
            }
        } catch (error) {
            console.error('Erro ao processar notificação:', error);
        }
    };

    const handleApprove = async (id: string) => {
        if (!selectedRequest) return;
        setProcessing(id);
        await apiService.approveLoan(id);

        // Enviar email de aprovação
        emailService.notifyApproved({
            clientName: selectedRequest.clientName,
            clientEmail: selectedRequest.email,
            amount: selectedRequest.amount,
            installments: selectedRequest.installments,
        }).catch(() => { });

        setProcessing(null);
        setSelectedRequest(null);
        loadRequests();
        setFilterStatusTab('ACCEPTED'); // Auto-navegar para aba Aceitas
        addToast("Solicitação aprovada e saldo liberado.", 'success');
    };

    const openApprovalModal = () => {
        if (!selectedRequest) return;
        // Pré-preencher com o valor solicitado
        setApprovedAmount(selectedRequest.amount.toString());
        setApprovedInterestRate('');
        // Preencher billing type baseado no perfil
        const billingType = selectedRequest.profileType === 'AUTONOMO' ? 'DAILY' : 'MONTHLY';
        setApprovedBillingType(billingType);
        // Preencher número de parcelas (do request ou padrão)
        const installments = selectedRequest.installments ? selectedRequest.installments.toString() : '';
        const companyPaymentDays = selectedRequest.companyPaymentDay ? selectedRequest.companyPaymentDay.toString() : installments;
        setApprovedInstallments(selectedRequest.profileType === 'AUTONOMO' ? companyPaymentDays : installments);
        setApprovedCompanyPaymentDay(companyPaymentDays);
        setIsApprovalModalOpen(true);
    };

    const handleApproveWithCounteroffer = async () => {
        if (!selectedRequest || !approvedAmount) return;

        const amount = parseFloat(approvedAmount);
        if (isNaN(amount) || amount <= 0) {
            addToast('Valor aprovado inválido', 'error');
            return;
        }

        const isAutonomo = selectedRequest.profileType === 'AUTONOMO';

        const normalizedInstallments = approvedInstallments ? parseInt(approvedInstallments, 10) : undefined;
        if (normalizedInstallments !== undefined && (!Number.isFinite(normalizedInstallments) || normalizedInstallments <= 0)) {
            addToast('Número de recorrências inválido', 'error');
            return;
        }

        const normalizedCompanyPaymentDay = approvedCompanyPaymentDay ? parseInt(approvedCompanyPaymentDay, 10) : undefined;
        if (isAutonomo && (!normalizedCompanyPaymentDay || !Number.isFinite(normalizedCompanyPaymentDay) || normalizedCompanyPaymentDay < 1 || normalizedCompanyPaymentDay > 180)) {
            addToast('Dias de pagamento inválidos (1 a 180)', 'error');
            return;
        }

        const finalInstallments = isAutonomo
            ? normalizedCompanyPaymentDay
            : normalizedInstallments;

        setProcessing(selectedRequest.id);
        try {
            const rate = approvedInterestRate ? parseFloat(approvedInterestRate) : undefined;
            await apiService.approveWithCounteroffer(selectedRequest.id, amount, rate, approvedBillingType, finalInstallments);

            await apiService.updateLoanRequestValues(
                selectedRequest.id,
                amount,
                finalInstallments || selectedRequest.installments,
                isAutonomo ? normalizedCompanyPaymentDay : undefined
            );

            setProcessing(null);
            setIsApprovalModalOpen(false);
            setApprovedAmount('');
            setApprovedInterestRate('');
            setApprovedInstallments('');
            setApprovedCompanyPaymentDay('');
            setSelectedRequest(null);
            loadRequests();
            setFilterStatusTab('AWAITING_ACCEPTANCE'); // Auto-navegar para aba Aguardando Aceite
            addToast("Contraproposta enviada ao cliente!", 'success');
        } catch (error) {
            setProcessing(null);
            addToast("Erro ao enviar contraproposta", 'error');
        }
    };

    const taxaNegociada = (r: any) => { const t = Number(r.monthlyRate ?? r.monthly_rate); return r.profileType !== 'INVESTIDOR' && t > 0 ? String(t >= 1 ? t : Math.round(t * 10000) / 100) : ''; };

    // FASE 2: Abrir modal de ativação de contrato
    const openActivationModal = () => {
        if (!selectedRequest) return;

        // Pré-preencher com dados da solicitação
        const firstPayment = new Date();
        firstPayment.setDate(firstPayment.getDate() + 7); // 7 dias após hoje, no dia que o cliente prefere
        const preferido = Number(selectedRequest.preferredDueDay) || 0;
        for (let i = 0; preferido && i < 62 && firstPayment.getDate() !== preferido; i++) firstPayment.setDate(firstPayment.getDate() + 1);
        const primeiro = `${firstPayment.getFullYear()}-${String(firstPayment.getMonth() + 1).padStart(2, '0')}-${String(firstPayment.getDate()).padStart(2, '0')}`;

        setContractData({
            principalAmount: selectedRequest.amount.toString(),
            dailyInstallmentAmount: selectedRequest.profileType === 'AUTONOMO' ? '' : '',
            totalInstallments: selectedRequest.installments.toString(),
            firstPaymentDate: primeiro,
            pixReceiptUrl: '',
            // A taxa negociada na proposta vale; sem ela, CLT usa 30%.
            interestRate: taxaNegociada(selectedRequest) || (selectedRequest.profileType === 'CLT' ? '30' : ''),
            paymentFrequency: selectedRequest.profileType === 'AUTONOMO' ? 'DAILY' : 'MONTHLY',
            dueDay: String(firstPayment.getDate()),
            adminNotes: ''
        });

        setIsActivationModalOpen(true);
    };

    // FASE 2: Upload do comprovante de PIX
    const handlePixUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // Validar tamanho (max 5MB)
        if (file.size > 5 * 1024 * 1024) {
            addToast('Arquivo muito grande. Máximo 5MB.', 'error');
            return;
        }

        setUploadingPix(true);
        try {
            const reader = new FileReader();
            reader.onloadend = () => {
                setContractData(prev => ({ ...prev, pixReceiptUrl: reader.result as string }));
                setUploadingPix(false);
                addToast('Comprovante carregado!', 'success');
            };
            reader.onerror = () => {
                setUploadingPix(false);
                addToast('Erro ao carregar arquivo', 'error');
            };
            reader.readAsDataURL(file);
        } catch (error) {
            setUploadingPix(false);
            addToast('Erro ao processar arquivo', 'error');
        }
    };

    // FASE 2: Ativar contrato
    const handleActivateContract = async () => {
        if (!selectedRequest) return;

        // Validações
        if (!contractData.principalAmount || parseFloat(contractData.principalAmount) <= 0) {
            addToast('Valor principal inválido', 'error');
            return;
        }
        if (!contractData.totalInstallments || parseInt(contractData.totalInstallments) <= 0) {
            addToast('Número de recorrências inválido', 'error');
            return;
        }
        if (!contractData.firstPaymentDate) {
            addToast('Data do primeiro pagamento obrigatória', 'error');
            return;
        }

        setProcessing(selectedRequest.id);
        try {
            const payload = {
                principalAmount: parseFloat(contractData.principalAmount),
                dailyInstallmentAmount: contractData.dailyInstallmentAmount ? parseFloat(contractData.dailyInstallmentAmount) : null,
                fixedInstallmentAmount: contractData.fixedInstallmentAmount ? parseFloat(contractData.fixedInstallmentAmount) : null,
                totalInstallments: parseInt(contractData.totalInstallments),
                firstPaymentDate: contractData.firstPaymentDate,
                pixReceiptUrl: contractData.pixReceiptUrl,
                interestRate: contractData.interestRate ? parseFloat(contractData.interestRate) : null,
                paymentFrequency: contractData.paymentFrequency,
                dueDay: contractData.dueDay ? parseInt(contractData.dueDay) : null,
                adminNotes: contractData.adminNotes || null
            };

            const storedAuth = localStorage.getItem('tubarao_auth');
            const token = storedAuth ? JSON.parse(storedAuth).accessToken : null;

            const response = await fetch(`${getApiBaseUrl()}/loan-requests/${selectedRequest.id}/activate-contract`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const error = await response.json();
                throw new Error(error.error || 'Erro ao ativar contrato');
            }
            const ativado = await response.json().catch(() => ({}));

            setProcessing(null);
            setIsActivationModalOpen(false);
            setContractData({
                principalAmount: '',
                dailyInstallmentAmount: '',
                fixedInstallmentAmount: '',
                totalInstallments: '',
                firstPaymentDate: '',
                pixReceiptUrl: '',
                interestRate: '',
                paymentFrequency: 'MONTHLY',
                dueDay: '',
                adminNotes: ''
            });
            setSelectedRequest(null);
            loadRequests();
            setFilterStatusTab('ACTIVE'); // Auto-navegar para aba Ativas
            addToast(ativado.repetido ? ativado.message : '✅ Contrato ativado com sucesso!', ativado.repetido ? 'info' : 'success');
        } catch (error: any) {
            setProcessing(null);
            addToast(error.message || 'Erro ao ativar contrato', 'error');
        }
    };

    const handleReject = async (id: string) => {
        if (!selectedRequest) return;
        setProcessing(id);
        await apiService.rejectLoan(id);

        // Enviar email de reprovação
        emailService.notifyRejected({
            clientName: selectedRequest.clientName,
            clientEmail: selectedRequest.email,
            amount: selectedRequest.amount,
            installments: selectedRequest.installments,
        }).catch(() => { });

        setProcessing(null);
        setSelectedRequest(null);
        loadRequests();
        setFilterStatusTab('REJECTED'); // Auto-navegar para aba Rejeitadas
        addToast("Solicitação reprovada.", 'info');
    };

    const handleRequestDoc = async () => {
        if (!selectedRequest || !docRequestDesc.trim() || processing) return;
        setProcessing(selectedRequest.id);
        try {
            // As notificações já são emitidas pelo backend.
            await apiService.requestSupplementalDoc(selectedRequest.id, docRequestDesc.trim());
            setIsDocRequestOpen(false);
            setDocRequestDesc('');
            setSelectedRequest(null);
            void loadRequests();
            setFilterStatusTab('PENDING_ANALYSIS');
            addToast('Solicitação de documento enviada ao cliente.', 'success');
        } catch (err) {
            addToast(err instanceof Error ? err.message : 'Erro ao solicitar documentos.', 'error');
        } finally { setProcessing(null); }
    };

    const handleSendAccess = async () => {
        if (!sendAccessTarget) return;
        setSendingAccess(true);
        try {
            await apiService.adminSendAccess({
                phone: sendAccessTarget.phone,
                name: sendAccessTarget.clientName,
                email: sendAccessTarget.email,
                cpf: sendAccessTarget.cpf,
            });
            addToast(`✅ Acesso enviado via WhatsApp para ${sendAccessTarget.clientName}`, 'success');
            setIsSendAccessOpen(false);
            setSendAccessTarget(null);
        } catch (err: any) {
            addToast(err.message || 'Erro ao enviar acesso', 'error');
        } finally {
            setSendingAccess(false);
        }
    };

    const handlePixFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) { addToast('Arquivo muito grande. Máximo 5MB.', 'error'); return; }
        setUploadingPixDedicated(true);
        const reader = new FileReader();
        reader.onloadend = () => { setPixUploadUrl(reader.result as string); setUploadingPixDedicated(false); };
        reader.onerror = () => { setUploadingPixDedicated(false); addToast('Erro ao carregar arquivo', 'error'); };
        reader.readAsDataURL(file);
    };

    const handleAttachPixReceipt = async () => {
        if (!selectedRequest || !pixUploadUrl) return;
        setAttachingPix(true);
        try {
            await apiService.attachPixReceipt(selectedRequest.id, pixUploadUrl);
            addToast('✅ Comprovante PIX anexado! Cliente foi notificado.', 'success');
            setIsPixModalOpen(false);
            setPixUploadUrl('');
        } catch (err: any) {
            addToast(err.message || 'Erro ao anexar comprovante', 'error');
        } finally {
            setAttachingPix(false);
        }
    };

    const ensureArray = (src?: string | string[]): string[] => {
        if (!src) return [];
        if (Array.isArray(src)) return src;
        // Tentar parsear como JSON (para arrays salvos como string)
        if (typeof src === 'string' && src.startsWith('[')) {
            try {
                const parsed = JSON.parse(src);
                if (Array.isArray(parsed)) return parsed;
            } catch {
                // Não é JSON válido, retornar como array de um elemento
            }
        }
        return [src];
    };

    const handleExportCSV = () => {
        const headers = ["ID", "Cliente", "CPF", "Valor", "Recorrências", "Status", "Data"];
        const rows = filteredRequests.map(r => [
            r.id,
            r.clientName,
            r.cpf,
            r.amount,
            r.installments,
            r.status,
            new Date(r.date).toLocaleDateString()
        ]);

        let csvContent = "data:text/csv;charset=utf-8,"
            + headers.join(",") + "\n"
            + rows.map(e => e.join(",")).join("\n");

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", "solicitacoes_tubarao.csv");
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    const filteredRequests = requests.filter(req => {
        // Filtro por tipo de serviço
        if (filterProfile !== 'ALL') {
            const tab = PROFILE_TABS.find(t => t.id === filterProfile);
            if (tab && tab.profileTypes.length > 0) {
                if (!tab.profileTypes.includes(req.profileType || '')) return false;
            }
        }
        // Filtro por aba de status
        if (filterStatusTab !== 'ALL') {
            const statusTab = STATUS_TABS.find(t => t.id === filterStatusTab);
            if (statusTab && statusTab.statuses.length > 0) {
                if (!statusTab.statuses.includes(req.status)) return false;
            }
        }
        // Filtro por status individual (dropdown antigo)
        if (filterStatus !== 'ALL' && req.status !== filterStatus) return false;
        return true;
    });

    const getTabCount = (tabId: string): number => {
        if (tabId === 'ALL') return requests.filter(r => filterStatus === 'ALL' || r.status === filterStatus).length;
        const tab = PROFILE_TABS.find(t => t.id === tabId);
        if (!tab) return 0;
        return requests.filter(r => {
            if (!tab.profileTypes.includes(r.profileType || '')) return false;
            if (filterStatus !== 'ALL' && r.status !== filterStatus) return false;
            return true;
        }).length;
    };

    // ── Investigação: a lista inteira de solicitações já está no navegador ──
    const FONTE_PEDIDOS = 'Solicitações (GET /loan-requests)';
    const semCarga = requests.length ? '' : 'Nenhuma solicitação carregada. Se a consulta falhar, a tela também mostra zero.';
    const registroPedido = (r: LoanRequest, soma?: number): Registro => ({ id: r.id, titulo: r.clientName || 'Sem nome', detalhe: PROFILE_COLORS[r.profileType || '']?.label || r.profileType, quando: r.date, situacao: r.status, valor: r.profileType === 'MOTO' || r.profileType === 'LIMPA_NOME' ? undefined : brl(r.amount), soma, evento: { familia: 'pedidos', id: r.id } });
    const dePedidos = (titulo: string, definicao: string, lista: LoanRequest[], extra: Partial<DaTela> = {}): Origem => ({ titulo, valor: String(lista.length), definicao, fonte: FONTE_PEDIDOS, periodo: 'Todas as solicitações, posição de quando a tela carregou', total: lista.length, registros: lista.map(r => registroPedido(r, 1)), ...extra, aviso: [extra.aviso, semCarga].filter(Boolean).join(' ') || undefined });
    const etapa = STATUS_TABS.find(t => t.id === filterStatusTab) || STATUS_TABS[0], servico = PROFILE_TABS.find(t => t.id === filterProfile) || PROFILE_TABS[0];
    const origemEtapa = () => dePedidos(`Etapa: ${etapa.label}`, etapa.statuses.length ? 'Solicitações que estão nesta etapa agora.' : 'Todas as solicitações, em qualquer situação.', requests.filter(r => !etapa.statuses.length || etapa.statuses.includes(r.status)), { inclui: ['Pedidos de investidor.'], aviso: etapa.statuses.length ? undefined : 'As outras abas somadas dão menos que este total: pedido de cliente antigo, cancelado ou concluído só aparece aqui.' });
    const origemServico = () => dePedidos(`Serviço: ${servico.label}`, 'Solicitações deste tipo de serviço, com o filtro de status da linha de baixo.', requests.filter(r => (!servico.profileTypes.length || servico.profileTypes.includes(r.profileType || '')) && (filterStatus === 'ALL' || r.status === filterStatus)), { aviso: filterStatusTab === 'ALL' ? undefined : 'Este número não considera a etapa escolhida acima. A lista da tela considera.' });
    const selecionadas = requests.filter(r => selectedIds.includes(r.id));
    const origemSelecionadas = () => dePedidos('Solicitações selecionadas', 'Solicitações marcadas nesta tela. A seleção continua ao mudar os filtros.', selecionadas);
    const origemDestinatarios = () => dePedidos('Destinatários do disparo', 'Uma mensagem para cada solicitação marcada.', selecionadas, { aviso: 'A tela conta solicitações, não pessoas: quem tem dois pedidos marcados conta duas vezes.', campos: [['Telefones diferentes', new Set(selecionadas.map(r => (r.phone || '').replace(/\D/g, ''))).size]] });
    const naoLidas = adminNotifications.filter(n => !n.isRead);
    const origemNotificacao = (n: any): Origem => { const id = n.requestId || n.request_id; return id ? evento('pedidos', id, n.title) : { titulo: n.title || 'Notificação', valor: n.isRead ? 'Lida' : 'Não lida', definicao: 'Aviso do sistema para a equipe, sem solicitação ligada.', fonte: 'Notificações da equipe (GET /notifications/admin)', periodo: dataHora(n.createdAt || n.created_at), campos: [['Mensagem', n.message]] }; };
    const origemNaoLidas = (): Origem => ({ titulo: 'Notificações não lidas', valor: String(naoLidas.length), definicao: 'Avisos da equipe que ninguém marcou como lidos.', fonte: 'Notificações da equipe (GET /notifications/admin)', periodo: 'Entre os 50 avisos mais recentes', aviso: adminNotifications.length >= 50 ? 'A tela lê só os 50 avisos mais recentes: pode haver outros não lidos, e o sino do menu pode mostrar outro número.' : undefined, total: naoLidas.length, registros: naoLidas.map((n): Registro => ({ id: n.id, titulo: n.title, quando: n.createdAt || n.created_at, situacao: 'Não lida', soma: 1, evento: (n.requestId || n.request_id) ? { familia: 'pedidos', id: n.requestId || n.request_id } : undefined, campos: [['Mensagem', n.message]] })) });

    // Solicitação aberta no modal de análise.
    const aberta = selectedRequest as any;
    const pedido: Origem = evento('pedidos', aberta?.id || '', aberta ? `Solicitação de ${aberta.clientName}` : undefined);
    const doCliente: Origem = aberta?.customerId ? evento('clientes', aberta.customerId, aberta.clientName) : pedido;
    const daAnalise = (titulo: string, valor: string, definicao: string, extra: Partial<DaTela> = {}) => (): Origem => ({ titulo, valor, definicao, fonte: FONTE_PEDIDOS, periodo: 'Solicitação aberta', registros: aberta ? [registroPedido(aberta)] : [], ...extra });
    const fixo = (titulo: string, nome: string, valor: string) => ({ chave: `admin.solicitacoes.moto_${nome}`, origem: daAnalise(`Financiamento de moto: ${titulo}`, valor, 'Condição da oferta de moto, igual para todos os pedidos.', { aviso: 'Este valor é da oferta e está escrito no programa. O sistema não o grava em cada solicitação. Quando o cliente escolheu modelo ou cor, isso aparece em Dados do Financiamento.' }) });
    const documentos = (titulo: string, itens: [string, any, string?][]) => { const q = itens.map(([n, v, falta]): [string, number, string?] => [n, ensureArray(v).filter(Boolean).length, falta]); return daAnalise(titulo, `${q.filter(x => x[1]).length} de ${q.length} enviado(s)`, 'Documentos que o cliente enviou nesta solicitação. Abra cada arquivo pelo próprio card.', { campos: q.map(([n, c, falta]): [string, string] => [n, c ? `${c} arquivo(s)` : falta || 'Não enviado']) }); };
    const origemSolicitado = daAnalise('Valor Solicitado', brl(aberta?.amount), 'Valor gravado na solicitação. A equipe pode editar enquanto o pedido está pendente.', { campos: [['Valor pedido na origem', aberta?.requestedAmount ? brl(aberta.requestedAmount) : null], ['Recorrências', aberta?.installments]] });
    const origemAprovado = daAnalise('Valor Aprovado (Contraproposta)', brl(aberta?.approvedAmount), 'Valor que a equipe ofereceu ao cliente. Não é dinheiro liberado.', { campos: [['Valor solicitado', brl(aberta?.amount)], ['Aprovado em', aberta?.approvedAt ? dataHora(aberta.approvedAt) : null], ['Aceite do cliente', aberta?.counterOfferAccepted ? 'Sim' : 'Ainda não'], ['Aceito em', aberta?.counterOfferAcceptedAt ? dataHora(aberta.counterOfferAcceptedAt) : null]] });
    const origemExtra = (): Origem => {
        const info = aberta?.supplementalInfo; let urls: any[] = [];
        if (info?.docUrl) { try { const p = JSON.parse(info.docUrl); urls = Array.isArray(p) ? p : [info.docUrl]; } catch { urls = [info.docUrl]; } }
        const n = urls.filter(u => typeof u === 'string' && /^https?:\/\//i.test(u)).length;
        return daAnalise('Documento extra', info?.docUrl ? `${n} arquivo(s)` : 'Aguardando envio', 'Arquivos que o cliente mandou depois que a equipe pediu um documento a mais.', { campos: [['Pedido em', info?.requestedAt ? dataHora(info.requestedAt) : null], ['Enviado em', info?.uploadedAt ? dataHora(info.uploadedAt) : null], ['Decisão', info?.reviewStatus]] })();
    };
    /** Bens da garantia: a tela lê o texto extra do pedido. A coluna própria só serve para o detalhe, quando o texto não tem a lista. */
    const origemGarantia = (extra: any) => (): Origem => {
        const doTexto = Array.isArray(extra?.collateralItems) && extra.collateralItems.length > 0, itens: any[] = doTexto ? extra.collateralItems : Array.isArray(aberta?.collateralItems) ? aberta.collateralItems : [];
        const valorDe = (v: any) => (Number(v) > 0 ? brl(Number(v)) : 'Indisponível');
        return daAnalise('Garantia do Empréstimo', `${itens.length} item(ns)`, 'Bens que o cliente ofereceu como garantia, com o valor que ele informou.', { aviso: ['Valor informado pelo cliente, sem avaliação da equipe.', !doTexto && itens.length > 0 && 'O card não lista estes itens: eles estão em outro campo da solicitação.'].filter(Boolean).join(' '), campos: [['Bem descrito', extra?.assetDescription], ['Valor avaliado', extra?.assetDescription || extra?.assetValue ? valorDe(extra.assetValue) : null]], registros: itens.map((it, i): Registro => ({ id: String(i), titulo: `Item ${i + 1}: ${it.type || 'sem tipo'}`, detalhe: it.description, valor: valorDe(parseFloat(it.estimatedValue)), campos: camposDoBem(it) })) })();
    };
    const camposDoBem = (it: any): DaTela['campos'] => [['Tipo', it.type], ['Descrição', it.description], ['Condição', it.condition], ['Valor informado', Number(parseFloat(it.estimatedValue)) > 0 ? brl(parseFloat(it.estimatedValue)) : 'Indisponível'], ['Fotos', it.photos?.length || 0], ['Nota fiscal', it.invoiceUrl ? 'Enviada' : 'Não enviada']];
    const origemBem = (it: any, i: number) => daAnalise(`Item ${i + 1}: ${it.type || 'sem tipo'}`, parseFloat(it.estimatedValue) > 0 ? brl(parseFloat(it.estimatedValue)) : 'Indisponível', 'Bem que o cliente ofereceu como garantia.', { aviso: 'Valor informado pelo cliente, sem avaliação da equipe.', campos: camposDoBem(it) });
    const NO_TITULO = 'ml-auto -my-3 shrink-0 normal-case tracking-normal';

    return (
        <div data-ui="requests" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta">
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <h1 className="text-3xl font-bold text-acento-ouro">Histórico</h1>
                <div data-tb-tour="admin.solicitacoes.lote" data-ui="request-tools" className="flex gap-3 items-center w-full md:w-auto">
                    <button aria-label="Notificações das solicitações"
                        onClick={() => setShowNotifications(!showNotifications)}
                        className="relative p-2 bg-z-cartao rounded-lg hover:bg-z-apoio border border-z-divisoria"
                    >
                        <Bell size={20} className="text-tinta" />
                        {adminNotifications.filter(n => !n.isRead).length > 0 && (
                            <span className="absolute -top-1 -right-1 bg-sinal-red-600 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center font-bold">
                                {adminNotifications.filter(n => !n.isRead).length}
                            </span>
                        )}
                    </button>
                    <Button onClick={handleExportCSV} variant="secondary" className="flex-1 md:flex-none bg-z-cartao border border-z-divisoria hover:border-acento-ouro">
                        <Download size={18} className="mr-2" /> Exportar CSV
                    </Button>
                    <Button
                        onClick={handleOpenBroadcast}
                        className="flex-1 md:flex-none bg-gradient-to-r from-acento to-acento-yellow-600 text-base-sobre-destaque font-bold hover:brightness-110"
                    >
                        <Megaphone size={18} className="mr-2" />
                        {selectedIds.length > 0 ? `Disparar (${selectedIds.length})` : 'Disparo em Massa'}
                    </Button>
                </div>
            </div>

            {/* Modal de Notificações */}
            {showNotifications && (
                <>
                    {/* Overlay para fechar ao clicar fora */}
                    <div className="fixed inset-0 z-40" onClick={() => setShowNotifications(false)} />
                    <div className="fixed top-20 right-4 w-96 bg-z-cartao border border-z-divisoria rounded-xl shadow-2xl z-50 flex flex-col" style={{ maxHeight: '480px' }}>
                        <div className="flex items-center justify-between px-4 py-3 border-b border-z-divisoria shrink-0">
                            <h3 className="font-bold text-tinta">Notificações</h3>
                            {adminNotifications.filter(n => !n.isRead).length > 0 && (
                                <span {...cartao('admin.solicitacoes.notificacoes', origemNaoLidas)} className="text-xs text-z-secundario">
                                    {adminNotifications.filter(n => !n.isRead).length} não lidas
                                </span>
                            )}
                        </div>
                        <div className="overflow-y-auto flex-1">
                            {adminNotifications.length === 0 ? (
                                <p className="p-6 text-z-apagado text-center text-sm">Nenhuma notificação</p>
                            ) : (
                                adminNotifications.map(notif => {
                                    const hasLink = !!(notif.requestId || notif.request_id);
                                    return (
                                        <div
                                            key={notif.id}
                                            className={`px-4 py-3 border-b border-z-divisoria/60 transition-colors ${
                                                hasLink ? 'cursor-pointer hover:bg-z-apoio' : 'cursor-default'
                                            } ${!notif.isRead ? 'bg-z-apoio/40' : ''}`}
                                            onClick={() => handleNotificationClick(notif)}
                                        >
                                            <div className="flex items-start gap-2">
                                                <div className="flex-1 min-w-0">
                                                    <p className={`font-semibold text-sm truncate ${!notif.isRead ? 'text-tinta' : 'text-z-tinta-300'}`}>
                                                        {notif.title}
                                                    </p>
                                                    <p className="text-z-secundario text-xs mt-0.5 line-clamp-2">{notif.message}</p>
                                                    <div className="flex items-center gap-2 mt-1.5">
                                                        <p className="text-z-sutil text-[10px]">
                                                            {new Date(notif.createdAt || notif.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                                                        </p>
                                                        {hasLink && (
                                                            <span className="text-[10px] text-acento-ouro font-bold">VER SOLICITAÇÃO →</span>
                                                        )}
                                                        <VerDetalhes chave="admin.solicitacoes.notificacao" origem={() => origemNotificacao(notif)} rotulo={notif.title} className="ml-auto -my-2" />
                                                    </div>
                                                </div>
                                                {!notif.isRead && (
                                                    <div className="w-2 h-2 rounded-full bg-acento shrink-0 mt-1" />
                                                )}
                                            </div>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </>
            )}

            {/* Abas de Status Crítico */}
            <div data-tb-tour="admin.solicitacoes.etapas" data-ui="tabs" className="flex gap-2 overflow-x-auto pb-2 mb-4 border-b border-z-divisoria scrollbar-hide">
                {STATUS_TABS.map(tab => {
                    const count = requests.filter(r => {
                        if (tab.statuses.length === 0) return true;
                        return tab.statuses.includes(r.status);
                    }).length;

                    return (
                        <button
                            key={tab.id}
                            onClick={() => { setFilterStatusTab(tab.id); setFilterStatus('ALL'); }}
                            className={`px-4 py-2 rounded-lg font-bold text-sm whitespace-nowrap transition-all ${
                                filterStatusTab === tab.id
                                    ? `${tab.badge} text-white`
                                    : 'bg-z-cartao text-z-secundario hover:bg-z-apoio'
                            }`}
                        >
                            {tab.label} {count > 0 && `(${count})`}
                        </button>
                    );
                })}
                <VerDetalhes chave="admin.solicitacoes.etapa" origem={origemEtapa} rotulo={`número da etapa ${etapa.label}`} className="shrink-0 whitespace-nowrap" />
            </div>

            {/* Guias por Tipo de Serviço */}
            <div data-tb-tour="admin.solicitacoes.servicos" data-ui="filters" className="flex overflow-x-auto gap-2 mb-4 pb-2 -mx-4 px-4 md:mx-0 md:px-0 md:flex-wrap scrollbar-hide">
                {PROFILE_TABS.map((tab) => {
                    const count = getTabCount(tab.id);
                    const isActive = filterProfile === tab.id;
                    return (
                        <button
                            key={tab.id}
                            onClick={() => setFilterProfile(tab.id)}
                            className={`px-3 md:px-4 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-bold transition-all duration-200 flex items-center gap-2 border-2 whitespace-nowrap shrink-0 ${isActive
                                ? `${tab.bg} ${tab.text} ${tab.border} shadow-lg scale-[1.02]`
                                : 'bg-z-cartao text-z-secundario border-z-divisoria hover:border-z-borda-forte hover:text-tinta'
                                }`}
                        >
                            {tab.label}
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${isActive ? 'bg-black/20' : 'bg-z-apoio text-z-apagado'
                                }`}>
                                {count}
                            </span>
                        </button>
                    );
                })}
                <VerDetalhes chave="admin.solicitacoes.servico" origem={origemServico} rotulo={`número do serviço ${servico.label}`} className="shrink-0 whitespace-nowrap" />
                {/* Celulares: propostas ficam no módulo próprio (outra tabela, outra aprovação).
                    Este botão só navega; não mistura com as solicitações de empréstimo. */}
                <button
                    onClick={() => navigate('/admin/phone-financing')}
                    className="px-3 md:px-4 py-2 md:py-2.5 rounded-xl text-xs md:text-sm font-bold transition-all duration-200 flex items-center gap-2 border-2 whitespace-nowrap shrink-0 bg-z-cartao text-sinal-sky-400 border-z-divisoria hover:border-sky-600"
                >
                    Celulares
                    {phoneApplicationsCount !== null && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-z-apoio text-z-apagado">{phoneApplicationsCount}</span>
                    )}
                </button>
                {phoneApplicationsCount !== null && <VerDetalhes chave="admin.solicitacoes.celulares" origem={(): Origem => ({ titulo: 'Propostas de celular em aberto', valor: String(phoneApplicationsCount), definicao: 'Propostas enviadas, em análise ou aguardando documento.', fonte: 'Financiamento de celulares (GET /admin/phone-financing/applications)', periodo: 'Posição de quando a tela carregou', exclui: ['Solicitações de empréstimo.', 'Propostas já decididas.'], aviso: 'Esta tela guarda só o número, contado entre as 300 propostas que o servidor devolve. Para ver cada uma, abra o módulo.', rota: { rotulo: 'Abrir financiamento de celulares', para: '/admin/phone-financing' } })} rotulo="propostas de celular em aberto" className="shrink-0 whitespace-nowrap" />}
            </div>

            {/* Filtros por Status */}
            <div className="mb-6">
                <p className="text-xs text-z-apagado uppercase tracking-wider mb-2 font-medium">Status:</p>
                <div data-ui="filters" className="flex overflow-x-auto gap-2 pb-2 -mx-4 px-4 md:mx-0 md:px-0 md:flex-wrap scrollbar-hide">
                    {['ALL', LoanStatus.RETURNING_PENDING, LoanStatus.PENDING, LoanStatus.WAITING_DOCS, LoanStatus.APPROVED, 'ACTIVE', LoanStatus.PAUSED, LoanStatus.REJECTED].map((status) => (
                        <button
                            key={status}
                            onClick={() => { setFilterStatus(status); setFilterStatusTab('ALL'); }}
                            className={`px-3 md:px-4 py-2 rounded-full text-xs font-bold transition-colors border whitespace-nowrap shrink-0 ${filterStatus === status
                                ? 'bg-acento text-base-sobre-destaque border-acento'
                                : 'bg-z-cartao text-z-secundario border-z-divisoria hover:text-tinta'
                                }`}
                        >
                            {status === 'ALL' ? 'Todos' :
                                status === LoanStatus.RETURNING_PENDING ? '🔄 Antigo' :
                                status === LoanStatus.WAITING_DOCS ? 'Aguardando' :
                                status === 'ACTIVE' ? '🟢 Ativo' :
                                status === LoanStatus.PAUSED ? '⏸ Pausado' : status}
                        </button>
                    ))}
                </div>
            </div>

            {/* Desktop: Tabela */}
            <div data-tb-tour="admin.solicitacoes.lista" className="hidden md:block bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden shadow-xl">
                <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead className="bg-z-poco-suave text-z-secundario">
                            <tr>
                                <th className="p-4 w-10">
                                    <button onClick={handleSelectAll} aria-label="Selecionar todas as solicitações" className="alvo-toque text-z-secundario hover:text-tinta">
                                        {selectedIds.length === filteredRequests.length && filteredRequests.length > 0
                                            ? <CheckSquare size={18} className="text-acento-marca" />
                                            : <Square size={18} />
                                        }
                                    </button>
                                </th>
                                <th className="p-4 font-medium">Cliente</th>
                                <th className="p-4 font-medium">Tipo</th>
                                <th className="p-4 font-medium">Valor</th>
                                <th className="p-4 font-medium">Status</th>
                                <th className="p-4 font-medium">Data</th>
                                <th className="p-4 font-medium">Ações</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-z-divisoria">
                            {filteredRequests.length === 0 ? (
                                <tr><td colSpan={7} className="p-8 text-center text-z-apagado">Nenhuma solicitação encontrada com este filtro.</td></tr>
                            ) : (
                                filteredRequests.map((req) => (
                                    <tr key={req.id} {...corpo('admin.solicitacoes.solicitacao', evento('pedidos', req.id, `Solicitação de ${req.clientName}`))} className={`hover:bg-z-apoio/50 transition-colors ${selectedIds.includes(req.id) ? 'bg-acento-ouro/5 border-l-4 border-l-acento-ouro' :
                                        (req.profileType === 'GARANTIA' || req.profileType === 'GARANTIA_VEICULO') ? 'border-l-4 border-l-yellow-500' :
                                        req.profileType === 'MOTO' ? 'border-l-4 border-l-blue-500' :
                                            req.profileType === 'LIMPA_NOME' ? 'border-l-4 border-l-purple-500' :
                                                req.profileType === 'AUTONOMO' ? 'border-l-4 border-l-green-500' :
                                                    req.profileType === 'CLT' ? 'border-l-4 border-l-gray-500' : ''
                                        }`}>
                                        <td className="p-4">
                                            <button onClick={() => handleToggleSelect(req.id)} aria-label={`Selecionar ${req.clientName}`} aria-pressed={selectedIds.includes(req.id)} className="alvo-toque text-z-secundario hover:text-acento-ouro">
                                                {selectedIds.includes(req.id)
                                                    ? <CheckSquare size={18} className="text-acento-marca" />
                                                    : <Square size={18} />
                                                }
                                            </button>
                                        </td>
                                        <td className="p-4">
                                            <div className="font-medium text-tinta">{req.clientName}</div>
                                            <div className="text-xs text-z-apagado">{req.cpf}</div>
                                            <VerDetalhes chave="admin.solicitacoes.solicitacao" origem={evento('pedidos', req.id, `Solicitação de ${req.clientName}`)} rotulo={`solicitação de ${req.clientName}`} className="-ml-2 -mb-3 whitespace-nowrap" />
                                        </td>
                                        <td className="p-4">
                                            {getProfileBadge(req.profileType)}
                                            {(req.profileType === 'GARANTIA' || req.profileType === 'GARANTIA_VEICULO') && (
                                                <div className="mt-1">
                                                    <AlertTriangle size={12} className="inline text-sinal-yellow-400" />
                                                    <span className="text-xs text-sinal-yellow-400 ml-1">Conferir docs</span>
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-4 font-bold text-acento-ouro">
                                            {req.profileType === 'LIMPA_NOME'
                                                ? <span className="text-sinal-purple-400">Serviço</span>
                                                : req.profileType === 'MOTO'
                                                    ? <span className="text-sinal-blue-400">Financiamento</span>
                                                    : `R$ ${req.amount?.toLocaleString() || '0'}`
                                            }
                                        </td>

                                        <td className="p-4">
                                            <span className={`px-2 py-1 rounded-full text-xs font-bold ${req.status === LoanStatus.APPROVED ? 'bg-sinal-green-900/30 text-sinal-green-400' :
                                                req.status === LoanStatus.REJECTED ? 'bg-sinal-red-900/30 text-sinal-red-400' :
                                                    req.status === LoanStatus.WAITING_DOCS ? 'bg-sinal-blue-900/30 text-sinal-blue-400' :
                                                        req.status === LoanStatus.PENDING_ACCEPTANCE ? 'bg-sinal-orange-900/30 text-sinal-orange-400 border border-sinal-orange-700' :
                                                            req.status === 'RETURNING_PENDING' ? 'bg-sinal-emerald-900/30 text-sinal-emerald-400 border border-sinal-emerald-700' :
                                                                'bg-sinal-yellow-900/30 text-sinal-yellow-400'
                                                }`}>
                                                {req.status === LoanStatus.WAITING_DOCS ? (req.supplementalInfo?.reviewStatus === 'REJECTED' ? 'AGUARDANDO REENVIO' : 'AGUARDANDO DOC') :
                                                    req.status === 'PENDING' && req.supplementalInfo?.reviewStatus === 'PENDING' ? 'ANALISAR DOCS' :
                                                    req.status === LoanStatus.PENDING_ACCEPTANCE ? '⏳ AGUARDANDO ACEITE' :
                                                        req.status === 'RETURNING_PENDING' ? '🔄 CLIENTE ANTIGO' : req.status}
                                            </span>
                                        </td>
                                        <td className="p-4 text-z-apagado text-sm">
                                            {new Date(req.date).toLocaleDateString()}
                                        </td>
                                        <td className="p-4">
                                            <div className="flex gap-2">
                                                <Button variant="secondary" size="sm" className="py-1 px-3" onClick={() => {
                                                    setSelectedRequest(req);
                                                    setEditAmount(String(req.amount ?? ''));
                                                    setEditInstallments(String(req.installments ?? ''));
                                                    setIsEditing(false);
                                                }}>
                                                    <Eye size={16} className="mr-2" /> Detalhes
                                                </Button>
                                                <Button variant="secondary" size="sm" className="py-1 px-3 text-sinal-blue-400 border-sinal-blue-700 hover:bg-sinal-blue-900/30" onClick={() => {
                                                    setSendAccessTarget(req);
                                                    setIsSendAccessOpen(true);
                                                }}>
                                                    <Send size={14} className="mr-1" /> Acesso
                                                </Button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Mobile: Cards */}
            <div data-tb-tour="admin.solicitacoes.lista" className="md:hidden space-y-3">
                {filteredRequests.length === 0 ? (
                    <div className="bg-z-cartao border border-z-divisoria rounded-xl p-8 text-center text-z-apagado">
                        Nenhuma solicitação encontrada com este filtro.
                    </div>
                ) : (
                    filteredRequests.map((req) => (
                        <div
                            key={req.id}
                            {...corpo('admin.solicitacoes.solicitacao', evento('pedidos', req.id, `Solicitação de ${req.clientName}`))}
                            className={`bg-z-cartao border-2 rounded-xl p-4 space-y-3 ${(req.profileType === 'GARANTIA' || req.profileType === 'GARANTIA_VEICULO') ? 'border-yellow-500' :
                                req.profileType === 'MOTO' ? 'border-blue-500' :
                                    req.profileType === 'LIMPA_NOME' ? 'border-purple-500' :
                                        req.profileType === 'AUTONOMO' ? 'border-green-500' :
                                            req.profileType === 'CLT' ? 'border-gray-500' : 'border-z-divisoria'
                                }`}
                        >
                            {/* Header: Nome + Badge */}
                            <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-2 flex-1 min-w-0">
                                    <button onClick={() => handleToggleSelect(req.id)} aria-label={`Selecionar ${req.clientName}`} aria-pressed={selectedIds.includes(req.id)} className="alvo-toque mt-1 text-z-secundario hover:text-acento-ouro flex-shrink-0">
                                        {selectedIds.includes(req.id)
                                            ? <CheckSquare size={18} className="text-acento-marca" />
                                            : <Square size={18} />
                                        }
                                    </button>
                                    <div className="flex-1 min-w-0">
                                        <h3 className="font-bold text-tinta text-base truncate">{req.clientName}</h3>
                                        <p className="text-xs text-z-apagado">{req.cpf}</p>
                                    </div>
                                </div>
                                {getProfileBadge(req.profileType)}
                            </div>

                            {/* Valor + Status */}
                            <div className="flex items-center justify-between gap-3">
                                <div>
                                    <p className="text-xs text-z-apagado mb-0.5">Valor</p>
                                    <p className="font-bold text-acento-ouro text-lg">
                                        {req.profileType === 'LIMPA_NOME'
                                            ? <span className="text-sinal-purple-400">Serviço</span>
                                            : req.profileType === 'MOTO'
                                                ? <span className="text-sinal-blue-400">Financiamento</span>
                                                : `R$ ${req.amount?.toLocaleString() || '0'}`
                                        }
                                    </p>
                                </div>
                                <span className={`px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${req.status === LoanStatus.APPROVED ? 'bg-sinal-green-900/30 text-sinal-green-400' :
                                    req.status === LoanStatus.REJECTED ? 'bg-sinal-red-900/30 text-sinal-red-400' :
                                        req.status === LoanStatus.WAITING_DOCS ? 'bg-sinal-blue-900/30 text-sinal-blue-400' :
                                            req.status === LoanStatus.PENDING_ACCEPTANCE ? 'bg-sinal-orange-900/30 text-sinal-orange-400 border border-sinal-orange-700' :
                                                req.status === 'RETURNING_PENDING' ? 'bg-sinal-emerald-900/30 text-sinal-emerald-400 border border-sinal-emerald-700' :
                                                    'bg-sinal-yellow-900/30 text-sinal-yellow-400'
                                    }`}>
                                    {req.status === LoanStatus.WAITING_DOCS ? (req.supplementalInfo?.reviewStatus === 'REJECTED' ? 'AGUARDANDO REENVIO' : 'AGUARDANDO DOC') :
                                                    req.status === 'PENDING' && req.supplementalInfo?.reviewStatus === 'PENDING' ? 'ANALISAR DOCS' :
                                        req.status === LoanStatus.PENDING_ACCEPTANCE ? '⏳ ACEITE' :
                                            req.status === 'RETURNING_PENDING' ? '🔄 ANTIGO' : req.status}
                                </span>
                            </div>

                            {/* Data + Botão */}
                            <div className="flex items-center justify-between gap-3 pt-2 border-t border-z-divisoria">
                                <p className="text-xs text-z-apagado">
                                    {new Date(req.date).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' })}
                                </p>
                                <VerDetalhes chave="admin.solicitacoes.solicitacao" origem={evento('pedidos', req.id, `Solicitação de ${req.clientName}`)} rotulo={`solicitação de ${req.clientName}`} className="ml-auto" />
                                <Button
                                    variant="secondary"
                                    size="sm"
                                    className="py-1.5 px-3 text-xs"
                                    onClick={() => {
                                        setSelectedRequest(req);
                                        setEditAmount(String(req.amount ?? ''));
                                        setEditInstallments(String(req.installments ?? ''));
                                        setIsEditing(false);
                                    }}
                                >
                                    <Eye size={14} className="mr-1" /> Ver
                                </Button>
                            </div>

                            {/* Alerta Garantia */}
                            {(req.profileType === 'GARANTIA' || req.profileType === 'GARANTIA_VEICULO') && (
                                <div className="flex items-center gap-2 bg-sinal-yellow-900/20 border border-yellow-600/40 rounded-lg p-2">
                                    <AlertTriangle size={14} className="text-sinal-yellow-400 shrink-0" />
                                    <span className="text-xs text-sinal-yellow-400 font-medium">Conferir documentos</span>
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>

            {/* Advanced Review Modal */}
            {selectedRequest && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-0 md:p-4 overflow-hidden">
                    <div className="bg-z-cartao border-0 md:border border-z-divisoria md:rounded-2xl w-full max-w-6xl h-full md:max-h-[90vh] overflow-hidden flex flex-col shadow-2xl animate-in fade-in zoom-in duration-200">

                        {/* Header */}
                        <div className="flex justify-between items-start md:items-center p-4 md:p-6 border-b border-z-divisoria bg-z-poco-suave shrink-0">
                            <div>
                                <h2 className="text-xl md:text-2xl font-bold text-tinta flex flex-wrap items-center gap-2">
                                    <span className="truncate">
                                        {selectedRequest.profileType === 'LIMPA_NOME' ? 'Análise de Serviço' :
                                            selectedRequest.profileType === 'MOTO' ? 'Financiamento de Moto' :
                                                (selectedRequest.profileType === 'GARANTIA' || selectedRequest.profileType === 'GARANTIA_VEICULO') ? 'Análise de Garantia' :
                                                    'Análise de Crédito'}
                                    </span>
                                    <span className={`text-xs px-2 py-1 rounded-full border whitespace-nowrap ${selectedRequest.status === LoanStatus.APPROVED ? 'bg-sinal-green-900/30 text-sinal-green-500 border-sinal-green-800' :
                                        selectedRequest.status === LoanStatus.REJECTED ? 'bg-sinal-red-900/30 text-sinal-red-500 border-sinal-red-800' :
                                            selectedRequest.status === LoanStatus.WAITING_DOCS ? 'bg-sinal-blue-900/30 text-sinal-blue-500 border-sinal-blue-800' :
                                                selectedRequest.status === 'RETURNING_PENDING' ? 'bg-sinal-emerald-900/30 text-sinal-emerald-400 border-sinal-emerald-800' :
                                                    'bg-sinal-yellow-900/30 text-sinal-yellow-500 border-sinal-yellow-800'
                                        }`}>
                                        {selectedRequest.status === 'RETURNING_PENDING' ? '🔄 ANTIGO' : selectedRequest.status}
                                    </span>
                                </h2>
                                <p className="text-z-secundario text-xs md:text-sm mt-1 flex flex-wrap items-center gap-2">
                                    <span className="truncate">ID: {selectedRequest.id.slice(0, 8)}...</span>
                                    <span className="hidden md:inline">•</span>
                                    <span className="truncate">{selectedRequest.email}</span>
                                    {getProfileBadge(selectedRequest.profileType)}
                                </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                {!isEditing && selectedRequest.profileType !== 'LIMPA_NOME' && selectedRequest.profileType !== 'MOTO' && (selectedRequest.status === LoanStatus.PENDING || selectedRequest.status === 'RETURNING_PENDING') && (
                                    <Button size="sm" variant="secondary" onClick={() => setIsEditing(true)} className="hidden md:flex">
                                        ✏️ Editar Valores
                                    </Button>
                                )}
                                {isEditing && (
                                    <>
                                        <Button size="sm" variant="danger" onClick={() => setIsEditing(false)}>Cancelar</Button>
                                        <Button size="sm" className="bg-sinal-green-600 hover:bg-sinal-green-700" onClick={async () => {
                                            const amtNum = parseFloat(editAmount);
                                            const instNum = parseInt(editInstallments, 10);

                                            if (isNaN(amtNum) || amtNum <= 0) {
                                                addToast('Valor inválido', 'error');
                                                return;
                                            }

                                            if (selectedRequest.profileType === 'AUTONOMO' && (!Number.isFinite(instNum) || instNum < 1 || instNum > 180)) {
                                                addToast('Para Comércio, informe dias entre 1 e 180', 'error');
                                                return;
                                            }

                                            setProcessing('saving');
                                            const companyPaymentDay = selectedRequest.profileType === 'AUTONOMO' && Number.isFinite(instNum) && instNum > 0
                                                ? instNum
                                                : undefined;
                                            const success = await apiService.updateLoanRequestValues(
                                                selectedRequest.id,
                                                amtNum,
                                                instNum || 0,
                                                companyPaymentDay
                                            );
                                            if (success) {
                                                addToast('Proposta atualizada!', 'success');
                                                setSelectedRequest({
                                                    ...selectedRequest,
                                                    amount: amtNum,
                                                    installments: instNum || 0,
                                                    companyPaymentDay: companyPaymentDay ?? selectedRequest.companyPaymentDay,
                                                });
                                                setIsEditing(false);
                                                loadRequests();
                                            } else {
                                                addToast('Erro ao atualizar', 'error');
                                            }
                                            setProcessing(null);
                                        }} isLoading={processing === 'saving'}>Salvar</Button>
                                    </>
                                )}
                                <button onClick={() => setSelectedRequest(null)} className="p-2 hover:bg-z-apoio rounded-full text-z-apagado hover:text-tinta transition-colors">
                                    <X size={24} />
                                </button>
                            </div>
                        </div>

                        {/* Content Scrollable Area */}
                        <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 md:space-y-8">

                            {/* SEÇÃO: INVESTIGAÇÃO & ANÁLISE DE RISCO */}
                            <div className="bg-z-poco-suave border-2 border-acento-ouro rounded-xl p-4 md:p-6">
                                <h3 className="text-acento-ouro font-bold text-base md:text-lg uppercase tracking-wider mb-4 flex items-center gap-2">
                                    🔍 Investigação & Análise de Risco
                                </h3>
                                <ConsultaCPFCard cpf={selectedRequest.cpf} />
                            </div>

                            {/* Financial Summary */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
                                <InfoBox label="Cliente" value={selectedRequest.clientName} detalhe={{ chave: 'admin.solicitacoes.cliente', origem: doCliente }} />
                                <InfoBox label="CPF" value={selectedRequest.cpf} detalhe={{ chave: 'admin.solicitacoes.cpf', origem: doCliente }} />

                                {selectedRequest.profileType === 'LIMPA_NOME' ? (
                                    <>
                                        <InfoBox label="Serviço" value="Limpa Nome" highlight detalhe={{ chave: 'admin.solicitacoes.servico_pedido', origem: pedido }} />
                                        <InfoBox label="Contrato Assinado" value={selectedRequest.limpaNomeContractSigned == null ? 'Indisponível' : selectedRequest.limpaNomeContractSigned ? '✅ Sim' : '❌ Não'} detalhe={{ chave: 'admin.solicitacoes.limpa_nome_contrato', origem: daAnalise('Contrato Assinado', selectedRequest.limpaNomeContractSigned == null ? 'Indisponível' : selectedRequest.limpaNomeContractSigned ? 'Sim' : 'Não', 'Se o cliente assinou o contrato do serviço Limpa Nome.', { aviso: selectedRequest.limpaNomeContractSigned == null ? 'O sistema não grava esta resposta na solicitação. Antes a tela mostrava "Não" para todos.' : undefined, campos: [['Contrato em PDF', selectedRequest.contractPdfUrl ? 'Gerado' : 'Não gerado']] }) }} />
                                    </>
                                ) : selectedRequest.profileType === 'MOTO' ? (
                                    <>
                                        {/* Estes quatro valores eram fixos no código, iguais para todo pedido. A solicitação não guarda a condição. */}
                                        <InfoBox label="Produto" value="Pop 110i 2026" highlight detalhe={fixo('produto', 'produto', 'Pop 110i 2026')} />
                                        <InfoBox label="Entrada" value="R$ 2.000,00" detalhe={fixo('entrada', 'entrada', 'R$ 2.000,00')} />
                                        <InfoBox label="Recorrências" value="36x R$ 611,00" detalhe={fixo('recorrências', 'recorrencias', '36x R$ 611,00')} />
                                        <InfoBox label="Mensal Total" value="R$ 761,00 (+ seguro)" detalhe={fixo('mensal total', 'mensal_total', 'R$ 761,00 (+ seguro)')} />
                                    </>
                                ) : (
                                    <>
                                        {isEditing ? (
                                            <div className="p-4 rounded-xl border bg-z-apoio border-acento-ouro">
                                                <p className="text-xs text-acento-ouro mb-1 uppercase tracking-wide">Valor (R$)</p>
                                                <input
                                                    type="text"
                                                    inputMode="decimal"
                                                    value={editAmount}
                                                    onChange={e => setEditAmount(e.target.value.replace(/[^0-9.,]/g, ''))}
                                                    className="w-full bg-base-campo border border-z-campo-700 rounded p-2 text-tinta font-bold text-lg"
                                                    placeholder="Ex: 2500.00"
                                                />
                                            </div>
                                        ) : (
                                            <InfoBox label="Valor Solicitado" value={`R$ ${selectedRequest.amount.toLocaleString()}`} highlight detalhe={{ chave: 'admin.solicitacoes.valor_solicitado', origem: origemSolicitado }} />
                                        )}

                                        {/* Badge Contraproposta */}
                                        {selectedRequest.approvedAmount && (
                                            <div {...cartao('admin.solicitacoes.valor_aprovado', origemAprovado)} className="p-4 rounded-xl border bg-sinal-green-900/20 border-sinal-green-700">
                                                <p className="text-xs text-sinal-green-400 mb-1 uppercase tracking-wide">Valor Aprovado (Contraproposta)</p>
                                                <p className="font-bold text-sinal-green-400 text-lg">R$ {selectedRequest.approvedAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                                {selectedRequest.approvedAt && (
                                                    <p className="text-xs text-z-apagado mt-1">Aprovado em {new Date(selectedRequest.approvedAt).toLocaleString('pt-BR')}</p>
                                                )}
                                                {selectedRequest.counterOfferAccepted ? (
                                                    <div className="flex items-center gap-2 mt-2">
                                                        <span className="bg-sinal-green-600 text-white px-2 py-1 rounded text-xs font-bold">
                                                            ✅ CONTRATO ACEITO
                                                        </span>
                                                        {selectedRequest.counterOfferAcceptedAt && selectedRequest.approvedAt && (
                                                            (() => {
                                                                const diff = new Date(selectedRequest.counterOfferAcceptedAt).getTime() - new Date(selectedRequest.approvedAt).getTime();
                                                                const hours = diff / (1000 * 60 * 60);
                                                                return hours < 1 ? (
                                                                    <span className="bg-acento text-base-sobre-destaque px-2 py-1 rounded text-xs font-bold animate-pulse">
                                                                        ⚡ APROVAÇÃO RÁPIDA ({Math.round(hours * 60)}min)
                                                                    </span>
                                                                ) : (
                                                                    <span className="text-xs text-z-apagado">
                                                                        em {Math.round(hours * 10) / 10}h
                                                                    </span>
                                                                );
                                                            })()
                                                        )}
                                                    </div>
                                                ) : selectedRequest.status === 'PENDING_ACCEPTANCE' ? (
                                                    <span className="inline-block bg-sinal-orange-600 text-white px-2 py-1 rounded text-xs font-bold mt-2">
                                                        ⏳ AGUARDANDO ACEITE DO CLIENTE
                                                    </span>
                                                ) : null}
                                            </div>
                                        )}

                                        {isEditing && (
                                            <div className="p-4 rounded-xl border bg-z-apoio border-acento-ouro">
                                                <p className="text-xs text-acento-ouro mb-1 uppercase tracking-wide">Recorrências (opcional)</p>
                                                <input
                                                    type="text"
                                                    inputMode="numeric"
                                                    value={editInstallments}
                                                    onChange={e => setEditInstallments(e.target.value.replace(/[^0-9]/g, ''))}
                                                    className="w-full bg-base-campo border border-z-campo-700 rounded p-2 text-tinta font-bold text-lg"
                                                    placeholder="Ex: 4"
                                                />
                                                <p className="text-xs text-z-apagado mt-1">Deixe 0 se não quiser propor parcelamento</p>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>

                            {/* 📱 Botão WhatsApp - TODOS os tipos de solicitação */}
                            {selectedRequest.phone && (
                                <div {...corpo('admin.solicitacoes.whatsapp', doCliente)} className="flex flex-wrap items-center gap-3 p-3 bg-z-cartao border border-green-500/30 rounded-xl">
                                    <div className="flex-1">
                                        <p className="text-xs text-z-apagado">WhatsApp do Cliente</p>
                                        <p className="text-tinta font-bold text-sm">{selectedRequest.phone}</p>
                                    </div>
                                    <VerDetalhes chave="admin.solicitacoes.whatsapp" origem={doCliente} rotulo={`cadastro de ${selectedRequest.clientName}`} />
                                    <a
                                        href={`https://wa.me/55${(selectedRequest.phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(`Olá ${selectedRequest.clientName}! Sou da Tubarão Empréstimos. ${selectedRequest.profileType === 'LIMPA_NOME' ? 'Recebi sua solicitação de Limpa Nome e gostaria de falar sobre o andamento do serviço.' : 'Gostaria de falar sobre a sua solicitação de empréstimo.'}`)}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex items-center gap-2 px-4 py-2.5 bg-sinal-green-600 hover:bg-sinal-green-500 text-white rounded-lg font-bold text-sm transition-all shrink-0"
                                    >
                                        <Phone size={16} /> Chamar
                                    </a>
                                </div>
                            )}

                            {/* Instagram do Cliente */}
                            {selectedRequest.instagram && (
                                <div {...corpo('admin.solicitacoes.instagram', doCliente)} className="flex items-center gap-3 p-3 bg-z-cartao border border-pink-500/30 rounded-xl">
                                    <div className="flex-1">
                                        <p className="text-xs text-z-apagado">Instagram</p>
                                        <a href={`https://instagram.com/${selectedRequest.instagram.replace('@', '')}`} target="_blank" rel="noopener noreferrer" className="text-sinal-pink-400 font-bold text-sm hover:underline">{selectedRequest.instagram}</a>
                                    </div>
                                    <VerDetalhes chave="admin.solicitacoes.instagram" origem={doCliente} rotulo={`cadastro de ${selectedRequest.clientName}`} />
                                </div>
                            )}

                            {/* MOTO: Cor Escolhida */}
                            {selectedRequest.profileType === 'MOTO' && (() => {
                                let extraData: any = {};
                                try {
                                    if (selectedRequest.supplementalDescription) {
                                        extraData = JSON.parse(selectedRequest.supplementalDescription);
                                    }
                                } catch { /* ignore */ }

                                if (extraData.motoColor) {
                                    return (
                                        <div {...cartao('admin.solicitacoes.moto_cor', pedido)} className="flex items-center gap-3 p-3 bg-z-cartao border border-blue-500/30 rounded-xl">
                                            <div className="flex-1">
                                                <p className="text-xs text-z-apagado">Cor da Moto Escolhida</p>
                                                <p className="text-sinal-blue-400 font-bold text-sm">{extraData.motoColor}</p>
                                            </div>
                                        </div>
                                    );
                                }
                                return null;
                            })()}

                            {/* Termos e Declarações Aceitas */}
                            {(selectedRequest.contractTermsAccepted || selectedRequest.declarationAccepted) && (
                                <div {...cartao('admin.solicitacoes.termos', pedido)} className="bg-sinal-green-900/20 border border-green-600/40 p-4 rounded-xl">
                                    <h3 className="text-sinal-green-400 font-bold text-sm uppercase tracking-wider mb-3 flex items-center gap-2">
                                        ✅ Termos Aceitos
                                    </h3>
                                    <div className="space-y-2">
                                        {selectedRequest.contractTermsAccepted && (
                                            <div className="flex items-center gap-2 text-sm">
                                                <Check size={16} className="text-sinal-green-400" />
                                                <span className="text-tinta">Termos do Contrato Aceitos</span>
                                            </div>
                                        )}
                                        {selectedRequest.declarationAccepted && (
                                            <div className="flex items-center gap-2 text-sm">
                                                <Check size={16} className="text-sinal-green-400" />
                                                <span className="text-tinta">Declaração de Veracidade Aceita</span>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Contrato PDF Download */}
                            {selectedRequest.contractPdfUrl && (
                                <div {...corpo('admin.solicitacoes.contrato_pdf', pedido)} className="flex flex-wrap items-center gap-3 p-3 bg-z-cartao border border-emerald-500/30 rounded-xl">
                                    <div className="flex-1">
                                        <p className="text-xs text-z-apagado">Contrato Assinado (PDF)</p>
                                        <p className="text-tinta font-bold text-sm">Documento gerado automaticamente</p>
                                    </div>
                                    <VerDetalhes chave="admin.solicitacoes.contrato_pdf" origem={pedido} rotulo="solicitação deste contrato" />
                                    <a
                                        href={selectedRequest.contractPdfUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex items-center gap-2 px-4 py-2.5 bg-sinal-emerald-600 hover:bg-sinal-emerald-500 text-white rounded-lg font-bold text-sm transition-all shrink-0"
                                    >
                                        <Download size={16} /> Baixar PDF
                                    </a>
                                </div>
                            )}

                            {/* Endereço do Cliente */}
                            {(() => {
                                let extraAddr: any = null;
                                try {
                                    if (selectedRequest.supplementalDescription) {
                                        extraAddr = JSON.parse(selectedRequest.supplementalDescription);
                                    }
                                } catch { /* ignore */ }

                                if (extraAddr && (extraAddr.address || extraAddr.cep)) {
                                    return (
                                        <div {...cartao('admin.solicitacoes.endereco', pedido)} className="bg-z-poco-suave border border-z-divisoria p-4 rounded-xl">
                                            <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                                <MapPin size={16} /> Endereço do Cliente
                                            </h3>
                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria md:col-span-2">
                                                    <p className="text-xs text-z-apagado uppercase">Endereço</p>
                                                    <p className="font-bold text-tinta">
                                                        {extraAddr.address || 'N/A'}{extraAddr.number ? `, ${extraAddr.number}` : ''}
                                                    </p>
                                                </div>
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">CEP</p>
                                                    <p className="font-bold text-tinta">{extraAddr.cep || 'N/A'}</p>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                }
                                return null;
                            })()}

                            {/* Supplemental Docs Section (If Active or Completed) */}
                            {selectedRequest.supplementalInfo && (
                                <div className="bg-sinal-blue-900/10 border border-sinal-blue-800/50 p-4 rounded-xl">
                                    <h3 className="text-sinal-blue-400 font-bold text-sm uppercase tracking-wider mb-2 flex items-center gap-2">
                                        <FileWarning size={16} /> Solicitação de Documento Extra
                                        <VerDetalhes chave="admin.solicitacoes.documento_extra" origem={origemExtra} rotulo="documento extra" className={NO_TITULO} />
                                    </h3>
                                    <p className="text-z-tinta-300 text-sm mb-4">
                                        <strong>Admin pediu:</strong> "{selectedRequest.supplementalInfo.description}"
                                    </p>

                                    {selectedRequest.supplementalInfo.docUrl ? (() => {
                                        // Parse: may be a single URL or a JSON array of URLs
                                        let suppUrls: string[] = [];
                                        try {
                                            const parsed = JSON.parse(selectedRequest.supplementalInfo.docUrl!);
                                            suppUrls = Array.isArray(parsed) ? parsed : [selectedRequest.supplementalInfo.docUrl!];
                                        } catch {
                                            suppUrls = [selectedRequest.supplementalInfo.docUrl!];
                                        }
                                        suppUrls = suppUrls.filter(u => typeof u === 'string' && /^https?:\/\//i.test(u));
                                        const videoUrls = suppUrls.filter(u => /\.(mp4|mov|avi|webm|mkv)(\?|$)/i.test(u));
                                        const docUrls = suppUrls.filter(u => !/\.(mp4|mov|avi|webm|mkv)(\?|$)/i.test(u));
                                        return (
                                            <div className="space-y-4">
                                                <p className="text-xs text-z-apagado">
                                                    {suppUrls.length} arquivo{suppUrls.length > 1 ? 's' : ''} enviado{suppUrls.length > 1 ? 's' : ''} pelo cliente:
                                                </p>
                                                {docUrls.length > 0 && (
                                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                        {docUrls.map((url, i) => (
                                                            <DocCard
                                                                key={i}
                                                                title={`Doc. Complementar ${docUrls.length > 1 ? i + 1 : ''}`}
                                                                urls={[url]}
                                                                onView={() => setViewingImage({ urls: [url], title: `Doc. Complementar ${i + 1}` })}
                                                            />
                                                        ))}
                                                    </div>
                                                )}
                                                {videoUrls.length > 0 && (
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                        {videoUrls.map((url, i) => (
                                                            <VideoCard
                                                                key={i}
                                                                title={`Vídeo Complementar ${videoUrls.length > 1 ? i + 1 : ''}`}
                                                                url={url}
                                                            />
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })() : (
                                        <div className="text-sinal-yellow-500 text-sm italic">
                                            Aguardando envio do cliente...
                                        </div>
                                    )}
                                    <SupplementalReview key={`${selectedRequest.id}:${selectedRequest.supplementalInfo.uploadedAt}`} request={selectedRequest}
                                        onReviewed={() => {
                                            setSelectedRequest(current => current?.id === selectedRequest.id ? null : current);
                                            void loadRequests();
                                        }} />
                                </div>
                            )}

                            {/* References Section - hide for LIMPA_NOME */}
                            {selectedRequest.profileType !== 'LIMPA_NOME' && selectedRequest.references && (
                                <div {...cartao('admin.solicitacoes.referencias', pedido)} className="bg-z-poco-suave border border-z-divisoria p-4 rounded-xl">
                                    <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                        <Users size={16} /> Referências Pessoais
                                    </h3>
                                    {(() => {
                                        let extraData: any = {};
                                        try {
                                            if (selectedRequest.supplementalDescription) {
                                                extraData = JSON.parse(selectedRequest.supplementalDescription);
                                            }
                                        } catch { /* ignore */ }

                                        const relationshipLabels: Record<string, string> = {
                                            pai: 'Pai', mae: 'Mãe', irmao: 'Irmão(ã)', conjuge: 'Cônjuge',
                                            filho: 'Filho(a)', tio: 'Tio(a)', primo: 'Primo(a)',
                                            amigo: 'Amigo(a)', colega: 'Colega de trabalho', vizinho: 'Vizinho(a)', outro: 'Outro',
                                        };

                                        return (
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase mb-1">Referência 1</p>
                                                    {extraData.contactTrust1Name && (
                                                        <p className="font-bold text-tinta">{extraData.contactTrust1Name}</p>
                                                    )}
                                                    <div className="flex items-center gap-2 mt-1">
                                                        <Phone size={14} className="text-z-apagado" />
                                                        <p className="text-tinta text-sm">{selectedRequest.references.fatherPhone || 'N/A'}</p>
                                                    </div>
                                                    {extraData.contactTrust1Relationship && (
                                                        <p className="text-xs text-acento-ouro mt-1">{relationshipLabels[extraData.contactTrust1Relationship] || extraData.contactTrust1Relationship}</p>
                                                    )}
                                                </div>
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase mb-1">Referência 2</p>
                                                    {extraData.contactTrust2Name && (
                                                        <p className="font-bold text-tinta">{extraData.contactTrust2Name}</p>
                                                    )}
                                                    <div className="flex items-center gap-2 mt-1">
                                                        <Phone size={14} className="text-z-apagado" />
                                                        <p className="text-tinta text-sm">{selectedRequest.references.motherPhone || 'N/A'}</p>
                                                    </div>
                                                    {extraData.contactTrust2Relationship && (
                                                        <p className="text-xs text-acento-ouro mt-1">{relationshipLabels[extraData.contactTrust2Relationship] || extraData.contactTrust2Relationship}</p>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            )}

                            {/* Dados Profissionais e Endereço da Empresa */}
                            {selectedRequest.profileType !== 'LIMPA_NOME' && (() => {
                                let extraData: any = {};
                                try {
                                    if (selectedRequest.supplementalDescription) {
                                        extraData = JSON.parse(selectedRequest.supplementalDescription);
                                    }
                                } catch { /* ignore */ }

                                const hasCompanyData = extraData.occupation || extraData.companyAddress || extraData.whatsappPersonal ||
                                                      selectedRequest.companyName || selectedRequest.companyProfession ||
                                                      selectedRequest.companyWorkSince || selectedRequest.companyIncome ||
                                                      extraData.cnpj || extraData.businessAddress;

                                if (!hasCompanyData) return null;

                                return (
                                    <div {...cartao('admin.solicitacoes.dados_profissionais', pedido)} className="bg-z-poco-suave border border-z-divisoria p-4 rounded-xl">
                                        <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider mb-4">
                                            {selectedRequest.profileType === 'AUTONOMO' ? 'Dados do Negócio' : 'Dados Profissionais'}
                                        </h3>
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                            {extraData.occupation && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">Profissão</p>
                                                    <p className="font-bold text-tinta">{extraData.occupation}</p>
                                                </div>
                                            )}
                                            {/* AUTONOMO: CNPJ */}
                                            {selectedRequest.profileType === 'AUTONOMO' && extraData.cnpj && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">CNPJ do Negócio</p>
                                                    <p className="font-bold text-tinta">{extraData.cnpj}</p>
                                                </div>
                                            )}
                                            {/* AUTONOMO: Endereço do Comércio */}
                                            {selectedRequest.profileType === 'AUTONOMO' && extraData.businessAddress && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria md:col-span-2">
                                                    <p className="text-xs text-z-apagado uppercase">Endereço do Comércio</p>
                                                    <p className="font-bold text-tinta">{extraData.businessAddress}</p>
                                                </div>
                                            )}
                                            {selectedRequest.companyName && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">Empresa</p>
                                                    <p className="font-bold text-tinta">{selectedRequest.companyName}</p>
                                                </div>
                                            )}
                                            {selectedRequest.companyProfession && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">Cargo</p>
                                                    <p className="font-bold text-tinta">{selectedRequest.companyProfession}</p>
                                                </div>
                                            )}
                                            {selectedRequest.companyWorkSince && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">Trabalha desde</p>
                                                    <p className="font-bold text-tinta">{selectedRequest.companyWorkSince}</p>
                                                </div>
                                            )}
                                            {selectedRequest.companyIncome && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">Renda da Empresa</p>
                                                    <p className="font-bold text-sinal-green-400">R$ {selectedRequest.companyIncome.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                                                </div>
                                            )}
                                            {selectedRequest.companyPaymentDay && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">Dia do Pagamento</p>
                                                    <p className="font-bold text-tinta">Dia {selectedRequest.companyPaymentDay}</p>
                                                </div>
                                            )}
                                            {extraData.whatsappPersonal && (
                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                    <p className="text-xs text-z-apagado uppercase">WhatsApp Pessoal</p>
                                                    <p className="font-bold text-tinta">{extraData.whatsappPersonal}</p>
                                                </div>
                                            )}
                                            {extraData.companyAddress && (
                                                <>
                                                    <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria md:col-span-3">
                                                        <p className="text-xs text-z-apagado uppercase mb-1">Endereço da Empresa</p>
                                                        <p className="font-bold text-tinta">
                                                            {extraData.companyAddress.street || ''}
                                                            {extraData.companyAddress.number ? `, ${extraData.companyAddress.number}` : ''}
                                                            {extraData.companyAddress.neighborhood ? ` - ${extraData.companyAddress.neighborhood}` : ''}
                                                        </p>
                                                        <p className="text-sm text-z-secundario">
                                                            {extraData.companyAddress.city || ''}{extraData.companyAddress.state ? `/${extraData.companyAddress.state}` : ''}
                                                            {extraData.companyAddress.cep ? ` - CEP: ${extraData.companyAddress.cep}` : ''}
                                                        </p>
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                );
                            })()}

                            {/* Dados Bancários */}
                            {selectedRequest.profileType !== 'LIMPA_NOME' && (selectedRequest.bankName || selectedRequest.pixKey) && (
                                <div {...cartao('admin.solicitacoes.dados_bancarios', pedido)} className="bg-z-poco-suave border border-z-divisoria p-4 rounded-xl">
                                    <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                        🏦 Dados Bancários
                                    </h3>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                        {selectedRequest.bankName && (
                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                <p className="text-xs text-z-apagado uppercase">Banco</p>
                                                <p className="font-bold text-tinta">{selectedRequest.bankName}</p>
                                            </div>
                                        )}
                                        {selectedRequest.bankAgency && (
                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                <p className="text-xs text-z-apagado uppercase">Agência</p>
                                                <p className="font-bold text-tinta">{selectedRequest.bankAgency}</p>
                                            </div>
                                        )}
                                        {selectedRequest.bankAccount && (
                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                <p className="text-xs text-z-apagado uppercase">Conta</p>
                                                <p className="font-bold text-tinta">{selectedRequest.bankAccount}</p>
                                                {selectedRequest.bankAccountType && (
                                                    <p className="text-xs text-z-secundario mt-1">Tipo: {selectedRequest.bankAccountType}</p>
                                                )}
                                            </div>
                                        )}
                                        {selectedRequest.pixKey && (
                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria md:col-span-2">
                                                <p className="text-xs text-z-apagado uppercase">Chave PIX</p>
                                                <p className="font-bold text-sinal-green-400">{selectedRequest.pixKey}</p>
                                                {selectedRequest.pixKeyType && (
                                                    <p className="text-xs text-z-secundario mt-1">Tipo: {selectedRequest.pixKeyType}</p>
                                                )}
                                            </div>
                                        )}
                                        {selectedRequest.accountHolderName && (
                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                <p className="text-xs text-z-apagado uppercase">Titular da Conta</p>
                                                <p className="font-bold text-tinta">{selectedRequest.accountHolderName}</p>
                                            </div>
                                        )}
                                        {(() => {
                                            let extraData: any = {};
                                            try {
                                                if (selectedRequest.supplementalDescription) {
                                                    extraData = JSON.parse(selectedRequest.supplementalDescription);
                                                }
                                            } catch { /* ignore */ }

                                            if (extraData.accountHolderCpf) {
                                                return (
                                                    <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                        <p className="text-xs text-z-apagado uppercase">CPF do Titular</p>
                                                        <p className="font-bold text-tinta">{extraData.accountHolderCpf}</p>
                                                    </div>
                                                );
                                            }
                                            return null;
                                        })()}
                                    </div>
                                </div>
                            )}

                            {/* Video Gallery - hide for LIMPA_NOME */}
                            {selectedRequest.profileType !== 'LIMPA_NOME' && selectedRequest.documents && <div className="space-y-4">
                                <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4 flex items-center gap-2">
                                    <Video size={16} /> Validação por Vídeo
                                </h3>
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
                                    {selectedRequest.documents?.videoSelfieUrl && (
                                        <VideoCard title="Vídeo de Aceite" url={selectedRequest.documents.videoSelfieUrl} />
                                    )}
                                    {selectedRequest.documents?.videoHouseUrl && (
                                        <VideoCard
                                            title={selectedRequest.profileType === 'AUTONOMO' ? 'Vídeo do Estabelecimento' : 'Vídeo da Residência'}
                                            url={selectedRequest.documents.videoHouseUrl}
                                        />
                                    )}
                                    {selectedRequest.documents?.videoVehicleUrl && (
                                        <VideoCard title="Vídeo do Veículo" url={selectedRequest.documents.videoVehicleUrl} />
                                    )}
                                    {!selectedRequest.documents?.videoSelfieUrl && !selectedRequest.documents?.videoHouseUrl && !selectedRequest.documents?.videoVehicleUrl && (
                                        <div className="text-z-apagado italic text-sm p-4">Nenhum vídeo anexado.</div>
                                    )}
                                </div>
                            </div>}

                            {/* Document Gallery - hide for LIMPA_NOME */}
                            {selectedRequest.profileType !== 'LIMPA_NOME' && <div className="space-y-6">

                                {/* Personal Documents */}
                                <div>
                                    <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4 flex items-center gap-2">Documentação Pessoal<VerDetalhes chave="admin.solicitacoes.documentos_pessoais" origem={documentos('Documentação Pessoal', [['Selfie', selectedRequest.documents?.selfieUrl], ['RG/CNH, frente', selectedRequest.documents?.idCardUrl], ['RG/CNH, verso', selectedRequest.documents?.idCardBackUrl, selectedRequest.documents?.idCardUrl ? 'Não enviado. O card do verso repete a foto da frente' : undefined]])} rotulo="documentação pessoal" className={NO_TITULO} /></h3>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
                                        <DocCard
                                            title="Selfie (Prova de Vida)"
                                            urls={ensureArray(selectedRequest.documents?.selfieUrl)}
                                            onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.selfieUrl), title: "Selfie" })}
                                        />
                                        <DocCard
                                            title="RG/CNH (Frente)"
                                            urls={ensureArray(selectedRequest.documents?.idCardUrl)}
                                            onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.idCardUrl), title: "RG/CNH Frente" })}
                                        />
                                        <DocCard
                                            title="RG/CNH (Verso)"
                                            urls={ensureArray(selectedRequest.documents?.idCardBackUrl || selectedRequest.documents?.idCardUrl)}
                                            onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.idCardBackUrl || selectedRequest.documents?.idCardUrl), title: "RG/CNH Verso" })}
                                        />
                                    </div>
                                </div>

                                {/* Financial Documents */}
                                <div>
                                    <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4 flex items-center gap-2">Comprovantes<VerDetalhes chave="admin.solicitacoes.documentos_comprovantes" origem={documentos('Comprovantes', [['Residência', selectedRequest.documents?.proofOfAddressUrl], ['Renda', selectedRequest.documents?.proofIncomeUrl], ['Assinatura', selectedRequest.signatureUrl]])} rotulo="comprovantes da solicitação" className={NO_TITULO} /></h3>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
                                        <DocCard
                                            title="Comp. Residência"
                                            urls={ensureArray(selectedRequest.documents?.proofOfAddressUrl)}
                                            onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.proofOfAddressUrl), title: "Comp. Residência" })}
                                        />
                                        <DocCard
                                            title="Comp. Renda"
                                            urls={ensureArray(selectedRequest.documents?.proofIncomeUrl)}
                                            onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.proofIncomeUrl), title: "Comp. Renda" })}
                                        />
                                        <DocCard
                                            title="Assinatura Digital"
                                            urls={ensureArray(selectedRequest.signatureUrl)}
                                            isSignature
                                            onView={() => setViewingImage({ urls: ensureArray(selectedRequest.signatureUrl), title: "Assinatura" })}
                                        />
                                    </div>
                                </div>

                                {/* CLT: Carteira de Trabalho */}
                                {selectedRequest.profileType === 'CLT' && (() => {
                                    console.log('CLT workCardUrl:', selectedRequest.workCardUrl);
                                    console.log('CLT workCardUrl array:', ensureArray(selectedRequest.workCardUrl));

                                    return (
                                        <div>
                                            <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4 flex items-center gap-2">📋 Documentos CLT<VerDetalhes chave="admin.solicitacoes.documentos_clt" origem={documentos('Documentos CLT', [['Carteira de trabalho', aberta.workCardUrl]])} rotulo="documentos CLT" className={NO_TITULO} /></h3>
                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
                                                {selectedRequest.workCardUrl && ensureArray(selectedRequest.workCardUrl).filter(Boolean).length > 0 ? (
                                                    <DocCard
                                                        title="Carteira de Trabalho (CTPS)"
                                                        urls={ensureArray(selectedRequest.workCardUrl)}
                                                        onView={() => setViewingImage({ urls: ensureArray(selectedRequest.workCardUrl), title: "Carteira de Trabalho" })}
                                                    />
                                                ) : (
                                                    <div className="bg-sinal-red-900/20 border border-red-600/40 rounded-lg p-4 md:col-span-3">
                                                        <p className="text-sinal-red-400 text-sm font-bold">⚠️ ATENÇÃO: Carteira de Trabalho NÃO foi enviada pelo cliente!</p>
                                                        <p className="text-sinal-red-300 text-xs mt-1">Este documento é obrigatório para perfil CLT.</p>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })()}

                                {/* MOTO/AUTONOMO: CNH */}
                                {(selectedRequest.profileType === 'MOTO' || selectedRequest.profileType === 'AUTONOMO') && selectedRequest.documents?.idCardUrl && ensureArray(selectedRequest.documents.idCardUrl).length > 0 && (
                                    <div>
                                        <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4">🏍️ Habilitação (CNH)</h3>
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                            <DocCard
                                                title="CNH (Carteira de Habilitação)"
                                                urls={ensureArray(selectedRequest.documents?.idCardUrl)}
                                                onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.idCardUrl), title: "CNH" })}
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* Vehicle Documents (Conditional) */}
                                {selectedRequest.documents?.vehicleUrl && ensureArray(selectedRequest.documents.vehicleUrl).length > 0 && (
                                    <div>
                                        <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4">Garantia Veicular</h3>
                                        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                                            <DocCard
                                                title="Veículo (Fotos)"
                                                urls={ensureArray(selectedRequest.documents?.vehicleUrl)}
                                                onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.vehicleUrl), title: "Veículo (Galeria)" })}
                                            />
                                        </div>
                                    </div>
                                )}

                                {/* SEÇÃO EXTRA: Localização e Dados Adicionais */}
                                {(() => {
                                    // Tentar parsear supplemental_description como JSON
                                    let extraData: any = null;
                                    try {
                                        if (selectedRequest.supplementalDescription) {
                                            extraData = JSON.parse(selectedRequest.supplementalDescription);
                                        }
                                    } catch {
                                        // Se não for JSON, é formato antigo (string)
                                    }

                                    if (extraData && typeof extraData === 'object') {
                                        return (
                                            <div className="space-y-6">
                                                {/* Localização em Tempo Real */}
                                                {extraData.location && (
                                                    <div {...corpo('admin.solicitacoes.localizacao', daAnalise('Localização Capturada', extraData.location.accuracy ? `Precisão de ${extraData.location.accuracy.toFixed(0)} m` : 'Precisão indisponível', 'Ponto que o aparelho do cliente informou ao enviar o pedido.'))} className="bg-sinal-green-900/20 border border-green-600/40 p-4 rounded-xl">
                                                        <h3 className="text-sinal-green-400 font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                                            📍 Localização Capturada
                                                            <VerDetalhes chave="admin.solicitacoes.localizacao" origem={daAnalise('Localização Capturada', extraData.location.accuracy ? `Precisão de ${extraData.location.accuracy.toFixed(0)} m` : 'Precisão indisponível', 'Ponto que o aparelho do cliente informou ao enviar o pedido.')} rotulo="localização capturada" className={NO_TITULO} />
                                                        </h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Latitude</p>
                                                                <p className="font-bold text-tinta">{extraData.location.latitude?.toFixed(6)}</p>
                                                            </div>
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Longitude</p>
                                                                <p className="font-bold text-tinta">{extraData.location.longitude?.toFixed(6)}</p>
                                                            </div>
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Precisão</p>
                                                                <p className="font-bold text-tinta">{extraData.location.accuracy?.toFixed(0)}m</p>
                                                            </div>
                                                        </div>
                                                        <a
                                                            href={`https://www.google.com/maps?q=${extraData.location.latitude},${extraData.location.longitude}`}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="mt-4 inline-block bg-green-800 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-sinal-green-700 transition"
                                                        >
                                                            🗺️ Ver no Google Maps
                                                        </a>
                                                    </div>
                                                )}

                                                {/* Fotos da Casa */}
                                                {extraData.housePhotos && ensureArray(extraData.housePhotos).length > 0 && (
                                                    <div>
                                                        <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4">🏠 Fotos da Residência</h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                                            <DocCard
                                                                title="Fachada da Casa"
                                                                urls={ensureArray(extraData.housePhotos)}
                                                                onView={() => setViewingImage({ urls: ensureArray(extraData.housePhotos), title: "Fotos da Residência" })}
                                                            />
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Boleto em Nome do Cliente */}
                                                {extraData.billInName && ensureArray(extraData.billInName).filter(Boolean).length > 0 && (
                                                    <div>
                                                        <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4">🧾 Boleto em Nome do Cliente</h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                                            <DocCard
                                                                title="Boleto/Conta em Seu Nome"
                                                                urls={ensureArray(extraData.billInName)}
                                                                onView={() => setViewingImage({ urls: ensureArray(extraData.billInName), title: "Boleto em Nome do Cliente" })}
                                                            />
                                                        </div>
                                                    </div>
                                                )}

                                                {/* CNH (MOTO/AUTONOMO) */}
                                                {extraData.cnh && ensureArray(extraData.cnh).filter(Boolean).length > 0 && (
                                                    <div>
                                                        <h3 className="text-acento-ouro font-bold text-sm uppercase tracking-wider border-b border-z-divisoria pb-2 mb-4">🪪 CNH</h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                                            <DocCard
                                                                title="CNH - Frente e Verso"
                                                                urls={ensureArray(extraData.cnh)}
                                                                onView={() => setViewingImage({ urls: ensureArray(extraData.cnh), title: "CNH" })}
                                                            />
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Dados Específicos do Perfil (Bloco 1) */}

                                                {/* CLT */}
                                                {selectedRequest.profileType === 'CLT' && extraData.hasMoreThan3MonthsClt !== undefined && (
                                                    <div {...cartao('admin.solicitacoes.dados_clt', pedido)} className="bg-z-apoio-gray/30 border border-gray-600/40 p-4 rounded-xl">
                                                        <h3 className="text-gray-400 font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                                            🏢 Dados CLT
                                                        </h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Mais de 3 meses de registro?</p>
                                                                <p className={`font-bold ${extraData.hasMoreThan3MonthsClt ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>
                                                                    {extraData.hasMoreThan3MonthsClt ? 'SIM' : 'NÃO'}
                                                                </p>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* AUTONOMO / Comércio */}
                                                {selectedRequest.profileType === 'AUTONOMO' && (
                                                    <div {...cartao('admin.solicitacoes.dados_comercio', daAnalise('Dados do Comércio', extraData.commerceTermsAccepted === undefined ? 'Indisponível' : extraData.commerceTermsAccepted ? 'Termos aceitos' : 'Termos não aceitos', 'Aceite do pagamento diário e dados do negócio.', { aviso: extraData.commerceTermsAccepted === undefined ? 'Esta solicitação não guarda a resposta sobre os termos. Antes a tela mostrava "NÃO" neste caso.' : undefined, campos: [['CNPJ informado', extraData.cnpj ? 'Sim' : 'Não']] }))} className="bg-sinal-green-900/20 border border-green-600/40 p-4 rounded-xl">
                                                        <h3 className="text-sinal-green-400 font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                                            🏪 Dados do Comércio (Capital de Giro)
                                                        </h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Aceitou Termos de Comércio (Pagamento Diário)?</p>
                                                                <p className={`font-bold ${extraData.commerceTermsAccepted === undefined ? 'text-z-apagado' : extraData.commerceTermsAccepted ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>
                                                                    {extraData.commerceTermsAccepted === undefined ? 'Indisponível' : extraData.commerceTermsAccepted ? 'SIM' : 'NÃO'}
                                                                </p>
                                                            </div>
                                                            {extraData.cnpj && (
                                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                    <p className="text-xs text-z-apagado">CNPJ</p>
                                                                    <p className="font-bold text-tinta">{extraData.cnpj}</p>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* GARANTIA */}
                                                {selectedRequest.profileType === 'GARANTIA' && (
                                                    <div className="bg-sinal-yellow-900/20 border border-yellow-600/40 p-4 rounded-xl">
                                                        <h3 className="text-sinal-yellow-400 font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                                            🔒 Garantia do Empréstimo
                                                            <VerDetalhes chave="admin.solicitacoes.garantia" origem={origemGarantia(extraData)} rotulo="garantia do empréstimo" className={NO_TITULO} />
                                                        </h3>

                                                        {/* Single Asset Fields (if present) */}
                                                        {(extraData.assetDescription || extraData.assetValue) && (
                                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                    <p className="text-xs text-z-apagado">Descrição do Bem</p>
                                                                    <p className="font-bold text-tinta">{extraData.assetDescription || 'N/A'}</p>
                                                                </div>
                                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                    <p className="text-xs text-z-apagado">Valor Avaliado</p>
                                                                    <p className="font-bold text-tinta">{extraData.assetValue ? `R$ ${extraData.assetValue.toLocaleString('pt-BR', {minimumFractionDigits: 2})}` : 'Indisponível'}</p>
                                                                </div>
                                                            </div>
                                                        )}

                                                        {/* Multiple Collateral Items */}
                                                        {extraData.collateralItems && extraData.collateralItems.length > 0 && (
                                                            <div className="space-y-4 mt-4">
                                                                <p className="text-xs text-z-secundario font-bold uppercase">Itens em Garantia ({extraData.collateralItems.length})</p>
                                                                {extraData.collateralItems.map((item: any, idx: number) => (
                                                                    <div key={idx} {...corpo('admin.solicitacoes.garantia_item', origemBem(item, idx))} className="bg-base-poco border border-z-borda rounded-lg p-4">
                                                                        <div className="flex justify-between mb-3">
                                                                            <span className="font-bold text-acento-ouro">Item {idx + 1}: {item.type}</span>
                                                                            <span className="text-sinal-green-400 font-bold">R$ {parseFloat(item.estimatedValue || '0').toLocaleString('pt-BR')}</span>
                                                                        </div>
                                                                        <p className="text-sm text-z-tinta-300 mb-2">{item.description}</p>
                                                                        <p className="text-xs text-z-apagado mb-3">Condição: {item.condition}</p>

                                                                        <div className="flex flex-wrap gap-2">
                                                                            {item.photos && item.photos.length > 0 && (
                                                                                <button
                                                                                    onClick={() => setViewingImage({ urls: item.photos, title: `Fotos: ${item.type}` })}
                                                                                    className="text-xs bg-z-apoio hover:bg-z-trilho px-3 py-1.5 rounded-md text-tinta transition-colors"
                                                                                >
                                                                                    📷 Ver Fotos ({item.photos.length})
                                                                                </button>
                                                                            )}
                                                                            {item.invoiceUrl && (
                                                                                <button
                                                                                    onClick={() => setViewingImage({ urls: [item.invoiceUrl], title: `Nota Fiscal: ${item.type}` })}
                                                                                    className="text-xs bg-z-apoio hover:bg-z-trilho px-3 py-1.5 rounded-md text-tinta transition-colors"
                                                                                >
                                                                                    🧾 Ver Nota Fiscal
                                                                                </button>
                                                                            )}
                                                                            <VerDetalhes chave="admin.solicitacoes.garantia_item" origem={origemBem(item, idx)} rotulo={`item ${idx + 1} da garantia`} />
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {/* MOTO */}
                                                {selectedRequest.profileType === 'MOTO' && (
                                                    <div {...cartao('admin.solicitacoes.dados_moto', pedido)} className="bg-sinal-blue-900/20 border border-blue-600/40 p-4 rounded-xl">
                                                        <h3 className="text-sinal-blue-400 font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                                            🏍️ Dados do Financiamento
                                                        </h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                                                            {extraData.motoModel && (
                                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                    <p className="text-xs text-z-apagado">Modelo Escolhido</p>
                                                                    <p className="font-bold text-tinta">{extraData.motoModel}</p>
                                                                </div>
                                                            )}
                                                            {extraData.motoColor && (
                                                                <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                    <p className="text-xs text-z-apagado">Cor Desejada</p>
                                                                    <p className="font-bold text-tinta">{extraData.motoColor}</p>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}

                                                {/* LIMPA NOME */}
                                                {selectedRequest.profileType === 'LIMPA_NOME' && (
                                                    <div className="bg-sinal-purple-900/20 border border-purple-600/40 p-4 rounded-xl">
                                                        <h3 className="text-sinal-purple-400 font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                                            🧹 Limpa Nome
                                                        </h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Contrato Assinado?</p>
                                                                <p className={`font-bold ${extraData.limpaNomeContractSigned ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>
                                                                    {extraData.limpaNomeContractSigned ? 'SIM' : 'NÃO'}
                                                                </p>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {/* Dados da Garantia (Legado) */}
                                                {extraData.guarantee && (
                                                    <div className="bg-sinal-yellow-900/20 border border-yellow-600/40 p-4 rounded-xl">
                                                        <h3 className="text-sinal-yellow-400 font-bold text-sm uppercase tracking-wider mb-4 flex items-center gap-2">
                                                            🔒 Garantia do Empréstimo
                                                            <VerDetalhes chave="admin.solicitacoes.garantia_antiga" origem={daAnalise('Garantia do Empréstimo', extraData.guarantee.estimatedValue ? `R$ ${extraData.guarantee.estimatedValue}` : 'Indisponível', 'Bem que o cliente ofereceu como garantia, no formato antigo do pedido.', { aviso: 'Valor informado pelo cliente, sem avaliação da equipe.', campos: [['Tipo', extraData.guarantee.type], ['Descrição', extraData.guarantee.description], ['Vídeo', extraData.guarantee.video ? 'Enviado' : 'Não enviado']] })} rotulo="garantia do empréstimo" className={NO_TITULO} />
                                                        </h3>
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Tipo</p>
                                                                <p className="font-bold text-tinta">{extraData.guarantee.type || 'N/A'}</p>
                                                            </div>
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Descrição</p>
                                                                <p className="font-bold text-tinta">{extraData.guarantee.description || 'N/A'}</p>
                                                            </div>
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">Valor Estimado</p>
                                                                <p className="font-bold text-sinal-green-400">{extraData.guarantee.estimatedValue ? `R$ ${extraData.guarantee.estimatedValue}` : 'Indisponível'}</p>
                                                            </div>
                                                        </div>
                                                        {extraData.guarantee.video && (
                                                            <VideoCard title="Vídeo da Garantia" url={extraData.guarantee.video} />
                                                        )}
                                                    </div>
                                                )}

                                                {/* Instagram e Profissão */}
                                                {(extraData.instagram || extraData.occupation) && (
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                        {extraData.instagram && (
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">📷 Instagram</p>
                                                                <a href={`https://instagram.com/${extraData.instagram.replace('@', '')}`} target="_blank" rel="noopener noreferrer" className="font-bold text-sinal-pink-400 hover:underline">{extraData.instagram}</a>
                                                            </div>
                                                        )}
                                                        {extraData.occupation && (
                                                            <div className="bg-base-poco p-3 rounded-lg border border-z-divisoria">
                                                                <p className="text-xs text-z-apagado">💼 Profissão</p>
                                                                <p className="font-bold text-tinta">{extraData.occupation}</p>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    }
                                    return null;
                                })()}

                            </div>}
                        </div>

                        {/* Actions Footer */}
                        {(selectedRequest.status === LoanStatus.PENDING || selectedRequest.status === LoanStatus.WAITING_DOCS || selectedRequest.status === 'RETURNING_PENDING' || selectedRequest.status === 'APPROVED' || selectedRequest.status === 'ACTIVE') && (
                            <div className="p-4 md:p-6 border-t border-z-divisoria bg-z-poco-suave flex flex-col gap-3 md:gap-4 shrink-0">
                                {(selectedRequest.status === LoanStatus.PENDING || selectedRequest.status === LoanStatus.WAITING_DOCS || selectedRequest.status === 'RETURNING_PENDING') && (
                                    <span className="text-xs text-z-apagado text-center md:text-left">
                                        {selectedRequest.supplementalInfo && selectedRequest.supplementalInfo.reviewStatus !== 'APPROVED'
                                            ? 'A aprovação do crédito depende da aprovação dos documentos adicionais.'
                                            : selectedRequest.profileType === 'LIMPA_NOME'
                                            ? 'Ao aprovar, o serviço Limpa Nome será iniciado para este cliente.'
                                            : selectedRequest.profileType === 'MOTO'
                                                ? 'Ao aprovar, o financiamento da moto será confirmado. Verifique entrada e documentos.'
                                                : (selectedRequest.profileType === 'GARANTIA' || selectedRequest.profileType === 'GARANTIA_VEICULO')
                                                    ? 'Ao aprovar, o empréstimo com garantia será liberado. Verifique os documentos.'
                                                    : 'Se aprovar agora, o saldo será liberado na carteira.'
                                        }
                                    </span>
                                )}
                                <div className="flex flex-col md:flex-row gap-2 md:gap-4 w-full md:w-auto md:ml-auto">
                                    {/* Botão Ativar Contrato - Aparece quando APPROVED */}
                                    {selectedRequest.status === 'APPROVED' && (
                                        <Button
                                            variant="gold"
                                            className="w-full md:w-auto bg-sinal-green-600 text-white font-bold hover:bg-sinal-green-700"
                                            onClick={openActivationModal}
                                        >
                                            <Check size={18} className="mr-2" /> ATIVAR CONTRATO
                                        </Button>
                                    )}
                                    {/* Botão Anexar Comprovante PIX — APPROVED ou ACTIVE */}
                                    {(selectedRequest.status === 'ACTIVE' || selectedRequest.status === 'APPROVED') && (
                                        <Button
                                            variant="secondary"
                                            className="w-full md:w-auto border-blue-600 text-sinal-blue-400 hover:bg-sinal-blue-900/30"
                                            onClick={() => { setPixUploadUrl(''); setIsPixModalOpen(true); }}
                                        >
                                            <FileText size={18} className="mr-2" /> ANEXAR COMPROVANTE PIX
                                        </Button>
                                    )}

                                    {/* Botões normais - Aparecem quando PENDING */}
                                    {selectedRequest.status === 'PENDING' && (
                                        <>
                                            {/* Request Doc Button */}
                                            <Button variant="secondary" className="w-full md:w-auto" disabled={selectedRequest.supplementalInfo?.reviewStatus === 'PENDING' && !!selectedRequest.supplementalInfo.docUrl} onClick={() => { setDocRequestDesc(''); setIsDocRequestOpen(true); }}>
                                                <FileWarning size={18} className="mr-2" /> Solicitar Doc.
                                            </Button>

                                            <Button variant="danger" className="w-full md:w-auto" onClick={() => handleReject(selectedRequest.id)} isLoading={processing === selectedRequest.id}>
                                                <X size={18} className="mr-2" /> REPROVAR SOLICITAÇÃO
                                            </Button>
                                            <Button variant="gold" className="w-full md:w-auto bg-acento text-base-sobre-destaque font-bold hover:bg-acento-b5942f" onClick={openApprovalModal} disabled={!!selectedRequest.supplementalInfo && selectedRequest.supplementalInfo.reviewStatus !== 'APPROVED'} isLoading={processing === selectedRequest.id}>
                                                <Check size={18} className="mr-2" /> {selectedRequest.profileType === 'LIMPA_NOME' ? 'APROVAR SERVIÇO' :
                                                    selectedRequest.profileType === 'MOTO' ? 'APROVAR FINANC.' : 'APROVAR'}
                                            </Button>
                                        </>
                                    )}
                                </div>

                                {/* Botões de Controle Admin */}
                                <div className="flex gap-2 mt-4 pt-4 border-t border-z-divisoria">
                                    {selectedRequest.status === 'PAUSED' ? (
                                        <Button variant="secondary" onClick={handleResume} className="flex-1">
                                            <Play size={16} className="mr-2" /> Retomar
                                        </Button>
                                    ) : (
                                        <Button variant="secondary" onClick={handlePause} className="flex-1">
                                            <Pause size={16} className="mr-2" /> Pausar
                                        </Button>
                                    )}
                                    <Button variant="danger" onClick={() => setIsDeleteModalOpen(true)} className="flex-1">
                                        <Trash size={16} className="mr-2" /> Excluir
                                    </Button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ── Barra flutuante de seleção ─────────────────────────────────── */}
            {selectedIds.length > 0 && !isBroadcastOpen && (
                <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-z-cartao border border-acento-ouro rounded-2xl px-5 py-3 shadow-2xl shadow-black/60 animate-in slide-in-from-bottom duration-200">
                    <CheckSquare size={20} className="text-acento-marca" />
                    <span {...cartao('admin.solicitacoes.selecionadas', origemSelecionadas)} className="text-tinta font-bold">{selectedIds.length} selecionado{selectedIds.length > 1 ? 's' : ''}</span>
                    <button onClick={() => setSelectedIds([])} className="text-z-apagado hover:text-tinta ml-1">
                        <X size={16} />
                    </button>
                    <div className="w-px h-5 bg-z-trilho" />
                    <Button onClick={handleOpenBroadcast} className="bg-gradient-to-r from-acento to-acento-yellow-600 text-base-sobre-destaque font-bold text-sm py-1.5 px-4 hover:brightness-110">
                        <Megaphone size={15} className="mr-1.5" /> Enviar Mensagem
                    </Button>
                </div>
            )}

            {/* ── Modal de Broadcast ─────────────────────────────────────────── */}
            {isBroadcastOpen && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-[70] p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-xl p-6 shadow-2xl animate-in zoom-in duration-200">
                        {/* Header */}
                        <div className="flex items-center justify-between mb-6">
                            <div>
                                <h3 className="text-xl font-bold text-tinta flex items-center gap-2">
                                    <Megaphone size={22} className="text-acento-marca" /> Disparo em Massa
                                </h3>
                                <p {...cartao('admin.solicitacoes.destinatarios', origemDestinatarios)} className="text-z-secundario text-sm mt-1">
                                    Enviando para <span className="text-acento-ouro font-bold">{selectedIds.length} cliente{selectedIds.length > 1 ? 's' : ''}</span> via WhatsApp
                                </p>
                            </div>
                            <button onClick={() => setIsBroadcastOpen(false)} className="text-z-secundario hover:text-tinta">
                                <X size={24} />
                            </button>
                        </div>

                        {/* Tipo de mensagem */}
                        <div className="mb-5">
                            <label className="block text-sm font-bold text-tinta mb-3">Tipo de mensagem</label>
                            <div className="grid grid-cols-2 gap-2">
                                {([
                                    { id: 'offer', label: '🔥 Oferta Especial', desc: 'Promover condições exclusivas' },
                                    { id: 'preapproved', label: '✅ Pré-Aprovado', desc: 'Avisar de pré-aprovação' },
                                    { id: 'coupon', label: '🎁 Cupom', desc: 'Enviar cupom de desconto' },
                                    { id: 'custom', label: '✏️ Personalizada', desc: 'Escreva sua mensagem' },
                                ] as const).map(opt => (
                                    <button
                                        key={opt.id}
                                        onClick={() => handleBroadcastTypeChange(opt.id)}
                                        className={`text-left p-3 rounded-xl border-2 transition-all ${broadcastType === opt.id
                                            ? 'border-acento-ouro bg-acento-ouro/10'
                                            : 'border-z-borda bg-z-apoio hover:border-z-borda-extra'
                                        }`}
                                    >
                                        <div className="font-bold text-tinta text-sm">{opt.label}</div>
                                        <div className="text-z-secundario text-xs mt-0.5">{opt.desc}</div>
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Editor de mensagem */}
                        <div className="mb-5">
                            <label className="block text-sm font-bold text-tinta mb-2">
                                Mensagem
                                <span className="text-z-apagado font-normal ml-2 text-xs">Use {'{nome}'} para personalizar</span>
                            </label>
                            <textarea
                                value={broadcastMessage}
                                onChange={e => setBroadcastMessage(e.target.value)}
                                placeholder="Digite sua mensagem..."
                                className="w-full bg-base-campo border border-z-campo-700 focus:border-acento-foco rounded-xl px-4 py-3 text-tinta text-sm resize-none transition-colors outline-none"
                                rows={6}
                            />
                            <div className="flex justify-between mt-1">
                                <span className="text-z-sutil text-xs">{broadcastMessage.length} caracteres</span>
                                <span className="text-z-sutil text-xs">{selectedIds.length} destinatário{selectedIds.length > 1 ? 's' : ''}</span>
                            </div>
                        </div>

                        {/* Preview */}
                        {broadcastMessage && (
                            <div className="mb-5 bg-z-apoio rounded-xl p-4 border border-z-borda">
                                <p className="text-xs text-z-apagado uppercase tracking-wider mb-2 font-medium">Preview</p>
                                <p className="text-tinta text-sm whitespace-pre-wrap leading-relaxed">
                                    {broadcastMessage.replace(/\{nome\}/gi, 'João')}
                                </p>
                            </div>
                        )}

                        {/* Ações */}
                        <div className="flex gap-3">
                            <Button variant="secondary" onClick={() => setIsBroadcastOpen(false)} className="flex-1">
                                Cancelar
                            </Button>
                            <Button
                                onClick={handleSendBroadcast}
                                disabled={isSendingBroadcast || !broadcastMessage.trim()}
                                className="flex-1 bg-gradient-to-r from-acento to-acento-yellow-600 text-base-sobre-destaque font-bold hover:brightness-110 disabled:opacity-50"
                            >
                                {isSendingBroadcast ? (
                                    <><span className="animate-spin mr-2">⏳</span> Enviando...</>
                                ) : (
                                    <><Send size={16} className="mr-2" /> Disparar Agora</>
                                )}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* PIX Receipt Modal */}
            {isPixModalOpen && selectedRequest && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-[60] p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-4 md:p-6 shadow-2xl animate-in zoom-in duration-200">
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="text-lg font-bold text-tinta flex items-center gap-2">
                                <FileText size={20} className="text-sinal-blue-400" /> Comprovante de Transferência PIX
                            </h3>
                            <button onClick={() => { setIsPixModalOpen(false); setPixUploadUrl(''); }}>
                                <X size={20} className="text-z-apagado hover:text-tinta" />
                            </button>
                        </div>

                        <p className="text-z-secundario text-sm mb-4">
                            Anexe o comprovante do PIX enviado para <strong className="text-tinta">{selectedRequest.clientName}</strong>.
                            O cliente será notificado e poderá visualizar no app.
                        </p>

                        {/* Upload Area */}
                        <div className="border-2 border-dashed border-z-borda rounded-xl p-6 text-center hover:border-blue-500 transition-colors mb-4">
                            {pixUploadUrl ? (
                                <div className="space-y-3">
                                    <img
                                        src={pixUploadUrl}
                                        alt="Comprovante PIX"
                                        className="max-h-48 mx-auto rounded-lg border border-z-borda object-contain"
                                        onError={(e) => {
                                            (e.target as HTMLImageElement).style.display = 'none';
                                        }}
                                    />
                                    <p className="text-xs text-sinal-green-400 font-bold">✅ Arquivo carregado</p>
                                    <button
                                        onClick={() => setPixUploadUrl('')}
                                        className="text-sinal-red-400 text-xs hover:text-sinal-red-300"
                                    >
                                        Remover e escolher outro
                                    </button>
                                </div>
                            ) : (
                                <label className="cursor-pointer">
                                    <input
                                        type="file"
                                        accept="image/*,.pdf"
                                        onChange={handlePixFileUpload}
                                        className="hidden"
                                        disabled={uploadingPixDedicated}
                                    />
                                    <div className="flex flex-col items-center gap-2">
                                        <FileText size={36} className="text-z-apagado" />
                                        <p className="text-sm text-z-tinta-300 font-medium">
                                            {uploadingPixDedicated ? 'Carregando...' : 'Clique para selecionar o comprovante'}
                                        </p>
                                        <p className="text-xs text-z-sutil">PNG, JPG ou PDF • máx 5MB</p>
                                    </div>
                                </label>
                            )}
                        </div>

                        <div className="flex gap-3">
                            <Button variant="secondary" className="flex-1" onClick={() => { setIsPixModalOpen(false); setPixUploadUrl(''); }}>
                                Cancelar
                            </Button>
                            <Button
                                className="flex-1 bg-blue-600 text-white font-bold hover:bg-blue-700"
                                onClick={handleAttachPixReceipt}
                                isLoading={attachingPix}
                                disabled={!pixUploadUrl || uploadingPixDedicated}
                            >
                                <Check size={16} className="mr-2" /> Anexar e Notificar Cliente
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Send Access Modal */}
            {isSendAccessOpen && sendAccessTarget && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-[60] p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-4 md:p-6 shadow-2xl animate-in zoom-in duration-200">
                        <div className="flex justify-between items-center mb-4">
                            <h3 className="text-lg font-bold text-tinta flex items-center gap-2">
                                <Send size={20} className="text-sinal-blue-400" /> Enviar Acesso ao App
                            </h3>
                            <button onClick={() => { setIsSendAccessOpen(false); setSendAccessTarget(null); }}><X size={20} className="text-z-apagado hover:text-tinta" /></button>
                        </div>
                        <p className="text-z-secundario text-sm mb-4">
                            Será criado (ou atualizado) um acesso para o cliente e as credenciais enviadas via <strong className="text-tinta">WhatsApp</strong>.
                        </p>
                        <div {...cartao('admin.solicitacoes.acesso_cliente', evento('pedidos', sendAccessTarget.id, `Solicitação de ${sendAccessTarget.clientName}`))} className="bg-base-poco border border-z-divisoria rounded-xl p-3 mb-4 space-y-1 text-sm">
                            <p className="text-tinta font-bold">{sendAccessTarget.clientName}</p>
                            <p className="text-z-secundario">{sendAccessTarget.phone}</p>
                            <p className="text-z-secundario">{sendAccessTarget.email}</p>
                        </div>
                        <div className="flex gap-3">
                            <Button variant="secondary" className="flex-1" onClick={() => { setIsSendAccessOpen(false); setSendAccessTarget(null); }}>
                                Cancelar
                            </Button>
                            <Button
                                className="flex-1 bg-blue-600 text-white font-bold hover:bg-blue-700"
                                onClick={handleSendAccess}
                                isLoading={sendingAccess}
                            >
                                <Send size={16} className="mr-2" /> Enviar Acesso
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Confirmation Modal */}
            {isDeleteModalOpen && selectedRequest && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-[70] p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl animate-in zoom-in duration-200">
                        <h3 className="text-xl font-bold text-tinta mb-4">Excluir Solicitação</h3>
                        <p className="text-z-secundario mb-4">Esta ação não pode ser desfeita. O cliente será notificado.</p>
                        <textarea
                            value={deleteReason}
                            onChange={e => setDeleteReason(e.target.value)}
                            placeholder="Motivo da exclusão (opcional)"
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-2 text-tinta mb-4 focus:border-acento-foco outline-none"
                            rows={3}
                        />
                        <div className="flex gap-3">
                            <Button variant="secondary" onClick={() => { setIsDeleteModalOpen(false); setDeleteReason(''); }} className="flex-1">
                                Cancelar
                            </Button>
                            <Button variant="danger" onClick={handleDelete} disabled={deleting} className="flex-1">
                                {deleting ? 'Excluindo...' : 'Confirmar Exclusão'}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Request Document Modal */}
            {isDocRequestOpen && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-[60] p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-4 md:p-6 shadow-2xl animate-in zoom-in duration-200">
                        <div className="flex justify-between items-center mb-4 md:mb-6">
                            <h3 className="text-lg md:text-xl font-bold text-tinta flex items-center gap-2">
                                <FileWarning size={20} className="text-acento-marca" /> Solicitar Documento
                            </h3>
                            <button onClick={() => { setIsDocRequestOpen(false); setDocRequestDesc(''); }}><X size={20} className="text-z-apagado hover:text-tinta" /></button>
                        </div>

                        <p className="text-z-secundario text-xs md:text-sm mb-4">
                            O processo mudará para "AGUARDANDO DOC". O cliente receberá uma notificação para enviar o anexo.
                        </p>

                        <textarea
                            maxLength={1000} aria-label="Documentos solicitados"
                            value={docRequestDesc}
                            onChange={(e) => setDocRequestDesc(e.target.value)}
                            className="w-full h-32 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-sm md:text-base text-tinta focus:border-acento-foco outline-none resize-none mb-4"
                            placeholder="Ex: Por favor, envie um comprovante de residência atualizado (últimos 60 dias)..."
                        />

                        <Button onClick={handleRequestDoc} disabled={!!processing || !docRequestDesc.trim()} isLoading={!!processing} className="w-full">
                            <Send size={18} className="mr-2" /> Enviar Solicitação
                        </Button>
                    </div>
                </div>
            )}

            {/* Approval Modal with Counteroffer */}
            {isApprovalModalOpen && selectedRequest && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-[60] p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-lg p-4 md:p-6 shadow-2xl animate-in zoom-in duration-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex justify-between items-center mb-4 md:mb-6">
                            <h3 className="text-lg md:text-xl font-bold text-tinta flex items-center gap-2">
                                <Check size={20} className="text-acento-marca" /> Aprovar Empréstimo
                            </h3>
                            <button onClick={() => setIsApprovalModalOpen(false)}>
                                <X size={20} className="text-z-apagado hover:text-tinta" />
                            </button>
                        </div>

                        {/* Valor Solicitado */}
                        <div {...cartao('admin.solicitacoes.aprovar_solicitado', origemSolicitado)} className="bg-base-poco border border-z-divisoria rounded-xl p-3 md:p-4 mb-4">
                            <p className="text-xs text-z-apagado mb-1">Valor Solicitado pelo Cliente</p>
                            <p className="text-xl md:text-2xl font-bold text-tinta">
                                R$ {selectedRequest.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </p>
                            <p className="text-xs text-z-apagado mt-1">
                                Em {recurrenceCount(selectedRequest.installments)}
                            </p>
                        </div>

                        {/* Input Valor Aprovado */}
                        <div className="mb-4">
                            <label className="block text-sm font-bold text-tinta mb-2">
                                💰 Valor a Liberar (Contraproposta)
                            </label>
                            <input
                                type="number"
                                step="0.01"
                                value={approvedAmount}
                                onChange={(e) => setApprovedAmount(e.target.value)}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 md:p-4 text-tinta text-xl md:text-2xl font-bold focus:border-acento-foco outline-none"
                                placeholder="0.00"
                            />
                            <p className="text-xs text-z-apagado mt-2">
                                💡 Dica: Você pode liberar um valor menor que o solicitado. O cliente verá apenas o valor aprovado.
                            </p>
                        </div>

                        {/* Input Taxa de Juros Negociada */}
                        <div className="mb-4 md:mb-6">
                            <label className="block text-sm font-bold text-tinta mb-2">
                                📊 Taxa de Juros Negociada (% a.m.) <span className="text-z-apagado font-normal">— opcional</span>
                            </label>
                            <input
                                type="number"
                                step="0.1"
                                min="0"
                                value={approvedInterestRate}
                                onChange={(e) => setApprovedInterestRate(e.target.value)}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 md:p-4 text-tinta text-xl md:text-2xl font-bold focus:border-acento-foco outline-none"
                                placeholder="Ex: 15"
                            />
                            <p className="text-xs text-z-apagado mt-2">
                                Se informado, será salvo junto à contraproposta para uso na ativação do contrato.
                            </p>
                        </div>

                        {/* Frequência de Pagamento */}
                        <div className="mb-4 md:mb-6">
                            <label className="block text-sm font-bold text-tinta mb-2">
                                📅 Frequência de Pagamento
                            </label>
                            <select
                                value={approvedBillingType}
                                onChange={(e) => setApprovedBillingType(e.target.value as 'DAILY' | 'MONTHLY')}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 md:p-4 text-tinta focus:border-acento-foco outline-none"
                            >
                                <option value="MONTHLY">Mensal (CLT, Garantia, Moto, Limpa Nome)</option>
                                <option value="DAILY">Diária (Comércio/Autônomo)</option>
                            </select>
                            <p className="text-xs text-z-apagado mt-2">
                                Define como as recorrências serão geradas. Diária gera uma recorrência por dia útil (seg–sáb).
                            </p>
                        </div>

                        {/* Número de Parcelas */}
                        <div className="mb-4 md:mb-6">
                            <label className="block text-sm font-bold text-tinta mb-2">
                                🔢 Número de Recorrências
                            </label>
                            <input
                                type="number"
                                min="1"
                                value={approvedInstallments}
                                onChange={(e) => {
                                    setApprovedInstallments(e.target.value);
                                    if (selectedRequest.profileType === 'AUTONOMO') {
                                        setApprovedCompanyPaymentDay(e.target.value);
                                    }
                                }}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 md:p-4 text-tinta text-xl md:text-2xl font-bold focus:border-acento-foco outline-none"
                                placeholder="Ex: 12"
                            />
                            <p className="text-xs text-z-apagado mt-2">
                                Quantidade total de recorrências/diárias. Pode diferir da solicitação original.
                            </p>
                        </div>

                        {/* Valor Fixo da Parcela (Opcional) */}
                        <div className="mb-4 md:mb-6">
                            <label className="block text-sm font-bold text-tinta mb-2">
                                💰 Valor Fixo da Recorrência (Opcional)
                            </label>
                            <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={fixedInstallmentAmount}
                                onChange={(e) => setFixedInstallmentAmount(e.target.value)}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 md:p-4 text-tinta text-xl md:text-2xl font-bold focus:border-acento-foco outline-none"
                                placeholder="Ex: 616.00"
                            />
                            <p className="text-xs text-z-apagado mt-2">
                                Se preenchido, todas as recorrências terão este valor fixo (ignora cálculo de juros). Útil para financiamento de moto.
                            </p>
                        </div>

                        {selectedRequest.profileType === 'AUTONOMO' && (
                            <div className="mb-4 md:mb-6">
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    🗓️ Dias para pagar (Comércio)
                                </label>
                                <input
                                    type="number"
                                    min="1"
                                    max="180"
                                    value={approvedCompanyPaymentDay}
                                    onChange={(e) => {
                                        setApprovedCompanyPaymentDay(e.target.value);
                                        setApprovedInstallments(e.target.value);
                                    }}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 md:p-4 text-tinta text-xl md:text-2xl font-bold focus:border-acento-foco outline-none"
                                    placeholder="Ex: 30"
                                />
                                <p className="text-xs text-z-apagado mt-2">
                                    O admin pode definir em quantas diárias o cliente vai pagar (1 a 180).
                                </p>
                            </div>
                        )}

                        {/* Preview da Contraproposta */}
                        {approvedAmount && parseFloat(approvedAmount) > 0 && (
                            <div {...cartao('admin.solicitacoes.previa_contraproposta', daAnalise('Prévia da contraproposta', brl(parseFloat(approvedAmount)), 'Valor digitado nesta janela. Ainda não foi enviado ao cliente.', { fonte: 'Campo desta tela', periodo: 'Agora', campos: [['Valor solicitado', brl(selectedRequest.amount)]] }))} className="bg-gradient-to-r from-acento-ouro/10 to-orange-500/10 border border-acento-ouro rounded-xl p-3 md:p-4 mb-4 md:mb-6">
                                <p className="text-xs text-z-secundario mb-2">Preview da Notificação ao Cliente:</p>
                                <div className="bg-base-poco rounded-lg p-3">
                                    <p className="text-acento-ouro font-bold text-sm">🎉 Crédito Pré-Aprovado!</p>
                                    <p className="text-tinta text-lg font-bold mt-1">
                                        R$ {parseFloat(approvedAmount).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                    </p>
                                    <p className="text-xs text-z-apagado mt-1">
                                        Cliente precisa aceitar o contrato para liberar o saldo
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Botões */}
                        <div className="flex flex-col md:flex-row gap-3">
                            <Button
                                variant="secondary"
                                className="w-full md:flex-1"
                                onClick={() => setIsApprovalModalOpen(false)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                variant="gold"
                                className="w-full md:flex-1 bg-acento text-base-sobre-destaque font-bold hover:bg-acento-b5942f"
                                onClick={handleApproveWithCounteroffer}
                                isLoading={!!processing}
                                disabled={!approvedAmount || parseFloat(approvedAmount) <= 0}
                            >
                                <Check size={18} className="mr-2" /> Confirmar Aprovação
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Contract Activation Modal (FASE 2) */}
            {isActivationModalOpen && selectedRequest && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-[60] p-0 md:p-4 overflow-y-auto">
                    <div className="bg-z-cartao border-0 md:border border-z-divisoria md:rounded-2xl w-full max-w-2xl h-full md:h-auto md:max-h-[90vh] p-4 md:p-6 shadow-2xl animate-in zoom-in duration-200 overflow-y-auto">
                        <div className="flex justify-between items-center mb-4 md:mb-6 sticky top-0 bg-z-cartao pb-4 border-b border-z-divisoria md:static md:border-0">
                            <h3 className="text-lg md:text-xl font-bold text-tinta flex items-center gap-2">
                                <Check size={20} className="text-sinal-green-500" /> {selectedRequest?.status === 'ACTIVE' ? 'Atualizar Comprovante PIX' : 'Ativar Contrato'}
                            </h3>
                            <button onClick={() => setIsActivationModalOpen(false)}>
                                <X size={20} className="text-z-apagado hover:text-tinta" />
                            </button>
                        </div>

                        {/* Info da Solicitação */}
                        <div {...cartao('admin.solicitacoes.ativar_cliente', pedido)} className="bg-base-poco border border-z-divisoria rounded-xl p-3 md:p-4 mb-4 md:mb-6">
                            <p className="text-xs text-z-apagado mb-2">Cliente</p>
                            <p className="text-base md:text-lg font-bold text-tinta">{selectedRequest.clientName}</p>
                            <p className="text-xs text-z-secundario mt-1">{selectedRequest.email} • {selectedRequest.phone}</p>
                        </div>

                        <div className="space-y-4 pb-4">
                            {/* Valor Principal */}
                            <div>
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    Valor Principal (R$) *
                                </label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={contractData.principalAmount}
                                    onChange={(e) => setContractData(prev => ({ ...prev, principalAmount: e.target.value }))}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                    placeholder="Ex: 5000.00"
                                />
                            </div>

                            {/* Frequência de Pagamento */}
                            <div>
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    Frequência de Pagamento *
                                </label>
                                <select
                                    value={contractData.paymentFrequency}
                                    onChange={(e) => setContractData(prev => ({ ...prev, paymentFrequency: e.target.value }))}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                >
                                    <option value="MONTHLY">Mensal</option>
                                    <option value="WEEKLY">Semanal</option>
                                    <option value="DAILY">Diária (Comércio)</option>
                                </select>
                            </div>

                            {/* Valor da Diária (se DAILY) */}
                            {contractData.paymentFrequency === 'DAILY' && (
                                <div>
                                    <label className="block text-sm font-bold text-tinta mb-2">
                                        Valor da Diária (R$)
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={contractData.dailyInstallmentAmount}
                                        onChange={(e) => setContractData(prev => ({ ...prev, dailyInstallmentAmount: e.target.value }))}
                                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                        placeholder="Ex: 166.67"
                                    />
                                </div>
                            )}

                            {/* Total de Parcelas */}
                            <div>
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    Total de Recorrências/Diárias *
                                </label>
                                <input
                                    type="number"
                                    value={contractData.totalInstallments}
                                    onChange={(e) => setContractData(prev => ({ ...prev, totalInstallments: e.target.value }))}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                    placeholder="Ex: 30"
                                />
                            </div>

                            {/* Valor Fixo da Parcela (Opcional) */}
                            <div>
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    💰 Valor Fixo da Recorrência (Opcional)
                                </label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={contractData.fixedInstallmentAmount}
                                    onChange={(e) => setContractData(prev => ({ ...prev, fixedInstallmentAmount: e.target.value }))}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                    placeholder="Ex: 616.00"
                                />
                                <p className="text-xs text-z-apagado mt-1">
                                    Se preenchido, todas as recorrências terão este valor fixo (ignora cálculo de juros). Útil para financiamento de moto.
                                </p>
                            </div>

                            {/* Data do Primeiro Pagamento */}
                            <div>
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    Data do Primeiro Pagamento *
                                </label>
                                <input
                                    type="date"
                                    value={contractData.firstPaymentDate}
                                    onChange={(e) => setContractData(prev => ({ ...prev, firstPaymentDate: e.target.value, ...(e.target.value && { dueDay: String(Number(e.target.value.slice(8, 10))) }) }))}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>

                            {/* Dia de Vencimento (se MONTHLY) */}
                            {contractData.paymentFrequency === 'MONTHLY' && (
                                <div>
                                    <label className="block text-sm font-bold text-tinta mb-2">
                                        Dia de Vencimento
                                    </label>
                                    <input
                                        type="number"
                                        min="1"
                                        max="31"
                                        value={contractData.dueDay}
                                        onChange={(e) => setContractData(prev => ({ ...prev, dueDay: e.target.value }))}
                                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                        placeholder="Ex: 10"
                                    />
                                </div>
                            )}

                            {/* Taxa de Juros */}
                            <div>
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    Taxa de Juros (% ao mês)
                                </label>
                                <input
                                    type="number"
                                    step="0.01"
                                    value={contractData.interestRate}
                                    onChange={(e) => setContractData(prev => ({ ...prev, interestRate: e.target.value }))}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                    placeholder="Ex: 30"
                                />
                            </div>

                            {/* Upload Comprovante PIX */}
                            <div>
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    Comprovante de PIX * (OBRIGATÓRIO)
                                </label>
                                <div className="border-2 border-dashed border-z-borda rounded-lg p-6 text-center hover:border-acento-ouro transition-colors">
                                    {contractData.pixReceiptUrl ? (
                                        <div className="space-y-3">
                                            <img
                                                src={contractData.pixReceiptUrl}
                                                alt="Comprovante PIX"
                                                className="max-h-40 mx-auto rounded-lg border border-z-borda"
                                            />
                                            <button
                                                onClick={() => setContractData(prev => ({ ...prev, pixReceiptUrl: '' }))}
                                                className="text-sinal-red-400 text-sm hover:text-sinal-red-300"
                                            >
                                                Remover
                                            </button>
                                        </div>
                                    ) : (
                                        <label className="cursor-pointer">
                                            <input
                                                type="file"
                                                accept="image/*,.pdf"
                                                onChange={handlePixUpload}
                                                className="hidden"
                                                disabled={uploadingPix}
                                            />
                                            <div className="flex flex-col items-center gap-2">
                                                <FileText size={32} className="text-z-apagado" />
                                                <p className="text-sm text-z-secundario">
                                                    {uploadingPix ? 'Carregando...' : 'Clique para anexar o comprovante'}
                                                </p>
                                                <p className="text-xs text-z-sutil">PNG, JPG ou PDF (máx 5MB)</p>
                                            </div>
                                        </label>
                                    )}
                                </div>
                            </div>

                            {/* Observações */}
                            <div>
                                <label className="block text-sm font-bold text-tinta mb-2">
                                    Observações do Admin
                                </label>
                                <textarea
                                    value={contractData.adminNotes}
                                    onChange={(e) => setContractData(prev => ({ ...prev, adminNotes: e.target.value }))}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none resize-none"
                                    rows={3}
                                    placeholder="Observações internas sobre o contrato..."
                                />
                            </div>
                        </div>

                        {/* Botões */}
                        <div className="flex gap-3 mt-6">
                            <Button
                                variant="secondary"
                                className="flex-1"
                                onClick={() => setIsActivationModalOpen(false)}
                            >
                                Cancelar
                            </Button>
                            <Button
                                variant="gold"
                                className="flex-1 bg-sinal-green-600 text-white font-bold hover:bg-sinal-green-700"
                                onClick={handleActivateContract}
                                isLoading={!!processing}
                                disabled={!contractData.principalAmount || !contractData.totalInstallments || !contractData.firstPaymentDate || !contractData.pixReceiptUrl}
                            >
                                <Check size={18} className="mr-2" /> {selectedRequest?.status === 'ACTIVE' ? 'Salvar Comprovante' : 'Confirmar e Ativar Contrato'}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            {/* Full Screen Image Viewer */}
            {viewingImage && (
                <ImageViewer
                    urls={viewingImage.urls}
                    title={viewingImage.title}
                    onClose={() => setViewingImage(null)}
                />
            )}
        </div>
    );
};

// --- Local Components (Reused/Shared logic) ---

const InfoBox = ({ label, value, highlight, detalhe }: { label: string; value: React.ReactNode; highlight?: boolean; detalhe?: { chave: string; origem: Origem | (() => Origem) } }) => (
    <div {...(detalhe ? cartao(detalhe.chave, detalhe.origem) : {})} className={`p-3 md:p-4 rounded-xl border ${highlight ? 'bg-z-apoio border-acento-ouro/50' : 'bg-base-poco border-z-divisoria'}`}>
        <p className="text-[10px] md:text-xs text-z-apagado mb-1 uppercase tracking-wide">{label}</p>
        <p className={`font-bold text-sm md:text-base truncate ${highlight ? 'text-acento-ouro' : 'text-tinta'}`}>{value}</p>
    </div>
);

const VideoCard = ({ title, url }: { title: string, url: string }) => {
    // Validar se a URL é válida (começa com http/https)
    const isValidUrl = url && (url.startsWith('http://') || url.startsWith('https://'));

    return (
        <div className="space-y-2 group">
            <p className="text-xs text-z-secundario pl-1">{title}</p>
            {!isValidUrl && url ? (
                <div className="rounded-xl border-2 border-red-600 bg-sinal-red-900/20 p-4">
                    <div className="flex items-center gap-2 text-sinal-red-400 mb-2">
                        <AlertTriangle size={20} />
                        <p className="font-bold text-sm">⚠️ Erro de Upload: Caminho Inválido</p>
                    </div>
                    <p className="text-xs text-sinal-red-300 mb-2">
                        O arquivo não foi enviado corretamente para o Cloudflare R2.
                    </p>
                    <p className="text-xs text-z-secundario font-mono bg-base-poco p-2 rounded break-all">
                        {url}
                    </p>
                </div>
            ) : (
                <div className="rounded-xl border border-z-divisoria bg-base-poco overflow-hidden relative aspect-video">
                    {url ? (
                        <video
                            src={url}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-contain"
                            onError={(e) => {
                                const target = e.target as HTMLVideoElement;
                                target.style.display = 'none';
                                if (target.parentElement) {
                                    target.parentElement.innerHTML = `
                                        <div class="w-full h-full flex items-center justify-center text-z-apagado text-sm flex-col gap-3 p-4">
                                            <span>Vídeo não carregou</span>
                                            <a href="${url}" target="_blank" rel="noopener noreferrer" class="bg-acento text-base-sobre-destaque px-4 py-2 rounded-lg text-sm font-bold hover:opacity-80">📺 Abrir Vídeo</a>
                                            <span class="text-[10px] text-zinc-600">Se o vídeo não abrir, verifique se o arquivo foi enviado corretamente</span>
                                        </div>
                                    `;
                                }
                            }}
                        />
                    ) : (
                        <div className="w-full h-full flex items-center justify-center text-z-sutil text-sm">
                            Nenhum vídeo disponível
                        </div>
                    )}
                </div>
            )}
            {/* Link direto para baixar/abrir - sempre visível */}
            {url && (
                <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[10px] text-acento-ouro hover:underline flex items-center gap-1"
                >
                    📥 Baixar / Abrir em nova aba
                </a>
            )}
        </div>
    );
};

const DocCard = ({ title, urls, isSignature, onView }: { title: string, urls: string[], isSignature?: boolean, onView: () => void }) => {
    const [imgError, setImgError] = React.useState(false);

    const firstUrl = urls.length > 0 ? urls[0] : '';
    const isValidUrl = !!(firstUrl && (firstUrl.startsWith('http://') || firstUrl.startsWith('https://')));

    const isPdf = !!(firstUrl && (
        firstUrl.toLowerCase().includes('.pdf') ||
        firstUrl.toLowerCase().includes('work_card') ||
        firstUrl.toLowerCase().includes('work-card') ||
        title.toLowerCase().includes('carteira') ||
        title.toLowerCase().includes('ctps')
    ));

    // Arquivo sem extensão conhecida (supp_doc, etc.) → trata como "documento"
    const hasNoExtension = !!(firstUrl && !firstUrl.match(/\.(jpg|jpeg|png|gif|webp|pdf|mp4|mov)(\?|$)/i));
    const showAsDoc = isPdf || hasNoExtension || imgError;

    // Todos arquivos válidos são clicáveis para abrir no viewer interno
    const canView = isValidUrl && urls.length > 0;

    return (
        <div className="space-y-2 group">
            <p className="text-xs text-z-secundario pl-1">{title}</p>
            <div
                className={`rounded-xl border bg-base-poco overflow-hidden relative transition-all duration-200
                    ${isSignature ? 'h-24 bg-white/5' : 'aspect-[4/3]'}
                    ${canView ? 'border-z-divisoria hover:border-acento-ouro/60 cursor-pointer' : 'border-z-divisoria'}`}
                onClick={canView ? onView : undefined}
                title={canView ? `Clique para visualizar: ${title}` : undefined}
            >
                {!isValidUrl && firstUrl ? (
                    <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 bg-sinal-red-900/20">
                        <AlertTriangle size={36} className="text-sinal-red-400" />
                        <p className="text-xs text-sinal-red-300 text-center">Caminho inválido</p>
                        <p className="text-[10px] text-z-apagado font-mono break-all text-center px-2">{firstUrl}</p>
                    </div>
                ) : urls.length > 0 ? (
                    showAsDoc ? (
                        /* Documento (PDF ou sem extensão) */
                        <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 bg-z-poco-suave">
                            <div className={`p-3 rounded-xl ${isPdf ? 'bg-sinal-red-900/30' : 'bg-acento-marca-suave/10'}`}>
                                <FileText size={32} className={isPdf ? 'text-sinal-red-400' : 'text-acento-marca'} />
                            </div>
                            <p className="text-xs text-z-tinta-300 font-bold text-center">
                                {isPdf ? 'Documento PDF' : 'Documento Enviado'}
                            </p>
                            <p className="text-[10px] text-z-sutil text-center px-2 line-clamp-2">
                                {firstUrl.split('/').pop()?.substring(0, 35)}
                            </p>
                            <span className="text-[10px] text-acento-ouro font-bold mt-1 flex items-center gap-1">
                                <Maximize size={10} /> Clique para abrir
                            </span>
                        </div>
                    ) : (
                        /* Imagem */
                        <img
                            src={firstUrl}
                            className={`w-full h-full ${isSignature ? 'object-contain p-2' : 'object-cover'} group-hover:scale-105 transition-transform duration-500 opacity-90 group-hover:opacity-100`}
                            alt={title}
                            onError={() => setImgError(true)}
                        />
                    )
                ) : (
                    <div className="w-full h-full flex items-center justify-center text-z-sutil text-xs">Pendente</div>
                )}

                {/* Badge múltiplos */}
                {urls.length > 1 && (
                    <div className="absolute top-2 right-2 bg-black/80 border border-zinc-700 text-white text-[10px] font-bold px-2 py-1 rounded-md flex items-center gap-1">
                        <Layers size={10} className="text-[#D4AF37]" /> +{urls.length - 1}
                    </div>
                )}

                {/* Overlay hover para imagens */}
                {canView && !showAsDoc && (
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/50 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100">
                        <div className="flex items-center gap-2 bg-base-fundo/80 border border-acento-ouro/60 text-acento-ouro text-xs font-bold px-3 py-2 rounded-lg shadow-xl">
                            <Maximize size={14} /> Visualizar
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
