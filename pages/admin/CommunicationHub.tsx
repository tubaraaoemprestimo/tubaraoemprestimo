// 📨 Central de Comunicação - Mensagens, Marketing, Status e Indicações Unificados
import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    MessageSquare, Megaphone, Camera, Gift, Send, Plus, Trash2,
    Search, Filter, Users, Clock, CheckCircle, Edit2, X, Save,
    Image as ImageIcon, Repeat, RefreshCw, Phone, Mail, Percent,
    Play, AlertCircle, ChevronDown, ChevronUp, Eye, DollarSign, UserPlus
} from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { apiService } from '../../services/apiService';
import { useToast } from '../../components/Toast';
import { AlvoDisparo, DisparoCampanha, EnviosDeCampanha } from '../../components/admin/campanhas/Disparo';
import { lerErro } from '../../services/operacao360';
import { AIGenerateCaption } from '../../components/AIGenerateCaption';
import { ImageUpload } from '../../components/ImageUpload';
import { MessageTemplate, Campaign, Referral } from '../../types';
import { cartao, corpo, brl, dia, dataHora, type DaTela, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

type TabType = 'templates' | 'campaigns' | 'status' | 'referrals';

interface ScheduledStatus {
    id: string;
    image_url: string;
    caption: string | null;
    scheduled_at: string;
    status: 'PENDING' | 'POSTED' | 'FAILED';
    error_message: string | null;
    created_at: string;
}

/** Nomes gravados no servidor. O formulário manda os nomes que a rota de cupons espera. */
interface Coupon { id: string; code: string; discount: number; expiresAt: string; usageLimit: number; usageCount: number; active: boolean; description?: string; partnerName?: string | null; imageUrl?: string | null; partnerLogo?: string | null; customerId?: string | null; customerEmail?: string | null }
const CUPOM_NOVO: Partial<Coupon> = { discount: 10, usageLimit: 100, active: true };
/** Dia no horário de São Paulo. A campanha começa à meia-noite e vale até o fim do último dia. */
const diaDe = (v?: string | null) => (!v ? '' : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(v)));
const inicioDo = (d: string) => `${d}T00:00:00-03:00`, fimDo = (d: string) => `${d}T23:59:59-03:00`;
const novaCampanha = (): Partial<Campaign> => ({ active: true, frequency: 'ONCE', priority: 0, startDate: diaDe(new Date().toISOString()), endDate: diaDe(new Date(Date.now() + 30 * 864e5).toISOString()) });

const inputStyle = "w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none transition-colors";

