import { recurrenceCount } from '../../utils/recurrence';


import { telaSobDemanda } from '../../services/versao';
import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search, UserCheck, UserX, BarChart2, MessageSquare, Send, X, Download, ShieldAlert, ShieldCheck, Sparkles, DollarSign, Percent, Settings, Calendar, RotateCcw, Calculator, Edit2, Trash2, Gift, Upload, UserPlus, Save, Key, Smartphone } from 'lucide-react';
import { apiService } from '../../services/apiService';
import { whatsappService } from '../../services/whatsappService';
import { dataEnrichmentService } from '../../services/dataEnrichmentService';
import { Customer, SystemSettings } from '../../types';
import { Button } from '../../components/Button';
import { useToast } from '../../components/Toast';
import { api } from '../../services/apiClient';
import { CustomerLocationIntel } from '../../components/CustomerLocationIntel';
import { CustomerOverview } from '../../components/admin/CustomerOverview';
import { ParteIndisponivel, Protegido } from '../../components/admin/operacao/Protegido';
import { useCapacidades } from '../../services/operacao360';
import { CustomerQuickAccess } from '../../components/admin/CustomerQuickAccess';
import { brl, cartao, corpo, evento, type Origem, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';
import { CommunicationPreferences } from './LegacyClients';
import { Avatar } from '../../components/foto/Avatar';
import { fotoDoCliente } from '../../services/foto';
import { ATIVACAO, Duplicidades, JanelaAtalhos, textoAcesso, type Indicadores, type Secao360 } from '../../components/admin/operacao/Atendimento';
import { Janela } from '../../components/admin/operacao/Janela';
import {
  getProfileType,
  getDisplayMode,
  countAmortizingPaid,
  getInterestState,
  INTEREST_STATE_LABEL,
} from '../../utils/modalityDisplay';

// Busca e filtros sobrevivem a sair e voltar da tela (pedido do operador, 23/11/2026).
const CUSTOMERS_STATE_KEY = 'tubarao.admin.customers.state';
const savedState = (): Record<string, any> => {
  try { return JSON.parse(sessionStorage.getItem(CUSTOMERS_STATE_KEY) || '{}'); } catch { return {}; }
};
const normalizeText = (s?: string | null) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const onlyDigits = (s?: string | null) => (s || '').replace(/\D/g, '');
// Palavras de ligação não precisam bater ("Marcela de Souza" acha "Marcela Souza").
const STOP_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);

/**
 * Busca por nome: cada palavra digitada é procurada separadamente, em qualquer ordem, no nome do cadastro
 * e nos nomes usados nas solicitações. Se nenhum resultado tiver todas as palavras, a tela mostra os que
 * têm a maioria (ex.: "Marcela Nascimento Cabral" encontra o cadastro "Marcela Cabral").
 */
export function nameMatchScore(query: string, names: (string | null | undefined)[]): number {
  const words = normalizeText(query).split(/\s+/).filter(w => w && !STOP_WORDS.has(w));
  if (!words.length) return 1;
  const hay = names.map(n => normalizeText(n)).filter(Boolean);
  let best = 0;
  for (const h of hay) {
    const hits = words.filter(w => h.includes(w)).length;
    best = Math.max(best, hits / words.length);
  }
  return best;
}
const PAGE_STEP = 50;

