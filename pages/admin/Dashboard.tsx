
import { telaSobDemanda } from '../../services/versao';
import React, { useState, useEffect, useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line } from 'recharts';
import { DollarSign, Users, AlertTriangle, TrendingUp, Check, X, Maximize, Layers, Activity, BarChart3, LayoutGrid, Clock, Zap, Target, Timer } from 'lucide-react';
import { Button } from '../../components/Button';
import { apiService } from '../../services/apiService';
import { whatsappService } from '../../services/whatsappService';
import { notificationService } from '../../services/notificationService';
import { LoanRequest, LoanStatus } from '../../types';
import { useToast } from '../../components/Toast';
import { ImageViewer } from '../../components/ImageViewer';
import { AdvancedKPIs, Meses } from '../../components/AdvancedKPIs';
import { TodayFinancialDashboard } from '../../components/TodayFinancialDashboard';
import { cartao, corpo, evento, mostrar, reais, type Origem, type Registro } from '../../components/admin/investigacao/loja';
import { useIndicadores, useVivo } from '../../components/admin/investigacao/useIndicadores';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';
import { AtualizadoEm } from '../../components/admin/investigacao/AtualizadoEm';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays } from 'lucide-react';
import { ParteIndisponivel, Protegido } from '../../components/admin/operacao/Protegido';
import { useCapacidades } from '../../services/operacao360';

const CentralDoDia = telaSobDemanda(() => import('../../components/admin/operacao/CentralDoDia').then(m => ({ default: m.CentralDoDia })));

const MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const PADRAO = ['credito_aprovado', 'contratos_ativos', 'contratos_atrasados', 'vencido', 'pedidos_pendentes', 'contrapropostas', 'contrapropostas_aceitas', 'contrapropostas_taxa', 'contrapropostas_aguardando', 'contrapropostas_valor', 'contrapropostas_pedido'];

/** Central do dia (Operação 360) no lugar do painel, só quando liberada pelo servidor. O painel original não monta por baixo. */
export const Dashboard: React.FC = () => {
  const { central } = useCapacidades();
  const [params, setParams] = useSearchParams();
  if (central && params.get('vista') === 'central') return <Protegido espera={<div className="min-h-screen bg-base-fundo" />} falha={<div className="space-y-3 p-4 md:p-8"><ParteIndisponivel /><Button onClick={() => setParams({})}>Voltar ao painel</Button></div>}><CentralDoDia onVoltar={() => setParams({})} /></Protegido>;
  return <Painel onCentral={central ? () => setParams({ vista: 'central' }) : undefined} />;
};