export const CommunicationHub: React.FC = () => {
    const { addToast } = useToast();
    const [searchParams] = useSearchParams();
    const [activeTab, setActiveTab] = useState<TabType>('templates');
    const [loading, setLoading] = useState(true);

    // Templates
    const [templates, setTemplates] = useState<MessageTemplate[]>([]);
    const [selectedTemplate, setSelectedTemplate] = useState<MessageTemplate | null>(null);
    const [editingTemplate, setEditingTemplate] = useState<Partial<MessageTemplate>>({});

    // Campaigns
    const [campaigns, setCampaigns] = useState<Campaign[]>([]);
    const [coupons, setCoupons] = useState<Coupon[]>([]);

    // Status
    const [scheduledStatus, setScheduledStatus] = useState<ScheduledStatus[]>([]);

    // Referrals
    const [referrals, setReferrals] = useState<Referral[]>([]);
    const [bonusValue, setBonusValue] = useState(50);

    // Customers

// Modals
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [isCampaignModalOpen, setIsCampaignModalOpen] = useState(false);
  const [isCouponModalOpen, setIsCouponModalOpen] = useState(false);
  
  // Editing states
  const [editingCampaign, setEditingCampaign] = useState<Partial<Campaign>>({});
  const [editingCoupon, setEditingCoupon] = useState<Partial<Coupon>>(CUPOM_NOVO);
  const [disparo, setDisparo] = useState<AlvoDisparo | null>(null), [envios, setEnvios] = useState(0), [salvando, setSalvando] = useState(false);
  const [newStatus, setNewStatus] = useState({
    imageUrl: '',
    caption: '',
    scheduledAt: '',
    recurrenceType: 'once' as 'once' | 'daily' | 'weekly' | 'monthly',
    recurrenceCount: 1
  });

    // Search
    const [searchTerm, setSearchTerm] = useState('');

    // Read tab from URL on mount and when URL changes
    useEffect(() => {
        const tabParam = searchParams.get('tab');
        if (tabParam === 'templates' || tabParam === 'campaigns' || tabParam === 'status' || tabParam === 'referrals') {
            setActiveTab(tabParam);
        }
    }, [searchParams]);

    useEffect(() => {
        loadAllData();
    }, []);

    const loadAllData = async () => {
        setLoading(true);
        try {
            // Templates via API
            const { data: templatesData } = await api.get('/communication/templates');
            if (templatesData) setTemplates(templatesData as any[]);

            // Campaigns via API
            const { data: campaignsData } = await api.get('/campaigns');
            if (campaignsData) setCampaigns(campaignsData as any[]);

            // Coupons via API
            const { data: couponsData } = await api.get('/communication/coupons');
            if (couponsData) setCoupons(couponsData as any[]);

            // Status via API
            const { data: statusData } = await api.get('/communication/scheduled-status');
            if (statusData) setScheduledStatus(statusData as any[]);

            // Referrals via API
            const { data: referralsData } = await api.get('/referrals');
            if (referralsData) setReferrals(referralsData as any[]);

            // Bonus config via API
            const { data: configData } = await api.get('/communication/referral-bonus');
            if (configData) setBonusValue(parseFloat((configData as any).value) || 50);

        } catch (error) {
            console.error('Error loading data:', error);
        }
        setLoading(false);
    };

    // Template handlers
    const handleSaveTemplate = async () => {
        if (!editingTemplate.name || !editingTemplate.content) {
            addToast('Preencha nome e conteúdo', 'warning');
            return;
        }

        try {
            if (editingTemplate.id) {
                await api.put(`/communication/templates/${editingTemplate.id}`, editingTemplate);
            } else {
                await api.post('/communication/templates', editingTemplate);
            }
            addToast('Template salvo!', 'success');
            setIsTemplateModalOpen(false);
            setEditingTemplate({});
            loadAllData();
        } catch {
            addToast('Erro ao salvar template', 'error');
        }
    };

    const handleDeleteTemplate = async (id: string) => {
        
        await api.delete(`/communication/templates/${id}`);
        addToast('Template excluído', 'success');
        loadAllData();
    };

    // Status handlers
    const handleDeleteStatus = async (id: string) => {
        
        await api.delete(`/communication/scheduled-status/${id}`);
        addToast('Agendamento excluído', 'success');
        loadAllData();
    };

    const handlePostStatusNow = async (id: string) => {
        const { error } = await api.post(`/whatsapp/post-now/${id}`, {});
        if (!error) {
            addToast('Status postado via Evolution API!', 'success');
            loadAllData();
        } else {
            addToast('Erro ao postar status', 'error');
        }
    };

    const handleScheduleStatus = async () => {
        if (!newStatus.imageUrl) {
            addToast('Adicione uma imagem', 'warning');
            return;
        }
        try {
            const baseDate = newStatus.scheduledAt ? new Date(newStatus.scheduledAt) : new Date();

            // Single schedule (no recurrence)
            if (newStatus.recurrenceType === 'once' || newStatus.recurrenceCount <= 1) {
                const { error } = await api.post('/whatsapp/schedule-status', {
                    imageUrl: newStatus.imageUrl,
                    caption: newStatus.caption || null,
                    scheduledAt: newStatus.scheduledAt || new Date().toISOString(),
                });
                if (error) throw new Error();
                addToast('Status agendado!', 'success');
            } else {
                // Build bulk records with recurrence intervals
                const records = [];
                for (let i = 0; i < newStatus.recurrenceCount; i++) {
                    const scheduledDate = new Date(baseDate);
                    if (newStatus.recurrenceType === 'daily') {
                        scheduledDate.setDate(scheduledDate.getDate() + i);
                    } else if (newStatus.recurrenceType === 'weekly') {
                        scheduledDate.setDate(scheduledDate.getDate() + (i * 7));
                    } else if (newStatus.recurrenceType === 'monthly') {
                        scheduledDate.setMonth(scheduledDate.getMonth() + i);
                    }
                    records.push({
                        imageUrl: newStatus.imageUrl,
                        caption: newStatus.caption || null,
                        scheduledAt: scheduledDate.toISOString(),
                    });
                }
                const { error } = await api.post('/whatsapp/schedule-bulk', { records });
                if (error) throw new Error();
                addToast(`${records.length} status agendados com recorrência!`, 'success');
            }

            setIsStatusModalOpen(false);
            setNewStatus({ imageUrl: '', caption: '', scheduledAt: '', recurrenceType: 'once', recurrenceCount: 1 });
            loadAllData();
        } catch {
            addToast('Erro ao agendar status', 'error');
        }
    };

    // Referral handlers
    const handleApproveReferral = async (referral: Referral) => {
        await api.put(`/referrals/${referral.id}`, { status: 'APPROVED', approved_at: new Date().toISOString() });
        addToast('Indicação aprovada!', 'success');
        loadAllData();
    };

    const handleRejectReferral = async (referral: Referral) => {
        await api.put(`/referrals/${referral.id}`, { status: 'REJECTED' });
        addToast('Indicação rejeitada', 'info');
        loadAllData();
    };

    const handlePayBonus = async (referral: Referral) => {
        await api.put(`/referrals/${referral.id}`, { status: 'PAID', paid_at: new Date().toISOString() });
        addToast(`Bônus de R$ ${bonusValue} pago!`, 'success');
        loadAllData();
    };

  /** A API devolve o erro em vez de lançar: só diz que salvou quando o servidor confirmou. */
  const gravar = async (pedido: Promise<{ data: any; error: any }>, ok: string, depois?: () => void) => {
    setSalvando(true); const { data, error } = await pedido; setSalvando(false);
    if (!data) { addToast(lerErro(error).mensagem, 'error'); return; }
    addToast(ok, 'success'); depois?.(); loadAllData();
  };

  const handleSaveCampaign = () => {
    const c = editingCampaign, inicio = diaDe(c.startDate), fim = diaDe(c.endDate);
    if (!c.title?.trim() || !c.description?.trim() || !inicio || !fim) { addToast('Preencha nome, descrição, início e término', 'warning'); return; }
    if (fim < inicio) { addToast('O término não pode ser antes do início', 'warning'); return; }
    const corpoDaCampanha = { title: c.title, description: c.description, imageUrl: c.imageUrl || '', link: c.link || '', active: c.active !== false, frequency: c.frequency || 'ONCE', priority: c.priority || 0, startDate: inicioDo(inicio), endDate: fimDo(fim) };
    gravar(c.id ? api.put(`/campaigns/${c.id}`, corpoDaCampanha) : api.post('/campaigns', corpoDaCampanha), 'Campanha salva!', () => { setIsCampaignModalOpen(false); setEditingCampaign({}); });
  };
  const handleDeleteCampaign = (c: Campaign) => { if (window.confirm(`Excluir a campanha ${c.title}? Os envios já feitos continuam registrados.`)) gravar(api.delete(`/campaigns/${c.id}`), 'Campanha excluída'); };

  const handleSaveCoupon = () => {
    const c = editingCoupon, fim = diaDe(c.expiresAt);
    if (!c.code?.trim() || !c.discount || c.discount < 1 || c.discount > 100) { addToast('Informe o código e um desconto entre 1 e 100', 'warning'); return; }
    if (!fim || !c.usageLimit || c.usageLimit < 1) { addToast('Informe a validade e o limite de uso', 'warning'); return; }
    const corpoDoCupom = { code: c.code.trim(), discount_percent: c.discount, description: c.description || '', partner_name: c.partnerName || '', image_url: c.imageUrl || '', partner_logo: c.partnerLogo || '', usage_limit: c.usageLimit, expires_at: fimDo(fim), active: c.active !== false };
    gravar(c.id ? api.put(`/communication/coupons/${c.id}`, corpoDoCupom) : api.post('/communication/coupons', corpoDoCupom), 'Cupom salvo!', () => { setIsCouponModalOpen(false); setEditingCoupon(CUPOM_NOVO); });
  };
  const handleDeleteCoupon = (c: Coupon) => { if (window.confirm(`Excluir o cupom ${c.code}?`)) gravar(api.delete(`/communication/coupons/${c.id}`), 'Cupom excluído'); };

  // Stats
    const stats = {
        totalTemplates: templates.length,
        activeCampaigns: campaigns.filter(c => c.active).length,
        pendingStatus: scheduledStatus.filter(s => s.status === 'PENDING').length,
        pendingReferrals: referrals.filter(r => r.status === 'PENDING').length,
        totalReferrals: referrals.length,
        paidBonuses: referrals.filter(r => r.status === 'PAID').length * bonusValue
    };

    const tabs = [
        { id: 'templates', label: 'Templates', icon: <MessageSquare size={18} />, count: templates.length },
        { id: 'campaigns', label: 'Campanhas', icon: <Megaphone size={18} />, count: campaigns.length },
        { id: 'status', label: 'Status WhatsApp', icon: <Camera size={18} />, count: stats.pendingStatus },
        { id: 'referrals', label: 'Indicações', icon: <Gift size={18} />, count: stats.pendingReferrals },
    ] as const;

    const getCategoryColor = (category: string) => {
        switch (category) {
            case 'COBRANCA': return 'bg-sinal-red-900/30 text-sinal-red-400';
            case 'MARKETING': return 'bg-sinal-blue-900/30 text-sinal-blue-400';
            case 'ATENDIMENTO': return 'bg-sinal-green-900/30 text-sinal-green-400';
            case 'SISTEMA': return 'bg-sinal-purple-900/30 text-sinal-purple-400';
            default: return 'bg-z-apoio text-z-secundario';
        }
    };

    const getStatusBadge = (status: string) => {
        switch (status) {
            case 'PENDING': return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-yellow-900/30 text-sinal-yellow-400"><Clock size={12} /> Pendente</span>;
            case 'POSTED': return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-green-900/30 text-sinal-green-400"><CheckCircle size={12} /> Postado</span>;
            case 'FAILED': return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-red-900/30 text-sinal-red-400"><AlertCircle size={12} /> Falhou</span>;
            case 'APPROVED': return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-green-900/30 text-sinal-green-400"><CheckCircle size={12} /> Aprovada</span>;
            case 'REJECTED': return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-sinal-red-900/30 text-sinal-red-400"><X size={12} /> Rejeitada</span>;
            case 'PAID': return <span className="flex items-center gap-1 px-2 py-1 rounded-full text-xs bg-acento-ouro/20 text-acento-ouro"><DollarSign size={12} /> Pago</span>;
            default: return null;
        }
    };

    // Detalhe dos cards: as mesmas listas que a tela carregou. O servidor manda alguns campos com outro nome, por isso `any`.
    const SE_FALHAR = 'Se a consulta falhar, a tela mostra zero sem avisar.';
    const CATEGORIA: Record<string, string> = { COBRANCA: 'Cobrança', MARKETING: 'Marketing', ATENDIMENTO: 'Atendimento', SISTEMA: 'Sistema' };
    const FONTE_MODELOS = 'Modelos de mensagem (GET /communication/templates)', FONTE_CAMPANHAS = 'Campanhas (GET /campaigns)', FONTE_CUPONS = 'Cupons (GET /communication/coupons)';
    const FONTE_STATUS = 'Publicações agendadas (GET /communication/scheduled-status)', FONTE_INDICACOES = 'Indicações (GET /referrals)';

    const camposDoModelo = (t: any): [string, string][] => [['Categoria', CATEGORIA[t.category] || t.category], ['Situação', t.isActive === false ? 'Inativo' : 'Ativo'], ['Criado em', dia(t.createdAt)]];
    const detalheDosModelos = (): DaTela => ({
        titulo: 'Templates', valor: String(stats.totalTemplates), definicao: 'Modelos de mensagem cadastrados, ativos ou não.', fonte: FONTE_MODELOS, periodo: 'Posição de agora', aviso: SE_FALHAR, total: templates.length,
        registros: templates.map(t => ({ id: t.id, titulo: t.name, detalhe: t.content, soma: 1, campos: camposDoModelo(t) }))
    });
    const detalheDoModelo = (t: any): DaTela => ({ titulo: t.name, valor: CATEGORIA[t.category] || t.category || 'Sem categoria', definicao: t.content, fonte: FONTE_MODELOS, periodo: 'Posição de agora', campos: camposDoModelo(t) });

    const nomeDaCampanha = (c: any): string => c.title || 'Campanha sem nome';
    const camposDaCampanha = (c: any): [string, string][] => [['Situação no cadastro', c.active ? 'Ativa' : 'Inativa'], ['Início', dia(c.startDate)], ['Fim', dia(c.endDate)], ['Link', c.link || '']];
    const detalheDasCampanhas = (): DaTela => ({
        titulo: 'Campanhas ativas', valor: String(stats.activeCampaigns), definicao: 'Campanhas marcadas como ativas no cadastro.', fonte: FONTE_CAMPANHAS, periodo: 'Posição de agora', aviso: SE_FALHAR, total: stats.activeCampaigns,
        campos: [['Campanhas cadastradas', campaigns.length]],
        registros: campaigns.map(c => ({ id: c.id, titulo: nomeDaCampanha(c), detalhe: c.description, situacao: c.active ? 'Ativa' : 'Inativa', soma: c.active ? 1 : 0, campos: camposDaCampanha(c) }))
    });
    const detalheDaCampanha = (c: any): DaTela => ({
        titulo: nomeDaCampanha(c), valor: c.active ? 'Ativa' : 'Inativa', definicao: c.description || 'Campanha sem descrição.', fonte: FONTE_CAMPANHAS, periodo: 'Posição de agora', campos: camposDaCampanha(c)
    });

    const detalheDoCupom = (c: any): DaTela => ({
        titulo: `Cupom ${c.code}`, valor: c.active ? 'Ativo' : 'Inativo', definicao: c.description || 'Cupom de desconto, sem descrição.', fonte: FONTE_CUPONS, periodo: 'Posição de agora',
        campos: [['Desconto gravado', c.discount == null ? 'Indisponível' : `${c.discount}%`], ['Usos', c.usageCount ?? 'Indisponível'], ['Limite de usos', c.usageLimit ?? 'Indisponível'], ['Público', c.customerId || c.customerEmail ? 'Um cliente' : 'Geral'],
            ['Parceiro', c.partnerName], ['Válido até', c.expiresAt ? dia(c.expiresAt) : 'Sem data']]
    });

    const SITUACAO_STATUS: Record<string, string> = { PENDING: 'Pendente', SCHEDULED: 'Agendado', POSTING: 'Publicando', POSTED: 'Publicado', FAILED: 'Falhou', EXPIRED: 'Expirado' };
    const camposDoStatus = (s: any): [string, string][] => [['Situação', SITUACAO_STATUS[s.status] || s.status], ['Agendado para', dataHora(s.scheduled_at || s.scheduledAt)], ['Publicado em', s.postedAt ? dataHora(s.postedAt) : ''], ['Motivo da falha', s.error_message || s.errorMessage || '']];
    const detalheDosStatus = (): DaTela => {
        const lista = scheduledStatus.filter(s => s.status === 'PENDING'), fora = scheduledStatus.filter(s => (s.status as string) === 'SCHEDULED').length;
        return {
            titulo: 'Status agendados', valor: String(stats.pendingStatus), definicao: 'Publicações com situação pendente.', fonte: FONTE_STATUS, periodo: 'Posição de agora', exclui: ['Publicações com situação agendado, já publicadas, expiradas ou com falha.'],
            aviso: `${fora ? `Outras ${fora} publicações com situação agendado também vão sair e não entram nesta conta. ` : ''}${SE_FALHAR}`, total: lista.length,
            registros: lista.map((s: any) => ({ id: s.id, titulo: s.caption || 'Sem legenda', quando: s.scheduled_at || s.scheduledAt, situacao: SITUACAO_STATUS[s.status], soma: 1, campos: camposDoStatus(s) }))
        };
    };
    const detalheDoStatus = (s: any): DaTela => ({
        titulo: 'Publicação no status do WhatsApp', valor: SITUACAO_STATUS[s.status] || s.status, definicao: s.caption || 'Publicação sem legenda.', fonte: FONTE_STATUS, periodo: 'Posição de agora', campos: camposDoStatus(s),
        aviso: s.scheduled_at ? undefined : 'O card procura a imagem e a data em campos que o servidor não envia. A data gravada está aqui.'
    });

    const deQuem = (r: any): string => r.referrerName || r.referrer_name || 'Sem nome', indicado = (r: any): string => r.referredName || r.referred_name || 'Sem nome';
    const camposDaIndicacao = (r: any): [string, string][] => [['Quem indicou', deQuem(r)], ['Indicado', indicado(r)], ['Data', dataHora(r.createdAt || r.created_at)], ['Aprovada em', r.approvedAt || r.approved_at ? dataHora(r.approvedAt || r.approved_at) : ''], ['Bônus gravado nesta indicação', brl(r.bonusAmount ?? r.bonus_amount)]];
    const registroDaIndicacao = (r: any, soma: number, valor?: string): Registro => ({ id: r.id, titulo: indicado(r), detalhe: `Indicado por ${deQuem(r)}`, quando: r.createdAt || r.created_at, situacao: r.status, valor, soma, campos: camposDaIndicacao(r) });
    const detalheDasIndicacoes = (titulo: string, lista: Referral[], definicao: string, exclui?: string[]): DaTela => ({
        titulo, valor: String(lista.length), definicao, fonte: FONTE_INDICACOES, periodo: 'Todo o histórico', exclui, aviso: SE_FALHAR, total: lista.length, registros: lista.map(r => registroDaIndicacao(r, 1))
    });
    const detalheDoBonus = (): DaTela => {
        const pagas = referrals.filter(r => (r.status as string) === 'PAID');
        return {
            titulo: 'Bônus pagos', valor: brl(stats.paidBonuses), definicao: 'Quantidade de indicações pagas vezes o bônus configurado hoje.', fonte: `${FONTE_INDICACOES} e valor do bônus (GET /communication/referral-bonus)`, periodo: 'Todo o histórico',
            aviso: `É uma estimativa. Se o valor do bônus mudar na configuração, o total de pagamentos antigos muda junto. Se a configuração não carregar, a tela usa R$ 50. ${SE_FALHAR}`,
            campos: [['Indicações pagas', pagas.length], ['Bônus configurado hoje', brl(bonusValue)], ['Soma do bônus gravado nas indicações pagas', brl(pagas.reduce((s, r: any) => s + (Number(r.bonusAmount ?? r.bonus_amount) || 0), 0))]],
            total: stats.paidBonuses, formatar: brl, registros: pagas.map(r => registroDaIndicacao(r, bonusValue, brl(bonusValue)))
        };
    };
    const detalheDaIndicacao = (r: any): DaTela => {
        const quem = r.referrerCustomerId || r.referrer_customer_id, novo = r.referredCustomerId || r.referred_customer_id;
        return {
            titulo: `Indicação de ${indicado(r)}`, valor: ({ PENDING: 'Pendente', APPROVED: 'Aprovada', REJECTED: 'Rejeitada', PAID: 'Paga' } as Record<string, string>)[r.status] || r.status, definicao: `Indicado por ${deQuem(r)}.`, fonte: FONTE_INDICACOES, periodo: 'Posição de agora',
            aviso: r.referrerName ? undefined : 'A linha procura nomes e data em campos que o servidor não envia. Os dados gravados estão aqui.', campos: camposDaIndicacao(r),
            registros: [...(quem ? [{ id: quem, titulo: deQuem(r), detalhe: 'Quem indicou', evento: { familia: 'clientes' as const, id: quem } }] : []), ...(novo ? [{ id: novo, titulo: indicado(r), detalhe: 'Indicado, já com cadastro', evento: { familia: 'clientes' as const, id: novo } }] : [])]
        };
    };

    return (
        <div data-tb-ctx={`admin.comunicacao.${activeTab}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            {/* Header */}
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                        <Megaphone size={32} /> Central de Comunicação
                    </h1>
                    <p className="text-z-apagado mt-1">Templates, Campanhas, Status WhatsApp e Indicações</p>
                </div>
                <div className="flex gap-2">
                    <Button variant="secondary" onClick={loadAllData}>
                        <RefreshCw size={18} className={loading ? 'animate-spin' : ''} /> Atualizar
                    </Button>
                </div>
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                <div {...cartao('admin.comunicacao.templates', detalheDosModelos)} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <MessageSquare size={16} className="text-sinal-blue-400" />
                        <span className="text-z-secundario text-sm">Templates</span>
                    </div>
                    <p className="text-2xl font-bold text-tinta">{stats.totalTemplates}</p>
                </div>
                <div {...cartao('admin.comunicacao.campanhas_ativas', detalheDasCampanhas)} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Megaphone size={16} className="text-sinal-green-400" />
                        <span className="text-z-secundario text-sm">Campanhas Ativas</span>
                    </div>
                    <p className="text-2xl font-bold text-tinta">{stats.activeCampaigns}</p>
                </div>
                <div {...cartao('admin.comunicacao.status_agendados', detalheDosStatus)} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Camera size={16} className="text-sinal-purple-400" />
                        <span className="text-z-secundario text-sm">Status Agendados</span>
                    </div>
                    <p className="text-2xl font-bold text-tinta">{stats.pendingStatus}</p>
                </div>
                <div {...cartao('admin.comunicacao.bonus_pagos', detalheDoBonus)} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Gift size={16} className="text-acento-marca" />
                        <span className="text-z-secundario text-sm">Bônus Pagos</span>
                    </div>
                    <p className="text-2xl font-bold text-acento-ouro">R$ {stats.paidBonuses.toLocaleString()}</p>
                </div>
            </div>

            {/* Tabs */}
            <div data-tb-tour="admin.comunicacao.abas" data-ui="tabs" className="flex gap-2 mb-6 overflow-x-auto pb-2">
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
                        {tab.count > 0 && (
                            <span className={`ml-1 px-2 py-0.5 text-xs rounded-full ${activeTab === tab.id ? 'bg-base-rebaixo/20 text-black' : 'bg-z-apoio text-z-tinta-300'}`}>
                                {tab.count}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {/* Templates Tab */}
            {activeTab === 'templates' && (
                <div className="space-y-6">
                    <div className="flex justify-between items-center">
                        <div className="relative flex-1 max-w-md">
                            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type="text"
                                placeholder="Buscar templates..."
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-2 bg-z-cartao border border-z-campo-700 rounded-lg text-tinta focus:border-acento-foco outline-none"
                            />
                        </div>
                        <Button onClick={() => { setEditingTemplate({}); setIsTemplateModalOpen(true); }}>
                            <Plus size={18} /> Novo Template
                        </Button>
                    </div>

                    <div data-tb-tour="admin.comunicacao.modelos" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {templates.filter(t => t.name.toLowerCase().includes(searchTerm.toLowerCase())).map(template => (
                            <div key={template.id} {...corpo('admin.comunicacao.modelo', () => detalheDoModelo(template))} className="bg-z-cartao border border-z-divisoria rounded-xl p-4 hover:border-acento-ouro/50 transition-colors">
                                <div className="flex justify-between items-start mb-3">
                                    <div>
                                        <h3 className="font-bold text-tinta">{template.name}</h3>
                                        <span className={`inline-block px-2 py-0.5 rounded text-xs mt-1 ${getCategoryColor(template.category)}`}>
                                            {template.category}
                                        </span>
                                    </div>
                                    <div className="flex gap-1">
                                        <button
                                            onClick={() => { setEditingTemplate(template); setIsTemplateModalOpen(true); }}
                                            className="p-1.5 bg-z-apoio rounded hover:bg-z-trilho"
                                        >
                                            <Edit2 size={14} />
                                        </button>
                                        <button
                                            onClick={() => handleDeleteTemplate(template.id)}
                                            className="p-1.5 bg-sinal-red-900/30 text-sinal-red-400 rounded hover:bg-sinal-red-900/50"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </div>
                                <p className="text-z-secundario text-sm line-clamp-3">{template.content}</p>
                                <VerDetalhes chave="admin.comunicacao.modelo" origem={() => detalheDoModelo(template)} rotulo={`template ${template.name}`} className="mt-1 -ml-2" />
                            </div>
                        ))}
                        {templates.length === 0 && (
                            <div className="col-span-full text-center py-12 text-z-apagado">
                                <MessageSquare size={48} className="mx-auto mb-4 opacity-50" />
                                <p>Nenhum template criado</p>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Campaigns Tab */}
            {activeTab === 'campaigns' && (
                <div className="space-y-6">
<div className="flex flex-wrap justify-between items-center gap-3">
        <p className="text-z-secundario">Gerencie campanhas e cupons</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => { setEditingCoupon(CUPOM_NOVO); setIsCouponModalOpen(true); }}>
            <Plus size={18} /> Novo Cupom
          </Button>
          <Button onClick={() => { setEditingCampaign(novaCampanha()); setIsCampaignModalOpen(true); }}>
            <Plus size={18} /> Nova Campanha
          </Button>
        </div>
      </div>

                    <div data-tb-tour="admin.comunicacao.campanhas" className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {campaigns.map(campaign => (
                            <div key={campaign.id} {...corpo('admin.comunicacao.campanha', () => detalheDaCampanha(campaign))} className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                                <div className="flex justify-between items-start mb-4">
                                    <div>
                                        <h3 className="font-bold text-tinta text-lg">{nomeDaCampanha(campaign)}</h3>
                                        <span className={`inline-block px-2 py-0.5 rounded text-xs mt-1 ${campaign.active ? 'bg-sinal-green-900/30 text-sinal-green-400' : 'bg-z-apoio text-z-secundario'
                                            }`}>
                                            {campaign.active ? 'Ativa' : 'Inativa'}
                                        </span>
                                    </div>
                                    {campaign.imageUrl && (
                                        <img src={campaign.imageUrl} alt="" className="w-16 h-16 rounded-lg object-cover" />
                                    )}
                                </div>
<p className="text-z-secundario text-sm mb-4">{campaign.description}</p>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => setDisparo({ tipo: 'campaign', id: campaign.id, titulo: nomeDaCampanha(campaign) })}>
                  <Send size={14} /> Conferir e enviar
                </Button>
                <button
                  aria-label={`Editar campanha ${nomeDaCampanha(campaign)}`} onClick={() => { setEditingCampaign(campaign); setIsCampaignModalOpen(true); }}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-2 bg-z-apoio text-z-secundario rounded-lg hover:bg-z-trilho"
                >
                  <Edit2 size={14} />
                </button>
                <button
                  aria-label={`Excluir campanha ${nomeDaCampanha(campaign)}`} onClick={() => handleDeleteCampaign(campaign)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-2 bg-sinal-red-900/30 text-sinal-red-400 rounded-lg hover:bg-sinal-red-900/50"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <VerDetalhes chave="admin.comunicacao.campanha" origem={() => detalheDaCampanha(campaign)} rotulo={`campanha ${nomeDaCampanha(campaign)}`} className="mt-1 -ml-2" />
                            </div>
                        ))}
                        {campaigns.length === 0 && (
                            <div className="col-span-full text-center py-12 text-z-apagado">
                                <Megaphone size={48} className="mx-auto mb-4 opacity-50" />
                                <p>Nenhuma campanha criada</p>
                            </div>
                        )}
                    </div>

                    {/* Cupons */}
                    <div data-tb-tour="admin.comunicacao.cupons" className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                        <h3 className="font-bold text-tinta mb-4 flex items-center gap-2">
                            <Percent size={20} className="text-acento-marca" /> Cupons de Desconto
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            {coupons.map(coupon => (
                                <div key={coupon.id} {...corpo('admin.comunicacao.cupom', () => detalheDoCupom(coupon))} className={`bg-base-poco border rounded-lg overflow-hidden ${coupon.active ? 'border-green-500/30' : 'border-z-borda'}`}>
                                    {coupon.imageUrl && (
                                        <img src={coupon.imageUrl} className="w-full h-32 object-cover" alt={coupon.partnerName || 'Cupom'} />
                                    )}
                                    <div className="p-4">
                                        <div className="flex justify-between items-center mb-2">
                                            <span className="font-mono font-bold text-acento-ouro text-lg">{coupon.code}</span>
                                            <span className={`text-xs px-2 py-0.5 rounded ${coupon.active ? 'bg-sinal-green-900/30 text-sinal-green-400' : 'bg-z-apoio text-z-apagado'}`}>
                                                {coupon.active ? 'Ativo' : 'Inativo'}
                                            </span>
                                        </div>
                                        <p className="text-tinta font-bold text-2xl">{coupon.discount == null ? 'Indisponível' : `${coupon.discount}% OFF`}</p>
                                        {coupon.partnerName && (
                                            <p className="text-sm text-z-tinta-300 mt-1 flex items-center gap-1">
                                                <UserPlus size={12} className="text-acento-marca" /> {coupon.partnerName}
                                            </p>
                                        )}
                                        {coupon.description && (
                                            <p className="text-xs text-z-secundario mt-1 line-clamp-2">{coupon.description}</p>
                                        )}
                                        <p className="text-xs text-z-apagado mt-1">
                                            {coupon.usageCount == null || coupon.usageLimit == null ? 'Uso: Indisponível' : `Usado ${coupon.usageCount}/${coupon.usageLimit} vezes`}{coupon.expiresAt ? `. Válido até ${dia(coupon.expiresAt)}` : ''}{coupon.customerId || coupon.customerEmail ? '. Só para um cliente' : ''}
                                        </p>
                                        <VerDetalhes chave="admin.comunicacao.cupom" origem={() => detalheDoCupom(coupon)} rotulo={`cupom ${coupon.code}`} className="-ml-2" />
                                        <div className="flex gap-2 mt-3">
                                            <Button size="sm" onClick={() => setDisparo({ tipo: 'coupon', id: coupon.id, titulo: `Cupom ${coupon.code}`, direcionado: !!(coupon.customerId || coupon.customerEmail) })}><Send size={14} /> Conferir e enviar</Button>
                                            <button aria-label={`Editar cupom ${coupon.code}`} onClick={() => { setEditingCoupon(coupon); setIsCouponModalOpen(true); }} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center bg-z-apoio text-z-secundario rounded hover:bg-z-trilho"><Edit2 size={14} /></button>
                                            <button aria-label={`Excluir cupom ${coupon.code}`} onClick={() => handleDeleteCoupon(coupon)} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center bg-sinal-red-900/30 text-sinal-red-400 rounded hover:bg-sinal-red-900/50"><Trash2 size={14} /></button>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <EnviosDeCampanha versao={envios} />
                    {disparo && <DisparoCampanha key={disparo.id} alvo={disparo} onFechar={() => setDisparo(null)} onMudou={() => setEnvios(n => n + 1)} />}
                </div>
            )}

            {/* Status WhatsApp Tab */}
            {activeTab === 'status' && (
                <div className="space-y-6">
                    <div className="flex justify-between items-center">
                        <p className="text-z-secundario">Agende fotos para seu status do WhatsApp</p>
                        <Button onClick={() => setIsStatusModalOpen(true)}>
                            <Plus size={18} /> Agendar Status
                        </Button>
                    </div>

                    <div data-tb-tour="admin.comunicacao.status" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        {scheduledStatus.map(status => (
                            <div key={status.id} {...corpo('admin.comunicacao.publicacao', () => detalheDoStatus(status))} className="bg-z-cartao border border-z-divisoria rounded-xl overflow-hidden">
                                <div className="aspect-video bg-base-poco">
                                    <img src={status.image_url} alt="" className="w-full h-full object-cover" />
                                </div>
                                <div className="p-4">
                                    <div className="flex justify-between items-center mb-2">
                                        {getStatusBadge(status.status)}
                                        <span className="text-xs text-z-apagado">
                                            {status.scheduled_at ? new Date(status.scheduled_at).toLocaleString('pt-BR') : 'Indisponível'}
                                        </span>
                                    </div>
                                    {status.caption && (
                                        <p className="text-z-secundario text-sm line-clamp-2">{status.caption}</p>
                                    )}
                                    {status.error_message && (
                                        <p className="text-sinal-red-400 text-xs mt-2">{status.error_message}</p>
                                    )}
                                    <VerDetalhes chave="admin.comunicacao.publicacao" origem={() => detalheDoStatus(status)} rotulo={status.caption || 'publicação sem legenda'} className="-ml-2" />
                                    <div className="flex gap-2 mt-3">
                                        {status.status === 'PENDING' && (
                                            <Button size="sm" variant="secondary" onClick={() => handlePostStatusNow(status.id)}>
                                                <Play size={14} /> Postar Agora
                                            </Button>
                                        )}
                                        <Button size="sm" variant="danger" onClick={() => handleDeleteStatus(status.id)}>
                                            <Trash2 size={14} />
                                        </Button>
                                    </div>
                                </div>
                            </div>
                        ))}
                        {scheduledStatus.length === 0 && (
                            <div className="col-span-full text-center py-12 text-z-apagado">
                                <Camera size={48} className="mx-auto mb-4 opacity-50" />
                                <p>Nenhum status agendado</p>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Referrals Tab */}
            {activeTab === 'referrals' && (
                <div className="space-y-6">
                    {/* Stats */}
                    <div data-tb-tour="admin.comunicacao.indicacoes" className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div {...cartao('admin.comunicacao.indicacoes_total', () => detalheDasIndicacoes('Total de indicações', referrals, 'Todas as indicações registradas, em qualquer situação.'))} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                            <p className="text-z-secundario text-sm">Total Indicações</p>
                            <p className="text-2xl font-bold text-tinta">{referrals.length}</p>
                        </div>
                        <div {...cartao('admin.comunicacao.indicacoes_pendentes', () => detalheDasIndicacoes('Indicações pendentes', referrals.filter(r => r.status === 'PENDING'), 'Indicações que esperam aprovação.'))} className="bg-z-cartao border border-yellow-500/30 rounded-xl p-4">
                            <p className="text-z-secundario text-sm">Pendentes</p>
                            <p className="text-2xl font-bold text-sinal-yellow-400">{referrals.filter(r => r.status === 'PENDING').length}</p>
                        </div>
                        <div {...cartao('admin.comunicacao.indicacoes_aprovadas', () => detalheDasIndicacoes('Indicações aprovadas', referrals.filter(r => r.status === 'APPROVED'), 'Indicações aprovadas com bônus ainda não pago.', ['Indicações com bônus já pago.']))} className="bg-z-cartao border border-green-500/30 rounded-xl p-4">
                            <p className="text-z-secundario text-sm">Aprovadas</p>
                            <p className="text-2xl font-bold text-sinal-green-400">{referrals.filter(r => r.status === 'APPROVED').length}</p>
                        </div>
                        <div {...cartao('admin.comunicacao.indicacoes_bonus', detalheDoBonus)} className="bg-z-cartao border border-acento-ouro/30 rounded-xl p-4">
                            <p className="text-z-secundario text-sm">Bônus: R$ {bonusValue}</p>
                            <p className="text-2xl font-bold text-acento-ouro">
                                R$ {(referrals.filter(r => r.status === 'PAID').length * bonusValue).toLocaleString()}
                            </p>
                        </div>
                    </div>

                    {/* List */}
                    <div data-tb-tour="admin.comunicacao.registros" className="bg-z-cartao border border-z-divisoria rounded-xl overflow-hidden">
                        <table className="w-full">
                            <thead className="bg-z-poco-suave border-b border-z-divisoria">
                                <tr>
                                    <th className="text-left p-4 text-z-secundario text-sm">Quem Indicou</th>
                                    <th className="text-left p-4 text-z-secundario text-sm">Indicado</th>
                                    <th className="text-left p-4 text-z-secundario text-sm">Data</th>
                                    <th className="text-left p-4 text-z-secundario text-sm">Status</th>
                                    <th className="text-right p-4 text-z-secundario text-sm">Ações</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-z-divisoria">
                                {referrals.map(referral => (
                                    <tr key={referral.id} {...corpo('admin.comunicacao.indicacao', () => detalheDaIndicacao(referral))} className="hover:bg-z-apoio/30">
                                        <td className="p-4">
                                            <p className="font-bold text-tinta">{referral.referrerName}</p>
                                            <p className="text-xs text-z-apagado">{referral.referrerPhone}</p>
                                        </td>
                                        <td className="p-4">
                                            <p className="font-bold text-tinta">{referral.referredName}</p>
                                            <p className="text-xs text-z-apagado">{referral.referredPhone}</p>
                                        </td>
                                        <td className="p-4 text-z-secundario">
                                            {referral.createdAt ? new Date(referral.createdAt).toLocaleDateString('pt-BR') : 'Indisponível'}
                                        </td>
                                        <td className="p-4">
                                            {getStatusBadge(referral.status)}
                                        </td>
                                        <td className="p-4 text-right">
                                            <div className="flex flex-wrap items-center justify-end gap-2">
                                                <VerDetalhes chave="admin.comunicacao.indicacao" origem={() => detalheDaIndicacao(referral)} rotulo={`indicação de ${indicado(referral)}`} />
                                                {referral.status === 'PENDING' && (
                                                    <>
                                                        <Button size="sm" className="bg-sinal-green-600" onClick={() => handleApproveReferral(referral)}>
                                                            <CheckCircle size={14} />
                                                        </Button>
                                                        <Button size="sm" variant="danger" onClick={() => handleRejectReferral(referral)}>
                                                            <X size={14} />
                                                        </Button>
                                                    </>
                                                )}
                                                {referral.status === 'APPROVED' && (
                                                    <Button size="sm" className="bg-acento text-base-sobre-destaque" onClick={() => handlePayBonus(referral)}>
                                                        <DollarSign size={14} /> Pagar R${bonusValue}
                                                    </Button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {referrals.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="p-8 text-center text-z-apagado">
                                            <Gift size={48} className="mx-auto mb-4 opacity-50" />
                                            <p>Nenhuma indicação registrada</p>
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Template Modal */}
            {isTemplateModalOpen && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
                        <div className="sticky top-0 bg-z-cartao p-6 border-b border-z-divisoria flex justify-between items-center">
                            <h3 className="text-xl font-bold text-tinta">{editingTemplate.id ? 'Editar Template' : 'Novo Template'}</h3>
                            <button onClick={() => setIsTemplateModalOpen(false)}><X className="text-z-apagado hover:text-tinta" /></button>
                        </div>
                        <div className="p-6 space-y-4">
                            <div>
                                <label className="block text-sm text-z-secundario mb-1">Nome</label>
                                <input
                                    type="text"
                                    value={editingTemplate.name || ''}
                                    onChange={e => setEditingTemplate(prev => ({ ...prev, name: e.target.value }))}
                                    className={inputStyle}
                                />
                            </div>
                            <div>
                                <label className="block text-sm text-z-secundario mb-1">Categoria</label>
                                <select
                                    value={editingTemplate.category || 'ATENDIMENTO'}
                                    onChange={e => setEditingTemplate(prev => ({ ...prev, category: e.target.value as any }))}
                                    className={inputStyle}
                                >
                                    <option value="COBRANCA">Cobrança</option>
                                    <option value="MARKETING">Marketing</option>
                                    <option value="ATENDIMENTO">Atendimento</option>
                                    <option value="SISTEMA">Sistema</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm text-z-secundario mb-1">Conteúdo</label>
                                <textarea
                                    value={editingTemplate.content || ''}
                                    onChange={e => setEditingTemplate(prev => ({ ...prev, content: e.target.value }))}
                                    className={`${inputStyle} h-40 resize-none`}
                                    placeholder="Use {nome}, {valor}, etc. para variáveis"
                                />
</div>
      <Button onClick={handleSaveTemplate} className="w-full">
        <Save size={18} /> Salvar Template
      </Button>
    </div>
  </div>
</div>
)}

{/* Campaign Modal */}
{isCampaignModalOpen && (
<div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-4">
  <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
    <div className="sticky top-0 bg-z-cartao p-6 border-b border-z-divisoria flex justify-between items-center">
      <h3 className="text-xl font-bold text-tinta">{editingCampaign.id ? 'Editar Campanha' : 'Nova Campanha'}</h3>
      <button aria-label="Fechar" onClick={() => setIsCampaignModalOpen(false)}><X className="text-z-apagado hover:text-tinta" /></button>
    </div>
    <div className="p-6 space-y-4">
      <div>
        <label className="block text-sm text-z-secundario mb-1">Nome</label>
        <input aria-label="Nome"
          type="text"
          value={editingCampaign.title || ''}
          onChange={e => setEditingCampaign(prev => ({ ...prev, title: e.target.value }))}
          className={inputStyle}
        />
      </div>
      <div>
        <label className="block text-sm text-z-secundario mb-1">Descrição</label>
        <textarea aria-label="Descrição"
          value={editingCampaign.description || ''}
          onChange={e => setEditingCampaign(prev => ({ ...prev, description: e.target.value }))}
          className={`${inputStyle} h-32 resize-none`}
        />
      </div>
      <div>
        <label className="block text-sm text-z-secundario mb-1">URL da Imagem (opcional)</label>
        <input aria-label="URL da Imagem (opcional)"
          type="text"
          value={editingCampaign.imageUrl || ''}
          onChange={e => setEditingCampaign(prev => ({ ...prev, imageUrl: e.target.value }))}
          className={inputStyle}
          placeholder="https://..."
        />
      </div>
      <div>
        <label className="block text-sm text-z-secundario mb-1">Link (opcional)</label>
        <input aria-label="Link (opcional)"
          type="text"
          value={editingCampaign.link || ''}
          onChange={e => setEditingCampaign(prev => ({ ...prev, link: e.target.value }))}
          className={inputStyle}
          placeholder="https://..."
        />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block text-sm text-z-secundario">Início<input type="date" value={diaDe(editingCampaign.startDate)} onChange={e => setEditingCampaign(prev => ({ ...prev, startDate: e.target.value }))} className={`${inputStyle} mt-1`} /></label>
        <label className="block text-sm text-z-secundario">Término<input type="date" value={diaDe(editingCampaign.endDate)} onChange={e => setEditingCampaign(prev => ({ ...prev, endDate: e.target.value }))} className={`${inputStyle} mt-1`} /></label>
      </div>
      <div>
        <label className="block text-sm text-z-secundario mb-1">Status</label>
        <select aria-label="Status"
          value={editingCampaign.active === false ? 'INACTIVE' : 'ACTIVE'}
          onChange={e => setEditingCampaign(prev => ({ ...prev, active: e.target.value === 'ACTIVE' }))}
          className={inputStyle}
        >
          <option value="ACTIVE">Ativa</option>
          <option value="INACTIVE">Inativa</option>
        </select>
      </div>
      <Button onClick={handleSaveCampaign} isLoading={salvando} className="w-full">
        <Save size={18} /> Salvar Campanha
      </Button>
    </div>
  </div>
</div>
)}

{/* Coupon Modal */}
{isCouponModalOpen && (
<div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-4">
  <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
    <div className="sticky top-0 bg-z-cartao p-6 border-b border-z-divisoria flex justify-between items-center">
      <h3 className="text-xl font-bold text-tinta">{editingCoupon.id ? 'Editar Cupom' : 'Novo Cupom'}</h3>
      <button aria-label="Fechar" onClick={() => setIsCouponModalOpen(false)}><X className="text-z-apagado hover:text-tinta" /></button>
    </div>
    <div className="p-6 space-y-4">
      <ImageUpload
        label="Imagem do Cupom"
        subtitle="Imagem promocional do parceiro (opcional)"
        imageUrl={editingCoupon.imageUrl || undefined}
        onUpload={(url) => setEditingCoupon(prev => ({ ...prev, imageUrl: url }))}
        onRemove={() => setEditingCoupon(prev => ({ ...prev, imageUrl: undefined }))}
        aspectRatio="16:9"
      />
      <div>
        <label className="block text-sm text-z-secundario mb-1">Código</label>
        <input aria-label="Código"
          type="text"
          value={editingCoupon.code || ''}
          onChange={e => setEditingCoupon(prev => ({ ...prev, code: e.target.value.toUpperCase() }))}
          className={inputStyle}
          placeholder="TUBARAO10"
        />
      </div>
      <div>
        <label className="block text-sm text-z-secundario mb-1">Desconto (%)</label>
        <input aria-label="Desconto (%)"
          type="number"
          min="1"
          max="100"
          value={editingCoupon.discount || ''}
          onChange={e => setEditingCoupon(prev => ({ ...prev, discount: parseInt(e.target.value) || 0 }))}
          className={inputStyle}
        />
      </div>
      <div>
        <label className="block text-sm text-z-secundario mb-1">Parceiro</label>
        <input aria-label="Parceiro"
          type="text"
          value={editingCoupon.partnerName || ''}
          onChange={e => setEditingCoupon(prev => ({ ...prev, partnerName: e.target.value }))}
          className={inputStyle}
          placeholder="Nome do parceiro (ex: iFood, Uber)"
        />
      </div>
      <ImageUpload
        label="Logo do Parceiro"
        subtitle="Logo pequeno do parceiro (opcional)"
        imageUrl={editingCoupon.partnerLogo || undefined}
        onUpload={(url) => setEditingCoupon(prev => ({ ...prev, partnerLogo: url }))}
        onRemove={() => setEditingCoupon(prev => ({ ...prev, partnerLogo: undefined }))}
        aspectRatio="1:1"
        maxSize={5}
      />
      <div>
        <label className="block text-sm text-z-secundario mb-1">Descrição</label>
        <textarea aria-label="Descrição"
          value={editingCoupon.description || ''}
          onChange={e => setEditingCoupon(prev => ({ ...prev, description: e.target.value }))}
          className={`${inputStyle} h-24 resize-none`}
          placeholder="Texto de marketing ou informações do parceiro"
        />
      </div>
      <div>
        <label className="block text-sm text-z-secundario mb-1">Limite de Uso</label>
        <input aria-label="Limite de Uso"
          type="number"
          min="1"
          value={editingCoupon.usageLimit || ''}
          onChange={e => setEditingCoupon(prev => ({ ...prev, usageLimit: parseInt(e.target.value) || 0 }))}
          className={inputStyle}
        />
      </div>
      <div>
        <label className="block text-sm text-z-secundario mb-1">Válido até</label>
        <input aria-label="Válido até"
          type="date"
          value={diaDe(editingCoupon.expiresAt)}
          onChange={e => setEditingCoupon(prev => ({ ...prev, expiresAt: e.target.value }))}
          className={inputStyle}
        />
      </div>
      <div className="flex items-center gap-2">
        <input
          type="checkbox"
          id="coupon-active"
          checked={editingCoupon.active || false}
          onChange={e => setEditingCoupon(prev => ({ ...prev, active: e.target.checked }))}
          className="w-4 h-4"
        />
        <label htmlFor="coupon-active" className="text-sm text-z-secundario">Ativo</label>
      </div>
      <Button onClick={handleSaveCoupon} isLoading={salvando} className="w-full">
        <Save size={18} /> Salvar Cupom
      </Button>
    </div>
  </div>
</div>
)}

{/* Status Scheduling Modal */}
{isStatusModalOpen && (
<div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto">
  <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6 shadow-2xl my-8 max-h-[90vh] overflow-y-auto">
    <div className="flex justify-between items-center mb-6">
      <h3 className="text-lg font-bold text-acento-ouro">Agendar Status WhatsApp</h3>
      <button onClick={() => setIsStatusModalOpen(false)}><X className="text-z-apagado hover:text-tinta" /></button>
    </div>
    <div className="space-y-4">
      {/* Image Upload Component */}
      <ImageUpload
        label="Imagem do Status *"
        subtitle="Envie uma imagem ou vídeo para o status do WhatsApp"
        imageUrl={newStatus.imageUrl}
        onUpload={(url) => setNewStatus(p => ({ ...p, imageUrl: url }))}
        onRemove={() => setNewStatus(p => ({ ...p, imageUrl: '' }))}
        maxSize={10}
        aspectRatio="9:16"
      />

      <div>
        <label className="block text-sm text-z-secundario mb-1">Legenda</label>
        <textarea value={newStatus.caption} onChange={e => setNewStatus(p => ({ ...p, caption: e.target.value }))}
          placeholder="Texto do status..." rows={3} className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-sm" />
      </div>

      {/* AI Caption Generator - visible when image is uploaded */}
      {newStatus.imageUrl && (
        <AIGenerateCaption
          imageBase64={newStatus.imageUrl}
          onCaptionGenerated={(caption) => setNewStatus(p => ({ ...p, caption }))}
        />
      )}
      <div>
        <label className="block text-sm text-z-secundario mb-1">Data/Hora do Agendamento</label>
        <input type="datetime-local" value={newStatus.scheduledAt} onChange={e => setNewStatus(p => ({ ...p, scheduledAt: e.target.value }))}
          className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-sm" />
        <p className="text-xs text-z-sutil mt-1">Deixe vazio para postar imediatamente</p>
      </div>
      {/* Recurrence scheduling */}
      <div>
        <label className="block text-sm text-z-secundario mb-1">
          <Repeat size={14} className="inline mr-1" />
          Recorrência
        </label>
        <select
          value={newStatus.recurrenceType}
          onChange={e => setNewStatus(p => ({ ...p, recurrenceType: e.target.value as 'once' | 'daily' | 'weekly' | 'monthly' }))}
          className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-sm focus:border-acento-foco outline-none transition-colors"
        >
          <option value="once">Apenas uma vez</option>
          <option value="daily">Diariamente</option>
          <option value="weekly">Semanalmente</option>
          <option value="monthly">Mensalmente</option>
        </select>
      </div>
      {newStatus.recurrenceType !== 'once' && (
        <div>
          <label className="block text-sm text-z-secundario mb-1">Repetir quantas vezes?</label>
          <input
            type="number"
            min="2"
            max="90"
            value={newStatus.recurrenceCount}
            onChange={e => setNewStatus(p => ({ ...p, recurrenceCount: Math.max(2, parseInt(e.target.value) || 2) }))}
            className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta text-sm focus:border-acento-foco outline-none transition-colors"
          />
          <p className="text-xs text-z-sutil mt-1">
            {newStatus.recurrenceType === 'daily' && `Será postado por ${newStatus.recurrenceCount} dias consecutivos`}
            {newStatus.recurrenceType === 'weekly' && `Será postado por ${newStatus.recurrenceCount} semanas`}
            {newStatus.recurrenceType === 'monthly' && `Será postado por ${newStatus.recurrenceCount} meses`}
          </p>
        </div>
      )}
      <Button onClick={handleScheduleStatus} className="w-full">
        <Camera size={18} /> {newStatus.recurrenceType !== 'once' && newStatus.recurrenceCount > 1 ? `Agendar ${newStatus.recurrenceCount} Status` : 'Agendar Status'}
      </Button>
    </div>
  </div>
</div>
)}
</div>
);
};

export default CommunicationHub;