export const Customers: React.FC = () => {
  const { addToast } = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>(() => savedState().filter || '');
  const [visibleCount, setVisibleCount] = useState(PAGE_STEP);

  // Message Modal State
  const [msgModalOpen, setMsgModalOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [messageText, setMessageText] = useState('');
  const [sending, setSending] = useState(false);

  const [preApproveOpen, setPreApproveOpen] = useState(false);
  const [preApproveAmount, setPreApproveAmount] = useState(500);

  // Rates Modal State
  const [ratesModalOpen, setRatesModalOpen] = useState(false);
  const [globalSettings, setGlobalSettings] = useState<SystemSettings | null>(null);
  const [customRates, setCustomRates] = useState({
    useCustomRates: false,
    monthlyInterestRate: 0,
    lateFixedFee: 0,
    lateInterestDaily: 0,
    lateInterestMonthly: 0
  });

  // Installment Offer Modal State
  const [installmentOfferOpen, setInstallmentOfferOpen] = useState(false);
  const [installmentOffer, setInstallmentOffer] = useState({
    amount: 1000,
    installments: 4,
    interestRate: 15,
    installmentValue: 0,
    totalAmount: 0,
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0] // 7 dias
  });
  const [isEditingOffer, setIsEditingOffer] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'BLOCKED'>(() => savedState().statusFilter || 'ALL');
  const [originFilter, setOriginFilter] = useState<'ALL' | 'IMPORTED' | 'ORGANIC'>(() => savedState().originFilter || 'ALL');
  const [clientTypeFilter, setClientTypeFilter] = useState<'ALL' | 'NEVER_REQUESTED' | 'ACTIVE_CLIENTS' | 'LATE_CLIENTS' | 'INACTIVE_CLIENTS' | 'WHATSAPP'>(() => savedState().clientTypeFilter || 'ALL');

  const [acessoFilter, setAcessoFilter] = useState<string>(() => savedState().acessoFilter || ''), [ativacaoFilter, setAtivacaoFilter] = useState<string>(() => savedState().ativacaoFilter || ''), [cadastroFilter, setCadastroFilter] = useState<string>(() => savedState().cadastroFilter || '');
  const [atalhosDe, setAtalhosDe] = useState<Customer | null>(null), [secaoPedida, setSecaoPedida] = useState<Secao360 | null>(null), [duplicidades, setDuplicidades] = useState(false);
  // Ao abrir contrato, conversa ou comprovante e voltar: mesma busca, filtros, seleção e altura da lista.
  const topoDaLista = useRef<HTMLDivElement>(null), voltarPara = useRef<number>(savedState().rolagem || 0), selecao = useRef<string[]>([]), quantos = useRef(PAGE_STEP), montou = useRef(false); selecao.current = selectedIds; quantos.current = visibleCount;
  useEffect(() => { setSelectedIds(savedState().selecao || []); return () => { try { sessionStorage.setItem(CUSTOMERS_STATE_KEY, JSON.stringify({ ...savedState(), selecao: selecao.current, visiveis: quantos.current })); } catch { /* modo privado */ } }; }, []);
  useEffect(() => { const m = topoDaLista.current?.closest('main'); if (!m) return; let t: ReturnType<typeof setTimeout>; const guardar = () => { clearTimeout(t); t = setTimeout(() => { try { sessionStorage.setItem(CUSTOMERS_STATE_KEY, JSON.stringify({ ...savedState(), rolagem: m.scrollTop })); } catch { /* modo privado */ } }, 150); }; m.addEventListener('scroll', guardar, { passive: true }); return () => { clearTimeout(t); m.removeEventListener('scroll', guardar); }; }, []);
  useEffect(() => { const m = topoDaLista.current?.closest('main'); if (loading || !customers.length || !voltarPara.current || !m) return; const y = voltarPara.current; voltarPara.current = 0; requestAnimationFrame(() => { m.scrollTop = y; }); }, [loading, customers.length]);

  useEffect(() => {
    try { sessionStorage.setItem(CUSTOMERS_STATE_KEY, JSON.stringify({ ...savedState(), filter, statusFilter, originFilter, clientTypeFilter, acessoFilter, ativacaoFilter, cadastroFilter })); } catch { /* modo privado */ }
    if (!montou.current) { montou.current = true; setVisibleCount(savedState().visiveis || PAGE_STEP); return; }
    setVisibleCount(PAGE_STEP);
  }, [filter, statusFilter, originFilter, clientTypeFilter, acessoFilter, ativacaoFilter, cadastroFilter]);

  // History Modal
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [historyCustomer, setHistoryCustomer] = useState<any>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // WhatsApp Onboarding Modal
  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [onboardingPhone, setOnboardingPhone] = useState('');
  const [onboardingLoading, setOnboardingLoading] = useState(false);

  // Edit Customer Modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editData, setEditData] = useState({
    name: '', cpf: '', email: '', phone: '',
    address: '', neighborhood: '', city: '', state: '', zipCode: '',
    monthlyIncome: 0
  });

  // Create User Modal
  const [createUserModalOpen, setCreateUserModalOpen] = useState(false);
  const [newUserPassword, setNewUserPassword] = useState('');

  // 1. Definição de Dados Derivados
  // Situação real, calculada no servidor por contrato (a mesma da ficha). Sem ela, estes filtros ficam indisponíveis em vez de mostrar zero.
  const ind = (c: Customer) => (c as any).indicadores as Indicadores | null | undefined, comIndicadores = customers.some(c => ind(c));
  const vigentes = (c: Customer) => ind(c)?.contratos.vigentes || 0, emAtraso = (c: Customer) => ind(c)?.contratos.emAtraso || 0;
  const soCadastro = (c: Customer) => (c.loanRequestsCount || 0) === 0 && !vigentes(c) && !ind(c)?.contratos.quitados && !ind(c)?.contratos.cancelados;
  /** Só quem ainda não tem conta tem convite a mostrar. */
  const textoConvite = (c: Customer) => (/^CONVITE/.test(ind(c)?.ativacao || '') ? `. ${ATIVACAO[ind(c)!.ativacao]}` : '');
  const semVigente = (c: Customer) => !soCadastro(c) && !vigentes(c);
  const DIA = 864e5, noAcesso = (c: Customer) => { const x = ind(c)?.acesso; return !comIndicadores || !acessoFilter || (!!x && (/^\d+$/.test(acessoFilter) ? !!x.em && Date.now() - Date.parse(x.em) <= Number(acessoFilter) * DIA : acessoFilter === 'ANTES_30' ? !!x.em && Date.now() - Date.parse(x.em) > 30 * DIA : x.situacao === acessoFilter)); };
  const textQuery = normalizeText(filter.trim());
  const digitQuery = onlyDigits(filter);
  const isTextQuery = /[a-z]/i.test(filter);
  // Busca exata por CPF/telefone/e-mail; nome por palavras (ver nameMatchScore).
  const exactMatch = (c: Customer) =>
    normalizeText(c.email).includes(textQuery) ||
    (digitQuery.length >= 3 && (onlyDigits(c.cpf).includes(digitQuery) || onlyDigits(c.phone).includes(digitQuery))) ||
    (c.cpf || '').includes(filter.trim());
  const nameScore = (c: Customer) => (isTextQuery ? nameMatchScore(filter, [c.name, ...(c.searchAliases || [])]) : 0);
  // Se ninguém tem todas as palavras, aceita quem tem a maioria (nome cadastrado sem sobrenome do meio, etc.).
  const anyFullName = !!textQuery && isTextQuery && customers.some(c => nameScore(c) === 1);
  const minScore = anyFullName ? 1 : 0.6;
  const filteredCustomers = customers.filter(c => {
    // Sem acento/maiúscula; CPF e telefone com ou sem máscara.
    const matchesText = !textQuery || exactMatch(c) || nameScore(c) >= minScore;

    const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter;

    const isImported = c.email.includes('@whatsapp.lead');
    const matchesOrigin = originFilter === 'ALL' ||
      (originFilter === 'IMPORTED' && isImported) ||
      (originFilter === 'ORGANIC' && !isImported);

    // "Só cadastro" = nunca pediu e nunca teve contrato, nem antigo
    const neverRequested = soCadastro(c);
    const isActiveClient = vigentes(c) > 0;
    const isInactiveClient = semVigente(c);
    const isWhatsappOnboarding = c.source === 'WHATSAPP_ONBOARDING';
    const matchesClientType = clientTypeFilter === 'ALL' ||
      (clientTypeFilter === 'NEVER_REQUESTED' && neverRequested) ||
      (clientTypeFilter === 'ACTIVE_CLIENTS' && isActiveClient) ||
      (clientTypeFilter === 'LATE_CLIENTS' && emAtraso(c) > 0) ||
      (clientTypeFilter === 'INACTIVE_CLIENTS' && isInactiveClient) ||
      (clientTypeFilter === 'WHATSAPP' && isWhatsappOnboarding);

    const noCadastro = !comIndicadores || !cadastroFilter || (cadastroFilter === 'FALTA') === !!ind(c)?.faltas.length;
    return matchesText && matchesStatus && matchesOrigin && matchesClientType && noAcesso(c) && (!comIndicadores || !ativacaoFilter || ind(c)?.ativacao === ativacaoFilter) && noCadastro;
  });

  const neverRequestedCount = customers.filter(soCadastro).length;
  const activeClientsCount = customers.filter(c => vigentes(c) > 0).length, lateClientsCount = customers.filter(c => emAtraso(c) > 0).length;
  const inactiveClientsCount = customers.filter(semVigente).length;
  const whatsappOnboardingCount = customers.filter(c => c.source === 'WHATSAPP_ONBOARDING').length;

  const totalImported = customers.filter(c => c.email.includes('@whatsapp.lead')).length;
  // Renderiza em lotes: 2.600+ linhas de uma vez travavam o celular.
  const visibleCustomers = filteredCustomers.slice(0, visibleCount);

  // Selection Logic
  const toggleSelectAll = () => {
    if (selectedIds.length === filteredCustomers.length && filteredCustomers.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredCustomers.map(c => c.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds(selectedIds.filter(sid => sid !== id));
    } else {
      setSelectedIds([...selectedIds, id]);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!confirm(`Tem certeza que deseja apagar ${selectedIds.length} clientes selecionados? Esta ação é irreversível e apagará empréstimos vinculados.`)) return;

    setLoading(true);
    addToast('Excluindo clientes...', 'info');

    try {
      await apiService.bulkDeleteCustomers(selectedIds);
      addToast(`${selectedIds.length} clientes excluídos.`, 'success');
      setSelectedIds([]);
      loadCustomers();
    } catch (e) {
      console.error(e);
      addToast('Erro ao excluir clientes.', 'error');
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
    loadGlobalSettings();
  }, []);

  const loadCustomers = async () => {
    setLoading(true);
    const data = await apiService.getCustomers();
    setCustomers(data);
    setLoading(false);
  };

  // Voltou para esta tela: uma consulta só diz quais fotos mudaram ou saíram. A lista, os filtros e a seleção ficam como estão.
  useEffect(() => {
    let ultima = Date.now();
    const voltou = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - ultima < 10000) return;
      ultima = Date.now();
      const fotos = await apiService.getFotosDosClientes(); if (!fotos) return;
      const atual = <T extends { id: string; foto?: string | null }>(c: T): T => ((fotos[c.id] || null) === (c.foto || null) ? c : { ...c, foto: fotos[c.id] || null });
      setCustomers(cs => cs.map(atual)); setHistoryCustomer((c: any) => c && atual(c));
    };
    document.addEventListener('visibilitychange', voltou);
    return () => document.removeEventListener('visibilitychange', voltou);
  }, []);
  /** A foto não existia mais ao abrir: a lista passa a mostrar as iniciais. */
  const fotoSumiu = (id: string) => { setCustomers(cs => cs.map(c => (c.id === id ? { ...c, foto: null } : c))); setHistoryCustomer((c: any) => (c?.id === id ? { ...c, foto: null } : c)); };

  const loadGlobalSettings = async () => {
    const settings = await apiService.getSettings();
    setGlobalSettings(settings);
  };

  const handleToggleStatus = async (cust: Customer) => {
    const newStatus = cust.status === 'ACTIVE' ? 'BLOCKED' : 'ACTIVE';
    const action = newStatus === 'ACTIVE' ? 'desbloquear' : 'bloquear';

    if (confirm(`Tem certeza que deseja ${action} o cliente ${cust.name}?`)) {
      await apiService.toggleCustomerStatus(cust.id, newStatus);
      addToast(`Cliente ${newStatus === 'ACTIVE' ? 'desbloqueado' : 'bloqueado'} com sucesso.`, 'info');
      loadCustomers();
    }
  };

  const openMessageModal = (cust: Customer) => {
    setSelectedCustomer(cust);
    setMessageText(`Olá ${cust.name.split(' ')[0]}, `);
    setMsgModalOpen(true);
  };

  // Edit Customer
  const openEditModal = (cust: Customer) => {
    setSelectedCustomer(cust);
    setEditData({
      name: cust.name || '',
      cpf: cust.cpf || '',
      email: cust.email || '',
      phone: cust.phone || '',
      address: cust.address || '',
      neighborhood: cust.neighborhood || '',
      city: cust.city || '',
      state: cust.state || '',
      zipCode: cust.zipCode || '',
      monthlyIncome: cust.monthlyIncome || 0
    });
    setEditModalOpen(true);
  };

  const handleEnrichData = async () => {
    if (!editData.cpf) return;

    // Verificar token (simples prompt para MVP)
    if (!dataEnrichmentService.hasToken()) {
      const token = prompt('Para consultar dados reais (Nome, Endereço, Telefones), insira seu Token da API Brasil (ou similar configurada):');
      if (token) {
        dataEnrichmentService.setToken(token);
      } else {
        addToast('É necessário um token de API para consultar dados externos.', 'warning');
        return;
      }
    }

    setSending(true);
    addToast('Consultando bases de dados...', 'info');

    const result = await dataEnrichmentService.searchByCpf(editData.cpf);
    setSending(false);

    if (result.success && result.data) {
      setEditData(prev => ({
        ...prev,
        name: result.data!.name || prev.name,
        address: result.data!.address?.street || prev.address,
        neighborhood: result.data!.address?.neighborhood || prev.neighborhood,
        city: result.data!.address?.city || prev.city,
        state: result.data!.address?.state || prev.state,
        zipCode: result.data!.address?.zipCode || prev.zipCode,
      }));

      // Se tiver telefones e o campo atual estiver vazio ou usuário confirmar
      if (result.data.phones && result.data.phones.length > 0) {
        const foundPhone = result.data.phones[0];
        if (!editData.phone || confirm(`Encontrado telefone ${foundPhone}. Deseja substituir o atual (${editData.phone})?`)) {
          setEditData(prev => ({ ...prev, phone: foundPhone }));
        }
      }

      addToast('Dados preenchidos com sucesso!', 'success');
    } else {
      addToast(result.error || 'Dados não encontrados.', 'error');
      if (result.error?.includes('Token')) {
        localStorage.removeItem('DATA_API_TOKEN');
      }
    }
  };

  const handleSaveCustomer = async () => {
    if (!selectedCustomer) return;
    setSending(true);

    const success = await apiService.updateCustomer(selectedCustomer.id, editData);

    setSending(false);
    setEditModalOpen(false);

    if (success) {
      addToast('Cliente atualizado com sucesso!', 'success');
      loadCustomers();
    } else {
      addToast('Erro ao atualizar cliente.', 'error');
    }
  };

  // Create User from Customer
  const openCreateUserModal = (cust: Customer) => {
    setSelectedCustomer(cust);
    setNewUserPassword('');
    setCreateUserModalOpen(true);
  };

  const handleCreateUser = async () => {
    if (!selectedCustomer || !newUserPassword) {
      addToast('Defina uma senha para o usuário.', 'warning');
      return;
    }

    if (newUserPassword.length < 6) {
      addToast('A senha deve ter pelo menos 6 caracteres.', 'warning');
      return;
    }

    setSending(true);
    const result = await apiService.createUserFromCustomer(selectedCustomer.id, newUserPassword);
    setSending(false);

    if (result.success) {
      addToast('Usuário criado com sucesso! O cliente agora pode fazer login.', 'success');
      setCreateUserModalOpen(false);
    } else {
      addToast(result.error || 'Erro ao criar usuário.', 'error');
    }
  };


  const openPreApproveModal = (cust: Customer) => {
    setSelectedCustomer(cust);
    setPreApproveAmount(cust.preApprovedOffer?.amount || 500);
    setPreApproveOpen(true);
  };

  const openRatesModal = (cust: Customer) => {
    setSelectedCustomer(cust);
    const rates = cust.customRates;
    setCustomRates({
      useCustomRates: !!rates,
      monthlyInterestRate: rates?.monthlyInterestRate || globalSettings?.monthlyInterestRate || 0,
      lateFixedFee: rates?.lateFixedFee || globalSettings?.lateFixedFee || 0,
      lateInterestDaily: rates?.lateInterestDaily || globalSettings?.lateInterestDaily || 0,
      lateInterestMonthly: rates?.lateInterestMonthly || globalSettings?.lateInterestMonthly || 0
    });
    setRatesModalOpen(true);
  };

  const handleSaveRates = async () => {
    if (!selectedCustomer) return;
    setSending(true);

    const ratesToSave = customRates.useCustomRates ? {
      monthlyInterestRate: customRates.monthlyInterestRate,
      lateFixedFee: customRates.lateFixedFee,
      lateInterestDaily: customRates.lateInterestDaily,
      lateInterestMonthly: customRates.lateInterestMonthly
    } : undefined;

    await apiService.updateCustomerRates(selectedCustomer.id, ratesToSave);

    setSending(false);
    setRatesModalOpen(false);
    addToast(`Taxas ${customRates.useCustomRates ? 'personalizadas salvas' : 'resetadas para padrão'}!`, 'success');
    loadCustomers();
  };

  // Funções para Oferta de Parcelamento
  const openInstallmentOfferModal = (cust: Customer, editMode = false) => {
    setSelectedCustomer(cust);
    setIsEditingOffer(editMode);

    // Se cliente tem oferta existente, carregar dados
    if (cust.installmentOffer && editMode) {
      setInstallmentOffer({
        amount: cust.installmentOffer.amount,
        installments: cust.installmentOffer.installments,
        interestRate: cust.installmentOffer.interest_rate || cust.installmentOffer.interestRate,
        installmentValue: cust.installmentOffer.installment_value || cust.installmentOffer.installmentValue,
        totalAmount: cust.installmentOffer.total_amount || cust.installmentOffer.totalAmount,
        expiresAt: cust.installmentOffer.expires_at?.split('T')[0] || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
      });
    } else {
      // Nova oferta
      const rate = cust.customRates?.monthlyInterestRate || globalSettings?.monthlyInterestRate || 15;
      setInstallmentOffer({
        amount: 1000,
        installments: 4,
        interestRate: rate,
        installmentValue: 0,
        totalAmount: 0,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
      });
    }
    setInstallmentOfferOpen(true);
  };

  const handleDeleteOffer = async (cust: Customer) => {
    if (!confirm(`Remover oferta de parcelamento de ${cust.name}?`)) return;

    await apiService.deleteInstallmentOffer(cust.id);
    addToast('Oferta removida!', 'info');
    loadCustomers();
  };

  const calculateInstallmentOffer = (amount: number, installments: number, rate: number) => {
    // Cálculo com juros compostos simples: Total = Principal * (1 + taxa/100)
    const totalAmount = amount * (1 + rate / 100);
    const installmentValue = totalAmount / installments;
    return { totalAmount, installmentValue };
  };

  // Atualiza cálculos quando valores mudam
  useEffect(() => {
    const { totalAmount, installmentValue } = calculateInstallmentOffer(
      installmentOffer.amount,
      installmentOffer.installments,
      installmentOffer.interestRate
    );
    setInstallmentOffer(prev => ({
      ...prev,
      totalAmount,
      installmentValue
    }));
  }, [installmentOffer.amount, installmentOffer.installments, installmentOffer.interestRate]);

  const handleSendInstallmentOffer = async () => {
    if (!selectedCustomer) return;
    setSending(true);

    try {
      // Salvar oferta no banco
      await apiService.sendInstallmentOffer(selectedCustomer.id, {
        amount: installmentOffer.amount,
        installments: installmentOffer.installments,
        interestRate: installmentOffer.interestRate,
        installmentValue: installmentOffer.installmentValue,
        totalAmount: installmentOffer.totalAmount,
        expiresAt: installmentOffer.expiresAt
      });

      // Enviar WhatsApp (apenas se não for edição)
      if (!isEditingOffer) {
        const expiresDate = new Date(installmentOffer.expiresAt).toLocaleDateString('pt-BR');
        const msg = `Olá ${selectedCustomer.name.split(' ')[0]}! 🦈\n\n` +
          `Temos uma oferta especial para você:\n\n` +
          `💰 *Valor:* R$ ${installmentOffer.amount.toLocaleString('pt-BR')}\n` +
          `📅 *Pagamento:* ${recurrenceCount(installmentOffer.installments)} de R$ ${installmentOffer.installmentValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n` +
          `📊 *Taxa:* ${installmentOffer.interestRate}% a.m.\n` +
          `💵 *Total:* R$ ${installmentOffer.totalAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}\n` +
          `⏰ *Válido até:* ${expiresDate}\n\n` +
          `Acesse o app para conferir!`;

        whatsappService.sendMessage(selectedCustomer.phone, msg);
      }

      setSending(false);
      setInstallmentOfferOpen(false);
      addToast(isEditingOffer ? 'Oferta atualizada!' : `Oferta de ${recurrenceCount(installmentOffer.installments)} de R$ ${installmentOffer.installmentValue.toFixed(2)} enviada para ${selectedCustomer.name}!`, 'success');
      loadCustomers();
    } catch (error) {
      setSending(false);
      addToast('Erro ao enviar oferta.', 'error');
    }
  };

  const handleSendPreApproval = async () => {
    if (!selectedCustomer || !preApproveAmount) return;
    setSending(true);

    // Save to DB
    await apiService.sendPreApproval(selectedCustomer.id, preApproveAmount);

    // Send WhatsApp (Optional but good UX)
    const msg = `Olá ${selectedCustomer.name.split(' ')[0]}! 🦈\n\nTemos uma ótima notícia: Você possui um Crédito Pré-aprovado de *R$ ${preApproveAmount.toLocaleString('pt-BR')}* disponível agora!\n\nAcesse o app para conferir.`;
    whatsappService.sendMessage(selectedCustomer.phone, msg);

    setSending(false);
    setPreApproveOpen(false);
    addToast(`Oferta de R$ ${preApproveAmount} enviada para ${selectedCustomer.name}!`, 'success');
    loadCustomers();
  };

  const handleSendMessage = async () => {
    if (!selectedCustomer || !messageText) return;
    setSending(true);

    // Attempt to send
    const success = await whatsappService.sendMessage(selectedCustomer.phone, messageText);

    setSending(false);
    if (success) {
      addToast('Mensagem enviada com sucesso!', 'success');
      setMsgModalOpen(false);
    } else {
      addToast('Falha ao enviar. Verifique a conexão na aba Configurações.', 'error');
    }
  };

  const handleExportCSV = () => {
    const headers = ["Nome", "CPF", "Telefone", "Status", "Score", "Divida", "Data Entrada"];
    const rows = customers.map(c => [
      c.name,
      c.cpf,
      c.phone,
      c.status,
      c.internalScore,
      c.totalDebt,
      c.joinedAt && !Number.isNaN(new Date(c.joinedAt).getTime()) ? new Date(c.joinedAt).toLocaleDateString() : ''
    ]);

    let csvContent = "data:text/csv;charset=utf-8,"
      + headers.join(",") + "\n"
      + rows.map(e => e.join(",")).join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", "clientes_tubarao.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  const processVCF = async (content: string) => {
    setLoading(true);
    addToast('Processando arquivo VCF...', 'info');

    const cards = content.split('BEGIN:VCARD');
    const leadsToImport: { name: string, phone: string }[] = [];
    let skipped = 0;

    for (const card of cards) {
      if (!card.includes('END:VCARD')) continue;

      try {
        let name = 'Desconhecido';
        const nameMatch = card.match(/FN(?:;.*?)?:(.*)/);

        if (nameMatch) {
          let rawName = nameMatch[1].trim();
          if (card.includes('ENCODING=QUOTED-PRINTABLE') && rawName.includes('=')) {
            try {
              rawName = rawName.replace(/=\r?\n/g, '');
              rawName = decodeURIComponent(rawName.replace(/=/g, '%'));
            } catch (e) { }
          }
          name = rawName;
        } else {
          const nMatch = card.match(/N(?:;.*?)?:(.*)/);
          if (nMatch) name = nMatch[1].replace(/;/g, ' ').trim();
        }

        const telMatches = [...card.matchAll(/TEL(?:;.*?)?:(.*)/g)];
        let foundValid = false;

        for (const match of telMatches) {
          let rawPhone = match[1];
          let clean = rawPhone.replace(/\D/g, '');

          while (clean.startsWith('0')) clean = clean.substring(1);
          if (clean.length >= 10 && clean.length <= 11) clean = '55' + clean;
          if (clean.startsWith('55') && clean.length >= 5 && clean[4] === '0') clean = clean.substring(0, 4) + clean.substring(5);
          if (clean.startsWith('55') && clean.length === 12) {
            if (['7', '8', '9'].includes(clean[4])) clean = clean.substring(0, 4) + '9' + clean.substring(4);
          }

          if (clean.length >= 12) {
            leadsToImport.push({ name, phone: clean });
            foundValid = true;
            break;
          }
        }
        if (!foundValid) skipped++;

      } catch (err) {
        console.error('Error parsing card', err);
      }
    }

    if (leadsToImport.length > 0) {
      addToast(`Importando ${leadsToImport.length} contatos...`, 'info');
      const result = await apiService.bulkImportLeads(leadsToImport);
      addToast(`Importação finalizada! ${result.added} adicionados.`, 'success');
    } else {
      addToast('Nenhum contato válido encontrado.', 'warning');
    }

    setLoading(false);
    loadCustomers();
  };

  const handleImportVCF = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      const content = e.target?.result as string;
      if (content) await processVCF(content);
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleSyncContacts = async () => {
    if (!confirm('Deseja sincronizar os contatos do WhatsApp conectados à API?')) return;

    addToast('Iniciando sincronização...', 'info');
    setLoading(true);

    try {
      const res = await whatsappService.syncContacts();
      addToast(`Sincronização concluída! ${res.added} novos, ${res.updated} atualizados.`, 'success');
      if (res.added > 0 || res.updated > 0) {
        loadCustomers();
      } else {
        setLoading(false);
      }
    } catch (error) {
      console.error(error);
      addToast('Erro ao sincronizar contatos.', 'error');
      setLoading(false);
    }
  };

  // Operação 360: ?open=<id> abre a ficha direto e fechar devolve à tela de origem (conversa ou Central).
  const caps360 = useCapacidades(), local = useLocation(), navegar = useNavigate();
  const aberto = caps360.cliente || caps360.central ? new URLSearchParams(local.search).get('open') : null;
  React.useEffect(() => { if (aberto) openHistoryModal({ id: aberto } as Customer); }, [aberto]);
  const closeHistoryModal = React.useCallback(() => { setHistoryModalOpen(false); setSecaoPedida(null); if (aberto) { if (local.key !== 'default') navegar(-1); else navegar('/admin/customers', { replace: true }); } }, [aberto, local.key]);

  const openHistoryModal = async (cust: Customer) => {
    setHistoryCustomer(null);
    setHistoryModalOpen(true);
    setHistoryLoading(true);
    try {
      const data = await apiService.getCustomer(cust.id);
      setHistoryCustomer(data);
    } catch {
      addToast('Erro ao carregar histórico do cliente.', 'error');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleStartOnboarding = async () => {
    const phone = onboardingPhone.replace(/\D/g, '');
    if (phone.length < 10) { addToast('Telefone inválido. Informe DDD + número.', 'error'); return; }
    setOnboardingLoading(true);
    try {
      await apiService.startWhatsappOnboarding(phone);
      addToast('Onboarding iniciado! O cliente receberá a mensagem agora.', 'success');
      setOnboardingModalOpen(false);
      setOnboardingPhone('');
    } catch (e: any) {
      addToast(e.message || 'Erro ao iniciar onboarding.', 'error');
    } finally {
      setOnboardingLoading(false);
    }
  };

  const handleUndoSync = async () => {
    if (!confirm('ATENÇÃO: Deseja apagar TODOS os contatos importados do WhatsApp? Esta ação não pode ser desfeita.')) return;

    setLoading(true);
    try {
      const count = await apiService.deleteWhatsappLeads();
      addToast(`${count} contatos removidos.`, 'success');
      loadCustomers();
    } catch {
      addToast('Erro ao remover contatos.', 'error');
      setLoading(false);
    }
  };

  const formatPhone = (phone: string) => {
    const clean = phone.replace(/\D/g, '');
    if (clean.length === 13) return `+${clean.slice(0, 2)} (${clean.slice(2, 4)}) ${clean.slice(4, 9)}-${clean.slice(9)}`;
    if (clean.length === 12) return `+${clean.slice(0, 2)} (${clean.slice(2, 4)}) ${clean.slice(4, 8)}-${clean.slice(8)}`;
    return phone;
  };

  // ── Investigação: a lista inteira já está no navegador ──
  const FONTE_CLIENTES = 'Cadastro de clientes (GET /customers)';
  const semCarga = customers.length ? undefined : 'Nenhum cliente carregado. Se a consulta falhar, a tela também mostra zero.';
  const registroCliente = (c: Customer): Registro => ({ id: c.id, titulo: c.name || 'Sem nome', quando: c.joinedAt, situacao: c.status === 'ACTIVE' ? 'Cadastro ativo' : 'Bloqueado', soma: 1, evento: { familia: 'clientes', id: c.id } });
  const origemClientes = (): Origem => ({ titulo: 'Clientes visíveis', valor: `${filteredCustomers.length} de ${customers.length}`, definicao: 'Clientes que passam na busca e nos filtros desta tela, sobre todos os cadastrados.', fonte: FONTE_CLIENTES, periodo: 'Posição de quando a tela carregou', aviso: semCarga, campos: [['Todos os cadastrados', customers.length], ['Visíveis com os filtros', filteredCustomers.length], ['Importados do WhatsApp', totalImported]], total: filteredCustomers.length, registros: filteredCustomers.map(registroCliente) });
  const origemSelecionados = (): Origem => ({ titulo: 'Clientes selecionados', valor: String(selectedIds.length), definicao: 'Clientes marcados nesta tela. A seleção continua ao mudar os filtros.', fonte: FONTE_CLIENTES, periodo: 'Agora', total: selectedIds.length, registros: customers.filter(c => selectedIds.includes(c.id)).map(registroCliente) });
  const TIPOS: Record<typeof clientTypeFilter, { titulo: string; definicao: string; aviso?: string; entra: (c: Customer) => boolean }> = {
    ALL: { titulo: 'Todos os clientes', definicao: 'Todos os cadastros de cliente.', entra: () => true },
    NEVER_REQUESTED: { titulo: 'Só cadastro', definicao: 'Clientes que nunca enviaram solicitação e nunca tiveram contrato, nem antigo.', entra: soCadastro },
    ACTIVE_CLIENTS: { titulo: 'Contrato vigente', definicao: 'Clientes com pelo menos um contrato vigente agora, de empréstimo ou de celular. Quitado e cancelado não contam. É a mesma regra da ficha 360.', entra: c => vigentes(c) > 0 },
    LATE_CLIENTS: { titulo: 'Em atraso', definicao: 'Clientes com cobrança vencida em contrato vigente.', entra: c => emAtraso(c) > 0 },
    INACTIVE_CLIENTS: { titulo: 'Sem contrato vigente', definicao: 'Clientes que já pediram ou já tiveram contrato e não têm nenhum vigente agora.', entra: semVigente },
    WHATSAPP: { titulo: 'WhatsApp', definicao: 'Clientes cadastrados pelas perguntas automáticas do WhatsApp.', entra: c => c.source === 'WHATSAPP_ONBOARDING' },
  };
  const origemTipo = (): Origem => { const t = TIPOS[clientTypeFilter] || TIPOS.ALL, lista = customers.filter(t.entra); return { titulo: t.titulo, valor: String(lista.length), definicao: t.definicao, fonte: FONTE_CLIENTES, periodo: 'Posição de quando a tela carregou', aviso: [t.aviso, semCarga].filter(Boolean).join(' ') || undefined, exclui: ['A busca e os outros filtros não mudam este número.'], total: lista.length, registros: lista.map(registroCliente) }; };
  const origemRisco = (c: Customer): Origem => ({ titulo: 'Risco Total', valor: brl(c.totalDebt ?? 0), definicao: 'Soma dos valores aprovados para este cliente ao longo do tempo.', fonte: FONTE_CLIENTES, periodo: 'Todo o histórico', aviso: 'Não é a dívida de hoje: o sistema soma cada empréstimo aprovado e nunca abate pagamento. O saldo real está nos contratos do cliente.', registros: [{ id: c.id, titulo: c.name, detalhe: 'Contratos e solicitações deste cliente', evento: { familia: 'clientes', id: c.id } }] });

  const acoesDe = (cust: Customer): { rotulo: string; icone: React.ReactNode; fazer: () => void; perigo?: boolean }[] => [
                        { rotulo: 'Configurar taxas', icone: <Percent size={16} />, fazer: () => openRatesModal(cust) },
                        { rotulo: 'Enviar pré-aprovação', icone: <DollarSign size={16} />, fazer: () => openPreApproveModal(cust) },
                        { rotulo: 'Oferta de parcelamento', icone: <Calculator size={16} />, fazer: () => openInstallmentOfferModal(cust) },
                        ...(cust.installmentOffer ? [
                          { rotulo: 'Editar oferta', icone: <Edit2 size={16} />, fazer: () => openInstallmentOfferModal(cust, true) },
                          { rotulo: 'Remover oferta', icone: <Trash2 size={16} />, fazer: () => handleDeleteOffer(cust) },
                        ] : []),
                        { rotulo: 'Editar cliente', icone: <Edit2 size={16} />, fazer: () => openEditModal(cust) },
                        { rotulo: 'Criar acesso do cliente', icone: <UserPlus size={16} />, fazer: () => openCreateUserModal(cust) },
                        { rotulo: 'Mensagem pelo sistema', icone: <MessageSquare size={16} />, fazer: () => openMessageModal(cust) },
                        { rotulo: cust.status === 'ACTIVE' ? 'Bloquear cliente' : 'Desbloquear cliente', icone: cust.status === 'ACTIVE' ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />, fazer: () => handleToggleStatus(cust), perigo: cust.status === 'ACTIVE' },
  ];
  const abrirFichaEm = (c: Customer, s: Secao360) => { setSecaoPedida(s); void openHistoryModal(c); };

  return (
    <div ref={topoDaLista} data-ui="customers" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta">
      <div data-ui="customer-head" className="flex flex-col xl:flex-row justify-between items-start xl:items-center mb-8 gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold text-acento-ouro">Gestão de Clientes</h1>
            <a href="#/admin/legacy-clients" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-acento px-4 text-sm font-bold text-base-sobre-destaque hover:bg-acento-c9a432">
              <UserPlus size={18} /> Cadastrar cliente antigo
            </a>
          </div>
          <p {...cartao('admin.clientes.total', origemClientes)} className="text-z-apagado text-sm mt-1">
            {customers.length} total • {filteredCustomers.length} visíveis • {totalImported} importados
          </p>
          {selectedIds.length > 0 && (
            <div {...corpo('admin.clientes.selecionados', origemSelecionados)} className="mt-2 text-tinta bg-z-apoio px-3 py-1 rounded-full text-sm inline-flex items-center gap-2 animate-in fade-in">
              <span className="font-bold text-acento-ouro">{selectedIds.length}</span> selecionados
              <button onClick={handleBulkDelete} className="text-sinal-red-400 hover:text-sinal-red-300 ml-2 font-bold underline flex items-center">
                <Trash2 size={12} className="mr-1" /> Excluir
              </button>
              <VerDetalhes chave="admin.clientes.selecionados" origem={origemSelecionados} rotulo="clientes selecionados" className="-my-2" />
            </div>
          )}
        </div>
        <div data-ui="customer-tools" className="flex flex-col gap-4 w-full xl:w-auto min-w-0">
          <div data-tb-tour="admin.clientes.filtros" data-ui="customer-filters" className="flex gap-2 w-full xl:w-auto overflow-x-auto pb-2 xl:pb-0">
            {/* Filtro por tipo de cliente */}
            <div className="flex bg-z-cartao rounded-lg p-1 border border-z-divisoria">
              <button onClick={() => setClientTypeFilter('ALL')} className={`px-3 py-1 rounded-md text-sm transition-colors ${clientTypeFilter === 'ALL' ? 'bg-acento text-base-sobre-destaque font-bold' : 'text-z-secundario hover:text-tinta'}`}>
                Todos <span className="text-xs">({customers.length})</span>
              </button>
              <button onClick={() => setClientTypeFilter('NEVER_REQUESTED')} className={`px-3 py-1 rounded-md text-sm transition-colors ${clientTypeFilter === 'NEVER_REQUESTED' ? 'bg-blue-600 text-white font-bold' : 'text-z-secundario hover:text-tinta'}`} title="Nunca pediu e nunca teve contrato">
                Só cadastro <span className="text-xs">({neverRequestedCount})</span>
              </button>
              <button onClick={() => setClientTypeFilter('ACTIVE_CLIENTS')} className={`px-3 py-1 rounded-md text-sm transition-colors ${clientTypeFilter === 'ACTIVE_CLIENTS' ? 'bg-sinal-green-700 text-white font-bold' : 'text-z-secundario hover:text-tinta'}`}>
                Contrato vigente <span className="text-xs">({comIndicadores ? activeClientsCount : 'indisponível'})</span>
              </button>
              <button onClick={() => setClientTypeFilter('LATE_CLIENTS')} className={`px-3 py-1 rounded-md text-sm transition-colors ${clientTypeFilter === 'LATE_CLIENTS' ? 'bg-sinal-red-600 text-white font-bold' : 'text-z-secundario hover:text-tinta'}`}>
                Em atraso <span className="text-xs">({comIndicadores ? lateClientsCount : 'indisponível'})</span>
              </button>
              <button onClick={() => setClientTypeFilter('INACTIVE_CLIENTS')} className={`px-3 py-1 rounded-md text-sm transition-colors ${clientTypeFilter === 'INACTIVE_CLIENTS' ? 'bg-z-trilho-forte text-tinta font-bold' : 'text-z-secundario hover:text-tinta'}`} title="Já pediu ou já teve contrato, e nenhum está vigente">
                Sem contrato vigente <span className="text-xs">({comIndicadores ? inactiveClientsCount : 'indisponível'})</span>
              </button>
              <button onClick={() => setClientTypeFilter('WHATSAPP')} className={`px-3 py-1 rounded-md text-sm transition-colors ${clientTypeFilter === 'WHATSAPP' ? 'bg-sinal-green-700 text-white font-bold' : 'text-z-secundario hover:text-tinta'}`} title="Cadastrados via WhatsApp automatico">
                📱 WhatsApp <span className="text-xs">({whatsappOnboardingCount})</span>
              </button>
            </div>
            <VerDetalhes chave="admin.clientes.tipo" origem={origemTipo} rotulo={`número da aba ${(TIPOS[clientTypeFilter] || TIPOS.ALL).titulo}`} className="shrink-0 whitespace-nowrap" />
            <div className="flex bg-z-cartao rounded-lg p-1 border border-z-divisoria">
              <button onClick={() => setStatusFilter('ALL')} className={`px-3 py-1 rounded-md text-sm transition-colors ${statusFilter === 'ALL' ? 'bg-acento text-base-sobre-destaque font-bold' : 'text-z-secundario hover:text-tinta'}`}>Todos</button>
              <button onClick={() => setStatusFilter('ACTIVE')} className={`px-3 py-1 rounded-md text-sm transition-colors ${statusFilter === 'ACTIVE' ? 'bg-sinal-green-700 text-white font-bold' : 'text-z-secundario hover:text-tinta'}`}>Ativos</button>
              <button onClick={() => setStatusFilter('BLOCKED')} className={`px-3 py-1 rounded-md text-sm transition-colors ${statusFilter === 'BLOCKED' ? 'bg-sinal-red-600 text-white font-bold' : 'text-z-secundario hover:text-tinta'}`}>Bloqueados</button>
            </div>
            <div className="flex bg-z-cartao rounded-lg p-1 border border-z-divisoria">
              <button onClick={() => setOriginFilter('ALL')} className={`px-3 py-1 rounded-md text-sm transition-colors ${originFilter === 'ALL' ? 'bg-blue-600 text-white font-bold' : 'text-z-secundario hover:text-tinta'}`}>Tudo</button>
              <button onClick={() => setOriginFilter('IMPORTED')} className={`px-3 py-1 rounded-md text-sm transition-colors ${originFilter === 'IMPORTED' ? 'bg-blue-600/50 text-sinal-blue-200 border border-blue-500/50' : 'text-z-secundario hover:text-tinta'}`}>Importados</button>
              <button onClick={() => setOriginFilter('ORGANIC')} className={`px-3 py-1 rounded-md text-sm transition-colors ${originFilter === 'ORGANIC' ? 'bg-z-trilho text-z-tinta-200' : 'text-z-secundario hover:text-tinta'}`}>Site</button>
            </div>
          </div>

          <div data-tb-tour="admin.clientes.situacao" className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {([['Acesso ao aplicativo', acessoFilter, setAcessoFilter, [['', 'Acesso: todos'], ['1', 'Acessou nas últimas 24 horas'], ['7', 'Acessou nos últimos 7 dias'], ['30', 'Acessou nos últimos 30 dias'], ['ANTES_30', 'Último acesso há mais de 30 dias'], ['NUNCA', 'Ainda não acessou'], ['SEM_HISTORICO', 'Sem histórico disponível'], ['SEM_CONTA', 'Sem conta no app']]], ['Ativação da conta', ativacaoFilter, setAtivacaoFilter, [['', 'Ativação: todas'], ...Object.entries(ATIVACAO)]], ['Cadastro', cadastroFilter, setCadastroFilter, [['', 'Cadastro: todos'], ['FALTA', 'Com algo faltando'], ['COMPLETO', 'Completo']]]] as [string, string, (v: string) => void, [string, string][]][]).map(([nome, valor, mudar, ops]) => (
              <select key={nome} aria-label={nome} value={comIndicadores ? valor : ''} disabled={!comIndicadores} onChange={e => mudar(e.target.value)} className="min-h-[44px] w-full rounded-lg border border-z-campo-800 bg-z-cartao px-3 text-sm text-tinta outline-none focus:border-acento-foco disabled:opacity-60">{ops.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>))}
            {caps360.cliente && <button type="button" onClick={() => setDuplicidades(true)} className="min-h-[44px] rounded-lg border border-z-divisoria bg-z-cartao px-3 text-sm font-semibold hover:border-acento-ouro">Possíveis duplicidades</button>}
          </div>

          <div data-tb-tour="admin.clientes.entrada" data-ui="customer-actions" className="flex flex-col md:flex-row md:flex-wrap gap-4">
            <div data-tb-tour="admin.clientes.busca" className="relative w-full md:w-auto">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" size={20} />
              <input
                type="text"
                placeholder="Buscar nome, CPF ou telefone..."
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                className="w-full md:w-80 bg-z-cartao border border-z-campo-800 rounded-lg pl-10 pr-4 py-2 text-tinta focus:border-acento-foco outline-none"
              />
            </div>
            <Button onClick={() => setOnboardingModalOpen(true)} variant="secondary" className="w-full md:w-auto bg-sinal-green-900/30 text-sinal-green-400 border border-sinal-green-700 hover:bg-sinal-green-900/50" title="Cadastrar cliente antigo via WhatsApp">
              <Smartphone size={18} className="mr-2" /> Cadastrar via WhatsApp
            </Button>
            <Button onClick={() => fileInputRef.current?.click()} variant="secondary" className="w-full md:w-auto bg-sinal-blue-900/20 text-sinal-blue-500 border border-sinal-blue-900/50 hover:bg-sinal-blue-900/30">
              <Upload size={18} className="mr-2" /> Importar
            </Button>
            <input type="file" accept=".vcf" ref={fileInputRef} className="hidden" onChange={handleImportVCF} />
            <Button onClick={handleExportCSV} variant="secondary" className="w-full md:w-auto bg-z-cartao border border-z-divisoria hover:border-acento-ouro">
              <Download size={18} className="mr-2" /> CSV
            </Button>
            <Button data-ui="sync" aria-label="Sincronizar WhatsApp" onClick={handleSyncContacts} variant="secondary" className="w-full md:w-auto bg-sinal-green-900/20 text-sinal-green-500 border border-sinal-green-900/50 hover:bg-sinal-green-900/30" title="Sincronizar Whats">
              <RotateCcw size={18} />
            </Button>
            <Button data-ui="clear-imports" aria-label="Limpar importados" onClick={handleUndoSync} variant="secondary" className="w-full md:w-auto bg-sinal-red-900/20 text-sinal-red-500 border border-sinal-red-900/50 hover:bg-sinal-red-900/30" title="Limpar Importados">
              <Trash2 size={18} />
            </Button>
          </div>
        </div>
      </div>

      {/* ===== Celular: cartões, nome sempre junto das ações ===== */}
      {/* Cartões até 1024 px: no tablet o menu lateral fixo deixa a tabela sem espaço para as ações. */}
      <div data-tb-tour="admin.clientes.lista" className="xl:hidden space-y-3 md:grid md:grid-cols-2 md:gap-3 md:space-y-0" aria-label="Lista de clientes">
        {loading ? (
          <p className="p-8 text-center text-z-apagado">Carregando carteira de clientes...</p>
        ) : filteredCustomers.length === 0 ? (
          <p className="p-8 text-center text-z-apagado">Nenhum cliente encontrado.</p>
        ) : (
          <>
            <label className="flex min-h-[44px] items-center gap-2 text-sm text-z-secundario px-1 md:col-span-2">
              <input type="checkbox" checked={selectedIds.length === filteredCustomers.length} onChange={toggleSelectAll}
                className="h-5 w-5 rounded bg-z-apoio border-z-campo-700 text-acento-ouro" />
              Selecionar todos ({filteredCustomers.length})
            </label>
            {visibleCustomers.map(cust => (
              <article key={cust.id} {...corpo('admin.clientes.cliente', evento('clientes', cust.id, cust.name))} className={`bg-z-cartao border rounded-2xl p-4 space-y-3 ${selectedIds.includes(cust.id) ? 'border-acento-ouro/60' : 'border-z-divisoria'}`}>
                <div className="flex items-start gap-3">
                  <label className="alvo-toque mt-1 h-5 w-5 shrink-0">
                    <input type="checkbox" checked={selectedIds.includes(cust.id)} onChange={() => toggleSelectOne(cust.id)}
                      aria-label={`Selecionar ${cust.name}`} className="block h-5 w-5 rounded bg-z-apoio border-z-campo-700 text-acento-ouro" />
                  </label>
                  <span className="ml-1 shrink-0"><Avatar ampliar nome={cust.name} versao={cust.foto} fonte={fotoDoCliente(cust.id)} onSumiu={() => fotoSumiu(cust.id)} className="h-10 w-10 bg-z-apoio text-sm font-bold text-acento-ouro" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-tinta break-words">{cust.name}</p>
                    <p className="text-xs text-z-apagado break-all">{cust.cpf} • {formatPhone(cust.phone)}</p>
                  </div>
                  <span className={`shrink-0 px-2 py-1 rounded-full text-xs font-bold ${cust.status === 'ACTIVE' ? 'bg-sinal-green-900/30 text-sinal-green-400' : 'bg-sinal-red-900/30 text-sinal-red-400'}`}>
                    {cust.status === 'ACTIVE' ? 'Cadastro ativo' : 'Bloqueado'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-z-secundario">
                  {vigentes(cust) > 0 && <span className="text-sinal-green-400">{vigentes(cust)} contrato(s) vigente(s)</span>}
                  {emAtraso(cust) > 0 && <span className="text-sinal-red-400">{emAtraso(cust)} em atraso</span>}
                  {ind(cust) && <span>{textoAcesso(ind(cust)!.acesso)}{textoConvite(cust)}</span>}
                  {ind(cust) && ind(cust)!.ativacao !== 'CONTA_ATIVA' && <span>{ATIVACAO[ind(cust)!.ativacao]}</span>}
                  {!!ind(cust)?.faltas.length && <span className="text-sinal-amber-200">Falta: {ind(cust)!.faltas.join(', ')}</span>}
                  {(cust.loanRequestsCount || 0) > 0 && <span>{cust.loanRequestsCount} solicitação(ões)</span>}
                  {cust.joinedAt && !Number.isNaN(new Date(cust.joinedAt).getTime()) && <span>Desde {new Date(cust.joinedAt).toLocaleDateString('pt-BR')}</span>}
                  <VerDetalhes chave="admin.clientes.cliente" origem={evento('clientes', cust.id, cust.name)} rotulo={cust.name} className="-ml-2" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => openHistoryModal(cust)}
                    className="min-h-[48px] col-span-2 inline-flex items-center justify-center gap-2 rounded-xl bg-acento text-base-sobre-destaque font-bold">
                    <BarChart2 size={18} aria-hidden="true" /> Ficha completa
                  </button>
                  {cust.phone && (
                    <a href={`https://wa.me/${onlyDigits(cust.phone).startsWith('55') ? onlyDigits(cust.phone) : `55${onlyDigits(cust.phone)}`}`} target="_blank" rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-sinal-green-700 text-white text-sm font-semibold">
                      <MessageSquare size={16} aria-hidden="true" /> WhatsApp
                    </a>
                  )}
                  <button type="button" onClick={() => setAtalhosDe(cust)} className="min-h-[44px] inline-flex w-full items-center justify-center rounded-xl bg-z-apoio text-sm text-z-tinta-200">Mais ações</button>
                </div>
              </article>
            ))}
          </>
        )}
      </div>

      <div data-tb-tour="admin.clientes.lista" data-ui="customer-list" className="hidden xl:block bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden shadow-2xl">
        <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto">
          <table className="w-full text-left min-w-[800px]">
            <thead className="bg-z-poco-suave text-z-secundario text-sm uppercase tracking-wider">
              <tr>
                <th className="p-4 w-10">
                  <label className="alvo-toque inline-block align-middle">
                    <input
                      type="checkbox"
                      checked={filteredCustomers.length > 0 && selectedIds.length === filteredCustomers.length}
                      onChange={toggleSelectAll}
                      aria-label="Selecionar todos os clientes"
                      className="rounded bg-z-apoio border-z-campo-700 text-acento-ouro focus:ring-acento-foco"
                    />
                  </label>
                </th>
                <th className="p-4">Cliente</th>
                <th className="p-4">Status</th>
                <th className="p-4">Score Interno</th>
                <th className="p-4">Risco Total</th>
                <th className="p-4">Oferta Pré-Aprov.</th>
                <th className="p-4">Desde</th>
                <th className="p-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-z-divisoria">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-z-apagado">Carregando carteira de clientes...</td>
                </tr>
              ) : filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-z-apagado">Nenhum cliente encontrado.</td>
                </tr>
              ) : (
                visibleCustomers.map((cust) => (
                  <tr key={cust.id} {...corpo('admin.clientes.cliente', evento('clientes', cust.id, cust.name))} className={`hover:bg-z-apoio/50 transition-colors group ${selectedIds.includes(cust.id) ? 'bg-z-apoio/30' : ''}`}>
                    <td className="p-4">
                      <label className="alvo-toque inline-block align-middle">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(cust.id)}
                          onChange={() => toggleSelectOne(cust.id)}
                          aria-label={`Selecionar ${cust.name}`}
                          className="rounded bg-z-apoio border-z-campo-700 text-acento-ouro focus:ring-acento-foco"
                        />
                      </label>
                    </td>
                    <td className="p-4 sticky left-0 bg-z-cartao z-[1]">
                      <div className="font-bold text-tinta flex items-center gap-2">
                        <Avatar ampliar nome={cust.name} versao={cust.foto} fonte={fotoDoCliente(cust.id)} onSumiu={() => fotoSumiu(cust.id)} className="w-8 h-8 bg-z-apoio text-acento-ouro text-xs" />
                        {cust.name}
                      </div>
                      <div className="text-xs text-z-apagado pl-10">{cust.cpf} • {formatPhone(cust.phone)}</div>
                      {ind(cust) && <div className="pl-10 text-xs text-z-secundario">{textoAcesso(ind(cust)!.acesso)}{textoConvite(cust)}{!!ind(cust)!.faltas.length && <span className="block text-sinal-amber-200">Falta: {ind(cust)!.faltas.join(', ')}</span>}</div>}
                      <VerDetalhes chave="admin.clientes.cliente" origem={evento('clientes', cust.id, cust.name)} rotulo={cust.name} className="ml-8 -mb-3" />
                    </td>
                    <td className="p-4">
                      <span className={`px-2 py-1 rounded-full text-xs font-bold flex w-fit items-center gap-1 ${cust.status === 'ACTIVE' ? 'bg-sinal-green-900/30 text-sinal-green-400' : 'bg-sinal-red-900/30 text-sinal-red-400'
                        }`}>
                        {cust.status === 'ACTIVE' ? <UserCheck size={12} /> : <UserX size={12} />}
                        {cust.status === 'ACTIVE' ? 'Cadastro ativo' : 'Bloqueado'}
                      </span>
                      {vigentes(cust) > 0 && <span className="mt-1 block text-xs text-sinal-green-400">{vigentes(cust)} vigente(s)</span>}
                      {emAtraso(cust) > 0 && <span className="block text-xs text-sinal-red-400">{emAtraso(cust)} em atraso</span>}
                    </td>
                    <td className="p-4">
                      {/* O servidor não calcula este score: zero é o valor padrão do cadastro, não uma nota. */}
                      {!cust.internalScore ? <span className="text-z-sutil text-xs">Indisponível</span> : <div className="flex items-center gap-2">
                        <div className="flex-1 w-24 h-2 bg-z-apoio rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${cust.internalScore > 700 ? 'bg-sinal-green-500' : cust.internalScore > 500 ? 'bg-yellow-500' : 'bg-sinal-red-500'
                              }`}
                            style={{ width: `${cust.internalScore / 10}%` }}
                          ></div>
                        </div>
                        <span className="text-sm font-mono">{cust.internalScore}</span>
                      </div>}
                    </td>
                    <td className="p-4">
                      <div {...cartao('admin.clientes.risco', () => origemRisco(cust))} className="font-bold text-tinta">R$ {(cust.totalDebt ?? 0).toLocaleString()}</div>
                    </td>
                    <td className="p-4">
                      {cust.preApprovedOffer ? (
                        <div className="flex items-center gap-1 text-acento-ouro font-bold text-xs bg-acento-ouro/10 px-2 py-1 rounded-full w-fit">
                          <Sparkles size={12} /> R$ {cust.preApprovedOffer.amount.toLocaleString()}
                        </div>
                      ) : (
                        <span className="text-z-sutil text-xs" title="A lista não recebe a oferta neste formato. O valor pré-aprovado aparece na ficha do cliente.">Indisponível</span>
                      )}
                    </td>
                    <td className="p-4 text-z-apagado text-sm">
                      {cust.joinedAt && !Number.isNaN(new Date(cust.joinedAt).getTime()) ? new Date(cust.joinedAt).toLocaleDateString() : '—'}
                    </td>
                    <td className="p-4 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openHistoryModal(cust)}
                          title="Ficha completa do cliente"
                          className="text-base-sobre-destaque bg-acento hover:bg-acento-b5942f font-bold"
                        >
                          <BarChart2 size={16} className="mr-1" /> Ficha
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => setAtalhosDe(cust)} title="WhatsApp, contratos, comprovantes, pendências, protocolos e retornos">Mais ações</Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openRatesModal(cust)}
                          title="Configurar Taxas"
                          className={cust.customRates ? 'text-sinal-purple-400 bg-sinal-purple-900/20 border border-sinal-purple-700/50' : ''}
                        >
                          <Percent size={16} />
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openPreApproveModal(cust)}
                          title="Enviar Pré-Aprovação"
                          className="text-acento-ouro hover:text-acento-ouro-b5942f"
                        >
                          <DollarSign size={16} />
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openInstallmentOfferModal(cust)}
                          title="Enviar Oferta de Parcelamento"
                          className="text-sinal-emerald-400 hover:text-sinal-emerald-300 bg-sinal-emerald-900/20 border border-sinal-emerald-700/50"
                        >
                          <Calculator size={16} />
                        </Button>
                        {/* Botões de Editar/Excluir oferta se existir */}
                        {cust.installmentOffer && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => openInstallmentOfferModal(cust, true)}
                              title="Editar Oferta"
                              className="text-sinal-blue-400 hover:text-sinal-blue-300 bg-sinal-blue-900/20 border border-sinal-blue-700/50"
                            >
                              <Edit2 size={14} />
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => handleDeleteOffer(cust)}
                              title="Remover Oferta"
                              className="text-sinal-red-400 hover:text-sinal-red-300 bg-sinal-red-900/20 border border-sinal-red-700/50"
                            >
                              <Trash2 size={14} />
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openEditModal(cust)}
                          title="Editar Cliente"
                          className="text-sinal-cyan-400 hover:text-sinal-cyan-300 bg-sinal-cyan-900/20 border border-sinal-cyan-700/50"
                        >
                          <Edit2 size={14} />
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openCreateUserModal(cust)}
                          title="Criar Acesso para Cliente"
                          className="text-sinal-amber-400 hover:text-sinal-amber-300 bg-sinal-amber-900/20 border border-sinal-amber-700/50"
                        >
                          <UserPlus size={14} />
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => openMessageModal(cust)} title="Enviar mensagem">
                          <MessageSquare size={16} />
                        </Button>
                        <Button
                          size="sm"
                          variant={cust.status === 'ACTIVE' ? 'danger' : 'secondary'}
                          onClick={() => handleToggleStatus(cust)}
                          title={cust.status === 'ACTIVE' ? 'Bloquear Cliente' : 'Desbloquear Cliente'}
                          className={cust.status === 'ACTIVE' ? 'bg-sinal-red-900/20 text-sinal-red-500 border border-sinal-red-900/50' : 'bg-sinal-green-900/20 text-sinal-green-500 border border-sinal-green-900/50'}
                        >
                          {cust.status === 'ACTIVE' ? <ShieldAlert size={16} /> : <ShieldCheck size={16} />}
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

      {!loading && visibleCount < filteredCustomers.length && (
        <div data-tb-tour="admin.clientes.mais" className="mt-4 flex justify-center">
          <Button variant="secondary" className="min-h-[48px] w-full md:w-auto" onClick={() => setVisibleCount(v => v + PAGE_STEP)}>
            Mostrar mais ({filteredCustomers.length - visibleCount} restantes)
          </Button>
        </div>
      )}

      {atalhosDe && <JanelaAtalhos cliente={{ id: atalhosDe.id, nome: atalhosDe.name }} semAtendimento={!caps360.cliente} onFicha={s => abrirFichaEm(atalhosDe, s)} onFechar={() => setAtalhosDe(null)} extras={acoesDe(atalhosDe)} />}
      {duplicidades && <Janela titulo="Possíveis duplicidades" onFechar={() => setDuplicidades(false)}><Duplicidades /></Janela>}

      {/* Message Modal */}
      {msgModalOpen && selectedCustomer && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center mb-6 border-b border-z-divisoria pb-4">
              <h3 className="text-xl font-bold text-tinta flex items-center gap-2">
                <MessageSquare className="text-sinal-green-500" /> WhatsApp
              </h3>
              <button onClick={() => setMsgModalOpen(false)} className="text-z-apagado hover:text-tinta"><X /></button>
            </div>

            <div className="space-y-4">
              <div className="text-sm text-z-secundario">
                Enviando para: <span className="text-tinta font-bold">{selectedCustomer.name}</span> ({selectedCustomer.phone})
              </div>

              <textarea
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="w-full h-32 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none resize-none"
                placeholder="Digite sua mensagem aqui..."
              />

              <Button onClick={handleSendMessage} isLoading={sending} className="w-full bg-sinal-green-600 hover:bg-sinal-green-700 text-white border-none shadow-lg shadow-green-900/20">
                <Send size={18} className="mr-2" /> Enviar Mensagem
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Pre-Approval Modal */}
      {preApproveOpen && selectedCustomer && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center mb-6 border-b border-z-divisoria pb-4">
              <h3 className="text-xl font-bold text-acento-ouro flex items-center gap-2">
                <Sparkles size={20} /> Crédito Pré-Aprovado
              </h3>
              <button onClick={() => setPreApproveOpen(false)} className="text-z-apagado hover:text-tinta"><X /></button>
            </div>

            <p className="text-z-secundario text-sm mb-6">
              Envie uma notificação para <strong>{selectedCustomer.name}</strong> informando que ele possui um limite pré-aprovado.
            </p>

            <div className="space-y-4">
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-2 block">Valor da Oferta (R$)</label>
                <input
                  type="number"
                  value={preApproveAmount}
                  onChange={(e) => setPreApproveAmount(Number(e.target.value))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-4 text-2xl font-bold text-tinta text-center focus:border-acento-foco outline-none"
                />
              </div>

              <Button onClick={handleSendPreApproval} isLoading={sending} className="w-full bg-acento text-base-sobre-destaque hover:bg-acento-b5942f">
                Enviar Oferta Agora
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Rates Modal */}
      {ratesModalOpen && selectedCustomer && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center mb-6 border-b border-z-divisoria pb-4">
              <h3 className="text-xl font-bold text-sinal-purple-400 flex items-center gap-2">
                <Percent size={20} /> Taxas Personalizadas
              </h3>
              <button onClick={() => setRatesModalOpen(false)} className="text-z-apagado hover:text-tinta"><X /></button>
            </div>

            <p className="text-z-secundario text-sm mb-4">
              Configure taxas específicas para <strong>{selectedCustomer.name}</strong> que sobrescrevem as taxas globais.
            </p>

            <div className="space-y-4">
              {/* Toggle */}
              <div className="flex items-center justify-between bg-base-poco p-4 rounded-xl border border-z-divisoria">
                <div>
                  <p className="text-tinta font-bold">Usar taxas personalizadas</p>
                  <p className="text-xs text-z-apagado">Se desativado, usa taxa global</p>
                </div>
                <button
                  onClick={() => setCustomRates({ ...customRates, useCustomRates: !customRates.useCustomRates })}
                  className={`w-12 h-6 rounded-full transition-colors ${customRates.useCustomRates ? 'bg-sinal-purple-500' : 'bg-z-trilho'}`}
                >
                  <div className={`w-5 h-5 rounded-full bg-white shadow-md transition-transform ${customRates.useCustomRates ? 'translate-x-6' : 'translate-x-1'}`}></div>
                </button>
              </div>

              {customRates.useCustomRates && (
                <div className="space-y-4 animate-in slide-in-from-top-2">
                  <div>
                    <label className="text-xs text-z-apagado uppercase font-bold mb-2 block">Taxa Mensal Empréstimo (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={customRates.monthlyInterestRate}
                      onChange={(e) => setCustomRates({ ...customRates, monthlyInterestRate: Number(e.target.value) })}
                      className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-purple-500 outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-xs text-z-apagado uppercase font-bold mb-2 block">Multa Atraso (R$)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={customRates.lateFixedFee}
                        onChange={(e) => setCustomRates({ ...customRates, lateFixedFee: Number(e.target.value) })}
                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-purple-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-z-apagado uppercase font-bold mb-2 block">Juros/Dia (%)</label>
                      <input
                        type="number"
                        step="0.01"
                        value={customRates.lateInterestDaily}
                        onChange={(e) => setCustomRates({ ...customRates, lateInterestDaily: Number(e.target.value) })}
                        className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-purple-500 outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-z-apagado uppercase font-bold mb-2 block">Juros/Mês (%)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={customRates.lateInterestMonthly}
                      onChange={(e) => setCustomRates({ ...customRates, lateInterestMonthly: Number(e.target.value) })}
                      className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-purple-500 outline-none"
                    />
                  </div>
                </div>
              )}

              {!customRates.useCustomRates && (
                <div className="bg-z-apoio/50 p-4 rounded-xl text-center">
                  <p className="text-z-secundario text-sm">Este cliente usará as taxas globais configuradas no sistema.</p>
                </div>
              )}

              <Button onClick={handleSaveRates} isLoading={sending} className="w-full bg-sinal-purple-500 hover:bg-purple-600 text-white">
                Salvar Taxas
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Installment Offer Modal */}
      {installmentOfferOpen && selectedCustomer && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-5 shadow-2xl animate-in fade-in zoom-in duration-200 my-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4 border-b border-z-divisoria pb-3">
              <h3 className="text-lg font-bold text-sinal-emerald-400 flex items-center gap-2">
                <Calculator size={18} /> {isEditingOffer ? 'Editar Oferta' : 'Nova Oferta'}
              </h3>
              <button onClick={() => setInstallmentOfferOpen(false)} className="text-z-apagado hover:text-tinta"><X /></button>
            </div>

            <p className="text-z-secundario text-sm mb-4">
              {isEditingOffer ? 'Editando oferta de' : 'Configure uma oferta para'} <strong>{selectedCustomer.name}</strong>.
            </p>

            <div className="space-y-3">
              {/* Valor */}
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Valor (R$)</label>
                <input
                  type="number"
                  value={installmentOffer.amount}
                  onChange={(e) => setInstallmentOffer(prev => ({ ...prev, amount: Number(e.target.value) }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-lg font-bold text-tinta text-center focus:border-emerald-500 outline-none"
                />
              </div>

              {/* Parcelas */}
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Recorrências</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[2, 3, 4, 6, 8, 10, 12, 24].map((num) => (
                    <button
                      key={num}
                      onClick={() => setInstallmentOffer(prev => ({ ...prev, installments: num }))}
                      className={`p-2 rounded-lg border text-sm font-bold transition-all ${installmentOffer.installments === num
                        ? 'border-emerald-500 bg-sinal-emerald-900/30 text-sinal-emerald-400'
                        : 'border-z-borda bg-base-poco text-z-secundario hover:border-z-borda-extra'
                        }`}
                    >
                      {num}x
                    </button>
                  ))}
                </div>
              </div>

              {/* Taxa de Juros */}
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Taxa Mensal (%)</label>
                <input
                  type="number"
                  step="0.1"
                  value={installmentOffer.interestRate}
                  onChange={(e) => setInstallmentOffer(prev => ({ ...prev, interestRate: Number(e.target.value) }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-emerald-500 outline-none"
                />
              </div>

              {/* Validade */}
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Válido até</label>
                <input
                  type="date"
                  value={installmentOffer.expiresAt}
                  onChange={(e) => setInstallmentOffer(prev => ({ ...prev, expiresAt: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-emerald-500 outline-none"
                />
              </div>

              {/* Resumo do Cálculo */}
              <div {...cartao('admin.clientes.oferta_resumo', (): Origem => ({ titulo: 'Resumo da oferta', valor: brl(installmentOffer.totalAmount), definicao: 'Simulação com os valores digitados nesta janela. Nada foi enviado ainda.', fonte: 'Conta feita nesta tela', periodo: 'Agora', aviso: 'A taxa é aplicada uma única vez sobre o valor, em qualquer prazo, mesmo que a tela mostre "ao mês".', campos: [['Valor', brl(installmentOffer.amount)], ['Taxa aplicada', `${installmentOffer.interestRate}%`], ['Total', brl(installmentOffer.totalAmount)], ['Recorrências', installmentOffer.installments], ['Valor de cada uma', brl(installmentOffer.installmentValue)]] }))} className="bg-sinal-emerald-900/20 border border-sinal-emerald-700/50 rounded-xl p-3">
                <h4 className="text-sinal-emerald-400 font-bold text-xs uppercase flex items-center gap-2 mb-2">
                  <Calculator size={14} /> Resumo
                </h4>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <p className="text-z-apagado text-xs">Valor</p>
                    <p className="text-tinta font-bold">R$ {installmentOffer.amount.toLocaleString('pt-BR')}</p>
                  </div>
                  <div>
                    <p className="text-z-apagado text-xs">Taxa</p>
                    <p className="text-tinta font-bold">{installmentOffer.interestRate}% a.m.</p>
                  </div>
                  <div>
                    <p className="text-z-apagado text-xs">Total</p>
                    <p className="text-tinta font-bold">R$ {installmentOffer.totalAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div>
                    <p className="text-z-apagado text-xs">Recorrência</p>
                    <p className="text-sinal-emerald-400 font-bold">
                      {recurrenceCount(installmentOffer.installments)} de R$ {installmentOffer.installmentValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                </div>
              </div>

              <Button onClick={handleSendInstallmentOffer} isLoading={sending} className="w-full bg-sinal-emerald-500 hover:bg-sinal-emerald-600 text-white">
                <Send size={16} className="mr-2" /> {isEditingOffer ? 'Atualizar Oferta' : 'Enviar Oferta'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Customer Modal */}
      {editModalOpen && selectedCustomer && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-2xl p-6 shadow-2xl animate-in fade-in zoom-in duration-200 my-8">
            <div className="flex justify-between items-center mb-6 border-b border-z-divisoria pb-4">
              <h3 className="text-xl font-bold text-sinal-cyan-400 flex items-center gap-2">
                <Edit2 size={20} /> Editar Cliente
              </h3>
              <button onClick={() => setEditModalOpen(false)} className="text-z-apagado hover:text-tinta"><X /></button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto pr-2">
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Nome Completo</label>
                <input
                  value={editData.name}
                  onChange={(e) => setEditData(prev => ({ ...prev, name: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">CPF</label>
                <div className="flex gap-2">
                  <input
                    value={editData.cpf}
                    onChange={(e) => setEditData(prev => ({ ...prev, cpf: e.target.value }))}
                    className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                    placeholder="Apenas números"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    className="bg-sinal-cyan-900/30 text-sinal-cyan-400 border border-sinal-cyan-700/50"
                    onClick={handleEnrichData}
                    isLoading={sending}
                    title="Buscar dados na Receita/Bureaus"
                  >
                    <Search size={18} />
                  </Button>
                </div>
              </div>
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Email</label>
                <input
                  type="email"
                  value={editData.email}
                  onChange={(e) => setEditData(prev => ({ ...prev, email: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Telefone</label>
                <input
                  value={editData.phone}
                  onChange={(e) => setEditData(prev => ({ ...prev, phone: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Endereço</label>
                <input
                  value={editData.address}
                  onChange={(e) => setEditData(prev => ({ ...prev, address: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Bairro</label>
                <input
                  value={editData.neighborhood}
                  onChange={(e) => setEditData(prev => ({ ...prev, neighborhood: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Cidade</label>
                <input
                  value={editData.city}
                  onChange={(e) => setEditData(prev => ({ ...prev, city: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Estado</label>
                <input
                  value={editData.state}
                  onChange={(e) => setEditData(prev => ({ ...prev, state: e.target.value }))}
                  maxLength={2}
                  placeholder="SP"
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none uppercase"
                />
              </div>
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">CEP</label>
                <input
                  value={editData.zipCode}
                  onChange={(e) => setEditData(prev => ({ ...prev, zipCode: e.target.value }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                />
              </div>
              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">Renda Mensal</label>
                <input
                  type="number"
                  value={editData.monthlyIncome}
                  onChange={(e) => setEditData(prev => ({ ...prev, monthlyIncome: Number(e.target.value) }))}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2.5 text-tinta focus:border-cyan-500 outline-none"
                />
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-z-divisoria">
              <Button onClick={handleSaveCustomer} isLoading={sending} className="w-full bg-sinal-cyan-600 hover:bg-cyan-700 text-white">
                <Save size={16} className="mr-2" /> Salvar Alterações
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Create User Modal */}
      {createUserModalOpen && selectedCustomer && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl animate-in fade-in zoom-in duration-200">
            <div className="flex justify-between items-center mb-6 border-b border-z-divisoria pb-4">
              <h3 className="text-xl font-bold text-sinal-amber-400 flex items-center gap-2">
                <UserPlus size={20} /> Criar Acesso
              </h3>
              <button onClick={() => setCreateUserModalOpen(false)} className="text-z-apagado hover:text-tinta"><X /></button>
            </div>

            <div className="space-y-4">
              <div className="bg-z-apoio/50 rounded-xl p-4">
                <p className="text-z-secundario text-sm mb-2">Criando acesso para:</p>
                <p className="text-tinta font-bold">{selectedCustomer.name}</p>
                <p className="text-z-apagado text-sm">{selectedCustomer.email}</p>
              </div>

              <div>
                <label className="text-xs text-z-apagado uppercase font-bold mb-1 block">
                  <Key size={12} className="inline mr-1" /> Definir Senha
                </label>
                <input
                  type="password"
                  value={newUserPassword}
                  onChange={(e) => setNewUserPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-amber-500 outline-none"
                />
              </div>

              <div className="bg-sinal-amber-900/20 border border-sinal-amber-700/50 rounded-xl p-3 text-sm">
                <p className="text-sinal-amber-400 font-bold mb-1">⚠️ Importante</p>
                <p className="text-z-secundario">O cliente poderá fazer login com o email cadastrado e essa senha.</p>
              </div>

              <Button onClick={handleCreateUser} isLoading={sending} className="w-full bg-sinal-amber-600 hover:bg-amber-700 text-white">
                <UserPlus size={16} className="mr-2" /> Criar Usuário
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {historyModalOpen && (
        <HistoryModal
          customer={historyCustomer}
          loading={historyLoading}
          onClose={closeHistoryModal}
          secao={secaoPedida}
          onFotoSumiu={fotoSumiu}
        />
      )}
      {/* ===== MODAL: ONBOARDING VIA WHATSAPP ===== */}
      {onboardingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="bg-z-cartao border border-z-borda rounded-2xl w-full max-w-md p-6 space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="bg-sinal-green-900/30 p-2 rounded-xl">
                  <Smartphone size={24} className="text-sinal-green-400" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-tinta">Cadastrar Cliente via WhatsApp</h2>
                  <p className="text-xs text-z-secundario">O sistema irá enviar as perguntas automaticamente</p>
                </div>
              </div>
              <button onClick={() => setOnboardingModalOpen(false)} className="text-z-apagado hover:text-tinta">
                <X size={20} />
              </button>
            </div>

            <div className="bg-z-apoio border border-z-borda rounded-xl p-4 space-y-2 text-sm text-z-tinta-300">
              <p className="font-bold text-tinta">Como funciona:</p>
              <ol className="list-decimal list-inside space-y-1 text-z-secundario">
                <li>Você informa o WhatsApp do cliente</li>
                <li>O sistema envia as perguntas automaticamente</li>
                <li>Cliente responde: nome, e-mail, CPF, valor emprestado, juros, pago, devedor e vencimento</li>
                <li>Sistema cria a conta e envia a senha por e-mail</li>
                <li>Cliente acessa o sistema para acompanhar tudo</li>
              </ol>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-bold text-z-tinta-300">WhatsApp do Cliente (com DDD)</label>
              <input
                type="tel"
                value={onboardingPhone}
                onChange={(e) => setOnboardingPhone(e.target.value)}
                placeholder="Ex: 11999999999"
                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-4 text-tinta text-xl font-bold focus:border-green-500 outline-none"
                onKeyDown={(e) => e.key === 'Enter' && handleStartOnboarding()}
              />
              <p className="text-xs text-z-apagado">Apenas números com DDD. Ex: 11999999999</p>
            </div>

            <div className="flex gap-3">
              <Button onClick={() => setOnboardingModalOpen(false)} variant="secondary" className="flex-1">
                Cancelar
              </Button>
              <button
                onClick={handleStartOnboarding}
                disabled={onboardingLoading}
                className="flex-1 bg-sinal-green-600 hover:bg-sinal-green-500 disabled:bg-z-trilho text-white font-bold py-3 px-4 rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                {onboardingLoading ? (
                  <svg className="animate-spin h-5 w-5" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                ) : (
                  <Smartphone size={18} />
                )}
                {onboardingLoading ? 'Enviando...' : 'Iniciar Cadastro'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── HistoryModal ────────────────────────────────────────────────────────────
const DocViewer: React.FC<{ url: string; label: string }> = ({ url, label }) => {
  const [open, setOpen] = React.useState(false);
  const [imgError, setImgError] = React.useState(false);

  const handleOpen = (e: React.MouseEvent) => {
    e.preventDefault();
    setOpen(true);
    setImgError(false);
  };

  const handleClose = () => setOpen(false);
  // A janela é um portal: sem parar aqui, o clique no fundo também abriria o detalhe do card que contém o documento.
  const fecharFundo = (e: React.MouseEvent) => { e.stopPropagation(); handleClose(); };

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handleClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const overlay = open ? ReactDOM.createPortal(
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,0,0,0.96)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
      onClick={fecharFundo}
    >
      <div
        style={{ width: '100%', maxWidth: '900px', maxHeight: '95vh', display: 'flex', flexDirection: 'column' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
          <p style={{ color: '#D4AF37', fontWeight: 700, fontSize: '15px' }}>{label}</p>
          <div style={{ display: 'flex', gap: '8px' }}>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              style={{ fontSize: '12px', background: '#27272a', color: '#d4d4d8', padding: '6px 14px', borderRadius: '8px', textDecoration: 'none', border: '1px solid #3f3f46' }}
              onClick={e => e.stopPropagation()}
            >
              ↗ Abrir original
            </a>
            <button
              onClick={handleClose}
              style={{ fontSize: '12px', background: '#27272a', color: '#a1a1aa', padding: '6px 14px', borderRadius: '8px', border: '1px solid #3f3f46', cursor: 'pointer' }}
            >
              ✕ Fechar
            </button>
          </div>
        </div>

        {/* Content */}
        <div style={{ background: '#18181b', borderRadius: '12px', overflow: 'hidden', flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '300px', maxHeight: 'calc(95vh - 70px)' }}>
          {!imgError ? (
            <img
              src={url}
              alt={label}
              style={{ maxWidth: '100%', maxHeight: 'calc(95vh - 80px)', objectFit: 'contain', borderRadius: '8px' }}
              onError={() => setImgError(true)}
            />
          ) : (
            <iframe
              src={url}
              style={{ width: '100%', height: 'calc(95vh - 80px)', border: 'none', borderRadius: '8px' }}
              title={label}
            />
          )}
        </div>

        {/* ESC hint */}
        <p style={{ color: '#52525b', fontSize: '11px', textAlign: 'center', marginTop: '8px' }}>Clique fora ou pressione ESC para fechar</p>
      </div>
    </div>,
    document.body
  ) : null;

  return (
    <>
      <button
        onClick={handleOpen}
        className="flex items-center gap-1 text-xs bg-z-apoio hover:bg-acento-ouro/20 hover:text-acento-ouro border border-z-borda hover:border-acento-ouro/40 text-z-tinta-300 px-3 py-1.5 rounded-lg transition-colors"
      >
        <span>🔍</span> {label}
      </button>
      {overlay}
    </>
  );
};

const Field: React.FC<{ label: string; value?: string | number | null }> = ({ label, value }) => {
  if (!value && value !== 0) return null;
  return (
    <div>
      <p className="text-z-apagado text-xs">{label}</p>
      <p className="text-tinta font-semibold text-sm">{value}</p>
    </div>
  );
};

const SectionCard: React.FC<{ title: string; children: React.ReactNode; detalhe?: { chave: string; origem: Origem | (() => Origem); rotulo?: string } }> = ({ title, children, detalhe }) => (
  <div {...(detalhe ? corpo(detalhe.chave, detalhe.origem) : {})} className="bg-z-poco-suave border border-z-divisoria rounded-xl p-4">
    <div className="flex items-start justify-between gap-2"><h4 className="text-tinta font-bold mb-3 text-sm">{title}</h4>{detalhe && <VerDetalhes {...detalhe} className="-my-3" />}</div>
    {children}
  </div>
);

// ── MapPortal ────────────────────────────────────────────────────────────────
const MapPortal: React.FC<{ lat: number; lng: number; label?: string }> = ({ lat, lng, label }) => {
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (!open) return;
    const fn = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', fn);
    return () => document.removeEventListener('keydown', fn);
  }, [open]);

  const gmUrl = `https://www.google.com/maps?q=${lat},${lng}&z=16`;
  const embedUrl = `https://maps.google.com/maps?q=${lat},${lng}&z=16&output=embed`;

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex items-center gap-1.5 text-xs bg-sinal-blue-900/30 hover:bg-sinal-blue-800/50 border border-sinal-blue-700/40 text-sinal-blue-400 px-3 py-1.5 rounded-lg transition-colors font-semibold"
      >
        📍 Ver no Mapa
      </button>
      {open && ReactDOM.createPortal(
        <div style={{ position: 'fixed', inset: 0, zIndex: 99999, background: 'rgba(0,0,0,0.96)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }} onClick={e => { e.stopPropagation(); setOpen(false); }}>
          <div style={{ width: '100%', maxWidth: '800px', display: 'flex', flexDirection: 'column' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <p style={{ color: '#D4AF37', fontWeight: 700 }}>📍 {label || `${lat.toFixed(6)}, ${lng.toFixed(6)}`}</p>
              <div style={{ display: 'flex', gap: '8px' }}>
                <a href={gmUrl} target="_blank" rel="noopener noreferrer" style={{ fontSize: '12px', background: '#27272a', color: '#d4d4d8', padding: '6px 14px', borderRadius: '8px', textDecoration: 'none', border: '1px solid #3f3f46' }} onClick={e => e.stopPropagation()}>↗ Google Maps</a>
                <button onClick={() => setOpen(false)} style={{ fontSize: '12px', background: '#27272a', color: '#a1a1aa', padding: '6px 14px', borderRadius: '8px', border: '1px solid #3f3f46', cursor: 'pointer' }}>✕ Fechar</button>
              </div>
            </div>
            <div style={{ borderRadius: '12px', overflow: 'hidden', height: '500px' }}>
              <iframe src={embedUrl} width="100%" height="100%" style={{ border: 'none' }} title="Localização" loading="lazy" />
            </div>
            <p style={{ color: '#52525b', fontSize: '11px', textAlign: 'center', marginTop: '8px' }}>Pressione ESC para fechar</p>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

// ── CapivaraPanel ────────────────────────────────────────────────────────────
const CapivaraPanel: React.FC<{ cpf: string }> = ({ cpf }) => {
  const [status, setStatus] = React.useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [data, setData] = React.useState<any>(null);
  const [error, setError] = React.useState('');

  const pull = async () => {
    const clean = cpf.replace(/\D/g, '');
    if (!clean || clean.length !== 11) { setError('CPF inválido'); setStatus('error'); return; }
    // Validar se é CPF real (não começa com REG_ ou letras)
    if (cpf.includes('REG_') || /[a-zA-Z]/.test(cpf)) { setError('CPF inválido (cliente cadastrado sem CPF real)'); setStatus('error'); return; }
    setStatus('loading');
    setError('');
    try {
      const { data: resp, error: err } = await api.post<any>('/trackflow/query', { apiType: 'cpf', queryParams: { cpf: clean } }, { timeout: 90000 } as any);
      if (err || !resp?.success) { setError(err?.error || resp?.error || 'Erro na consulta'); setStatus('error'); return; }
      setData(resp.data);
      setStatus('done');
    } catch (e: any) {
      setError(e.message || 'Erro desconhecido');
      setStatus('error');
    }
  };

  const fmt = (v: any) => v ? String(v) : '—';
  const fmtPhone = (t: string) => t ? t.replace(/(\d{2})(\d{4,5})(\d{4})/, '($1) $2-$3') : '';

  if (status === 'idle') return (
    <button onClick={pull} className="flex items-center gap-2 text-sm bg-gradient-to-r from-acento-ouro/20 to-sinal-yellow-900/20 hover:from-acento-ouro/40 hover:to-sinal-yellow-900/40 border border-acento-ouro/40 text-acento-ouro px-4 py-2 rounded-xl transition-all font-bold">
      🦦 Puxar Capivara (TrackFlow)
    </button>
  );

  if (status === 'loading') return (
    <div className="flex items-center gap-3 bg-z-poco-suave border border-z-divisoria rounded-xl p-4">
      <div className="w-5 h-5 border-2 border-acento border-t-transparent rounded-full animate-spin" />
      <span className="text-z-secundario text-sm">Consultando TrackFlow... Aguarde</span>
    </div>
  );

  if (status === 'error') return (
    <div className="bg-sinal-red-900/20 border border-sinal-red-700/40 rounded-xl p-4 flex items-center justify-between">
      <span className="text-sinal-red-400 text-sm">❌ {error}</span>
      <button onClick={pull} className="text-xs bg-z-apoio text-z-tinta-300 px-3 py-1.5 rounded-lg hover:bg-z-trilho">Tentar novamente</button>
    </div>
  );

  if (status === 'done' && data) {
    const pessoa = data?.data?.consulta || data?.consulta || {};
    const cad = pessoa?.cadastral || {};
    const enderecos: any[] = pessoa?.enderecos || [];
    const telefones: any[] = pessoa?.telefones || [];
    const emails: any[] = pessoa?.emails || [];
    const empregos: any[] = pessoa?.empregos || pessoa?.relacaoEmprego || [];
    const vinculos: any[] = pessoa?.vinculos || [];
    const dividas: any[] = pessoa?.dividas || pessoa?.restricoes || [];
    const protestos: any[] = pessoa?.protestos || [];
    const processos: any[] = pessoa?.processos || [];
    const fotos: any[] = pessoa?.fotos || [];

    const sRow = (label: string, val: any) => val ? (
      <div key={label} className="flex justify-between py-1 border-b border-z-divisoria/50 text-sm">
        <span className="text-z-apagado">{label}</span>
        <span className="text-tinta font-semibold text-right max-w-[60%]">{fmt(val)}</span>
      </div>
    ) : null;

    // Dados do fornecedor externo. O detalhe não repete CPF, RG, filiação nem endereço completo.
    // `noCard`: quantos o card lista. Contato e pessoa ficam só com os que o card já mostra.
    const externo = (nome: string, titulo: string, lista: any[], noCard: number, soOsDoCard: boolean, linha: (x: any, i: number) => Omit<Registro, 'id'>) => ({
      chave: `admin.clientes.capivara_${nome}`, rotulo: `${titulo} na consulta externa`,
      origem: (): Origem => {
        const corta = lista.length > noCard, so = corta && soOsDoCard;
        return { titulo, valor: String(lista.length), definicao: 'Registros que o fornecedor externo devolveu para este CPF.', fonte: 'TrackFlow (POST /trackflow/query)', periodo: 'Momento desta consulta', aviso: so ? `Aqui estão os ${noCard} primeiros de ${lista.length}, os mesmos do card.` : corta ? `O card mostra só os ${noCard} primeiros. Aqui estão todos.` : undefined, total: so ? undefined : lista.length, registros: (so ? lista.slice(0, noCard) : lista).map((x, i) => ({ id: String(i), soma: so ? undefined : 1, ...linha(x, i) })) };
      },
    });
    const reaisDe = (v: any) => (v && !Number.isNaN(Number(v)) ? brl(Number(v)) : undefined);
    const ext = {
      fotos: externo('fotos', 'Fotos', fotos, 10, true, (_, i) => ({ titulo: `Foto ${i + 1}`, detalhe: 'Abra a imagem pelo card' })),
      enderecos: externo('enderecos', 'Endereços', enderecos, 5, false, e => ({ titulo: [e.cidade, e.uf].filter(Boolean).join('/') || 'Cidade não informada', detalhe: [e.bairro, e.classificacao && `classificação ${e.classificacao}`].filter(Boolean).join(', ') })),
      telefones: externo('telefones', 'Telefones', telefones, 10, true, t => ({ titulo: fmtPhone(t.telefone || t.ddd + t.numero), detalhe: t.tipo === 3 ? 'Celular' : t.tipo === 1 ? 'Fixo' : 'Outro' })),
      emails: externo('emails', 'E-mails', emails, 6, true, e => ({ titulo: String(e.email || e) })),
      empregos: externo('empregos', 'Empregos', empregos, 5, false, e => ({ titulo: e.razaoSocial || e.empresa || e.nome || 'Empresa não informada', detalhe: e.cargo ? `Cargo: ${e.cargo}` : undefined, valor: reaisDe(e.salario) })),
      dividas: externo('dividas', 'Restrições e dívidas', dividas, 5, false, d => ({ titulo: d.credor || d.empresa || d.nome || 'Restrição', detalhe: d.dataOcorrencia ? `Ocorrência em ${d.dataOcorrencia}` : undefined, valor: reaisDe(d.valor) })),
      vinculos: externo('vinculos', 'Vínculos', vinculos, 5, true, v => ({ titulo: v.nome || v.razaoSocial || 'Sem nome', detalhe: v.tipo ? String(v.tipo) : undefined })),
      protestos: externo('protestos', 'Protestos', protestos, 3, false, p => ({ titulo: p.cartorio || p.nome || 'Protesto', valor: reaisDe(p.valor) })),
      processos: externo('processos', 'Processos', processos, 3, false, p => ({ titulo: String(p.numero || p.processo || 'Processo'), detalhe: p.vara })),
    };
    const origemCadastral = (): Origem => ({ titulo: 'Dados Cadastrais', valor: 'Consulta externa', definicao: 'Cadastro que o fornecedor externo tem para este CPF. Não vem do cadastro da Tubarão.', fonte: 'TrackFlow (POST /trackflow/query)', periodo: 'Momento desta consulta', aviso: 'A renda é estimativa do fornecedor, não renda comprovada.', campos: [['Idade', cad.idade ? `${cad.idade} anos` : null], ['Renda estimada', cad.renda ? String(cad.renda) : null], ['Escolaridade', cad.escolaridade], ['Classe social', cad.classeSocial]] });

    return (
      <div className="space-y-4 mt-2">
        <div className="flex items-center justify-between">
          <p className="text-acento-ouro font-bold flex items-center gap-2">🦦 Capivara TrackFlow <span className="text-xs text-sinal-green-400 bg-sinal-green-900/30 px-2 py-0.5 rounded-full">✓ Consultado</span></p>
          <button onClick={() => setStatus('idle')} className="text-xs text-z-apagado hover:text-tinta">Ocultar</button>
        </div>

        {/* Fotos */}
        {fotos.length > 0 && (
          <div {...corpo(ext.fotos.chave, ext.fotos.origem)} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
            <div className="flex items-start justify-between gap-2"><p className="text-z-secundario text-xs font-bold uppercase mb-2">📸 Fotos ({fotos.length})</p><VerDetalhes {...ext.fotos} className="-my-3" /></div>
            <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
              {fotos.slice(0, 10).map((f: any, i: number) => (
                <DocViewer key={i} url={f.url || f.foto || f} label={`Foto ${i + 1}`} />
              ))}
            </div>
          </div>
        )}

        {/* Cadastral */}
        <div {...cartao('admin.clientes.capivara_cadastro', origemCadastral)} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
          <p className="text-z-secundario text-xs font-bold uppercase mb-2">📋 Dados Cadastrais</p>
          <div className="space-y-0.5">
            {sRow('Nome', cad.nome)}
            {sRow('CPF', cad.cpf)}
            {sRow('Data Nasc.', cad.dataNasc)}
            {sRow('Idade', cad.idade ? `${cad.idade} anos` : null)}
            {sRow('Sexo', cad.sexo === 'M' ? 'Masculino' : cad.sexo === 'F' ? 'Feminino' : cad.sexo)}
            {sRow('Naturalidade', cad.naturalidade)}
            {sRow('Mãe', cad.mae?.nome)}
            {sRow('Pai', cad.pai?.nome)}
            {sRow('Renda Est.', cad.renda)}
            {sRow('Escolaridade', cad.escolaridade)}
            {sRow('Classe Social', cad.classeSocial ? `${cad.classeSocial}${cad.subClasseSocial ? ` / ${cad.subClasseSocial}` : ''}` : null)}
            {sRow('RG', cad.rg?.numero)}
          </div>
        </div>

        {/* Endereços */}
        {enderecos.length > 0 && (
          <div {...cartao(ext.enderecos.chave, ext.enderecos.origem)} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
            <p className="text-z-secundario text-xs font-bold uppercase mb-2">🏠 Endereços ({enderecos.length})</p>
            <div className="space-y-2">
              {enderecos.slice(0, 5).map((e: any, i: number) => (
                <div key={i} className="bg-z-cartao rounded-lg p-3 text-sm">
                  <p className="text-tinta font-semibold">{e.endereco}{e.numero ? `, ${e.numero}` : ''}{e.complemento ? ` — ${e.complemento}` : ''}</p>
                  <p className="text-z-secundario">{e.bairro} · {e.cidade}/{e.uf} · CEP {e.cep}</p>
                  {e.classificacao && <span className={`text-xs px-1.5 py-0.5 rounded mt-1 inline-block font-bold ${e.classificacao === 'A' ? 'bg-sinal-green-900/50 text-sinal-green-400' : 'bg-z-trilho text-z-secundario'}`}>{e.classificacao}</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Telefones */}
        {telefones.length > 0 && (
          <div {...corpo(ext.telefones.chave, ext.telefones.origem)} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
            <div className="flex items-start justify-between gap-2"><p className="text-z-secundario text-xs font-bold uppercase mb-2">📞 Telefones ({telefones.length})</p><VerDetalhes {...ext.telefones} className="-my-3" /></div>
            <div className="grid grid-cols-2 gap-2">
              {telefones.slice(0, 10).map((t: any, i: number) => (
                <div key={i} className="bg-z-cartao rounded-lg p-2 text-sm flex items-center gap-2">
                  {t.fotoWhatsapp && (
                    <img src={t.fotoWhatsapp} alt="WhatsApp" className="w-10 h-10 rounded-full object-cover border border-z-borda" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                  )}
                  <div className="flex-1">
                    <p className="text-tinta font-semibold">{fmtPhone(t.telefone || t.ddd + t.numero)}</p>
                    <p className="text-z-apagado text-xs">{t.tipo === 3 ? 'Celular' : t.tipo === 1 ? 'Fixo' : 'Outro'}{t.classificacao ? ` · ${t.classificacao}` : ''}</p>
                  </div>
                  <a href={`https://wa.me/55${(t.telefone || t.ddd + t.numero)?.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="text-sinal-green-400 hover:text-sinal-green-300 text-xs">💬</a>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* E-mails */}
        {emails.length > 0 && (
          <div {...cartao(ext.emails.chave, ext.emails.origem)} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
            <p className="text-z-secundario text-xs font-bold uppercase mb-2">✉️ E-mails ({emails.length})</p>
            <div className="space-y-1">
              {emails.slice(0, 6).map((e: any, i: number) => (
                <p key={i} className="text-tinta text-sm bg-z-cartao rounded-lg px-3 py-2">{e.email || e}</p>
              ))}
            </div>
          </div>
        )}

        {/* Empregos */}
        {empregos.length > 0 && (
          <div {...cartao(ext.empregos.chave, ext.empregos.origem)} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
            <p className="text-z-secundario text-xs font-bold uppercase mb-2">💼 Empregos ({empregos.length})</p>
            <div className="space-y-2">
              {empregos.slice(0, 5).map((e: any, i: number) => (
                <div key={i} className="bg-z-cartao rounded-lg p-3 text-sm">
                  <p className="text-tinta font-semibold">{e.razaoSocial || e.empresa || e.nome}</p>
                  {e.cnpj && <p className="text-z-secundario text-xs">CNPJ: {e.cnpj}</p>}
                  {e.cargo && <p className="text-z-secundario text-xs">Cargo: {e.cargo}</p>}
                  {e.salario && <p className="text-acento-ouro text-xs font-bold">Salário: R$ {Number(e.salario).toLocaleString('pt-BR')}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Dívidas / Restrições */}
        {dividas.length > 0 && (
          <div {...cartao(ext.dividas.chave, ext.dividas.origem)} className="bg-sinal-red-950/30 border border-sinal-red-800/40 rounded-xl p-4">
            <p className="text-sinal-red-400 text-xs font-bold uppercase mb-2">⚠️ Restrições / Dívidas ({dividas.length})</p>
            <div className="space-y-1">
              {dividas.slice(0, 5).map((d: any, i: number) => (
                <div key={i} className="bg-base-poco rounded-lg p-3 text-sm">
                  <p className="text-tinta font-semibold">{d.credor || d.empresa || d.nome || 'Restrição'}</p>
                  {d.valor && <p className="text-sinal-red-400 font-bold">R$ {Number(d.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>}
                  {d.dataOcorrencia && <p className="text-z-apagado text-xs">{d.dataOcorrencia}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Vínculos */}
        {vinculos.length > 0 && (
          <div {...cartao(ext.vinculos.chave, ext.vinculos.origem)} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
            <p className="text-z-secundario text-xs font-bold uppercase mb-2">🔗 Vínculos ({vinculos.length})</p>
            <div className="space-y-1">
              {vinculos.slice(0, 5).map((v: any, i: number) => (
                <div key={i} className="bg-z-cartao rounded-lg p-2 text-sm">
                  <p className="text-tinta">{v.nome || v.razaoSocial}</p>
                  {v.cpf && <p className="text-z-apagado text-xs">CPF: {v.cpf}</p>}
                  {v.tipo && <p className="text-z-apagado text-xs">{v.tipo}</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {protestos.length > 0 && (
          <div {...cartao(ext.protestos.chave, ext.protestos.origem)} className="bg-sinal-red-950/20 border border-sinal-red-800/40 rounded-xl p-4">
            <p className="text-sinal-red-400 text-xs font-bold uppercase mb-2">🚨 Protestos ({protestos.length})</p>
            {protestos.slice(0, 3).map((p: any, i: number) => (
              <div key={i} className="bg-base-poco rounded-lg p-2 text-sm mb-1">
                <p className="text-tinta">{p.cartorio || p.nome}</p>
                {p.valor && <p className="text-sinal-red-400 font-bold">R$ {Number(p.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>}
              </div>
            ))}
          </div>
        )}

        {processos.length > 0 && (
          <div {...cartao(ext.processos.chave, ext.processos.origem)} className="bg-sinal-orange-950/20 border border-sinal-orange-800/40 rounded-xl p-4">
            <p className="text-sinal-orange-400 text-xs font-bold uppercase mb-2">⚖️ Processos ({processos.length})</p>
            {processos.slice(0, 3).map((p: any, i: number) => (
              <div key={i} className="bg-base-poco rounded-lg p-2 text-sm mb-1">
                <p className="text-tinta">{p.numero || p.processo || 'Processo'}</p>
                {p.vara && <p className="text-z-secundario text-xs">{p.vara}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return null;
};

const Cliente360NoCadastro = telaSobDemanda(() => import('../../components/admin/operacao/Cliente360').then(m => ({ default: m.Cliente360NoCadastro })));
const HistoryModal: React.FC<{ customer: any; loading: boolean; onClose: () => void; onFotoSumiu: (id: string) => void; secao?: Secao360 | null }> = ({ customer, loading, onClose, onFotoSumiu, secao }) => {
  const caps360 = useCapacidades();
  const fmt = (v: number) => `R$ ${(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
  const fmtDate = (d: string) => d ? new Date(d).toLocaleDateString('pt-BR') : '-';

  const statusColor = (s: string) => {
    if (['APPROVED', 'PENDING_ACCEPTANCE', 'ACTIVE'].includes(s)) return 'bg-sinal-green-900/30 text-sinal-green-400';
    if (['REJECTED', 'CANCELLED'].includes(s)) return 'bg-sinal-red-900/30 text-sinal-red-400';
    if (s === 'PENDING') return 'bg-sinal-yellow-900/30 text-sinal-yellow-400';
    if (s === 'PAUSED') return 'bg-z-trilho text-z-tinta-300';
    return 'bg-sinal-blue-900/30 text-sinal-blue-400';
  };

  const getUrl = (v: string | string[] | null | undefined) => {
    if (!v) return null;
    return Array.isArray(v) ? v[0] : v;
  };

  // ESC fecha; a lista por trás não perde busca nem filtros.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  const loans: any[] = customer?.loans || [];
  // Campo vazio no cadastro → usa o da solicitação mais recente que tiver (o cliente digitou lá).
  const reqsNewest: any[] = [...(customer?.loanRequests || [])].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const fromReq = (key: string) => reqsNewest.map(r => r?.[key]).find(v => v !== null && v !== undefined && String(v).trim() !== '') ?? null;
  const pick = (key: string) => (customer?.[key] !== null && customer?.[key] !== undefined && String(customer[key]).trim() !== '' ? customer[key] : fromReq(key));
  const realCpf = /^\d{11}$/.test(String(customer?.cpf || '').replace(/\D/g, '')) ? customer.cpf : (/^\d{11}$/.test(String(fromReq('cpf') || '').replace(/\D/g, '')) ? fromReq('cpf') : null);
  const otherNames = [...new Set(reqsNewest.map(r => (r.clientName || '').trim()).filter((n: string) => n && n.toLowerCase() !== String(customer?.name || '').trim().toLowerCase()))];
  const instagram = String(pick('instagram') || '').replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/\/.*$/, '');
  const openInstallments = loans.flatMap((l: any) => (l.installments || []).filter((i: any) => ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'].includes(i.status)));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const overdue = openInstallments.filter((i: any) => new Date(i.dueDate) < today);
  const nextDue = openInstallments.map((i: any) => i.dueDate).filter((d: string) => new Date(d) >= today).sort()[0];

  // ── Investigação ──
  const doCliente = (): Origem => evento('clientes', customer.id, customer.name);
  const registroParcela = (i: any, soma?: number): Registro => ({ id: i.id, titulo: `Parcela de ${fmtDate(i.dueDate)}`, situacao: i.status, valor: fmt(i.amount), soma, evento: { familia: 'parcelas', id: i.id } });
  const daFicha = (chave: string, o: { titulo: string; valor: string; definicao: string; inclui?: string[]; exclui?: string[]; total?: number; registros: Registro[] }) => cartao(chave, (): Origem => ({ fonte: 'Ficha do cliente (GET /customers/:id)', periodo: 'Posição de agora', ...o }));

  return (
    <div role="dialog" aria-modal="true" aria-label="Ficha completa do cliente"
      className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-start justify-center z-50 md:p-4 overflow-y-auto overscroll-contain">
      <div className="bg-z-cartao md:border border-z-divisoria md:rounded-2xl w-full max-w-4xl shadow-2xl min-h-full md:min-h-0 md:my-4">
        <div className="sticky top-0 bg-z-cartao flex items-center gap-2 px-3 py-3 md:p-6 border-b border-z-divisoria z-10 md:rounded-t-2xl" style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}>
          <button onClick={onClose} aria-label="Voltar para a lista" className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center gap-1 rounded-lg bg-z-apoio px-3 text-sm text-tinta md:hidden">
            ← Voltar
          </button>
          {customer && <Avatar key={customer.id} ampliar nome={customer.name} versao={customer.foto} fonte={fotoDoCliente(customer.id)} onSumiu={() => onFotoSumiu(customer.id)} className="h-10 w-10 bg-z-apoio text-sm font-bold text-acento-ouro" />}
          <div className="min-w-0 flex-1">
            <h3 className="text-base md:text-xl font-bold text-acento-ouro flex items-center gap-2">
              <BarChart2 size={20} aria-hidden="true" className="hidden md:block" /> Ficha completa
            </h3>
            {customer && <p className="text-tinta text-sm font-semibold truncate">{customer.name}</p>}
          </div>
          {customer?.cpf && <div className="hidden md:block"><CapivaraPanel cpf={customer.cpf} /></div>}
          <button onClick={onClose} aria-label="Fechar ficha" className="hidden md:inline-flex text-z-apagado hover:text-tinta p-1"><X /></button>
        </div>

        <div className="p-3 md:p-6 space-y-5" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
          {loading ? (
            <div className="text-center text-z-apagado py-16">Carregando ficha...</div>
          ) : !customer ? (
            <div className="text-center text-z-apagado py-16">Nenhum dado encontrado.</div>
          ) : (
            <>
              {/* ── Resumo (só contagens de dados registrados; valores devidos ficam no contrato) ── */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                <div {...cartao('admin.clientes.cadastro', doCliente)} className="bg-z-poco-suave rounded-xl p-3"><p className="text-z-apagado text-xs">Cadastro</p><p className={`font-bold ${customer.status === 'ACTIVE' ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>{customer.status === 'ACTIVE' ? 'Ativo' : 'Bloqueado'}</p></div>
                <div {...daFicha('admin.clientes.contratos', { titulo: 'Contratos', valor: String(loans.length), definicao: 'Todos os contratos deste cliente.', inclui: ['Contratos ativos, quitados e cancelados.'], total: loans.length, registros: loans.map(l => ({ id: l.id, titulo: `Contrato final ${String(l.id).slice(-4)}`, quando: l.startDate || l.createdAt, situacao: l.status, valor: fmt(l.amount), soma: 1, evento: { familia: 'contratos', id: l.id } })) })} className="bg-z-poco-suave rounded-xl p-3"><p className="text-z-apagado text-xs">Contratos</p><p className="font-bold text-tinta">{loans.length}</p></div>
                <div {...daFicha('admin.clientes.cobrancas_vencidas', { titulo: 'Cobranças vencidas', valor: String(overdue.length), definicao: 'Recorrências em aberto com vencimento anterior a hoje.', inclui: ['Recorrências de contrato cancelado que continuam em aberto.'], total: overdue.length, registros: overdue.map((i: any) => registroParcela(i, 1)) })} className="bg-z-poco-suave rounded-xl p-3"><p className="text-z-apagado text-xs">Cobranças vencidas</p><p className={`font-bold ${overdue.length ? 'text-sinal-red-400' : 'text-tinta'}`}>{overdue.length}</p></div>
                <div {...daFicha('admin.clientes.proximo_vencimento', { titulo: 'Próximo vencimento', valor: nextDue ? fmtDate(nextDue) : 'Nenhum em aberto', definicao: 'Vencimento mais próximo entre as recorrências em aberto, de hoje em diante.', exclui: ['Recorrências já vencidas.'], registros: openInstallments.filter((i: any) => i.dueDate === nextDue).map((i: any) => registroParcela(i)) })} className="bg-z-poco-suave rounded-xl p-3"><p className="text-z-apagado text-xs">Próximo vencimento</p><p className="font-bold text-tinta">{nextDue ? fmtDate(nextDue) : '—'}</p></div>
              </div>

              <CustomerQuickAccess customer={customer} renderDoc={(url, label) => <DocViewer url={url} label={label} />} />

              {(caps360.cliente || caps360.promessas) && <Protegido falha={<ParteIndisponivel />}><Cliente360NoCadastro clienteId={customer.id} secao={secao} /></Protegido>}

              {/* ── Resumo financeiro, pagamentos, conversas e linha do tempo ── */}
              <CustomerOverview customerId={customer.id} customer={customer} renderDoc={(url, label) => <DocViewer url={url} label={label} />} />

              {/* ── Preferências de comunicação (respeitadas por todo envio automático) ── */}
              <SectionCard title="📵 Preferências de comunicação">
                <CommunicationPreferences customerId={customer.id} />
              </SectionCard>

              {customer.cpf && <div className="md:hidden"><CapivaraPanel cpf={customer.cpf} /></div>}

              {/* ── Dados Pessoais ── */}
              <SectionCard title="👤 Dados Pessoais" detalhe={{ chave: 'admin.clientes.dados_pessoais', origem: doCliente, rotulo: `cadastro de ${customer.name}` }}>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                  <Field label="Nome" value={customer.name} />
                  {otherNames.length > 0 && <Field label="Nome nas solicitações" value={otherNames.join(' · ')} />}
                  <Field label="CPF" value={realCpf || 'Não informado (cadastro sem CPF real)'} />
                  <Field label="RG" value={pick('rg')} />
                  <Field label="Telefone" value={customer.phone} />
                  <Field label="E-mail" value={/@whatsapp\.lead$/i.test(customer.email || '') ? fromReq('email') : customer.email} />
                  <Field label="Data de Nascimento" value={pick('birthDate')} />
                  {instagram && (
                    <div>
                      <p className="text-z-apagado text-xs">Instagram</p>
                      <a
                        href={`https://instagram.com/${instagram}`}
                        target="_blank" rel="noopener noreferrer"
                        className="text-sinal-pink-400 hover:text-sinal-pink-300 font-semibold text-sm flex items-center gap-1"
                      >
                        📸 @{instagram}
                      </a>
                    </div>
                  )}
                  <Field label="Renda Mensal" value={pick('monthlyIncome') ? fmt(pick('monthlyIncome')) : null} />
                  <Field label="Score Interno" value={customer.internalScore || 'Indisponível'} />
                  <Field label="Status" value={customer.status === 'ACTIVE' ? 'Ativo' : customer.status === 'BLOCKED' ? 'Bloqueado' : customer.status} />
                  <Field label="Cliente desde" value={customer.joinedAt ? fmtDate(customer.joinedAt) : null} />
                  <Field label="Origem do cadastro" value={customer.source} />
                  <Field label="Acesso ao app" value={customer.userId ? 'Sim (tem login)' : 'Não'} />
                  <Field label="Pré-aprovado" value={customer.preApprovedAmount ? `${fmt(customer.preApprovedAmount)}${customer.preApprovedAt ? ` em ${fmtDate(customer.preApprovedAt)}` : ''}` : null} />
                  <Field label="Último acesso registrado" value={customer.locationUpdatedAt ? new Date(customer.locationUpdatedAt).toLocaleString('pt-BR') : null} />
                </div>
              </SectionCard>

              {/* ── Endereço ── */}
              {(pick('address') || pick('city')) && (
                <SectionCard title="🏠 Endereço" detalhe={{ chave: 'admin.clientes.endereco', origem: doCliente, rotulo: `cadastro de ${customer.name}` }}>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                    <Field label="Endereço" value={pick('address')} />
                    <Field label="Bairro" value={pick('neighborhood')} />
                    <Field label="Cidade / UF" value={pick('city') ? `${pick('city')}${pick('state') ? `/${pick('state')}` : ''}` : null} />
                    <Field label="CEP" value={pick('zipCode')} />
                  </div>
                  {!customer.address && fromReq('address') && <p className="text-z-sutil text-xs mt-2">Endereço da solicitação mais recente (o cadastro não tem endereço).</p>}
                </SectionCard>
              )}

              {/* ── Localizações precisas (GPS dos logins) ── */}
              {customer.id && <CustomerLocationIntel customerId={customer.id} />}

              {/* ── Contratos ── */}
              {customer.loans && customer.loans.length > 0 && (
                <div>
                  <h4 className="text-tinta font-bold mb-3">📋 Contratos ({customer.loans.length})</h4>
                  <div className="space-y-3">
                    {customer.loans.map((loan: any) => (
                      <div key={loan.id} {...corpo('admin.clientes.contrato', evento('contratos', loan.id, `Contrato de ${customer.name}`))} className="bg-z-poco-suave border border-z-divisoria rounded-xl p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                          <span className={`px-2 py-1 rounded-full text-xs font-bold ${statusColor(loan.status)}`}>{loan.status}</span>
                          <span className="text-z-apagado text-xs flex-1">{fmtDate(loan.startDate || loan.createdAt)}</span>
                          {/* Abre o contrato direto (saldo atualizado, comprovantes, pagamentos e edição). */}
                          <a href={`#/admin/contracts?loan=${loan.id}`} className="min-h-[40px] inline-flex items-center rounded-lg bg-acento px-3 text-xs font-bold text-base-sobre-destaque">
                            Abrir contrato
                          </a>
                          <VerDetalhes chave="admin.clientes.contrato" origem={evento('contratos', loan.id, `Contrato de ${customer.name}`)} rotulo={`contrato final ${String(loan.id).slice(-4)}`} />
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm mb-3">
                          <Field label="Valor" value={fmt(loan.amount)} />
                          <Field label="Restante" value={fmt(loan.remainingAmount)} />
                          {(() => {
                            const mode = getDisplayMode(getProfileType(loan));
                            if (mode === 'PARCELAS') {
                              const paid = countAmortizingPaid(loan.installments);
                              const total = loan.totalInstallments || loan.installmentsCount || loan.installments?.length;
                              return <Field label="Recorrências" value={`${paid}/${total ?? '—'} pagas`} />;
                            }
                            if (mode === 'SALDO_JUROS') {
                              return <Field label="Juros do mês" value={INTEREST_STATE_LABEL[getInterestState(loan.installments)]} />;
                            }
                            // AUTONOMO / demais: saldo amortizado (sem "N/N pagas")
                            return <Field label="Saldo" value={fmt(loan.remainingAmount)} />;
                          })()}
                          <Field label="Taxa Mensal" value={loan.monthlyRate ? `${loan.monthlyRate}%` : null} />
                        </div>
                        {loan.installments && loan.installments.length > 0 && (
                          <div>
                            <p className="text-z-apagado text-xs mb-2">Recorrências</p>
                            <div className="space-y-1 max-h-48 overflow-y-auto">
                              {loan.installments.map((inst: any, idx: number) => (
                                <div key={idx} {...cartao('admin.clientes.recorrencia', evento('parcelas', inst.id))} className="flex items-center justify-between bg-base-poco rounded-lg p-2 text-xs">
                                  <span className="text-z-secundario">Recorrência {inst.installmentNumber || idx + 1} — {fmtDate(inst.dueDate)}</span>
                                  <span className="text-tinta">{fmt(inst.amount)}</span>
                                  <span className={`px-2 py-0.5 rounded font-bold ${inst.status === 'PAID' ? 'bg-sinal-green-900/50 text-sinal-green-400' : inst.status === 'CANCELLED' ? 'bg-z-trilho text-z-secundario' : 'bg-sinal-yellow-900/50 text-sinal-yellow-400'}`}>{inst.status}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ── Solicitações ── */}
              {customer.loanRequests && customer.loanRequests.length > 0 && (
                <div>
                  <h4 className="text-tinta font-bold mb-3">📝 Solicitações ({customer.loanRequests.length})</h4>
                  <div className="space-y-4">
                    {customer.loanRequests.map((req: any) => (
                      <div key={req.id} {...corpo('admin.clientes.solicitacao', evento('pedidos', req.id, `Solicitação de ${customer.name}`))} className="bg-z-poco-suave border border-z-divisoria rounded-xl p-4 space-y-4">
                        {/* Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className={`px-2 py-1 rounded-full text-xs font-bold ${statusColor(req.status)}`}>{req.status}</span>
                          <span className="text-z-apagado text-xs">{fmtDate(req.createdAt)}</span>
                          <VerDetalhes chave="admin.clientes.solicitacao" origem={evento('pedidos', req.id, `Solicitação de ${customer.name}`)} rotulo={`solicitação de ${fmtDate(req.createdAt)}`} className="-my-2" />
                        </div>

                        {/* Dados da Solicitação */}
                        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                          <Field label="Valor Solicitado" value={fmt(req.amount)} />
                          <Field label="Valor Aprovado" value={req.approvedAmount ? fmt(req.approvedAmount) : null} />
                          <Field label="Recorrências" value={req.installments} />
                          <Field label="Tipo de Perfil" value={req.profileType} />
                          <Field label="Vencimento Preferido" value={req.preferredDueDay ? `Dia ${req.preferredDueDay}` : null} />
                          <Field label="Renda Mensal" value={req.monthlyIncome ? fmt(req.monthlyIncome) : null} />
                        </div>

                        {/* Endereço da solicitação */}
                        {(req.address || req.city) && (
                          <div>
                            <p className="text-z-apagado text-xs mb-1 font-semibold uppercase">Endereço</p>
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                              <Field label="Endereço" value={req.address} />
                              <Field label="Bairro" value={req.neighborhood} />
                              <Field label="Cidade / UF" value={req.city ? `${req.city}/${req.state}` : null} />
                              <Field label="CEP" value={req.zipCode} />
                            </div>
                          </div>
                        )}

                        {/* Dados de Emprego */}
                        {(req.companyName || req.companyProfession) && (
                          <div>
                            <p className="text-z-apagado text-xs mb-1 font-semibold uppercase">Emprego</p>
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                              <Field label="Empresa" value={req.companyName} />
                              <Field label="Profissão" value={req.companyProfession} />
                              <Field label="Renda na Empresa" value={req.companyIncome ? fmt(req.companyIncome) : null} />
                              <Field label="Trabalha Desde" value={req.companyWorkSince} />
                              <Field label="Dia de Pagamento" value={req.companyPaymentDay ? `Dia ${req.companyPaymentDay}` : null} />
                            </div>
                          </div>
                        )}

                        {/* Dados Bancários / PIX */}
                        {(req.pixKey || req.bankName) && (
                          <div>
                            <p className="text-z-apagado text-xs mb-1 font-semibold uppercase">Dados Bancários / PIX</p>
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                              <Field label="Chave PIX" value={req.pixKey} />
                              <Field label="Tipo de Chave" value={req.pixKeyType} />
                              <Field label="Banco" value={req.bankName} />
                              <Field label="Agência" value={req.bankAgency} />
                              <Field label="Conta" value={req.bankAccount} />
                              <Field label="Tipo de Conta" value={req.bankAccountType} />
                            </div>
                          </div>
                        )}

                        {/* Contatos de Referência */}
                        {(req.fatherPhone || req.motherPhone || req.spousePhone) && (
                          <div>
                            <p className="text-z-apagado text-xs mb-1 font-semibold uppercase">Contatos de Referência</p>
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                              <Field label="Pai / Responsável" value={req.fatherPhone ? `${req.fatherPhone}${req.fatherPhoneRelationship ? ` (${req.fatherPhoneRelationship})` : ''}` : null} />
                              <Field label="Mãe / Responsável" value={req.motherPhone ? `${req.motherPhone}${req.motherPhoneRelationship ? ` (${req.motherPhoneRelationship})` : ''}` : null} />
                              <Field label="Cônjuge" value={req.spousePhone ? `${req.spousePhone}${req.spousePhoneRelationship ? ` (${req.spousePhoneRelationship})` : ''}` : null} />
                            </div>
                          </div>
                        )}

                        {/* Documentos */}
                        {(req.selfieUrl || req.idCardUrl || req.idCardBackUrl || req.proofOfAddressUrl || req.proofIncomeUrl || req.workCardUrl || req.vehicleUrl || req.videoSelfieUrl || req.videoHouseUrl || req.videoVehicleUrl || req.supplementalDocUrl || req.signatureUrl) && (
                          <div>
                            <p className="text-z-apagado text-xs mb-2 font-semibold uppercase">Documentos</p>
                            <div className="flex flex-wrap gap-2">
                              {req.selfieUrl && <DocViewer url={getUrl(req.selfieUrl)!} label="📷 Selfie" />}
                              {req.idCardUrl && <DocViewer url={getUrl(req.idCardUrl)!} label="🪪 RG/CNH Frente" />}
                              {req.idCardBackUrl && <DocViewer url={getUrl(req.idCardBackUrl)!} label="🪪 RG/CNH Verso" />}
                              {req.proofOfAddressUrl && <DocViewer url={getUrl(req.proofOfAddressUrl)!} label="🏠 Comp. Endereço" />}
                              {req.proofIncomeUrl && <DocViewer url={getUrl(req.proofIncomeUrl)!} label="💼 Comp. Renda" />}
                              {req.workCardUrl && <DocViewer url={getUrl(req.workCardUrl)!} label="📄 Carteira de Trabalho" />}
                              {req.vehicleUrl && <DocViewer url={getUrl(req.vehicleUrl)!} label="🚗 Veículo" />}
                              {req.videoSelfieUrl && <DocViewer url={getUrl(req.videoSelfieUrl)!} label="🎥 Vídeo Selfie" />}
                              {req.videoHouseUrl && <DocViewer url={getUrl(req.videoHouseUrl)!} label="🏠 Vídeo Residência" />}
                              {req.videoVehicleUrl && <DocViewer url={getUrl(req.videoVehicleUrl)!} label="🚗 Vídeo Veículo" />}
                              {req.supplementalDocUrl && <DocViewer url={getUrl(req.supplementalDocUrl)!} label="📎 Doc. Suplementar" />}
                              {req.signatureUrl && <DocViewer url={getUrl(req.signatureUrl)!} label="✍️ Assinatura" />}
                              {req.contractPdfUrl && <a href={req.contractPdfUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs bg-z-apoio hover:bg-sinal-blue-900/30 hover:text-sinal-blue-400 border border-z-borda text-z-tinta-300 px-3 py-1.5 rounded-lg transition-colors">📑 Contrato PDF</a>}
                            </div>
                          </div>
                        )}

                        {/* Observações / Dados Extras (JSON parseado) */}
                        {req.supplementalDescription && (() => {
                          let parsed: any = null;
                          try { parsed = JSON.parse(req.supplementalDescription); } catch { /* plain text */ }

                          if (!parsed) return (
                            <div>
                              <p className="text-z-apagado text-xs mb-1 font-semibold uppercase">Observações</p>
                              <p className="text-z-tinta-300 text-sm bg-base-poco rounded-lg p-3">{req.supplementalDescription}</p>
                            </div>
                          );

                          return (
                            <div className="space-y-3">
                              <p className="text-z-apagado text-xs font-semibold uppercase">Dados Adicionais</p>

                              {/* Endereço (do JSON) */}
                              {(parsed.address || parsed.cep) && (
                                <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                                  {parsed.address && <div className="col-span-2"><p className="text-z-apagado text-xs">Endereço</p><p className="text-tinta font-semibold">{parsed.address}{parsed.number ? `, nº ${parsed.number}` : ''}</p></div>}
                                  {parsed.cep && <Field label="CEP" value={parsed.cep} />}
                                </div>
                              )}

                              {/* Endereço da empresa */}
                              {parsed.companyAddress && (
                                <div>
                                  <p className="text-z-apagado text-xs mb-1">Endereço da Empresa</p>
                                  <p className="text-tinta text-sm">{parsed.companyAddress.street}, {parsed.companyAddress.number} — {parsed.companyAddress.neighborhood}, {parsed.companyAddress.city}/{parsed.companyAddress.state} — CEP {parsed.companyAddress.cep}</p>
                                </div>
                              )}

                              {/* Contatos de confiança */}
                              {(parsed.contactTrust1Name || parsed.contactTrust2Name) && (
                                <div className="grid grid-cols-2 gap-2 text-sm">
                                  {parsed.contactTrust1Name && <Field label={`Contato Confiança 1 (${parsed.contactTrust1Relationship || ''})`} value={parsed.contactTrust1Name} />}
                                  {parsed.contactTrust2Name && <Field label={`Contato Confiança 2 (${parsed.contactTrust2Relationship || ''})`} value={parsed.contactTrust2Name} />}
                                </div>
                              )}

                              {/* Outros campos */}
                              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                                {parsed.instagram && (
                                  <div>
                                    <p className="text-z-apagado text-xs">Instagram</p>
                                    <a href={`https://instagram.com/${parsed.instagram.replace(/^@/, '')}`} target="_blank" rel="noopener noreferrer" className="text-sinal-pink-400 hover:text-sinal-pink-300 font-semibold text-sm flex items-center gap-1">
                                      📸 @{parsed.instagram.replace(/^@/, '')}
                                    </a>
                                  </div>
                                )}
                                {parsed.occupation && <Field label="Ocupação" value={parsed.occupation} />}
                                {parsed.accountHolderCpf && <Field label="CPF do Titular da Conta" value={parsed.accountHolderCpf} />}
                              </div>

                              {/* Localização com mapa */}
                              {parsed.location?.latitude && parsed.location?.longitude && (
                                <div className="flex items-center gap-3">
                                  <div>
                                    <p className="text-z-apagado text-xs">Localização GPS</p>
                                    <p className="text-z-tinta-300 text-sm">{parsed.location.latitude.toFixed(6)}, {parsed.location.longitude.toFixed(6)}</p>
                                  </div>
                                  <MapPortal lat={parsed.location.latitude} lng={parsed.location.longitude} label={parsed.address || 'Localização capturada'} />
                                </div>
                              )}

                              {/* Fotos da casa */}
                              {parsed.housePhotos && parsed.housePhotos.length > 0 && (
                                <div>
                                  <p className="text-z-apagado text-xs mb-2">Fotos da Residência</p>
                                  <div className="flex flex-wrap gap-2">
                                    {parsed.housePhotos.map((url: string, i: number) => (
                                      <DocViewer key={i} url={url} label={`🏠 Foto Residência ${i + 1}`} />
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* Conta de água/luz em nome */}
                              {parsed.billInName && parsed.billInName.length > 0 && (
                                <div>
                                  <p className="text-z-apagado text-xs mb-2">Conta em Nome (água/luz)</p>
                                  <div className="flex flex-wrap gap-2">
                                    {parsed.billInName.map((url: string, i: number) => (
                                      <DocViewer key={i} url={url} label={`📄 Conta em Nome ${i + 1}`} />
                                    ))}
                                  </div>
                                </div>
                              )}

                              {/* CNH (MOTO/AUTONOMO) */}
                              {Array.isArray(parsed.cnh) && parsed.cnh.length > 0 && (
                                <div>
                                  <p className="text-z-apagado text-xs mb-2">CNH</p>
                                  <div className="flex flex-wrap gap-2">
                                    {parsed.cnh.map((url: string, i: number) => (
                                      <DocViewer key={i} url={url} label={`🪪 CNH ${i + 1}`} />
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
