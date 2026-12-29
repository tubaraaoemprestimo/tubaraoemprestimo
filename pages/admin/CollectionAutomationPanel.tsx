import React, { useState, useEffect } from 'react';
import { Clock, TrendingUp, Mail, MessageSquare, Bell, Calendar, DollarSign, AlertCircle, CheckCircle, XCircle, RefreshCw, Play } from 'lucide-react';
import { api } from '../../services/apiClient';
import { useToast } from '../../components/Toast';
import { CollectionRulesPanel } from '../../components/admin/CollectionRulesPanel';
import { cartao } from '../../components/admin/investigacao/loja';

interface CollectionStats {
  dueIn7Days: number;
  dueIn5Days?: number;
  dueIn3Days: number;
  dueToday: number;
  overdue1Day: number;
  overdue3Days: number;
  overdue7Days: number;
  overdue15Days: number;
  overdue30Days: number;
  totalSent?: number; // o servidor ainda não devolve
  errors?: number; // o servidor ainda não devolve
}

interface CollectionRule {
  id: string;
  name: string;
  description: string;
  trigger: string;
  channels: string[];
  icon: React.ReactNode;
  color: string;
}

export function CollectionAutomationPanel() {
  const { addToast } = useToast();
  const [stats, setStats] = useState<CollectionStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [lastExecution, setLastExecution] = useState<string | null>(null);
  const [regra, setRegra] = useState<{ enabled: boolean; sendHour: number } | null>(null); // só para mostrar; quem decide é o servidor

  const rules: CollectionRule[] = [
    {
      id: '1',
      name: 'Lembrete 7 dias antes',
      description: 'Lembrete amigável 7 dias antes do vencimento',
      trigger: 'Vence em 7 dias',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <Calendar className="w-5 h-5" />,
      color: 'text-sinal-blue-500'
    },
    {
      id: '9',
      name: 'Lembrete 5 dias antes',
      description: 'Lembrete 5 dias antes do vencimento (ativado na configuração)',
      trigger: 'Vence em 5 dias',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <Calendar className="w-5 h-5" />,
      color: 'text-sinal-sky-500'
    },
    {
      id: '2',
      name: 'Lembrete 3 dias antes',
      description: 'Lembrete 3 dias antes do vencimento',
      trigger: 'Vence em 3 dias',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <Clock className="w-5 h-5" />,
      color: 'text-sinal-cyan-500'
    },
    {
      id: '3',
      name: 'Vence hoje',
      description: 'Notificação no dia do vencimento',
      trigger: 'Vence hoje',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <AlertCircle className="w-5 h-5" />,
      color: 'text-sinal-yellow-500'
    },
    {
      id: '4',
      name: 'Atraso 1 dia',
      description: 'Primeira cobrança após vencimento',
      trigger: '1 dia de atraso',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <TrendingUp className="w-5 h-5" />,
      color: 'text-sinal-orange-500'
    },
    {
      id: '5',
      name: 'Atraso 3 dias',
      description: 'Cobrança com juros acumulados',
      trigger: '3 dias de atraso',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <DollarSign className="w-5 h-5" />,
      color: 'text-sinal-orange-600'
    },
    {
      id: '6',
      name: 'Atraso 7 dias',
      description: 'Cobrança urgente',
      trigger: '7 dias de atraso',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <AlertCircle className="w-5 h-5" />,
      color: 'text-sinal-red-500'
    },
    {
      id: '7',
      name: 'Atraso 15 dias',
      description: 'Cobrança crítica',
      trigger: '15 dias de atraso',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <XCircle className="w-5 h-5" />,
      color: 'text-sinal-red-600'
    },
    {
      id: '8',
      name: 'Atraso 30 dias',
      description: 'Última notificação antes de medidas legais',
      trigger: '30 dias de atraso',
      channels: ['Email', 'WhatsApp', 'Push'],
      icon: <XCircle className="w-5 h-5" />,
      color: 'text-red-700'
    }
  ];

  useEffect(() => {
    loadStats();
  }, []);

  const loadStats = async () => {
    try {
      setLoading(true);
      const response = await api.get('/collection-automation/stats');
      setStats(response.data);

      // Buscar última execução dos logs
      const historyResponse = await api.get('/collection-automation/history?limit=1');
      if (historyResponse.data && historyResponse.data.length > 0) {
        setLastExecution(historyResponse.data[0].executed_at);
      }
    } catch (error) {
      console.error('Erro ao carregar estatísticas:', error);
      addToast('Erro ao carregar estatísticas', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleRunManually = async () => {
    if (running) return;

    try {
      setRunning(true);
      addToast('Executando réguas de cobrança...', 'info');

      const response = await api.post('/collection-automation/run');

      if (response.data.success) {
        addToast(`Réguas executadas! ${response.data.stats.totalSent} mensagens enviadas`, 'success');
        await loadStats();
      } else {
        addToast(response.data?.message || (response as any).error?.message || 'Erro ao executar réguas', 'error');
      }
    } catch (error: any) {
      console.error('Erro ao executar réguas:', error);
      addToast(error.response?.data?.error || 'Erro ao executar réguas', 'error');
    } finally {
      setRunning(false);
    }
  };

  const formatDate = (dateString: string | null) => {
    if (!dateString) return 'Nunca executado';
    return new Date(dateString).toLocaleString('pt-BR');
  };

  /** null: o servidor não devolveu o número. A tela mostra Indisponível, nunca zero. */
  const getStatValue = (ruleId: string): number | null => {
    if (!stats) return null;

    switch (ruleId) {
      case '1': return stats.dueIn7Days;
      case '9': return stats.dueIn5Days ?? null;
      case '2': return stats.dueIn3Days;
      case '3': return stats.dueToday;
      case '4': return stats.overdue1Day;
      case '5': return stats.overdue3Days;
      case '6': return stats.overdue7Days;
      case '7': return stats.overdue15Days;
      case '8': return stats.overdue30Days;
      default: return null;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-base-fundo text-tinta p-6 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-acento"></div>
      </div>
    );
  }

  return (
    <div data-ui="module" className="min-h-screen bg-base-fundo text-tinta p-4 md:p-6">
      <div className="max-w-7xl mx-auto">
        <div className="mb-8"><CollectionRulesPanel onRegra={setRegra} /></div>
        {/* Header */}
        <div className="mb-8">
          <div data-ui="page-heading" className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h1 className="text-3xl font-bold flex items-center gap-3">
                <TrendingUp className="w-8 h-8 text-acento-marca" />
                Réguas de Cobrança Automatizadas
              </h1>
              <p className="text-z-secundario mt-2">
                Sistema automático de lembretes e cobranças multi-canal
              </p>
            </div>
            <button
              onClick={handleRunManually}
              disabled={running}
              className="bg-acento text-base-sobre-destaque px-6 py-3 rounded-lg font-bold hover:bg-acento-c4a037 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {running ? (
                <>
                  <RefreshCw className="w-5 h-5 animate-spin" />
                  Executando...
                </>
              ) : (
                <>
                  <Play className="w-5 h-5" />
                  Executar Agora
                </>
              )}
            </button>
          </div>

          {/* Info Cards */}
          <div data-tb-tour="admin.reguas.execucao" data-ui="totals" className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
            <div {...cartao('admin.reguas.ultima_execucao', () => ({
              titulo: 'Última Execução', valor: lastExecution ? formatDate(lastExecution) : 'Indisponível', definicao: 'Data da última vez em que a régua rodou.', fonte: 'Histórico da régua (GET /collection-automation/history)',
              aviso: lastExecution ? undefined : 'A tela não consegue ler a data que o servidor envia. Isso não quer dizer que a régua nunca rodou: os envios aparecem na aba Enviadas e falhas, no alto desta página.',
            }))} className="bg-z-cartao rounded-xl p-4">
              <div className="flex items-center gap-3 mb-2">
                <Clock className="w-5 h-5 text-acento-marca" />
                <span className="text-sm text-z-secundario">Última Execução</span>
              </div>
              <p className="text-lg font-bold">{lastExecution ? formatDate(lastExecution) : 'Indisponível'}</p>
            </div>

            <div {...cartao('admin.reguas.total_enviado', () => ({
              titulo: 'Total Enviado', valor: String(stats?.totalSent ?? 'Indisponível'), definicao: 'Quantidade de mensagens enviadas pela régua.', fonte: 'Estatísticas da régua (GET /collection-automation/stats)',
              aviso: stats?.totalSent == null ? 'O servidor não envia este total para o card. A quantidade registrada está na aba Enviadas e falhas, no alto desta página.' : undefined,
            }))} className="bg-z-cartao rounded-xl p-4">
              <div className="flex items-center gap-3 mb-2">
                <CheckCircle className="w-5 h-5 text-sinal-green-500" />
                <span className="text-sm text-z-secundario">Total Enviado</span>
              </div>
              <p className="text-lg font-bold">{stats?.totalSent ?? 'Indisponível'}</p>
            </div>

            <div {...cartao('admin.reguas.erros', () => ({
              titulo: 'Erros', valor: String(stats?.errors ?? 'Indisponível'), definicao: 'Quantidade de mensagens da régua que falharam.', fonte: 'Estatísticas da régua (GET /collection-automation/stats)',
              aviso: stats?.errors == null ? 'O servidor não envia este total para o card. As falhas registradas estão na aba Enviadas e falhas, no alto desta página.' : undefined,
            }))} className="bg-z-cartao rounded-xl p-4">
              <div className="flex items-center gap-3 mb-2">
                <XCircle className="w-5 h-5 text-sinal-red-500" />
                <span className="text-sm text-z-secundario">Erros</span>
              </div>
              <p className="text-lg font-bold">{stats?.errors ?? 'Indisponível'}</p>
            </div>

            <div {...cartao('admin.reguas.proxima_execucao', () => ({
              titulo: 'Próxima Execução', valor: !regra ? 'Indisponível' : regra.enabled ? `Todo dia às ${regra.sendHour}h` : 'Desligada', definicao: 'Horário da rodada diária, conforme a regra gravada no servidor.', fonte: 'Regras da régua (GET /collection-automation/rules)', periodo: 'Horário de Brasília',
              aviso: !regra ? 'A regra ainda não foi carregada.' : 'Mostra a regra gravada. Mudança ainda não salva não aparece aqui.',
              campos: regra ? [['Régua automática', regra.enabled ? 'Ligada' : 'Desligada'], ['Horário', `${regra.sendHour}h`]] : undefined,
            }))} className="bg-z-cartao rounded-xl p-4">
              <div className="flex items-center gap-3 mb-2">
                <Calendar className="w-5 h-5 text-sinal-blue-500" />
                <span className="text-sm text-z-secundario">Próxima Execução</span>
              </div>
              <p className="text-lg font-bold">{!regra ? '—' : regra.enabled ? `Todo dia às ${regra.sendHour}h` : 'Desligada'}</p>
            </div>
          </div>

          {/* Alert */}
          <div className="bg-sinal-blue-900/20 border border-blue-500/30 rounded-xl p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-sinal-blue-400 mt-0.5" />
            <div>
              <p className="font-bold text-sinal-blue-400">Execução Automática</p>
              <p className="text-sm text-z-secundario mt-1">
                {!regra ? 'A régua roda uma vez por dia, no horário definido acima.' : regra.enabled ? `A régua roda sozinha todos os dias às ${regra.sendHour}h (horário de São Paulo).` : 'A régua automática está desligada: nenhuma mensagem sai sozinha.'}
                Você pode executar manualmente a qualquer momento usando o botão acima.
              </p>
            </div>
          </div>
        </div>

        {/* Rules Grid */}
        <div data-tb-tour="admin.reguas.etapas" className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {rules.map((rule) => {
            const statValue = getStatValue(rule.id);

            return (
              <div
                key={rule.id}
                {...cartao('admin.reguas.etapa', () => ({
                  titulo: rule.name, valor: String(statValue ?? 'Indisponível'), definicao: `Recorrências em aberto de contratos ativos nesta situação hoje: ${rule.trigger.toLowerCase()}. Não é quantidade de mensagens enviadas.`, fonte: 'Estatísticas da régua (GET /collection-automation/stats)', periodo: 'Hoje, pela data de vencimento',
                  inclui: ['Contratos com mensagem pausada ou cliente que não recebe WhatsApp.', 'Recorrências com pagamento aguardando conferência.'], exclui: ['Outros dias de atraso ou de antecedência.'],
                  aviso: statValue == null ? 'O servidor não enviou este número.' : 'O painel recebe só o total: a lista de recorrências não é carregada nesta tela. O texto e os canais da etapa são fixos na tela e podem não refletir a configuração.',
                  campos: [['Canais mostrados na tela', rule.channels.join(', ')]],
                }))}
                className="bg-z-cartao rounded-xl p-6 hover:bg-z-apoio transition-colors"
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className={`${rule.color}`}>
                      {rule.icon}
                    </div>
                    <div>
                      <h3 className="font-bold text-lg">{rule.name}</h3>
                      <p className="text-sm text-z-secundario">{rule.description}</p>
                    </div>
                  </div>
                  <div className="bg-base-poco rounded-lg px-3 py-1">
                    <span className={`${statValue == null ? 'text-sm' : 'text-2xl'} font-bold text-acento-ouro`}>{statValue ?? 'Indisponível'}</span>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm">
                    <Clock className="w-4 h-4 text-z-apagado" />
                    <span className="text-z-secundario">Trigger:</span>
                    <span className="text-tinta font-medium">{rule.trigger}</span>
                  </div>

                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-z-secundario">Canais:</span>
                    <div className="flex gap-2">
                      {rule.channels.includes('Email') && (
                        <div className="bg-blue-500/20 text-sinal-blue-400 px-2 py-1 rounded flex items-center gap-1">
                          <Mail className="w-3 h-3" />
                          <span className="text-xs">Email</span>
                        </div>
                      )}
                      {rule.channels.includes('WhatsApp') && (
                        <div className="bg-green-500/20 text-sinal-green-400 px-2 py-1 rounded flex items-center gap-1">
                          <MessageSquare className="w-3 h-3" />
                          <span className="text-xs">WhatsApp</span>
                        </div>
                      )}
                      {rule.channels.includes('Push') && (
                        <div className="bg-purple-500/20 text-sinal-purple-400 px-2 py-1 rounded flex items-center gap-1">
                          <Bell className="w-3 h-3" />
                          <span className="text-xs">Push</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Info */}
        <div className="mt-8 bg-z-cartao rounded-xl p-6">
          <h3 className="font-bold text-lg mb-4">Como Funciona</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-acento rounded-full flex items-center justify-center text-base-sobre-destaque font-bold">1</div>
                <span className="font-bold">Detecção Automática</span>
              </div>
              <p className="text-z-secundario ml-10">
                O sistema verifica diariamente todas as recorrências e identifica quais estão próximas do vencimento ou atrasadas.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-acento rounded-full flex items-center justify-center text-base-sobre-destaque font-bold">2</div>
                <span className="font-bold">Envio Multi-Canal</span>
              </div>
              <p className="text-z-secundario ml-10">
                Mensagens são enviadas automaticamente via Email, WhatsApp e Notificações Push para cada cliente.
              </p>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 bg-acento rounded-full flex items-center justify-center text-base-sobre-destaque font-bold">3</div>
                <span className="font-bold">Registro e Controle</span>
              </div>
              <p className="text-z-secundario ml-10">
                Todos os envios são registrados no sistema com data, hora e status de entrega para auditoria.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
