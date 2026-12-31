import { recurrenceCount } from '../../utils/recurrence';

import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, ChevronRight, Wallet, Plus, Calendar, FileText, TrendingUp, X, Percent, Eye, EyeOff, Gift, Tag, Sparkles, AlertTriangle, Upload, CheckCircle, Calculator, Ticket, Megaphone, Briefcase, Download, History, Clock } from 'lucide-react';
import { Button } from '../../components/Button';
import { Skeleton } from '../../components/Skeleton';
import { apiService } from '../../services/apiService';
import { useToast } from '../../components/Toast';
import { LoanTimeline } from '../../components/LoanTimeline';
import { LoanRequest, Campaign, LoanStatus } from '../../types';
import { api } from '../../services/apiClient';
import { MarketingPopup } from '../../components/MarketingPopup';
import { Logo } from '../../components/Logo';
import { referralService } from '../../services/referralService';
import { locationTrackingService } from '../../services/locationTrackingService';
import { antifraudService } from '../../services/antifraudService';
import { conexao } from '../../services/conexao';
import { MyInvestments } from '../../components/MyInvestments';
import { TourHelpButton, TourInviteSlot } from '../../components/tour';
import { SeletorDeTema } from '../../components/SeletorDeTema';
import { Avatar } from '../../components/foto/Avatar';
import { minhaFoto, sincronizarFoto, useMinhaFoto } from '../../services/foto';
import { Destaque } from '../../components/conta/Destaque';
import { Botao, Janela } from '../../components/admin/operacao/Janela';
import { abrirPrivado } from '../../services/documentosConta';
import { brl, dataBR, destinoDoAviso, dinheiro, esconderValores, Inicio, OCULTO, previaDoAviso, useConsulta, useEscondido } from '../../services/conta';