const Painel: React.FC<{ onCentral?: () => void }> = ({ onCentral }) => {
  const { addToast } = useToast();
  const [allRequests, setAllRequests] = useState<LoanRequest[]>([]);
  const [selectedRequest, setSelectedRequest] = useState<LoanRequest | null>(null);
  const [processing, setProcessing] = useState<string | null>(null);
  const [viewingImage, setViewingImage] = useState<{ urls: string[]; title: string } | null>(null);
  const [viewMode, setViewMode] = useState<'standard' | 'advanced'>('advanced');
  const [counterOfferStats, setCounterOfferStats] = useState<any>(null);
  const [recentOffers, setRecentOffers] = useState<any[]>([]);
  const padrao = viewMode === 'standard';
  const q = useIndicadores(PADRAO), mes = useIndicadores(['a_receber'], { periodo: 'mes' });
  const serie = useVivo<{ corte: string; pontos: any[] }>(padrao ? '/indicadores/serie?ids=capital_liberado,clientes_cadastrados&passo=mes&periodo=ano' : null);

  useEffect(() => {
    loadData();
    // Registrar Push Notifications para admin
    import('../../services/webPushService').then(({ webPushService }) => {
      webPushService.subscribe();
    }).catch(() => {});
  }, []);

  const loadData = async () => {
    setAllRequests(await apiService.getRequests());

    // Load counteroffer analytics
    try {
      const analytics = await apiService.getCounterOfferAnalytics();
      if (analytics?.success) { setCounterOfferStats(analytics.analytics); setRecentOffers(analytics.recentOffers || []); }
    } catch {}
  };

  // Derived data
  const pendingRequests = useMemo(() =>
    allRequests.filter(r => r.status === LoanStatus.PENDING),
    [allRequests]
  );

  const pontos = (serie.dados?.pontos || []).map(p => ({ ...p, name: MONTH_NAMES[+p.dia.slice(5, 7) - 1] }));
  const v = (id: string) => { const i = q.i(id); return i ? mostrar(i.valor, i.unidade) : '...'; };
  const doMes = (indicador: string, d: string): Origem => ({ indicador, filtro: { de: d, ate: `${d.slice(0, 8)}${new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate()}` } });
  const aceitas: Registro[] = recentOffers.filter(o => o.counterOfferAccepted && o.approvedAt && o.counterOfferAcceptedAt).map(o => ({ id: o.id, titulo: o.clientName || 'Sem nome', detalhe: `aceite em ${Math.round((+new Date(o.counterOfferAcceptedAt) - +new Date(o.approvedAt)) / 36e5 * 10) / 10} h`, quando: o.counterOfferAcceptedAt, situacao: o.status, evento: { familia: 'pedidos', id: o.id } }));

  // Activity feed - last 10 requests of any status
  const recentActivity = useMemo(() => {
    return allRequests.slice(0, 10).map(r => {
      let type: 'success' | 'warning' | 'info' = 'info';
      let title = '';
      if (r.status === LoanStatus.APPROVED || r.status === LoanStatus.PAID) {
        type = 'success';
        title = 'Aprovado';
      } else if (r.status === LoanStatus.REJECTED) {
        type = 'warning';
        title = 'Reprovado';
      } else if (r.status === LoanStatus.DEFAULTED) {
        type = 'warning';
        title = 'Inadimplente';
      } else {
        type = 'info';
        title = 'Nova solicitação';
      }
      const dateObj = new Date(r.date);
      const now = new Date();
      const diffMs = now.getTime() - dateObj.getTime();
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
      let timeAgo = '';
      if (diffHours < 1) timeAgo = 'Agora';
      else if (diffHours < 24) timeAgo = `${diffHours}h atrás`;
      else timeAgo = `${diffDays}d atrás`;

      return { id: r.id, title, desc: `${r.clientName} - R$ ${r.amount.toLocaleString()}`, time: timeAgo, type };
    });
  }, [allRequests]);

  const handleApprove = async (id: string) => {
    setProcessing(id);
    await apiService.approveLoan(id);

    const req = allRequests.find(r => r.id === id);
    if (req && req.phone) {
      const msg = `Olá ${req.clientName.split(' ')[0]}! Parabéns 🦈\n\nSeu empréstimo de *R$ ${req.amount.toLocaleString()}* foi APROVADO!\n\nO valor já está disponível em sua carteira digital. Acesse o app para conferir.`;
      whatsappService.sendMessage(req.phone, msg).then(success => {
        if (success) console.log("Auto message sent");
      });
      notificationService.notifyLoanApproved(req.email, req.clientName, req.amount);
    }

    setProcessing(null);
    setSelectedRequest(null);
    loadData();
    addToast("Empréstimo Aprovado! Cliente notificado via WhatsApp.", 'success');
  };

  const handleReject = async (id: string) => {
    setProcessing(id);
    const req = allRequests.find(r => r.id === id);
    await apiService.rejectLoan(id);

    if (req) {
      notificationService.notifyLoanRejected(req.email, req.clientName);
    }

    setProcessing(null);
    setSelectedRequest(null);
    loadData();
    addToast("Solicitação Reprovada.", 'info');
  };

  const ensureArray = (src?: string | string[]): string[] => {
    if (!src) return [];
    if (Array.isArray(src)) return src;
    return [src];
  };

  return (
    <div data-tb-ctx={`admin.painel.${viewMode}`} data-ui="dashboard" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta">
      <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
        <h1 className="text-3xl font-bold text-acento-ouro">Visão Geral</h1>
        <div data-ui="dash-tools" className="flex items-center gap-3">
          {onCentral && <button type="button" onClick={onCentral} data-tb-tour="admin.painel.central" className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-acento-ouro/50 px-3 text-sm font-semibold text-acento-ouro hover:bg-acento-ouro/10"><CalendarDays size={16} aria-hidden="true" /> Central do dia</button>}
          <div data-tb-tour="admin.painel.modos" className="flex items-center bg-z-cartao border border-z-divisoria rounded-lg p-1">
            <button
              onClick={() => setViewMode('standard')}
              className={`flex items-center gap-2 px-3 py-2 rounded-md text-xs font-semibold transition-all ${viewMode === 'standard'
                ? 'bg-acento text-base-sobre-destaque'
                : 'text-z-secundario hover:text-tinta'
                }`}
            >
              <LayoutGrid size={14} /> Padrão
            </button>
            <button
              onClick={() => setViewMode('advanced')}
              className={`flex items-center gap-2 px-3 py-2 rounded-md text-xs font-semibold transition-all ${viewMode === 'advanced'
                ? 'bg-acento text-base-sobre-destaque'
                : 'text-z-secundario hover:text-tinta'
                }`}
            >
              <BarChart3 size={14} /> KPIs Avançados
            </button>
          </div>
          <div className="flex items-center gap-2 text-xs text-z-apagado bg-z-cartao border border-z-divisoria px-3 py-2 rounded-lg">
            <span className="w-2 h-2 rounded-full bg-sinal-green-500 animate-pulse"></span> Sistema Online
          </div>
        </div>
      </div>

      {/* Dashboard Operacional do Dia */}
      <div data-ui="operation" className="mb-8">
        <TodayFinancialDashboard />
      </div>

      {viewMode === 'advanced' ? (
        <AdvancedKPIs />
      ) : (
        <>
          <div data-ui="dash-grid" className="grid grid-cols-1 lg:grid-cols-4 gap-8">
            <div className="lg:col-span-3 space-y-8">
              {/* KPI Cards - Dados reais */}
              <div data-tb-tour="admin.painel.totais" data-ui="totals" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
                <KPICard title="Aprovado e não ativado" value={v('credito_aprovado')} icon={DollarSign} trend={`${q.i('credito_aprovado')?.quantidade ?? 0} pedido(s)`} detalhe={['admin.painel.credito_aprovado', q.origem('credito_aprovado')]} />
                <KPICard title="Contratos ativos" value={v('contratos_ativos')} icon={Users} trend={`${q.i('contratos_ativos')?.clientes ?? 0} cliente(s)`} detalhe={['admin.painel.contratos_ativos', q.origem('contratos_ativos')]} />
                <KPICard title="Contratos com parcela vencida" value={v('contratos_atrasados')} icon={AlertTriangle} trend={`${v('vencido')}, sem multa`} isBad={!!q.i('contratos_atrasados')?.valor} detalhe={['admin.painel.contratos_atrasados', q.origem('contratos_atrasados')]} />
                <KPICard title="A receber neste mês" value={mes.i('a_receber') ? mostrar(mes.i('a_receber')!.valor, 'dinheiro') : '...'} icon={TrendingUp} trend={`${mes.i('a_receber')?.quantidade ?? 0} parcela(s) em aberto`} detalhe={['admin.painel.a_receber', mes.origem('a_receber')]} />
              </div>
              <AtualizadoEm corte={q.dados?.corte} erro={q.erro || mes.erro || serie.erro} carregando={q.carregando} onAtualizar={() => { void q.atualizar(); void mes.atualizar(); void serie.atualizar(); void loadData(); }} className="-mt-4" />

              {/* Counteroffer Analytics Card */}
              {counterOfferStats && counterOfferStats.totalCounterOffers > 0 && (
                <div className="bg-gradient-to-r from-z-cartao to-z-cartao border border-sinal-orange-700/30 rounded-2xl p-6">
                  <h3 className="text-lg font-bold mb-4 flex items-center gap-2 text-sinal-orange-400">
                    <Target size={20} /> Analytics de Contrapropostas
                  </h3>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div {...cartao('admin.painel.proposta.enviadas', q.origem('contrapropostas'))} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                      <p className="text-xs text-z-apagado mb-1">Enviadas</p>
                      <p className="text-2xl font-bold text-tinta">{v('contrapropostas')}</p>
                    </div>
                    <div {...cartao('admin.painel.proposta.taxa', q.origem('contrapropostas_taxa'))} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                      <p className="text-xs text-z-apagado mb-1">Taxa de Aceite</p>
                      <p className="text-2xl font-bold text-sinal-green-400">{v('contrapropostas_taxa')}</p>
                      <p className="text-[10px] text-z-apagado">{v('contrapropostas_aceitas')} aceitas</p>
                    </div>
                    <div {...cartao('admin.painel.proposta.aguardando', q.origem('contrapropostas_aguardando'))} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                      <p className="text-xs text-z-apagado mb-1">Aguardando Aceite</p>
                      <p className="text-2xl font-bold text-sinal-orange-400">{v('contrapropostas_aguardando')}</p>
                    </div>
                    <div {...cartao('admin.painel.proposta.tempo', () => ({ titulo: 'Tempo médio até o aceite', valor: aceitas.length ? `${counterOfferStats.avgAcceptanceTimeHours} h` : 'Indisponível', definicao: 'Média entre a aprovação da proposta e o aceite do cliente.', fonte: 'Solicitações (GET /admin/counteroffer-analytics)', periodo: 'As 50 propostas mais recentes', aviso: aceitas.length ? undefined : 'Nenhum aceite com as duas datas registradas.', registros: aceitas }))} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                      <p className="text-xs text-z-apagado mb-1">Tempo médio até o aceite</p>
                      <p className="text-2xl font-bold text-tinta">{aceitas.length ? `${counterOfferStats.avgAcceptanceTimeHours} h` : 'Indisponível'}</p>
                      {counterOfferStats.fastAcceptCount > 0 && (
                        <p className="text-[10px] text-sinal-yellow-400 flex items-center gap-1">
                          <Zap size={10} /> {counterOfferStats.fastAcceptCount} aceites rápidos (&lt;1h)
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 mt-4">
                    <div className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                      <p className="text-xs text-z-apagado mb-1">Pedido e aprovado</p>
                      <div {...cartao('admin.painel.proposta.pedido', q.origem('contrapropostas_pedido'))} className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 text-sm"><span className="text-z-secundario">Pedido</span><b className="tabular-nums">{v('contrapropostas_pedido')}</b></div>
                      <div {...cartao('admin.painel.proposta.aprovado', q.origem('contrapropostas_valor'))} className="flex min-h-[44px] flex-wrap items-center justify-between gap-x-3 text-sm"><span className="text-z-secundario">Aprovado</span><b className="text-sinal-green-400 tabular-nums">{v('contrapropostas_valor')}</b></div>
                    </div>
                    <div className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                      <p className="text-xs text-z-apagado mb-2">Aceite por modalidade, 50 mais recentes</p>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(counterOfferStats.byProfile || {}).map(([profile, data]: [string, any]) => (
                          <span key={profile} {...cartao('admin.painel.proposta.modalidade', { indicador: 'contrapropostas', selecao: { modalidade: profile === 'N/A' ? 'Não informada' : profile } })} className="inline-flex min-h-[44px] items-center text-xs bg-z-cartao border border-z-borda rounded-full px-3">
                            {profile}: {data.rate}% ({data.accepted}/{data.total})
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Pending Loans Table */}
              <div data-tb-tour="admin.painel.solicitacoes" data-ui="requests-board" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                <h2 className="text-xl font-bold mb-6 flex items-center gap-2 text-tinta">
                  <AlertTriangle className="text-acento-marca" /> Solicitações Pendentes
                  {pendingRequests.length > 0 && (
                    <span className="text-xs bg-sinal-red-900/40 text-sinal-red-400 px-2 py-1 rounded-full ml-2">{pendingRequests.length}</span>
                  )}
                </h2>

                <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto -mx-6 md:mx-0 px-6 md:px-0">
                  <table className="w-full text-left min-w-[500px]">
                    <thead className="bg-z-poco-suave text-z-secundario text-sm uppercase tracking-wider">
                      <tr>
                        <th className="p-4 rounded-tl-xl">Cliente</th>
                        <th className="p-4">Valor</th>
                        <th className="p-4">Tipo</th>
                        <th className="p-4">Data</th>
                        <th className="p-4 rounded-tr-xl text-right">Ação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-z-divisoria text-sm">
                      {pendingRequests.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-8 text-center text-z-apagado">Nenhuma solicitação pendente no momento.</td>
                        </tr>
                      ) : (
                        pendingRequests.map((req) => (
                          <tr key={req.id} {...corpo('admin.painel.solicitacao', evento('pedidos', req.id, req.clientName))} className="hover:bg-z-apoio/50 transition-colors">
                            <td className="p-4 font-medium">
                              <div className="text-tinta">{req.clientName}</div>
                              <div className="text-xs text-z-apagado">{req.cpf}</div>
                            </td>
                            <td className="p-4 text-acento-ouro font-bold">R$ {req.amount.toLocaleString()}</td>
                            <td className="p-4">
                              <span className={`text-xs px-2 py-1 rounded-full font-semibold ${
                                req.profileType === 'GARANTIA' ? 'bg-sinal-purple-900/30 text-sinal-purple-400' :
                                req.profileType === 'MOTO' ? 'bg-sinal-blue-900/30 text-sinal-blue-400' :
                                req.profileType === 'AUTONOMO' ? 'bg-sinal-orange-900/30 text-sinal-orange-400' :
                                req.profileType === 'LIMPA_NOME' ? 'bg-sinal-cyan-900/30 text-sinal-cyan-400' :
                                'bg-z-apoio text-z-tinta-300'
                              }`}>
                                {req.profileType || 'CLT'}
                              </span>
                            </td>
                            <td className="p-4 text-z-secundario">{new Date(req.date).toLocaleDateString('pt-BR')}</td>
                            <td className="p-4 text-right whitespace-nowrap">
                              <VerDetalhes chave="admin.painel.solicitacao" origem={evento('pedidos', req.id, req.clientName)} rotulo={`solicitação de ${req.clientName}`} className="mr-2" />
                              <Button size="sm" onClick={() => setSelectedRequest(req)}>
                                Revisar
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Charts */}
              <div data-tb-tour="admin.painel.graficos" data-ui="charts" className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="bg-z-cartao border border-z-divisoria p-6 rounded-2xl">
                  <h3 className="text-lg font-semibold mb-6">Empréstimos liberados neste ano</h3>
                  <div className="h-[250px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={pontos}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" vertical={false} />
                        <XAxis dataKey="name" stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                        <YAxis stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} tickFormatter={(x) => x >= 100000 ? `${Math.round(x / 100000)}k` : String(x / 100)} />
                        <Tooltip
                          contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-fundo))', borderColor: 'rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                          formatter={(value: number) => [reais(value), 'Liberado']}
                        />
                        <Bar dataKey="capital_liberado" fill="rgb(var(--t-grafico-ouro))" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <Meses pontos={pontos} colunas={[['capital_liberado', 'Liberado']]} abrir={(c, d) => ['admin.painel.liberado_mes', doMes(c, d)]} />
                </div>

                <div className="bg-z-cartao border border-z-divisoria p-6 rounded-2xl">
                  <h3 className="text-lg font-semibold mb-6">Novos cadastros neste ano</h3>
                  <div className="h-[250px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={pontos}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" vertical={false} />
                        <XAxis dataKey="name" stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                        <YAxis stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} allowDecimals={false} />
                        <Tooltip
                          contentStyle={{ backgroundColor: 'rgb(var(--t-grafico-fundo))', borderColor: 'rgb(var(--t-grafico-grade))', borderRadius: '8px' }}
                          formatter={(value: number) => [value, 'Clientes']}
                        />
                        <Line type="monotone" dataKey="clientes_cadastrados" stroke="rgb(var(--t-grafico-ouro))" strokeWidth={2} dot={{ fill: 'rgb(var(--t-grafico-ouro))' }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <Meses pontos={pontos} dinheiro={false} colunas={[['clientes_cadastrados', 'Cadastros']]} abrir={(c, d) => ['admin.painel.cadastros_mes', doMes(c, d)]} />
                </div>
              </div>
            </div>

            {/* Sidebar - Activity Feed */}
            <div className="lg:col-span-1">
              <div data-tb-tour="admin.painel.atividade" data-ui="activity" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6 h-full">
                <h3 className="text-lg font-bold mb-6 flex items-center gap-2">
                  <Activity size={20} className="text-acento-marca" /> Feed de Atividade
                </h3>

                <div className="space-y-6 relative">
                  <div className="absolute left-[11px] top-2 bottom-2 w-0.5 bg-z-apoio"></div>

                  {recentActivity.length === 0 ? (
                    <div className="text-center py-8 text-z-apagado">
                      <Activity size={32} className="mx-auto mb-2 opacity-50" />
                      <p className="text-sm">Nenhuma atividade recente</p>
                    </div>
                  ) : (
                    recentActivity.map((act) => (
                      <ActivityItem key={act.id} id={act.id} title={act.title} desc={act.desc} time={act.time} type={act.type} />
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Review Modal */}
          {selectedRequest && (
            <div className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 p-0 md:p-4">
              <div className="bg-z-cartao border border-z-divisoria md:rounded-2xl w-full max-w-5xl h-full md:max-h-[90vh] overflow-hidden flex flex-col shadow-2xl animate-in fade-in zoom-in duration-200">
                <div className="flex justify-between items-center p-6 border-b border-z-divisoria bg-z-poco-suave">
                  <div>
                    <h2 className="text-2xl font-bold text-tinta flex items-center gap-2">
                      Análise
                      <span className="text-xs bg-sinal-yellow-900/30 text-sinal-yellow-500 px-2 py-1 rounded-full border border-sinal-yellow-700/30">PENDENTE</span>
                    </h2>
                    <p className="text-z-secundario text-sm mt-1">Solicitação: #{selectedRequest.id}</p>
                  </div>
                  <button onClick={() => setSelectedRequest(null)} className="p-2 hover:bg-z-apoio rounded-full text-z-apagado hover:text-tinta transition-colors">
                    <X size={24} />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-8">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <InfoBox id={selectedRequest.id} label="Cliente" value={selectedRequest.clientName} />
                    <InfoBox id={selectedRequest.id} label="CPF" value={selectedRequest.cpf} />
                    <InfoBox id={selectedRequest.id} label="Valor Solicitado" value={`R$ ${selectedRequest.amount.toLocaleString()}`} highlight />
                    <InfoBox id={selectedRequest.id} label="Tipo" value={selectedRequest.profileType || 'CLT'} />
                  </div>

                  <div className="space-y-4">
                    <h3 className="text-acento-ouro font-bold text-lg border-b border-z-divisoria pb-2">Documentação Enviada</h3>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <DocCard
                        title="Selfie (Prova de Vida)"
                        urls={ensureArray(selectedRequest.documents?.selfieUrl)}
                        onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.selfieUrl), title: "Selfie" })}
                      />
                      <DocCard
                        title="RG/CNH (Frente)"
                        urls={ensureArray(selectedRequest.documents?.idCardUrl)}
                        onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.idCardUrl), title: "RG/CNH" })}
                      />
                      <DocCard
                        title="Assinatura"
                        urls={ensureArray(selectedRequest.signatureUrl)}
                        isSignature
                        onView={() => setViewingImage({ urls: ensureArray(selectedRequest.signatureUrl), title: "Assinatura" })}
                      />
                    </div>

                    {selectedRequest.documents?.vehicleUrl && ensureArray(selectedRequest.documents.vehicleUrl).length > 0 && (
                      <div className="mt-4">
                        <h4 className="text-z-secundario text-sm mb-2 font-semibold">Garantia Veicular</h4>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <DocCard
                            title="Veículo (Fotos)"
                            urls={ensureArray(selectedRequest.documents?.vehicleUrl)}
                            onView={() => setViewingImage({ urls: ensureArray(selectedRequest.documents?.vehicleUrl), title: "Veículo" })}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="p-6 border-t border-z-divisoria bg-z-poco-suave flex flex-col md:flex-row justify-between items-center gap-4">
                  <span className="text-xs text-z-apagado text-center md:text-left">
                    Aprovar liberará o saldo imediatamente na carteira do usuário.
                  </span>
                  <div className="flex gap-4 w-full md:w-auto">
                    <Button variant="danger" className="flex-1 md:flex-initial" onClick={() => handleReject(selectedRequest.id)} isLoading={processing === selectedRequest.id}>
                      <X size={18} className="mr-2" /> REPROVAR
                    </Button>
                    <Button variant="gold" className="flex-1 md:flex-initial bg-acento text-base-sobre-destaque font-bold hover:bg-acento-b5942f" onClick={() => handleApprove(selectedRequest.id)} isLoading={processing === selectedRequest.id}>
                      <Check size={18} className="mr-2" /> APROVAR
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {viewingImage && (
            <ImageViewer
              urls={viewingImage.urls}
              title={viewingImage.title}
              onClose={() => setViewingImage(null)}
            />
          )}
        </>
      )}
    </div>
  );
};

// --- Local Components ---

const KPICard = ({ title, value, icon: Icon, trend, isBad, detalhe }: { title: string; value: string; icon: React.ElementType; trend: string; isBad?: boolean; detalhe: [string, Origem | (() => Origem)] }) => (
  <div {...cartao(...detalhe)} className="bg-z-cartao border border-z-divisoria p-6 rounded-2xl hover:border-acento-ouro/30">
    <div className="flex justify-between items-start gap-2 mb-4">
      <div className="p-3 bg-base-poco rounded-lg border border-z-divisoria text-acento-ouro"><Icon size={24} /></div>
      <span className={`text-right text-xs font-bold ${isBad ? 'text-sinal-red-400' : 'text-z-secundario'}`}>{trend}</span>
    </div>
    <div className="text-z-secundario text-sm mb-1">{title}</div>
    <div className="text-2xl font-bold text-tinta break-words tabular-nums">{value}</div>
  </div>
);

const ActivityItem = ({ id, title, desc, time, type }: any) => {
  const color = type === 'success' ? 'bg-sinal-green-500' : type === 'warning' ? 'bg-sinal-red-500' : 'bg-acento';
  return (
    <div {...cartao('admin.painel.atividade', evento('pedidos', id))} className="relative rounded-lg pl-8">
      <div className={`absolute left-0 top-1.5 w-6 h-6 rounded-full border-4 border-z-linha ${color}`}></div>
      <div>
        <h4 className="text-tinta text-sm font-bold">{title}</h4>
        <p className="text-z-secundario text-xs">{desc}</p>
        <span className="text-z-sutil text-[10px] uppercase tracking-wide flex items-center gap-1 mt-1">
          <Clock size={9} /> {time}
        </span>
      </div>
    </div>
  );
};

const InfoBox = ({ label, value, highlight, id }: any) => (
  <div {...cartao('admin.painel.analise', evento('pedidos', id))} className={`p-4 rounded-xl border ${highlight ? 'bg-z-apoio border-acento-ouro/50' : 'bg-base-poco border-z-divisoria'}`}>
    <p className="text-xs text-z-apagado mb-1 uppercase tracking-wide">{label}</p>
    <p className={`font-bold truncate ${highlight ? 'text-acento-ouro text-lg' : 'text-tinta'}`}>{value}</p>
  </div>
);

const DocCard = ({ title, urls, isSignature, onView }: { title: string, urls: string[], isSignature?: boolean, onView: () => void }) => (
  <div className="space-y-2 group">
    <p className="text-xs text-z-secundario pl-1">{title}</p>
    <div className={`rounded-xl border border-z-divisoria bg-base-poco overflow-hidden relative ${isSignature ? 'h-24 bg-white/5' : 'aspect-[4/3]'}`}>
      {urls.length > 0 ? (
        <img src={urls[0]} className={`w-full h-full ${isSignature ? 'object-contain p-2' : 'object-cover'} group-hover:scale-105 transition-transform duration-500 opacity-80 group-hover:opacity-100`} alt={title} />
      ) : (
        <div className="w-full h-full flex items-center justify-center text-z-sutil text-xs">Pendente</div>
      )}

      {urls.length > 1 && (
        <div className="absolute top-2 right-2 bg-black/70 border border-zinc-700 backdrop-blur-sm text-white text-[10px] font-bold px-2 py-1 rounded-md flex items-center gap-1">
          <Layers size={10} className="text-[#D4AF37]" /> +{urls.length - 1}
        </div>
      )}

      {urls.length > 0 && (
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/40 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer" onClick={onView}>
          <Button size="sm" variant="secondary" className="shadow-xl"><Maximize size={14} className="mr-1" /> Ampliar</Button>
        </div>
      )}
    </div>
  </div>
);
