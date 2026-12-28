import React, { useState, useEffect } from 'react';
import {
  Users, Filter, Search, Tag, Calendar, Mail, Phone, Eye, Trash2,
  Download, RefreshCw, CheckCircle2, Clock, XCircle, TrendingUp,
  DollarSign, Target, Award, AlertCircle, Star, Zap, BarChart3
} from 'lucide-react';
import { apiService } from '../../services/apiService';
import { api } from '../../services/apiClient';

interface Lead {
  id: string;
  name: string;
  email: string;
  phone: string;
  hasExperience: boolean;
  experienceLevel?: string;
  hasCapital: boolean;
  capitalAmount?: string;
  wantsToLearn: boolean;
  learningInterest?: string;
  hasTime: boolean;
  timeAvailability?: string;
  wantsPartnership: boolean;
  partnershipType?: string;
  tags: string[];
  status: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export const QualificationLeadsAdmin: React.FC = () => {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  const availableTags = [
    'TAG_EXPERIENCIA',
    'TAG_INICIANTE',
    'TAG_AVANCADO',
    'TAG_CAPITAL',
    'TAG_INVESTIDOR_ALTO',
    'TAG_INVESTIDOR_MEDIO',
    'TAG_APRENDIZADO',
    'TAG_CURSO',
    'TAG_MENTORIA_ONLINE',
    'TAG_MENTORIA_PRESENCIAL',
    'TAG_DISPONIBILIDADE',
    'TAG_TEMPO_INTEGRAL',
    'TAG_PARCERIA',
    'TAG_INVESTIDOR',
    'TAG_OPERACIONAL',
    'TAG_CORRESPONDENTE'
  ];

  useEffect(() => {
    loadLeads();
  }, [statusFilter, tagFilter]);

  const loadLeads = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (statusFilter) params.status = statusFilter;
      if (tagFilter) params.tags = tagFilter;
      if (searchTerm) params.search = searchTerm;

      const { data: response } = await api.get('/qualification-leads');
      const leads = Array.isArray(response) ? response : (response as any)?.leads || [];
      setLeads(leads);
    } catch (error) {
      console.error('Erro ao carregar leads:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateLeadStatus = async (leadId: string, status: string) => {
    try {
      await apiService.patch(`/qualification-leads/${leadId}`, { status });
      loadLeads();
    } catch (error) {
      console.error('Erro ao atualizar status:', error);
    }
  };

  const deleteLead = async (leadId: string) => {
    if (!confirm('Tem certeza que deseja excluir este lead?')) return;

    try {
      await apiService.delete(`/qualification-leads/${leadId}`);
      loadLeads();
    } catch (error) {
      console.error('Erro ao deletar lead:', error);
    }
  };

  const exportToCSV = () => {
    const headers = ['Nome', 'Email', 'Telefone', 'Tags', 'Status', 'Data'];
    const rows = leads.map(lead => [
      lead.name,
      lead.email,
      lead.phone,
      lead.tags.join(', '),
      lead.status,
      new Date(lead.createdAt).toLocaleDateString('pt-BR')
    ]);

    const csv = [headers, ...rows].map(row => row.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leads-qualificacao-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'NEW':
        return <Clock className="text-sinal-blue-500" size={18} />;
      case 'CONTACTED':
        return <CheckCircle2 className="text-sinal-green-500" size={18} />;
      case 'QUALIFIED':
        return <CheckCircle2 className="text-acento-marca" size={18} />;
      case 'REJECTED':
        return <XCircle className="text-sinal-red-500" size={18} />;
      default:
        return <Clock className="text-z-apagado" size={18} />;
    }
  };

  const getStatusLabel = (status: string) => {
    const labels: any = {
      NEW: 'Novo',
      CONTACTED: 'Contatado',
      QUALIFIED: 'Qualificado',
      REJECTED: 'Rejeitado'
    };
    return labels[status] || status;
  };

  // Calcular score do lead (0-100)
  const calculateLeadScore = (lead: Lead): number => {
    let score = 0;

    // Experiência (30 pontos)
    if (lead.hasExperience) {
      score += 15;
      if (lead.experienceLevel === 'avancado') score += 15;
      else if (lead.experienceLevel === 'intermediario') score += 10;
      else score += 5;
    }

    // Capital (40 pontos)
    if (lead.hasCapital) {
      score += 10;
      if (lead.capitalAmount === 'acima_100k') score += 30;
      else if (lead.capitalAmount === '50k_100k') score += 20;
      else if (lead.capitalAmount === '10k_50k') score += 15;
      else score += 10;
    }

    // Parceria (20 pontos)
    if (lead.wantsPartnership) {
      score += 10;
      if (lead.partnershipType === 'investidor') score += 10;
      else if (lead.partnershipType === 'operacional') score += 7;
      else score += 5;
    }

    // Disponibilidade (10 pontos)
    if (lead.hasTime) {
      score += 5;
      if (lead.timeAvailability === 'integral') score += 5;
      else if (lead.timeAvailability === 'parcial') score += 3;
    }

    return Math.min(score, 100);
  };

  // Classificar lead por score
  const getScoreCategory = (score: number): { label: string; color: string; icon: any } => {
    if (score >= 80) return { label: 'HOT 🔥', color: 'text-sinal-red-500', icon: Zap };
    if (score >= 60) return { label: 'QUENTE', color: 'text-sinal-orange-500', icon: TrendingUp };
    if (score >= 40) return { label: 'MORNO', color: 'text-sinal-yellow-500', icon: Target };
    return { label: 'FRIO', color: 'text-sinal-blue-500', icon: AlertCircle };
  };

  // Calcular métricas do dashboard
  const calculateMetrics = () => {
    const total = leads.length;
    const newLeads = leads.filter(l => l.status === 'NEW').length;
    const contacted = leads.filter(l => l.status === 'CONTACTED').length;
    const qualified = leads.filter(l => l.status === 'QUALIFIED').length;
    const rejected = leads.filter(l => l.status === 'REJECTED').length;

    const hotLeads = leads.filter(l => calculateLeadScore(l) >= 80).length;
    const withCapital = leads.filter(l => l.hasCapital).length;
    const highCapital = leads.filter(l => l.capitalAmount === 'acima_100k' || l.capitalAmount === '50k_100k').length;
    const wantPartnership = leads.filter(l => l.wantsPartnership).length;

    const conversionRate = total > 0 ? ((qualified / total) * 100).toFixed(1) : '0';
    const avgScore = total > 0 ? (leads.reduce((sum, l) => sum + calculateLeadScore(l), 0) / total).toFixed(0) : '0';

    return {
      total,
      newLeads,
      contacted,
      qualified,
      rejected,
      hotLeads,
      withCapital,
      highCapital,
      wantPartnership,
      conversionRate,
      avgScore
    };
  };

  const metrics = calculateMetrics();

  // Análise de tags mais comuns
  const getTopTags = () => {
    const tagCount: Record<string, number> = {};
    leads.forEach(lead => {
      lead.tags.forEach(tag => {
        tagCount[tag] = (tagCount[tag] || 0) + 1;
      });
    });
    return Object.entries(tagCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  };

  const topTags = getTopTags();

  const filteredLeads = leads.filter(lead => {
    if (searchTerm) {
      const search = searchTerm.toLowerCase();
      return (
        lead.name.toLowerCase().includes(search) ||
        lead.email.toLowerCase().includes(search) ||
        lead.phone.includes(search)
      );
    }
    return true;
  });

  return (
    <div data-ui="module" className="p-6 space-y-6">
      {/* Header */}
      <div data-ui="page-heading" className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-tinta flex items-center gap-3">
            <Users className="text-acento-marca" />
            Leads de Qualificação
          </h1>
          <p className="text-z-secundario mt-1">
            {filteredLeads.length} lead{filteredLeads.length !== 1 ? 's' : ''} encontrado{filteredLeads.length !== 1 ? 's' : ''}
          </p>
        </div>

        <div data-tb-tour="admin.qualificacao.acoes" className="flex items-center gap-3">
          <button
            onClick={loadLeads}
            className="px-4 py-2 bg-z-apoio hover:bg-z-trilho text-tinta rounded-lg transition-colors flex items-center gap-2"
          >
            <RefreshCw size={18} />
            Atualizar
          </button>
          <button
            onClick={exportToCSV}
            className="px-4 py-2 bg-acento hover:bg-acento-b5952f text-base-sobre-destaque font-medium rounded-lg transition-colors flex items-center gap-2"
          >
            <Download size={18} />
            Exportar CSV
          </button>
        </div>
      </div>

      {/* Dashboard de Métricas */}
      <div data-tb-tour="admin.qualificacao.totais" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total de Leads */}
        <div className="bg-gradient-to-br from-sinal-blue-900/30 to-sinal-blue-800/20 border border-sinal-blue-700/50 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <Users className="text-sinal-blue-400" size={24} />
            <span className="text-2xl font-bold text-tinta">{metrics.total}</span>
          </div>
          <p className="text-sm text-z-tinta-300">Total de Leads</p>
          <p className="text-xs text-z-apagado mt-1">Score médio: {metrics.avgScore}/100</p>
        </div>

        {/* Leads HOT */}
        <div className="bg-gradient-to-br from-sinal-red-900/30 to-sinal-red-800/20 border border-sinal-red-700/50 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <Zap className="text-sinal-red-400" size={24} />
            <span className="text-2xl font-bold text-tinta">{metrics.hotLeads}</span>
          </div>
          <p className="text-sm text-z-tinta-300">Leads HOT 🔥</p>
          <p className="text-xs text-z-apagado mt-1">Score ≥ 80 pontos</p>
        </div>

        {/* Com Capital Alto */}
        <div className="bg-gradient-to-br from-sinal-green-900/30 to-sinal-green-800/20 border border-sinal-green-700/50 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <DollarSign className="text-sinal-green-400" size={24} />
            <span className="text-2xl font-bold text-tinta">{metrics.highCapital}</span>
          </div>
          <p className="text-sm text-z-tinta-300">Capital Alto</p>
          <p className="text-xs text-z-apagado mt-1">≥ R$ 50k disponível</p>
        </div>

        {/* Taxa de Conversão */}
        <div className="bg-gradient-to-br from-acento-ouro/30 to-acento-ouro-b5952f/20 border border-acento-ouro/50 rounded-lg p-4">
          <div className="flex items-center justify-between mb-2">
            <Target className="text-acento-marca" size={24} />
            <span className="text-2xl font-bold text-tinta">{metrics.conversionRate}%</span>
          </div>
          <p className="text-sm text-z-tinta-300">Taxa de Conversão</p>
          <p className="text-xs text-z-apagado mt-1">{metrics.qualified} qualificados</p>
        </div>
      </div>

      {/* Análise por Status */}
      <div data-tb-tour="admin.qualificacao.distribuicao" className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Status Distribution */}
        <div className="bg-z-cartao border border-z-divisoria rounded-lg p-6">
          <h3 className="text-lg font-semibold text-tinta mb-4 flex items-center gap-2">
            <BarChart3 className="text-acento-marca" size={20} />
            Distribuição por Status
          </h3>
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm text-z-secundario">Novos</span>
                <span className="text-sm font-medium text-tinta">{metrics.newLeads}</span>
              </div>
              <div className="w-full bg-z-apoio rounded-full h-2">
                <div
                  className="bg-sinal-blue-500 h-2 rounded-full transition-all"
                  style={{ width: `${metrics.total > 0 ? (metrics.newLeads / metrics.total) * 100 : 0}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm text-z-secundario">Contatados</span>
                <span className="text-sm font-medium text-tinta">{metrics.contacted}</span>
              </div>
              <div className="w-full bg-z-apoio rounded-full h-2">
                <div
                  className="bg-sinal-green-500 h-2 rounded-full transition-all"
                  style={{ width: `${metrics.total > 0 ? (metrics.contacted / metrics.total) * 100 : 0}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm text-z-secundario">Qualificados</span>
                <span className="text-sm font-medium text-tinta">{metrics.qualified}</span>
              </div>
              <div className="w-full bg-z-apoio rounded-full h-2">
                <div
                  className="bg-acento h-2 rounded-full transition-all"
                  style={{ width: `${metrics.total > 0 ? (metrics.qualified / metrics.total) * 100 : 0}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm text-z-secundario">Rejeitados</span>
                <span className="text-sm font-medium text-tinta">{metrics.rejected}</span>
              </div>
              <div className="w-full bg-z-apoio rounded-full h-2">
                <div
                  className="bg-sinal-red-500 h-2 rounded-full transition-all"
                  style={{ width: `${metrics.total > 0 ? (metrics.rejected / metrics.total) * 100 : 0}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Top Tags */}
        <div className="bg-z-cartao border border-z-divisoria rounded-lg p-6">
          <h3 className="text-lg font-semibold text-tinta mb-4 flex items-center gap-2">
            <Tag className="text-acento-marca" size={20} />
            Tags Mais Comuns
          </h3>
          <div className="space-y-3">
            {topTags.map(([tag, count]) => (
              <div key={tag}>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-sm text-z-secundario">{tag.replace('TAG_', '')}</span>
                  <span className="text-sm font-medium text-tinta">{count}</span>
                </div>
                <div className="w-full bg-z-apoio rounded-full h-2">
                  <div
                    className="bg-acento h-2 rounded-full transition-all"
                    style={{ width: `${metrics.total > 0 ? (count / metrics.total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Insights e Recomendações */}
      <div className="bg-gradient-to-r from-acento-ouro/10 to-transparent border border-acento-ouro/30 rounded-lg p-6">
        <h3 className="text-lg font-semibold text-tinta mb-4 flex items-center gap-2">
          <Award className="text-acento-marca" size={20} />
          Insights e Recomendações
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-z-cartao/50 rounded-lg p-4">
            <p className="text-sm text-z-secundario mb-2">🎯 Prioridade Alta</p>
            <p className="text-tinta font-medium">{metrics.hotLeads} leads HOT</p>
            <p className="text-xs text-z-apagado mt-1">Contatar imediatamente</p>
          </div>
          <div className="bg-z-cartao/50 rounded-lg p-4">
            <p className="text-sm text-z-secundario mb-2">💰 Potencial Investidor</p>
            <p className="text-tinta font-medium">{metrics.highCapital} leads</p>
            <p className="text-xs text-z-apagado mt-1">Capital ≥ R$ 50k</p>
          </div>
          <div className="bg-z-cartao/50 rounded-lg p-4">
            <p className="text-sm text-z-secundario mb-2">🤝 Quer Parceria</p>
            <p className="text-tinta font-medium">{metrics.wantPartnership} leads</p>
            <p className="text-xs text-z-apagado mt-1">Interessados em parceria</p>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div data-tb-tour="admin.qualificacao.filtros" className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" size={18} />
          <input
            type="text"
            placeholder="Buscar por nome, email ou telefone..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadLeads()}
            className="w-full pl-10 pr-4 py-2 bg-z-cartao border border-z-campo-800 rounded-lg text-tinta focus:outline-none focus:border-acento-foco"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-4 py-2 bg-z-cartao border border-z-campo-800 rounded-lg text-tinta focus:outline-none focus:border-acento-foco"
        >
          <option value="">Todos os status</option>
          <option value="NEW">Novo</option>
          <option value="CONTACTED">Contatado</option>
          <option value="QUALIFIED">Qualificado</option>
          <option value="REJECTED">Rejeitado</option>
        </select>

        <select
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="px-4 py-2 bg-z-cartao border border-z-campo-800 rounded-lg text-tinta focus:outline-none focus:border-acento-foco"
        >
          <option value="">Todas as tags</option>
          {availableTags.map(tag => (
            <option key={tag} value={tag}>{tag}</option>
          ))}
        </select>

        <button
          onClick={() => {
            setSearchTerm('');
            setStatusFilter('');
            setTagFilter('');
            loadLeads();
          }}
          className="px-4 py-2 bg-z-apoio hover:bg-z-trilho text-tinta rounded-lg transition-colors"
        >
          Limpar filtros
        </button>
      </div>

      {/* Leads Table */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <RefreshCw className="animate-spin text-acento-marca" size={32} />
        </div>
      ) : (
        <div data-tb-tour="admin.qualificacao.lista" className="bg-z-cartao rounded-lg border border-z-divisoria overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-z-apoio">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-z-secundario uppercase tracking-wider">
                    Lead
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-z-secundario uppercase tracking-wider">
                    Contato
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-z-secundario uppercase tracking-wider">
                    Tags
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-z-secundario uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-z-secundario uppercase tracking-wider">
                    Data
                  </th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-z-secundario uppercase tracking-wider">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-z-divisoria">
                {filteredLeads.map(lead => {
                  const score = calculateLeadScore(lead);
                  const scoreCategory = getScoreCategory(score);
                  const ScoreIcon = scoreCategory.icon;

                  return (
                  <tr key={lead.id} className="hover:bg-z-apoio/50 transition-colors">
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className={`flex items-center justify-center w-12 h-12 rounded-full ${score >= 80 ? 'bg-sinal-red-900/30' : score >= 60 ? 'bg-sinal-orange-900/30' : score >= 40 ? 'bg-sinal-yellow-900/30' : 'bg-sinal-blue-900/30'}`}>
                          <ScoreIcon className={scoreCategory.color} size={20} />
                        </div>
                        <div>
                          <div className="font-medium text-tinta">{lead.name}</div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className={`text-xs font-bold ${scoreCategory.color}`}>
                              {scoreCategory.label}
                            </span>
                            <span className="text-xs text-z-apagado">Score: {score}/100</span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col gap-1 text-sm">
                        <div className="flex items-center gap-2 text-z-secundario">
                          <Mail size={14} />
                          {lead.email}
                        </div>
                        <div className="flex items-center gap-2 text-z-secundario">
                          <Phone size={14} />
                          {lead.phone}
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap gap-1">
                        {lead.tags.slice(0, 3).map(tag => (
                          <span
                            key={tag}
                            className="px-2 py-1 bg-acento-ouro/20 text-acento-ouro text-xs rounded-full"
                          >
                            {tag.replace('TAG_', '')}
                          </span>
                        ))}
                        {lead.tags.length > 3 && (
                          <span className="px-2 py-1 bg-z-apoio text-z-secundario text-xs rounded-full">
                            +{lead.tags.length - 3}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        {getStatusIcon(lead.status)}
                        <span className="text-sm text-z-tinta-300">{getStatusLabel(lead.status)}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-z-secundario">
                      {new Date(lead.createdAt).toLocaleDateString('pt-BR')}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => setSelectedLead(lead)}
                          className="p-2 hover:bg-z-trilho rounded-lg transition-colors"
                          title="Ver detalhes"
                        >
                          <Eye size={18} className="text-z-secundario" />
                        </button>
                        <button
                          onClick={() => deleteLead(lead.id)}
                          className="p-2 hover:bg-sinal-red-900/20 rounded-lg transition-colors"
                          title="Excluir"
                        >
                          <Trash2 size={18} className="text-sinal-red-500" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
                })}
              </tbody>
            </table>
          </div>

          {filteredLeads.length === 0 && (
            <div className="text-center py-12 text-z-apagado">
              Nenhum lead encontrado
            </div>
          )}
        </div>
      )}

      {/* Lead Detail Modal */}
      {selectedLead && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-6">
          <div className="bg-z-cartao rounded-lg border border-z-divisoria max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-z-divisoria flex items-center justify-between">
              <h2 className="text-xl font-bold text-tinta">Detalhes do Lead</h2>
              <button
                onClick={() => setSelectedLead(null)}
                className="p-2 hover:bg-z-apoio rounded-lg transition-colors"
              >
                <XCircle className="text-z-secundario" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Informações Básicas */}
              <div>
                <h3 className="text-lg font-semibold text-tinta mb-3">Informações Básicas</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-z-secundario">Nome:</span>
                    <span className="text-tinta font-medium">{selectedLead.name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-z-secundario">Email:</span>
                    <span className="text-tinta">{selectedLead.email}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-z-secundario">Telefone:</span>
                    <span className="text-tinta">{selectedLead.phone}</span>
                  </div>
                </div>
              </div>

              {/* Perfil */}
              <div>
                <h3 className="text-lg font-semibold text-tinta mb-3">Perfil</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-z-secundario">Experiência:</span>
                    <span className="text-tinta">
                      {selectedLead.hasExperience ? `Sim (${selectedLead.experienceLevel})` : 'Não'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-z-secundario">Capital:</span>
                    <span className="text-tinta">
                      {selectedLead.hasCapital ? `Sim (${selectedLead.capitalAmount})` : 'Não'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-z-secundario">Quer aprender:</span>
                    <span className="text-tinta">
                      {selectedLead.wantsToLearn ? `Sim (${selectedLead.learningInterest})` : 'Não'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-z-secundario">Disponibilidade:</span>
                    <span className="text-tinta">
                      {selectedLead.hasTime ? selectedLead.timeAvailability : 'Limitada'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-z-secundario">Parceria:</span>
                    <span className="text-tinta">
                      {selectedLead.wantsPartnership ? `Sim (${selectedLead.partnershipType})` : 'Não'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Tags */}
              <div>
                <h3 className="text-lg font-semibold text-tinta mb-3">Tags</h3>
                <div className="flex flex-wrap gap-2">
                  {selectedLead.tags.map(tag => (
                    <span
                      key={tag}
                      className="px-3 py-1 bg-acento-ouro/20 text-acento-ouro text-sm rounded-full"
                    >
                      {tag.replace('TAG_', '')}
                    </span>
                  ))}
                </div>
              </div>

              {/* Status */}
              <div>
                <h3 className="text-lg font-semibold text-tinta mb-3">Alterar Status</h3>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => {
                      updateLeadStatus(selectedLead.id, 'CONTACTED');
                      setSelectedLead(null);
                    }}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
                  >
                    Contatado
                  </button>
                  <button
                    onClick={() => {
                      updateLeadStatus(selectedLead.id, 'QUALIFIED');
                      setSelectedLead(null);
                    }}
                    className="px-4 py-2 bg-sinal-green-600 hover:bg-sinal-green-700 text-white rounded-lg transition-colors"
                  >
                    Qualificado
                  </button>
                  <button
                    onClick={() => {
                      updateLeadStatus(selectedLead.id, 'REJECTED');
                      setSelectedLead(null);
                    }}
                    className="px-4 py-2 bg-sinal-red-600 hover:bg-sinal-red-700 text-white rounded-lg transition-colors"
                  >
                    Rejeitado
                  </button>
                  <button
                    onClick={() => {
                      updateLeadStatus(selectedLead.id, 'NEW');
                      setSelectedLead(null);
                    }}
                    className="px-4 py-2 bg-z-trilho hover:bg-z-trilho-forte text-tinta rounded-lg transition-colors"
                  >
                    Novo
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