export const ClientDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  // ... state declarations ...
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isNivelOuroOpen, setIsNivelOuroOpen] = useState(false);
  const isPrivacyEnabled = useEscondido();
  const [pendingRequest, setPendingRequest] = useState<LoanRequest | null>(null);
  const [activeCampaigns, setActiveCampaigns] = useState<Campaign[]>([]);
  const [preApprovedAmount, setPreApprovedAmount] = useState<number | null>(null);
  const [referralCode, setReferralCode] = useState<string>('');

  // ... other states ...
  const [installmentOffer, setInstallmentOffer] = useState<{
    amount: number;
    installments: number;
    interestRate: number;
    installmentValue: number;
    totalAmount: number;
    createdAt: string;
  } | null>(null);
  const [coupons, setCoupons] = useState<{
    id: string;
    code: string;
    discount: number;
    description: string;
    expiresAt: string;
    imageUrl?: string;
    partnerName?: string;
    partnerLogo?: string;
    usageLimit?: number;
    usageCount?: number;
  }[]>([]);
  const [realNotifications, setRealNotifications] = useState<{ id: string; title: string; message: string; type: string; created_at: string; read: boolean }[]>([]);

  // ... modals ...
  const [isCampaignsModalOpen, setIsCampaignsModalOpen] = useState(false);
  const [isCouponsModalOpen, setIsCouponsModalOpen] = useState(false);
  const [isOffersModalOpen, setIsOffersModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [selectedDocFiles, setSelectedDocFiles] = useState<File[]>([]);
  const [contractPdfUrl, setContractPdfUrl] = useState<string | null>(null);
const [loanHistory, setLoanHistory] = useState<LoanRequest[] | null>(null);
const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);

  // Nível Ouro Tubarão
  const [nivelOuroEligibility, setNivelOuroEligibility] = useState<{
    eligible: boolean;
    reason: string;
  } | null>(null);

  // Situação da conta: contratos, a cobrança da vez e as pendências, em uma consulta só. Vem antes de tudo; o resto da tela não a espera.
  const inicio = useConsulta<Inicio>('/inicio'), dados = inicio.dados, resumo = dados?.resumo || null, vez = resumo?.vez || null;
  const nome = dados?.nome || apiService.auth.getUser()?.name || 'Cliente';
  const ativos = (dados?.contratos || []).filter(c => c.situacao === 'ATIVO'), activeLoanId = ativos.find(c => c.modalidade === 'LOAN')?.id || null, pixReceiptUrl = ativos.find(c => c.transferenciaUrl)?.transferenciaUrl || null;
  const [params, setParams] = useSearchParams(), vivo = useRef(true), [avisoFalhou, setAvisoFalhou] = useState<string | null>(null), [confirmando, setConfirmando] = useState(false), [aceitando, setAceitando] = useState(false);
  const [hasCourseAccess, setHasCourseAccess] = useState(false);
  const foto = useMinhaFoto();

  useEffect(() => {
    vivo.current = true;
    void carregarSecundarios();

    // Capturar localização do cliente em background (silencioso)
    locationTrackingService.captureAndSave().catch(() => { });

    // Verificar se dispositivo é permitido (max 2 devices)
    antifraudService.checkDevice().then(({ allowed, message, semResposta }) => {
      if (semResposta) { conexao.falhou('conferência do aparelho'); return; } // cobre a tela com o aviso, sem encerrar a sessão
      if (!allowed) {
        addToast(message || 'Acesso bloqueado: Limite de dispositivos atingido.', 'error');
        setTimeout(() => {
          apiService.auth.signOut().then(() => navigate('/login'));
        }, 3000);
      }
    });

    // Só renova a inscrição de quem já permitiu. O pedido de permissão fica em Preferências de avisos.
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') import('../../services/webPushService').then(({ webPushService }) => webPushService.subscribe());

    return () => { vivo.current = false; };
  }, []);

  // Voltou para o aplicativo: a situação é relida, e o atalho certo aparece mesmo que algo tenha mudado enquanto isso.
  useEffect(() => { const f = () => { if (document.visibilityState === 'visible') void inicio.recarregar(); }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, [inicio.recarregar]);

  // Pedido em andamento: só é buscado quando o servidor diz que há um.
  const temPedido = !!dados?.pendencias.some(t => /^(documento|aceite|pedido):/.test(t.id));
  const [pedidoFalhou, setPedidoFalhou] = useState(false);
  // Sem resposta, o pedido que já estava na tela continua: falha não é o mesmo que não ter pedido.
  const lerPedido = async () => { try { const p = await apiService.getClientPendingRequest(); if (!vivo.current) return; setPendingRequest(p as any); setPedidoFalhou(!p); } catch { if (vivo.current) setPedidoFalhou(true); } };
  useEffect(() => { if (temPedido) void lerPedido(); else if (dados && !dados.falhas.includes('pedidos')) setPendingRequest(null); }, [temPedido, dados?.geradaEm]);

  useEffect(() => { if (!activeLoanId) return; let sim = true; void api.get<any>(`/loans/${activeLoanId}/nivel-ouro/eligibility`).then(({ data }) => { if (sim && data) setNivelOuroEligibility(data); }); return () => { sim = false; }; }, [activeLoanId]);

  // Atalhos dos avisos e das pendências: abrem a etapa certa quando ela existe agora.
  const abrir = params.get('abrir'), ver = params.get('ver'), alvoPedido = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abrir && !ver) return; if (inicio.carregando && !dados) return; if (temPedido && !pendingRequest && !pedidoFalhou) return;
    if (!pendingRequest && (pedidoFalhou || dados?.falhas.includes('pedidos'))) { addToast('Não foi possível conferir sua solicitação agora. Tente de novo.', 'error'); setPedidoFalhou(false); setParams({}, { replace: true }); return; }
    if (abrir === 'documento') { if (pendingRequest?.status === LoanStatus.WAITING_DOCS) setIsUploadModalOpen(true); else addToast('Não há documento pendente agora.', 'info'); }
    if (ver) { if (pendingRequest) setTimeout(() => alvoPedido.current?.scrollIntoView({ block: 'start' }), 50); else addToast('Não há solicitação em andamento agora.', 'info'); }
    setParams({}, { replace: true });
  }, [abrir, ver, dados, pendingRequest, temPedido, pedidoFalhou]);

  // O que não decide nada: um de cada vez, para não sobrecarregar o servidor, e cada resposta aparece assim que chega. Uma falha não segura as outras.
  const carregarSecundarios = async () => {
    const user = apiService.auth.getUser();
    const passos: (() => Promise<void>)[] = [
      lerAvisos,
      async () => { const { data } = await api.get<any>('/auth/me'); if (vivo.current && data?.user) { sincronizarFoto(data.user); setHasCourseAccess(!!data.user.hasCourseAccess); } },
      async () => { const r = await apiService.getClientLatestRequest(); if (vivo.current && r?.contractPdfUrl) setContractPdfUrl(r.contractPdfUrl); },
      async () => { const v = await apiService.getPreApproval(); if (vivo.current) setPreApprovedAmount(v); },
      async () => { const v = await apiService.getClientInstallmentOffer(); if (vivo.current) setInstallmentOffer(v); },
      async () => { const v = await apiService.getClientCoupons(); if (vivo.current) setCoupons(v); },
      async () => { const v = await apiService.getActiveCampaigns() as any[]; if (vivo.current) setActiveCampaigns(v); },
      async () => { if (!user) return; const c = await referralService.getOrCreateCode(user.id, user.name); if (vivo.current) setReferralCode(c.code); },
    ];
    for (const p of passos) { if (!vivo.current) return; try { await p(); } catch { /* esta parte fica sem dado; as outras continuam */ } }
  };
  const lerAvisos = async () => { const v = await apiService.getClientNotifications(); if (vivo.current) setRealNotifications(v); };
  const recarregar = () => Promise.all([inicio.recarregar(), lerAvisos().catch(() => undefined)]);
  const abrirHistorico = async () => { setIsHistoryModalOpen(true); if (loanHistory) return; const { data } = await api.get<LoanRequest[]>('/loan-requests'); if (vivo.current && data) setLoanHistory(data); };

  const handleNivelOuroSubmit = async () => {
    if (!activeLoanId) {
      addToast('Nenhum empréstimo ativo encontrado', 'error');
      return;
    }

    try {
      const { data } = await api.post(`/loans/${activeLoanId}/nivel-ouro`);
      addToast('🟢 Nível Ouro Tubarão ativado com sucesso!', 'success');
      setIsNivelOuroOpen(false);

      // Recarregar dados do dashboard
      setTimeout(() => { void recarregar(); }, 1000);
    } catch (error: any) {
      const errorMsg = error.response?.data?.message || error.response?.data?.error || 'Erro ao ativar Nível Ouro';
      addToast(errorMsg, 'error');
    }
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}?ref=${referralCode}`;
    const shareText = `Use meu código ${referralCode} no Tubarão Empréstimos e ganhe condições especiais!`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Tubarão Empréstimos',
          text: shareText,
          url: shareUrl
        });
        addToast('Obrigado por indicar!', 'success');
      } catch (error) {
        console.log('Share canceled');
      }
    } else {
      // Fallback
      navigator.clipboard.writeText(`${shareText}\n${shareUrl}`);
      addToast('Link e código copiados!', 'info');
    }
  };

  const handleDocFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) {
      setSelectedDocFiles(prev => [...prev, ...files]);
    }
    // Reset input so same files can be re-selected if needed
    e.target.value = '';
  };

  const handleDocUploadSubmit = async () => {
    if (selectedDocFiles.length === 0 || !pendingRequest || uploadingDoc) return;
    if (selectedDocFiles.length > 20) return addToast('Selecione no máximo 20 arquivos.', 'error');
    setUploadingDoc(true);
    try {
      // Convert all files to base64 and upload
      const uploadPromises = selectedDocFiles.map(file =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        })
      );
      const base64Files = await Promise.all(uploadPromises);
      await apiService.uploadSupplementalDoc(pendingRequest.id, base64Files);
      setUploadingDoc(false);
      setIsUploadModalOpen(false);
      setSelectedDocFiles([]);
      addToast("Documentos enviados! Sua análise continuará.", 'success');
      void recarregar();
    } catch (err) {
      setUploadingDoc(false);
      addToast("Erro ao enviar. Tente novamente.", 'error');
    }
  };

  // Ofertas são calculadas aqui e não têm "lido"; os avisos da conta vêm do servidor e só eles podem ser marcados.
  type Aviso = { id: string; titulo: string; texto: string; tipo: string; data: string | null; destino: string | null; salvo: boolean; oferta?: boolean };
  const avisos: Aviso[] = [
    ...realNotifications.filter(n => !n.read).map(n => { const p = previaDoAviso(n, isPrivacyEnabled); return { id: n.id, titulo: p.titulo, texto: p.texto, tipo: n.type?.toLowerCase() || 'info', data: n.created_at, destino: destinoDoAviso(n), salvo: true }; }),
    ...(preApprovedAmount ? [{ id: 'pre-aprovado', titulo: 'Crédito pré-aprovado', texto: isPrivacyEnabled ? 'Toque para ver a oferta.' : `R$ ${preApprovedAmount.toLocaleString('pt-BR')} para consulta. Pré-aprovação não é contrato.`, tipo: 'success', data: null, destino: null, salvo: false, oferta: true }] : []),
    ...(installmentOffer ? [{ id: 'oferta', titulo: 'Oferta de crédito', texto: isPrivacyEnabled ? 'Toque para ver a oferta.' : `R$ ${installmentOffer.amount.toLocaleString('pt-BR')} para consulta.`, tipo: 'success', data: null, destino: null, salvo: false, oferta: true }] : []),
  ];
  const abrirAviso = async (n: Aviso) => {
    setAvisoFalhou(null);
    if (n.oferta) { setIsNotifOpen(false); setIsOffersModalOpen(true); return; }
    // Marca só este aviso, desta conta. Ler não resolve a pendência: ela continua no início até ser resolvida.
    const { error } = await api.put(`/notifications/${encodeURIComponent(n.id)}/read`, {});
    if (error) { setAvisoFalhou(n.id); return; }
    setRealNotifications(l => l.map(x => (x.id === n.id ? { ...x, read: true } : x)));
    if (n.destino) { setIsNotifOpen(false); navigate(n.destino); }
  };

  const aceitar = async () => {
    if (!pendingRequest || aceitando) return; setAceitando(true);
    try { await apiService.acceptCounteroffer(pendingRequest.id); addToast('Aceite recebido. Aguarde a liberação.', 'success'); setConfirmando(false); }
    catch (error: any) { addToast(error.response?.data?.error || error.message || 'Erro ao aceitar a proposta', 'error'); }
    finally { setAceitando(false); void recarregar(); void lerPedido(); }
  };

  const reais = (v: number | null | undefined) => (v == null ? 'Não informado' : isPrivacyEnabled ? OCULTO : v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));

  return (
    <div data-ui="home" className="min-h-screen bg-base-fundo text-tinta pb-24 font-sans">
      {/* Ofertas em segundo plano: a janela só abre depois que a situação da conta apareceu e sem nada para resolver. */}
      {dados && dados.quantidade === 0 && !dados.falhas.length && <MarketingPopup />}

      <header data-ui="home-top"
        className="sticky top-0 z-20 bg-base-fundo/80 backdrop-blur-md border-b border-z-linha px-6 pb-4 flex items-center justify-between"
        style={{ paddingTop: 'max(1rem, calc(env(safe-area-inset-top, 0px) + 0.5rem))' }}
      >
        <div className="flex items-center gap-2">
          <Logo size="sm" />
        </div>

        <div className="flex items-center gap-4">
          <SeletorDeTema className="tbr-larga" />
          <TourHelpButton className="-mr-2" />
          <button data-tb-tour="cliente.privacidade" aria-label={isPrivacyEnabled ? 'Mostrar valores' : 'Esconder valores'}
            aria-pressed={isPrivacyEnabled}
            onClick={() => esconderValores(!isPrivacyEnabled)}
            className="text-z-secundario hover:text-tinta transition-colors"
          >
            {isPrivacyEnabled ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>

          <div className="relative">
            <button data-tb-tour="cliente.avisos" aria-label={`Notificações${avisos.length ? `, ${avisos.length} não lidas` : ''}`} aria-expanded={isNotifOpen}
              onClick={() => setIsNotifOpen(!isNotifOpen)}
              className={`relative p-2 rounded-full transition-colors ${isNotifOpen || avisos.length > 1 ? 'text-acento-ouro bg-z-cartao' : 'text-z-secundario hover:text-tinta'}`}
            >
              <Bell size={20} />
              {avisos.length > 0 && <span className="absolute top-1 right-1 w-2.5 h-2.5 bg-sinal-red-600 border-2 border-base-fundo rounded-full"></span>}
            </button>

            {isNotifOpen && (
              <div
                className="fixed md:absolute right-4 md:right-0 md:top-full md:mt-3 w-[calc(100vw-2rem)] md:w-80 max-h-[70vh] bg-z-nivel border border-acento-ouro/50 rounded-2xl shadow-2xl overflow-hidden z-50"
                style={{ top: 'calc(max(1rem, calc(env(safe-area-inset-top, 0px) + 0.5rem)) + 3.5rem)' }}
              >
                <div className="flex items-center justify-between p-4 border-b border-z-linha bg-z-cartao/50 sticky top-0">
                  <span className="font-bold text-acento-ouro text-sm">Notificações</span>
                  <button aria-label="Fechar notificações" onClick={() => setIsNotifOpen(false)}><X size={16} /></button>
                </div>
                <div className="overflow-y-auto max-h-[calc(70vh-60px)]">
                  {avisos.map(n => (
                    <button key={n.id} type="button" onClick={() => abrirAviso(n)} className="!block w-full border-b border-z-linha p-4 text-left hover:bg-z-cartao/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-acento-foco">
                      <span className={`block text-sm font-bold ${n.tipo === 'success' ? 'text-sinal-green-500' : n.tipo === 'warning' ? 'text-sinal-yellow-500' : 'text-tinta'}`}>{n.titulo}</span>
                      <span className="mt-1 block break-words text-xs text-z-secundario">{n.texto}</span>
                      <span className="mt-1 block text-xs font-semibold text-acento-ouro">{avisoFalhou === n.id ? 'Não foi possível abrir. Toque para tentar de novo.' : n.oferta ? 'Ver oferta' : n.destino ? 'Abrir' : 'Marcar como lido'}{n.data ? `, ${new Date(n.data).toLocaleDateString('pt-BR')}` : ''}</span>
                    </button>
                  ))}
                  {avisos.length === 0 && <div className="p-4 text-xs text-z-secundario text-center">Nenhum aviso novo.</div>}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            aria-label="Abrir Meu Perfil"
            onClick={() => navigate('/client/profile')}
            className="alvo-toque shrink-0 rounded-full"
          >
            {<Avatar decorativo nome={nome} versao={foto} fonte={minhaFoto(apiService.auth.getUser()?.id)} className="w-10 h-10 bg-z-apoio border border-z-borda text-acento-ouro font-bold shadow-inner" />}
          </button>
        </div>
      </header>
      <TourInviteSlot />

      <main data-ui="home-grid" className="max-w-lg mx-auto animate-in slide-in-from-bottom-4 duration-500">

        {/* Saudação */}
        <div data-ui="greeting" className="px-5 pt-5 pb-3">
          <SeletorDeTema className="tbr-estreita" />
          <h2 className="text-2xl font-bold text-tinta">Olá, {nome.split(' ')[0]}</h2>
          <Destaque inicio={dados} erro={inicio.erro?.mensagem || null} onTentar={inicio.recarregar} />
          {dados && inicio.erro && <p role="alert" className="mt-3 text-xs text-sinal-amber-200">Não foi possível atualizar. Abaixo está a última leitura. <button type="button" onClick={inicio.recarregar} className="min-h-[44px] font-semibold underline">Tentar novamente</button></p>}
        </div>

        {pendingRequest && (pendingRequest.status === LoanStatus.WAITING_DOCS ||
          (pendingRequest.status === LoanStatus.PENDING && pendingRequest.supplementalInfo?.uploadedAt)) && (
          <section data-tb-tour="cliente.inicio.pendencia" data-ui="pending-docs" role="status" className="mx-4 mb-3 rounded-xl border border-blue-500/40 bg-sinal-blue-900/20 p-4 text-sm text-z-tinta-200">
            <h3 className="font-bold text-tinta">{pendingRequest.supplementalInfo?.reviewStatus === 'REJECTED' ? 'Documento recusado, reenvio necessário'
              : pendingRequest.status === LoanStatus.WAITING_DOCS ? 'Documento pendente'
              : pendingRequest.supplementalInfo?.reviewStatus === 'APPROVED' ? 'Documentos aprovados. Sua solicitação continua em análise.'
              : 'Documentos enviados para conferência'}</h3>
            {pendingRequest.supplementalInfo?.description && <p className="mt-2 break-words">Solicitado: {pendingRequest.supplementalInfo.description}</p>}
            {pendingRequest.supplementalInfo?.reason && <p className="mt-2 whitespace-pre-wrap break-words">{pendingRequest.supplementalInfo.reviewStatus === 'REJECTED' ? 'Motivo' : 'Observação'}: {pendingRequest.supplementalInfo.reason}</p>}
            {pendingRequest.status === LoanStatus.WAITING_DOCS && <button onClick={() => setIsUploadModalOpen(true)} className="mt-3 rounded-lg bg-blue-600 px-4 py-2 font-bold text-white">
              {pendingRequest.supplementalInfo?.reviewStatus === 'REJECTED' ? 'Reenviar documentos' : 'Enviar documentos'}
            </button>}
          </section>
        )}

        {/* Proposta aprovada: aqui se confere; o aceite tem uma etapa própria, com os valores à mostra. */}
        {pendingRequest && pendingRequest.status === 'PENDING_ACCEPTANCE' && !pendingRequest.counterOfferAccepted && (
          <div ref={alvoPedido} data-tb-tour="cliente.inicio.aceite" data-ui="counter" className="mx-4 mb-4 rounded-2xl border-2 border-acento-ouro bg-gradient-to-br from-acento-ouro/20 to-orange-500/20 p-6">
            <h3 className="text-xl font-bold text-tinta">Proposta aprovada, aguardando seu aceite</h3>
            <p className="mt-1 text-sm text-z-secundario">Confira os valores antes de aceitar. O dinheiro só é liberado depois do aceite e da conferência da equipe.</p>
            <dl className="my-4 space-y-2 rounded-xl border border-acento-ouro/30 bg-base-rebaixo/50 p-4 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-z-secundario">Valor solicitado</dt><dd>{reais(pendingRequest.requestedAmount || pendingRequest.amount)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="font-bold text-acento-ouro">Valor aprovado</dt><dd className="text-lg font-bold text-tinta">{reais(pendingRequest.approvedAmount || pendingRequest.amount)}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-z-secundario">{pendingRequest.installmentType === 'DAILY' ? 'Diárias' : 'Recorrências'}</dt><dd>{pendingRequest.installmentType === 'DAILY' ? pendingRequest.installments : recurrenceCount(pendingRequest.installments)}</dd></div>
            </dl>
            <button type="button" onClick={() => setConfirmando(true)} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-acento px-4 font-bold text-base-sobre-destaque"><CheckCircle size={20} /> Conferir e aceitar</button>
          </div>
        )}

        {/* Só mostrar timeline se houver solicitação em andamento (PENDING, WAITING_DOCS ou PENDING_ACCEPTANCE) */}
        {pendingRequest &&
         (pendingRequest.status === LoanStatus.PENDING || pendingRequest.status === LoanStatus.WAITING_DOCS || pendingRequest.status === LoanStatus.PENDING_ACCEPTANCE) &&
         pendingRequest.amount > 0 && (
          <div ref={pendingRequest.status === 'PENDING_ACCEPTANCE' && !pendingRequest.counterOfferAccepted ? undefined : alvoPedido} data-tb-tour="cliente.inicio.pedido" data-ui="request" className="px-4 mb-3">
            <LoanTimeline
              status={pendingRequest.status}
              date={pendingRequest.date || (pendingRequest as any).createdAt}
              amount={pendingRequest.amount}
              installments={pendingRequest.installments}
              oculto={isPrivacyEnabled}
            />
          </div>
        )}

        {contractPdfUrl && (
          <div data-tb-tour="cliente.inicio.contrato" data-ui="contract-file" className="mx-4 mb-3 bg-z-cartao border border-green-500/30 rounded-xl p-3 flex items-center gap-3">
            <div className="bg-green-500/20 p-2 rounded-lg"><FileText size={18} className="text-sinal-green-400" /></div>
            <p className="flex-1 text-xs font-bold text-tinta">Contrato disponível em PDF</p>
            <button type="button" onClick={async () => { if (!(await abrirPrivado(contractPdfUrl))) addToast('Não foi possível abrir agora. Tente novamente.', 'error'); }} className="text-xs font-bold bg-sinal-green-600 text-white px-3 py-1.5 rounded-lg shrink-0 flex items-center gap-1">
              <Download size={12} /> Baixar
            </button>
          </div>
        )}

        {/* ── COMPROVANTE PIX DO ADMIN ── */}
        {pixReceiptUrl && (
          <div data-tb-tour="cliente.inicio.transferencia" data-ui="transfer" className="mx-4 mb-3 bg-z-cartao border border-acento-ouro/30 rounded-xl p-3 flex items-center gap-3">
            <div className="bg-acento-marca-suave/20 p-2 rounded-lg">
              <Wallet size={18} className="text-acento-marca" />
            </div>
            <div className="flex-1">
              <p className="text-xs font-bold text-tinta">Comprovante de Transferência</p>
              <p className="text-[10px] text-z-secundario mt-0.5">PIX enviado pelo Tubarão Empréstimos</p>
            </div>
            <button
              onClick={async () => { if (!(await abrirPrivado(pixReceiptUrl))) addToast('Não foi possível abrir agora. Tente novamente.', 'error'); }}
              className="text-xs font-bold bg-acento text-base-sobre-destaque px-3 py-1.5 rounded-lg shrink-0 flex items-center gap-1"
            >
              <Eye size={12} /> Ver
            </button>
          </div>
        )}

        {/* ── CARD SALDO DEVEDOR ── */}
        <div data-tb-tour="cliente.inicio.saldo" data-ui="balance" className="mx-4 mb-4 bg-base-cartao-1a1a1a rounded-2xl overflow-hidden border border-z-divisoria shadow-xl">
          {/* Topo do card */}
          <div className="p-5 pb-4">
            <div className="flex items-center gap-2 text-z-secundario mb-2">
              <Wallet size={14} />
              <span className="text-[10px] font-bold uppercase tracking-widest">Saldo Devedor</span>
            </div>
            {!dados && inicio.carregando ? <Skeleton className="h-10 w-36" /> : (
              <div data-ui="balance-amount" className="text-[2.2rem] font-bold text-tinta leading-none">
                {!resumo ? <span className="text-base font-semibold text-z-secundario">Indisponível agora</span> : resumo.saldoCentavos === null ? <span className="text-base font-semibold text-z-secundario">Em conferência com a equipe</span> : isPrivacyEnabled ? OCULTO : brl(resumo.saldoCentavos)}
              </div>
            )}
            {!!resumo?.vencidas && <p className="mt-2 text-sm text-sinal-red-300">{resumo.vencidas === 1 ? '1 cobrança vencida' : `${resumo.vencidas} cobranças vencidas`}: <strong>{dinheiro(resumo.vencidoCentavos, isPrivacyEnabled, 'consultar valor atualizado')}</strong></p>}
          </div>

          {/* A cobrança da vez: contrato, data, tipo e valor chegam juntos do servidor. */}
          <div data-ui="due" className="mx-4 mb-4 bg-base-rebaixo/50 rounded-xl p-3.5 flex items-center justify-between">
            <div>
              <p className="text-[9px] text-z-apagado uppercase tracking-widest mb-1">{vez?.situacao === 'VENCIDO' ? 'Vencida em' : 'Próximo Vencimento'}</p>
              <div className="flex items-center gap-1.5">
                <Calendar size={13} className="text-acento-marca-ff0000" aria-hidden="true" />
                <span className="text-tinta font-bold text-sm">{!dados && inicio.carregando ? '...' : !resumo ? 'Indisponível' : vez ? dataBR(vez.vencimento) : 'Nenhum'}</span>
              </div>
              {vez && <p className="mt-1 text-xs text-z-secundario">{vez.natureza === 'JUROS' ? 'Juros' : 'Parcela'}, contrato final {vez.contratoFinal}</p>}
            </div>
            {vez && <div className="text-right">
              <p className="text-[9px] text-z-apagado uppercase tracking-widest mb-1">Valor</p>
              <span className="text-tinta font-bold text-sm">{dinheiro(vez.valorCentavos, isPrivacyEnabled, 'Consultar valor atualizado')}</span>
            </div>}
          </div>

          {/* Abre o contrato e a parcela desta cobrança. Sem cobrança para pagar, diz o motivo em vez de mostrar o botão. */}
          {vez ? <Link data-ui="pay" to={vez.modalidade === 'PHONE' ? '/client/financiamento-celulares' : `/client/contracts?contrato=${vez.contratoId}&parcela=${vez.obrigacaoId}`}
            className="w-full bg-acionar hover:bg-sinal-red-700 active:bg-sinal-red-800 text-white font-bold text-sm tracking-widest uppercase py-4 flex items-center justify-center gap-2 transition-all">
            {vez.podePagar ? 'Pagar agora' : 'Ver parcela'} <ChevronRight size={18} aria-hidden="true" />
          </Link> : <p className="px-5 pb-5 text-center text-xs text-z-secundario">{!resumo ? (inicio.carregando ? 'Carregando sua situação…' : 'Não foi possível conferir suas cobranças. Isso não quer dizer que não existam.') : ativos.some(c => c.conferencia) ? 'Seu pagamento está em conferência. Não pague de novo a mesma parcela.' : 'Nenhuma cobrança em aberto agora.'}</p>}
        </div>

        {/* Oferta: sempre depois da situação da conta e do saldo. */}
        {preApprovedAmount && (
          <div data-tb-tour="cliente.inicio.oferta" data-ui="offer" className="mx-4 mb-3 bg-gradient-to-r from-acento to-acento-fdb931 rounded-xl p-3.5 relative overflow-hidden">
            <div className="absolute right-3 top-2 opacity-20"><Sparkles size={40} className="text-base-sobre-destaque" /></div>
            <div className="text-base-sobre-destaque">
              <p className="text-[10px] font-bold uppercase tracking-wider mb-0.5">Oferta Especial</p>
              <p className="text-base font-bold mb-1">Crédito pré-aprovado: {isPrivacyEnabled ? OCULTO : `R$ ${preApprovedAmount.toLocaleString('pt-BR')}`}</p>
              <button onClick={() => navigate(`/wizard?amount=${preApprovedAmount}`)} className="text-xs font-bold bg-base-poco text-acento-ouro px-3 py-1.5 rounded-lg">
                Ver condições
              </button>
            </div>
          </div>
        )}

        <MyInvestments oculto={isPrivacyEnabled} />

        {/* ── MEUS SERVIÇOS ── */}
        <div data-ui="service-title" className="px-4 mb-1">
          <p className="text-[10px] font-bold uppercase tracking-widest text-z-apagado mb-2">Meus Serviços</p>
        </div>

        <div data-tb-tour="cliente.inicio.servicos" data-ui="services" className="mx-4 rounded-2xl overflow-hidden border border-z-divisoria bg-base-cartao-1a1a1a mb-4">
          {/* Solicitar Crédito */}
          <button onClick={() => navigate('/client/wizard')} className="w-full flex items-center gap-4 px-4 py-3.5 hover:bg-z-apoio/50 active:bg-z-apoio transition-all border-b border-z-divisoria">
            <div className="w-9 h-9 rounded-lg bg-acionar flex items-center justify-center shrink-0">
              <Plus size={18} strokeWidth={2.5} className="text-white" />
            </div>
            <span className="flex-1 text-left text-sm font-semibold text-tinta">Solicitar Crédito</span>
            <ChevronRight size={16} className="text-z-apagado" />
          </button>

          {/* Meus Contratos */}
          <button onClick={() => navigate('/client/contracts')} className="w-full flex items-center gap-4 px-4 py-3.5 hover:bg-z-apoio/50 active:bg-z-apoio transition-all border-b border-z-divisoria">
            <div className="w-9 h-9 rounded-lg bg-z-apoio flex items-center justify-center shrink-0">
              <FileText size={18} className="text-z-tinta-300" />
            </div>
            <span className="flex-1 text-left text-sm font-semibold text-tinta">Meus Contratos</span>
            <ChevronRight size={16} className="text-z-apagado" />
          </button>

          {/* Extrato */}
          <button onClick={() => navigate('/client/statement')} className="w-full flex items-center gap-4 px-4 py-3.5 hover:bg-z-apoio/50 active:bg-z-apoio transition-all">
            <div className="w-9 h-9 rounded-lg bg-z-apoio flex items-center justify-center shrink-0">
              <TrendingUp size={18} className="text-z-tinta-300" />
            </div>
            <span className="flex-1 text-left text-sm font-semibold text-tinta">Extrato</span>
            <ChevronRight size={16} className="text-z-apagado" />
          </button>
        </div>

        {/* ── OPORTUNIDADES ── */}
        <div data-ui="opportunity-title" className="px-4 mb-1">
          <p className="text-[10px] font-bold uppercase tracking-widest text-z-apagado mb-2">Oportunidades</p>
        </div>

        {/* Linha 1: Ofertas, Cupons, Campanhas */}
        <div data-tb-tour="cliente.inicio.oportunidades" data-ui="opportunities" className="mx-4 grid grid-cols-3 gap-2 mb-2">
          <button onClick={() => setIsOffersModalOpen(true)} className="relative flex items-center gap-2.5 px-3 py-3 rounded-xl bg-atalho-verde border border-sinal-emerald-900/60 hover:border-emerald-600 active:scale-95 transition-all">
            <Calculator size={18} className="text-sinal-emerald-400 shrink-0" />
            <span className="text-xs font-bold text-tinta">Ofertas</span>
            {(preApprovedAmount || installmentOffer) && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-sinal-emerald-500 text-black text-[9px] font-bold rounded-full flex items-center justify-center">
                {(preApprovedAmount ? 1 : 0) + (installmentOffer ? 1 : 0)}
              </span>
            )}
          </button>
          <button onClick={() => setIsCouponsModalOpen(true)} className="relative flex items-center gap-2.5 px-3 py-3 rounded-xl bg-atalho-roxo border border-sinal-purple-900/60 hover:border-purple-600 active:scale-95 transition-all">
            <Ticket size={18} className="text-sinal-purple-400 shrink-0" />
            <span className="text-xs font-bold text-tinta">Cupons</span>
            {coupons.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-sinal-purple-500 text-white text-[9px] font-bold rounded-full flex items-center justify-center">{coupons.length}</span>
            )}
          </button>
          <button onClick={() => setIsCampaignsModalOpen(true)} className="relative flex items-center gap-2.5 px-3 py-3 rounded-xl bg-atalho-laranja border border-sinal-amber-900/60 hover:border-amber-600 active:scale-95 transition-all">
            <Megaphone size={18} className="text-sinal-amber-400 shrink-0" />
            <span className="text-xs font-bold text-tinta">Campanhas</span>
            {activeCampaigns.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-amber-500 text-black text-[9px] font-bold rounded-full flex items-center justify-center">{activeCampaigns.length}</span>
            )}
          </button>
        </div>

        {/* Linha 2: Nível Ouro, Indicações, Histórico */}
        <div data-tb-tour="cliente.inicio.beneficios" data-ui="benefits" className="mx-4 bg-base-cartao-1a1a1a border border-z-divisoria rounded-2xl overflow-hidden mb-2">
          <div className="grid grid-cols-3">
            <button
              onClick={() => {
                if (nivelOuroEligibility?.eligible) {
                  setIsNivelOuroOpen(true);
                } else {
                  addToast(nivelOuroEligibility?.reason || 'Você não está elegível para o Nível Ouro Tubarão', 'info');
                }
              }}
              disabled={!activeLoanId}
              className="flex flex-col items-center gap-2 py-4 hover:bg-z-apoio/50 disabled:opacity-40 transition-all border-r border-z-divisoria active:scale-95"
            >
              <div className={`w-5 h-5 rounded-full ${nivelOuroEligibility?.eligible ? 'bg-sinal-green-500' : 'bg-z-trilho-forte'}`}></div>
              <span className="text-[10px] font-semibold text-z-tinta-300">Nível Ouro</span>
            </button>
            <button onClick={() => navigate('/client/referrals')} className="flex flex-col items-center gap-2 py-4 hover:bg-z-apoio/50 transition-all border-r border-z-divisoria active:scale-95">
              <Gift size={20} className="text-z-tinta-300" />
              <span className="text-[10px] font-semibold text-z-tinta-300">Indicações</span>
            </button>
            <button onClick={abrirHistorico} className="flex flex-col items-center gap-2 py-4 hover:bg-z-apoio/50 transition-all active:scale-95">
              <History size={20} className="text-z-tinta-300" />
              <span className="text-[10px] font-semibold text-z-tinta-300">Histórico</span>
            </button>
          </div>
        </div>

        {/* Banner Método Tubarão - Apenas para quem tem acesso */}
        {hasCourseAccess && (
          <div data-ui="course" className="mx-4 mb-2">
            <button
              onClick={() => navigate('/acesso')}
              className="w-full flex items-center gap-4 px-4 py-3.5 rounded-2xl bg-gradient-to-r from-curso-inicio to-curso-fim border border-acento-ouro/40 hover:border-acento-ouro hover:brightness-110 active:scale-[0.98] transition-all"
            >
              <span className="text-2xl shrink-0">🦈</span>
              <div className="flex-1 text-left">
                <p className="text-sm font-black text-acento-ouro leading-tight">Método Tubarão</p>
                <p className="text-[10px] text-z-secundario mt-0.5">
                  Continuar aprendendo →
                </p>
              </div>
              <ChevronRight size={16} className="text-acento-marca shrink-0" />
            </button>
          </div>
        )}

        {/* Mensagem Fixa do Nível Ouro */}
        {activeLoanId && (
          <div data-ui="gold-info" className="mx-4 mb-6 bg-gradient-to-r from-acento-ouro/10 to-acento-ouro-fdb931/5 border border-acento-ouro/30 rounded-xl p-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-acento-ouro/20 flex items-center justify-center shrink-0 mt-0.5">
                <span className="text-acento-ouro text-lg">🟢</span>
              </div>
              <div>
                <p className="text-xs font-bold text-acento-ouro mb-1">Nível Ouro Tubarão</p>
                <p className="text-[11px] text-z-tinta-300 leading-relaxed">
                  Apenas clientes disciplinados alcançam o Nível Ouro Tubarão. Complete 12 pagamentos consecutivos em dia para desbloquear essa oportunidade exclusiva.
                </p>
              </div>
            </div>
          </div>
        )}

      </main>

      {/* Aceite: os valores aparecem mesmo com o modo de esconder ligado, porque aqui a pessoa decide. */}
      {confirmando && pendingRequest && (
        <Janela titulo="Confira antes de aceitar" onFechar={() => !aceitando && setConfirmando(false)} rodape={<><Botao onClick={() => setConfirmando(false)} disabled={aceitando}>Voltar</Botao><Botao tom="dourado" onClick={aceitar} disabled={aceitando}>{aceitando ? 'Enviando…' : 'Aceitar proposta'}</Botao></>}>
          <dl className="space-y-3 text-sm">
            {([['Valor solicitado', pendingRequest.requestedAmount || pendingRequest.amount], ['Valor aprovado', pendingRequest.approvedAmount || pendingRequest.amount]] as [string, number][]).map(([k, v]) => <div key={k} className="flex justify-between gap-3"><dt className="text-z-secundario">{k}</dt><dd className="font-bold">{v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</dd></div>)}
            <div className="flex justify-between gap-3"><dt className="text-z-secundario">Quantidade</dt><dd className="font-bold">{pendingRequest.installmentType === 'DAILY' ? `${pendingRequest.installments} diárias` : recurrenceCount(pendingRequest.installments)}</dd></div>
          </dl>
          <p className="text-sm text-z-secundario">Ao aceitar, você concorda com estes valores e com as condições do contrato. Se algo estiver diferente do combinado, volte e fale com a equipe.</p>
        </Janela>
      )}

      {/* Upload Supplemental Doc Modal */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl animate-in zoom-in duration-200">
            <div className="flex justify-between items-center mb-6 border-b border-z-divisoria pb-4">
              <h3 className="text-xl font-bold text-tinta">Enviar Documento</h3>
              <button onClick={() => { setIsUploadModalOpen(false); setSelectedDocFiles([]); }}>
                <X className="text-z-apagado hover:text-tinta" />
              </button>
            </div>

            <p className="text-sm text-z-secundario mb-4">
              Selecione as fotos, PDFs ou vídeos solicitados:
            </p>
            {pendingRequest?.supplementalInfo?.description && (
              <div className="bg-sinal-blue-900/20 border border-sinal-blue-700/40 rounded-lg px-4 py-3 mb-5">
                <p className="text-sm text-sinal-blue-300">
                  <strong className="text-tinta">Admin pediu:</strong> "{pendingRequest.supplementalInfo.description}"
                </p>
              </div>
            )}

            {pendingRequest?.supplementalInfo?.reason && <p className="mb-4 whitespace-pre-wrap break-words text-sm text-sinal-red-300">Motivo: {pendingRequest.supplementalInfo.reason}</p>}
            {/* Drop zone / file selector */}
            <div className="relative mb-4">
              <input
                type="file"
                accept="image/*,application/pdf,video/mp4,video/quicktime,video/x-msvideo,video/webm,video/*"
                multiple
                onChange={handleDocFileSelect}
                className="hidden"
                id="supp-upload"
                disabled={uploadingDoc}
              />
              <label
                htmlFor="supp-upload"
                className={`flex flex-col items-center justify-center gap-2 w-full p-8 rounded-xl border-2 border-dashed cursor-pointer transition-all ${uploadingDoc
                  ? 'bg-z-apoio border-z-borda opacity-50 cursor-not-allowed'
                  : 'bg-z-cartao/50 border-z-borda hover:border-acento-ouro hover:bg-z-apoio'
                  }`}
              >
                <Upload size={32} className="text-acento-marca" />
                <span className="font-bold text-sm text-tinta">Toque para selecionar</span>
                <span className="text-xs text-z-apagado">Fotos, PDFs e Vídeos aceitos</span>
              </label>
            </div>

            {/* File preview list */}
            {selectedDocFiles.length > 0 && (
              <div className="mb-5 space-y-2">
                <p className="text-xs text-z-secundario font-semibold uppercase tracking-wider">
                  {selectedDocFiles.length} arquivo{selectedDocFiles.length > 1 ? 's' : ''} selecionado{selectedDocFiles.length > 1 ? 's' : ''}:
                </p>
                <ul className="space-y-1 max-h-40 overflow-y-auto pr-1">
                  {selectedDocFiles.map((f, i) => (
                    <li key={i} className="flex items-center justify-between bg-z-apoio rounded-lg px-3 py-2">
                      <span className="text-xs text-z-tinta-300 truncate max-w-[240px]">
                        {f.type.startsWith('video/') ? '🎥' : f.type === 'application/pdf' ? '📄' : '🖼️'} {f.name}
                      </span>
                      <button
                        onClick={() => setSelectedDocFiles(prev => prev.filter((_, idx) => idx !== i))}
                        className="ml-2 text-z-apagado hover:text-sinal-red-400 shrink-0"
                      >
                        <X size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex gap-3">
              <Button onClick={() => { setIsUploadModalOpen(false); setSelectedDocFiles([]); }} variant="secondary" className="flex-1">
                Cancelar
              </Button>
              <Button
                onClick={handleDocUploadSubmit}
                disabled={selectedDocFiles.length === 0 || uploadingDoc}
                isLoading={uploadingDoc}
                className="flex-1 font-bold"
              >
                {uploadingDoc ? 'Enviando...' : `Enviar ${selectedDocFiles.length > 0 ? `(${selectedDocFiles.length})` : ''}`}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Nível Ouro Tubarão Modal */}
      {isNivelOuroOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4 animate-in fade-in zoom-in duration-200">
          <div className="bg-z-cartao border border-z-divisoria rounded-3xl w-full max-w-md p-6 shadow-2xl">
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-xl font-bold text-acento-ouro">🟢 Nível Ouro Tubarão</h3>
              <button onClick={() => setIsNivelOuroOpen(false)}><X size={24} className="text-z-apagado hover:text-tinta" /></button>
            </div>

            <div className="mb-6 p-4 bg-gradient-to-r from-acento-ouro/20 to-acento-ouro-fdb931/10 rounded-xl border border-acento-ouro/50 text-center">
              <p className="text-sm text-tinta font-bold mb-2">🎉 Parabéns pela disciplina!</p>
              <p className="text-xs text-z-tinta-300">Você completou 12 pagamentos consecutivos em dia e desbloqueou o Nível Ouro Tubarão!</p>
            </div>

            <div className="bg-z-poco-suave p-4 rounded-xl border border-z-linha mb-6">
              <h4 className="text-sm font-bold text-acento-ouro mb-3">✨ Benefícios Exclusivos:</h4>
              <ul className="space-y-2 text-xs text-z-tinta-300">
                <li className="flex items-start gap-2">
                  <span className="text-sinal-green-500 mt-0.5">✓</span>
                  <span>Condições especiais para quitar seu empréstimo</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-sinal-green-500 mt-0.5">✓</span>
                  <span>Condições especiais de pagamento</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-sinal-green-500 mt-0.5">✓</span>
                  <span>Reconhecimento pela sua pontualidade</span>
                </li>
              </ul>
            </div>

            <div className="bg-base-rebaixo/50 p-4 rounded-xl border border-z-divisoria mb-6">
              <p className="text-xs text-z-secundario text-center leading-relaxed">
                Apenas clientes disciplinados alcançam o Nível Ouro Tubarão. Complete 12 pagamentos consecutivos em dia para desbloquear essa oportunidade exclusiva.
              </p>
            </div>

            <div className="flex gap-3">
              <Button variant="secondary" onClick={() => setIsNivelOuroOpen(false)} className="flex-1">
                Cancelar
              </Button>
              <Button onClick={handleNivelOuroSubmit} className="flex-1 bg-acento hover:bg-acento-fdb931 text-base-sobre-destaque font-bold">
                Ativar Agora
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Ofertas/Propostas */}
      {isOffersModalOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-5 shadow-2xl animate-in zoom-in duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4 border-b border-z-divisoria pb-3">
              <h3 className="text-lg font-bold text-sinal-emerald-400 flex items-center gap-2">
                <Calculator size={20} /> Suas Ofertas
              </h3>
              <button onClick={() => setIsOffersModalOpen(false)}><X className="text-z-apagado hover:text-tinta" /></button>
            </div>

            <div className="space-y-4">
              {/* Oferta Pré-Aprovada */}
              {preApprovedAmount && (
                <div className="bg-gradient-to-r from-acento-ouro/20 to-acento-ouro-fdb931/10 border border-acento-ouro/50 rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Sparkles size={16} className="text-acento-marca" />
                    <span className="text-xs font-bold uppercase text-acento-ouro">Crédito Pré-Aprovado</span>
                  </div>
                  <div className="text-2xl font-bold text-tinta mb-3">
                    {reais(preApprovedAmount)}
                  </div>
                  <p className="text-xs text-z-secundario mb-3">
                    Pré-aprovação para consulta. O contrato depende da análise e do seu aceite.
                  </p>
                  <Button
                    onClick={() => {
                      setIsOffersModalOpen(false);
                      navigate(`/wizard?amount=${preApprovedAmount}`);
                    }}
                    className="w-full bg-acento hover:bg-acento-fdb931 text-base-sobre-destaque font-bold border-none"
                  >
                    <CheckCircle size={16} className="mr-2" /> Contratar Agora
                  </Button>
                </div>
              )}

              {/* Oferta de Crédito */}
              {installmentOffer && (
                <div className="bg-gradient-to-r from-sinal-emerald-900/30 to-sinal-emerald-900/10 border border-emerald-600/50 rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <Calculator size={16} className="text-sinal-emerald-400" />
                    <span className="text-xs font-bold uppercase text-sinal-emerald-400">Oferta Especial</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 mb-3">
                    <div className="bg-base-rebaixo/30 p-3 rounded-xl">
                      <p className="text-xs text-z-apagado">Valor</p>
                      <p className="text-lg font-bold text-tinta">{reais(installmentOffer.amount)}</p>
                    </div>
                    <div className="bg-base-rebaixo/30 p-3 rounded-xl">
                      <p className="text-xs text-z-apagado">Taxa</p>
                      <p className="text-lg font-bold text-tinta">{installmentOffer.interestRate}% a.m.</p>
                    </div>
                    <div className="bg-base-rebaixo/30 p-3 rounded-xl col-span-2">
                      <p className="text-xs text-z-apagado">Total a Pagar</p>
                      <p className="text-lg font-bold text-sinal-emerald-400">{reais(installmentOffer.totalAmount)}</p>
                    </div>
                  </div>
                  <p className="text-xs text-z-apagado text-center mb-3">
                    Proposta enviada em {new Date(installmentOffer.createdAt).toLocaleDateString('pt-BR')}
                  </p>
                  <Button
                    onClick={() => {
                      setIsOffersModalOpen(false);
                      navigate(`/wizard?amount=${installmentOffer.amount}&rate=${installmentOffer.interestRate}`);
                    }}
                    className="w-full bg-sinal-emerald-600 hover:bg-sinal-emerald-700 text-white border-none"
                  >
                    <CheckCircle size={16} className="mr-2" /> Aceitar Proposta
                  </Button>
                </div>
              )}

              {/* Nenhuma oferta */}
              {!preApprovedAmount && !installmentOffer && (
                <div className="text-center py-8 text-z-apagado">
                  <Calculator size={48} className="mx-auto mb-4 opacity-30" />
                  <p>Nenhuma oferta disponível no momento.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Cupons */}
      {isCouponsModalOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-5 shadow-2xl animate-in zoom-in duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4 border-b border-z-divisoria pb-3">
              <h3 className="text-lg font-bold text-sinal-purple-400 flex items-center gap-2">
                <Ticket size={20} /> Seus Cupons
              </h3>
              <button onClick={() => setIsCouponsModalOpen(false)}><X className="text-z-apagado hover:text-tinta" /></button>
            </div>

            {coupons.length > 0 ? (
              <div className="space-y-3">
                {coupons.map((coupon, idx) => (
                  <div
                    key={coupon.id || idx}
                    className="bg-z-poco-suave border border-z-divisoria rounded-xl overflow-hidden"
                  >
                    {/* Imagem do Cupom */}
                    {coupon.imageUrl && (
                      <div className="w-full h-40 bg-z-cartao">
                        <img
                          src={coupon.imageUrl}
                          alt={coupon.partnerName || 'Cupom'}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <div className="p-4">
                      {/* Logo do Parceiro */}
                      {coupon.partnerLogo && (
                        <div className="mb-3">
                          <img
                            src={coupon.partnerLogo}
                            alt={coupon.partnerName || 'Parceiro'}
                            className="h-8 object-contain"
                          />
                        </div>
                      )}

                      {/* Nome do Parceiro */}
                      {coupon.partnerName && (
                        <h4 className="font-bold text-tinta mb-2">{coupon.partnerName}</h4>
                      )}

                      {/* Código e Desconto */}
                      <div className="bg-gradient-to-r from-acento-ouro/20 to-acento-ouro-fdb931/10 border border-acento-ouro/30 rounded-lg p-3 mb-3">
                        <div className="flex items-center justify-between mb-2">
                          <span className="font-mono font-bold text-acento-ouro text-lg">{coupon.code}</span>
                          <span className="text-tinta font-bold text-xl">{coupon.discount}% OFF</span>
                        </div>
                        <Button
                          size="sm"
                          className="w-full bg-acento text-base-sobre-destaque hover:bg-acento-fdb931"
                          onClick={() => {
                            navigator.clipboard.writeText(coupon.code);
                            addToast('Código copiado!', 'success');
                          }}
                        >
                          Copiar Código
                        </Button>
                      </div>

                      {/* Descrição */}
                      <p className="text-sm text-z-tinta-300 mb-2">{coupon.description}</p>

                      {/* Informações adicionais */}
                      <div className="flex items-center justify-between text-xs text-z-apagado">
                        <span>Válido até {new Date(coupon.expiresAt).toLocaleDateString('pt-BR')}</span>
                        {coupon.usageLimit && coupon.usageCount !== undefined && (
                          <span>{coupon.usageCount}/{coupon.usageLimit} usos</span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-z-apagado">
                <Ticket size={48} className="mx-auto mb-4 opacity-30" />
                <p>Nenhum cupom disponível no momento.</p>
              </div>
            )}
          </div>
        </div>
      )}

{/* Modal de Histórico de Solicitações */}
      {isHistoryModalOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-lg max-h-[80vh] overflow-hidden shadow-2xl animate-in zoom-in duration-200">
            <div className="flex justify-between items-center p-4 border-b border-z-divisoria">
              <h3 className="text-lg font-bold text-tinta flex items-center gap-2">
                <History size={20} className="text-acento-marca" />
                Histórico de Solicitações
              </h3>
              <button onClick={() => setIsHistoryModalOpen(false)}><X className="text-z-apagado hover:text-tinta" /></button>
            </div>
            <div className="p-4 overflow-y-auto max-h-[60vh]">
              {!loanHistory ? <p role="status" className="py-8 text-center text-sm text-z-secundario">Carregando…</p> : loanHistory.length > 0 ? (
                <div className="space-y-3">
                  {loanHistory.map((loan) => (
                    <div key={loan.id} className="bg-z-poco-suave border border-z-divisoria rounded-xl p-4">
                      <div className="flex justify-between items-start mb-2">
                        <div>
                          <p className="font-bold text-tinta">{reais(loan.amount)}</p>
                        </div>
                        <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                          loan.status === 'APPROVED' ? 'bg-sinal-green-900/50 text-sinal-green-400' :
                          loan.status === 'REJECTED' ? 'bg-sinal-red-900/50 text-sinal-red-400' :
                          loan.status === 'PENDING' ? 'bg-sinal-yellow-900/50 text-sinal-yellow-400' :
                          'bg-sinal-blue-900/50 text-sinal-blue-400'
                        }`}>
                          {loan.status === 'APPROVED' ? 'Aprovado' :
                           loan.status === 'REJECTED' ? 'Rejeitado' :
                           loan.status === 'PENDING' ? 'Pendente' :
                           loan.status === 'WAITING_DOCS' ? 'Aguardando Docs' :
                           loan.status}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-z-apagado">
                        <Clock size={12} />
                        {new Date(loan.date || loan.createdAt).toLocaleDateString('pt-BR')}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-8 text-z-apagado">
                  <History size={48} className="mx-auto mb-4 opacity-50" />
                  <p>Nenhuma solicitação encontrada</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Campanhas */}
      {isCampaignsModalOpen && (
        <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4">
          <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-5 shadow-2xl animate-in zoom-in duration-200 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4 border-b border-z-divisoria pb-3">
              <h3 className="text-lg font-bold text-sinal-amber-400 flex items-center gap-2">
                <Megaphone size={20} /> Campanhas & Parceiros
              </h3>
              <button onClick={() => setIsCampaignsModalOpen(false)}><X className="text-z-apagado hover:text-tinta" /></button>
            </div>

            {activeCampaigns.length > 0 ? (
              <div className="space-y-4">
                {activeCampaigns.map(camp => (
                  <div
                    key={camp.id}
                    onClick={() => camp.link && window.open(camp.link, '_blank')}
                    className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden cursor-pointer hover:border-amber-500 transition-all"
                  >
                    {camp.imageUrl && (
                      <div className="h-32 bg-base-poco relative">
                        <img src={camp.imageUrl} className="w-full h-full object-cover" alt={camp.title} />
                        <div className="absolute inset-0 bg-gradient-to-t from-z-cartao to-transparent"></div>
                      </div>
                    )}
                    <div className="p-4">
                      <h4 className="font-bold text-tinta mb-1">{camp.title}</h4>
                      <p className="text-xs text-z-secundario">{camp.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-z-apagado">
                <Megaphone size={48} className="mx-auto mb-4 opacity-30" />
                <p>Nenhuma campanha disponível no momento.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const ActionButton = ({ icon: Icon, label, onClick, disabled }: any) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="flex flex-col items-center gap-2 p-3 rounded-2xl bg-z-cartao border border-z-divisoria hover:border-acento-ouro hover:bg-z-apoio disabled:opacity-50 disabled:cursor-not-allowed transition-all"
  >
    <div className="w-10 h-10 rounded-full bg-base-poco flex items-center justify-center text-z-secundario group-hover:text-acento-ouro">
      <Icon size={20} />
    </div>
    <span className="text-[10px] font-bold text-tinta">{label}</span>
  </button>
);

// Botões Principais - Mais compactos e profissionais
const MainActionButton = ({ icon: Icon, label, onClick, disabled }: any) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-xl bg-gradient-to-br from-z-cartao to-z-apoio border border-z-borda hover:border-[#FF0000] hover:shadow-md hover:shadow-[#FF0000]/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95"
  >
    <div className="w-11 h-11 rounded-xl bg-acionar flex items-center justify-center text-white shadow-md">
      <Icon size={22} strokeWidth={2.5} />
    </div>
    <span className="text-[10px] font-bold text-tinta text-center leading-tight">{label}</span>
  </button>
);

// Botões Secundários - Mais compactos
const SecondaryActionButton = ({ icon: Icon, label, onClick, disabled }: any) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="flex flex-col items-center justify-center gap-1.5 p-3 rounded-lg bg-z-cartao border border-z-divisoria hover:border-z-borda-forte hover:bg-z-apoio disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-95"
  >
    <div className="w-9 h-9 rounded-lg bg-z-apoio flex items-center justify-center text-z-secundario">
      <Icon size={18} strokeWidth={2} />
    </div>
    <span className="text-[9px] font-semibold text-z-tinta-300 text-center leading-tight">{label}</span>
  </button>
);
