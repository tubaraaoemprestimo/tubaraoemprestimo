import React, { useState, useEffect } from 'react';
import {
    Shield, MapPin, Smartphone, Monitor, Globe, Clock,
    AlertTriangle, CheckCircle, XCircle, RefreshCw, Search,
    Filter, Eye, Fingerprint, Wifi, ChevronRight, Download,
    User, Calendar, Activity, Cpu, ScreenShare, Lock, Unlock,
    Bell, Trash2, List
} from 'lucide-react';
import { Button } from '../../components/Button';
import { api } from '../../services/apiClient';
import { useToast } from '../../components/Toast';
import { deviceSecurityService, TrustedDevice, SecurityBlock, SecurityAlert } from '../../services/deviceSecurityService';
import { apiService } from '../../services/apiService';
import { UserAccess } from '../../types';
import { cartao, corpo, dataHora, dia, type DaTela, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

interface RiskLog {
    id: string;
    user_id: string | null;
    session_id: string;
    ip: string;
    user_agent: string;
    platform: string;
    screen_resolution: string;
    timezone: string;
    latitude: number | null;
    longitude: number | null;
    action: string;
    risk_score: number;
    risk_factors: string[];
    additional_data: any;
    created_at: string;
}

interface DeviceInfo {
    browser: string;
    browserVersion: string;
    os: string;
    device: string;
    isMobile: boolean;
}

const inputStyle = "w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none transition-colors";

// Parse User Agent
const parseUserAgent = (ua: string): DeviceInfo => {
    let browser = 'Desconhecido';
    let browserVersion = '';
    let os = 'Desconhecido';
    let device = 'Desktop';
    let isMobile = false;

    // Browser detection
    if (ua.includes('Chrome') && !ua.includes('Edge') && !ua.includes('OPR')) {
        browser = 'Chrome';
        const match = ua.match(/Chrome\/(\d+)/);
        browserVersion = match ? match[1] : '';
    } else if (ua.includes('Firefox')) {
        browser = 'Firefox';
        const match = ua.match(/Firefox\/(\d+)/);
        browserVersion = match ? match[1] : '';
    } else if (ua.includes('Safari') && !ua.includes('Chrome')) {
        browser = 'Safari';
        const match = ua.match(/Version\/(\d+)/);
        browserVersion = match ? match[1] : '';
    } else if (ua.includes('Edge')) {
        browser = 'Edge';
        const match = ua.match(/Edge\/(\d+)/);
        browserVersion = match ? match[1] : '';
    } else if (ua.includes('OPR') || ua.includes('Opera')) {
        browser = 'Opera';
    }

    // OS detection
    if (ua.includes('Windows NT 10')) os = 'Windows 10/11';
    else if (ua.includes('Windows NT 6.3')) os = 'Windows 8.1';
    else if (ua.includes('Windows NT 6.2')) os = 'Windows 8';
    else if (ua.includes('Windows NT 6.1')) os = 'Windows 7';
    else if (ua.includes('Mac OS X')) os = 'macOS';
    else if (ua.includes('Android')) {
        os = 'Android';
        const match = ua.match(/Android (\d+)/);
        if (match) os += ` ${match[1]}`;
    }
    else if (ua.includes('iPhone')) os = 'iOS (iPhone)';
    else if (ua.includes('iPad')) os = 'iOS (iPad)';
    else if (ua.includes('Linux')) os = 'Linux';

    // Device detection
    if (ua.includes('Mobile') || ua.includes('Android') || ua.includes('iPhone')) {
        device = 'Mobile';
        isMobile = true;
    } else if (ua.includes('iPad') || ua.includes('Tablet')) {
        device = 'Tablet';
        isMobile = true;
    }

    return { browser, browserVersion, os, device, isMobile };
};

export const AntiFraudMonitor: React.FC = () => {
    const { addToast } = useToast();
    const [logs, setLogs] = useState<RiskLog[]>([]);
    const [loading, setLoading] = useState(false);
    const [selectedLog, setSelectedLog] = useState<RiskLog | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterRisk, setFilterRisk] = useState<'ALL' | 'HIGH' | 'MEDIUM' | 'LOW'>('ALL');
    const [dateRange, setDateRange] = useState({
        start: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        end: new Date().toISOString().split('T')[0]
    });

    // Aba interna ativa
    const [innerTab, setInnerTab] = useState<'logs' | 'blocks' | 'alerts' | 'devices'>('logs');

    // Estados para dispositivos/bloqueios
    const [securityBlocks, setSecurityBlocks] = useState<SecurityBlock[]>([]);
    const [securityAlerts, setSecurityAlerts] = useState<SecurityAlert[]>([]);
    const [trustedDevices, setTrustedDevices] = useState<TrustedDevice[]>([]);
    const [users, setUsers] = useState<UserAccess[]>([]);
    const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
    const [deviceUserSearch, setDeviceUserSearch] = useState('');

    const normalizeText = (value: string) =>
        (value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

    const clientUsers = users.filter(u => u.role === 'CLIENT');
    const filteredClientUsers = (() => {
        const term = normalizeText(deviceUserSearch);
        if (!term) return clientUsers;
        return clientUsers.filter(u =>
            normalizeText(u.name).includes(term) || normalizeText(u.email).includes(term)
        );
    })();

    useEffect(() => {
        loadAllData();
    }, [dateRange]);

    const loadAllData = async () => {
        setLoading(true);
        try {
            // Logs de risco via API
            const { data: riskLogs, error: riskError } = await api.get<RiskLog[]>(
                `/antifraud/risk-logs?start=${dateRange.start}T00:00:00&end=${dateRange.end}T23:59:59&limit=200`
            );

            if (riskError) throw new Error(riskError);
            setLogs((riskLogs as RiskLog[]) || []);

            // Bloqueios e Alertas
            const blocks = await deviceSecurityService.getPendingBlocks();
            setSecurityBlocks(blocks);
            const alerts = await deviceSecurityService.getRecentAlerts(30);
            setSecurityAlerts(alerts);

            // Usuários para gerenciamento de dispositivos
            const usersData = await apiService.getUsers();
            setUsers(usersData);
        } catch (err: any) {
            console.error('Erro ao carregar dados:', err);
            addToast('Erro ao carregar dados de antifraude', 'error');
        }
        setLoading(false);
    };

    const getRiskLevel = (score: number): { level: string; color: string; bgColor: string } => {
        if (score >= 50) return { level: 'ALTO', color: 'text-sinal-red-400', bgColor: 'bg-sinal-red-900/30' };
        if (score >= 30) return { level: 'MÉDIO', color: 'text-sinal-yellow-400', bgColor: 'bg-sinal-yellow-900/30' };
        return { level: 'BAIXO', color: 'text-sinal-green-400', bgColor: 'bg-sinal-green-900/30' };
    };

    const getDeviceIcon = (deviceInfo: DeviceInfo) => {
        if (deviceInfo.isMobile) {
            return <Smartphone size={16} className="text-sinal-blue-400" />;
        }
        return <Monitor size={16} className="text-z-secundario" />;
    };

    const filteredLogs = logs.filter(log => {
        // Filtro de busca
        const searchMatch = searchTerm === '' ||
            log.ip?.toLowerCase().includes(searchTerm.toLowerCase()) ||
            log.action?.toLowerCase().includes(searchTerm.toLowerCase()) ||
            log.platform?.toLowerCase().includes(searchTerm.toLowerCase());

        // Filtro de risco
        let riskMatch = true;
        if (filterRisk === 'HIGH') riskMatch = log.risk_score >= 50;
        else if (filterRisk === 'MEDIUM') riskMatch = log.risk_score >= 30 && log.risk_score < 50;
        else if (filterRisk === 'LOW') riskMatch = log.risk_score < 30;

        return searchMatch && riskMatch;
    });

    // Estatísticas
    const stats = {
        total: logs.length,
        highRisk: logs.filter(l => l.risk_score >= 50).length,
        mediumRisk: logs.filter(l => l.risk_score >= 30 && l.risk_score < 50).length,
        uniqueIps: new Set(logs.map(l => l.ip)).size,
        mobileAccess: logs.filter(l => {
            const device = parseUserAgent(l.user_agent || '');
            return device.isMobile;
        }).length
    };

    // Origem dos detalhes: os mesmos eventos já carregados na tela.
    const FONTE = 'Eventos de risco (GET /antifraud/risk-logs)';
    const noPeriodo = `De ${dia(dateRange.start)} a ${dia(dateRange.end)}`;
    const avisoTeto = logs.length >= 200 ? 'A consulta chegou ao limite de 200 eventos. Só entram os 200 mais recentes do período, então o número pode ser parcial.' : 'A consulta traz no máximo 200 eventos por período, os mais recentes.';
    const SEM_NOTA = 'Evento gravado sem nota de risco aparece com nota 0 e nível baixo.';
    const registroDoEvento = (l: RiskLog): Registro => {
        const a = parseUserAgent(l.user_agent || '');
        return {
            id: l.id, titulo: l.action, detalhe: `IP ${l.ip || 'não informado'}, ${a.os}, ${a.browser}`, quando: l.created_at, valor: `Nota ${l.risk_score}`,
            campos: [['Data e hora', dataHora(l.created_at)], ['IP', l.ip || 'Não informado'], ['Sistema', a.os], ['Navegador', `${a.browser} ${a.browserVersion}`.trim()], ['Aparelho', a.device], ['Nota de risco', l.risk_score], ['Nível', getRiskLevel(l.risk_score).level], ['Fatores', l.risk_factors?.join(', ')]]
        };
    };
    const deEventos = (titulo: string, definicao: string, lista: RiskLog[], aviso = avisoTeto) => (): DaTela => ({
        titulo, valor: String(lista.length), definicao, fonte: FONTE, periodo: noPeriodo, aviso, total: lista.length, registros: lista.map(l => ({ ...registroDoEvento(l), soma: 1 }))
    });
    const doEvento = (l: RiskLog) => (): DaTela => { const r = registroDoEvento(l); return { titulo: l.action, valor: `Nota ${l.risk_score}`, definicao: 'Evento de acesso ou de segurança registrado pelo sistema.', fonte: FONTE, periodo: dataHora(l.created_at), aviso: SEM_NOTA, campos: r.campos }; };
    const doBloqueio = (b: SecurityBlock) => (): DaTela => ({
        titulo: b.block_reason || 'Bloqueio', valor: 'Pendente', definicao: 'Acesso bloqueado à espera de liberação.', fonte: 'Bloqueios (GET /antifraud/security-blocks)', periodo: dataHora(b.created_at),
        campos: [['Tipo', b.block_type.replace('_', ' ')], ['Motivo', b.block_reason], ['Data e hora', dataHora(b.created_at)], ['IP', b.ip_address || 'Não capturado'], ['Aparelho', b.device_info?.model]]
    });
    const doAlerta = (a: SecurityAlert) => (): DaTela => ({
        titulo: a.title, valor: a.is_read ? 'Lido' : 'Não lido', definicao: a.description || 'Alerta de segurança.', fonte: 'Alertas (GET /antifraud/security-alerts)', periodo: dataHora(a.created_at),
        campos: [['Gravidade', a.severity.toUpperCase()], ['Data e hora', dataHora(a.created_at)], ['Conta', a.user_name], ['E-mail', a.user_email]]
    });
    const doAparelho = (d: TrustedDevice) => (): DaTela => ({
        titulo: d.device_name || 'Aparelho', valor: `${d.login_count} logins`, definicao: 'Aparelho autorizado para a conta do cliente selecionado.', fonte: 'Aparelhos da conta (GET /antifraud/device/list)', periodo: `Último acesso em ${dataHora(d.last_seen_at)}`,
        campos: [['Modelo', d.device_model], ['Sistema', d.platform], ['Navegador', d.browser], ['Principal', d.is_primary ? 'Sim' : 'Não'], ['Verificado', d.is_verified ? 'Sim' : 'Não'], ['Primeiro acesso', dataHora(d.first_seen_at)], ['Último acesso', dataHora(d.last_seen_at)], ['Último IP', d.last_ip]]
    });
    const doLocal = (l: RiskLog) => (): DaTela => ({
        titulo: 'Localização do Acesso', valor: 'Registrada', definicao: 'Posição que o aparelho informou no momento do acesso. A coordenada exata fica no próprio card.', fonte: FONTE, periodo: `Evento de ${dataHora(l.created_at)}`, aviso: 'A posição vem do aparelho e pode ter erro de alguns metros a quilômetros.', campos: [['Ação', l.action], ['IP', l.ip || 'Não informado']]
    });
    const naoLidos =securityAlerts.filter(a => !a.is_read);
    const dosBloqueios = (): DaTela => ({
        titulo: 'Bloqueios Pendentes', valor: String(securityBlocks.length), definicao: 'Bloqueios de acesso ainda não liberados.', fonte: 'Bloqueios (GET /antifraud/security-blocks)', periodo: 'Posição de agora', aviso: 'A consulta traz no máximo 100 bloqueios, os mais recentes.',
        total: securityBlocks.length, registros: securityBlocks.map(b => ({ id: b.id, titulo: b.block_reason || 'Bloqueio', detalhe: `IP ${b.ip_address || 'não capturado'}`, quando: b.created_at, soma: 1, campos: doBloqueio(b)().campos }))
    });
    const dosAlertas = (): DaTela => ({
        titulo: 'Alertas de Segurança novos', valor: String(naoLidos.length), definicao: 'Alertas ainda não marcados como lidos.', fonte: 'Alertas (GET /antifraud/security-alerts)', periodo: 'Os 30 alertas mais recentes', aviso: 'Só entram os 30 alertas mais recentes, e a lista da tela mostra 10. Pode haver alertas antigos não lidos fora deste número.',
        total: naoLidos.length, registros: naoLidos.map(a => ({ id: a.id, titulo: a.title, detalhe: a.user_name, quando: a.created_at, valor: a.severity.toUpperCase(), soma: 1, campos: doAlerta(a)().campos }))
    });
    /** Caixa do modal: um dado do evento aberto e, quando ajuda, os outros eventos com o mesmo dado. */
    const caixa = (nome: string, titulo: string, valor: string, definicao: string, igual?: (l: RiskLog) => boolean) => cartao(`admin.antifraude.acesso.${nome}`, () => ({
        titulo, valor, definicao: igual ? `${definicao} A lista traz os eventos carregados com o mesmo dado.` : definicao, fonte: FONTE, periodo: `Evento de ${dataHora(selectedLog?.created_at)}`, registros: igual ? logs.filter(igual).map(registroDoEvento) : undefined
    }));

    const exportToCSV = () => {
        const headers = ['Data', 'IP', 'Plataforma', 'Navegador', 'Ação', 'Score de Risco', 'Latitude', 'Longitude'];
        const rows = filteredLogs.map(log => {
            const device = parseUserAgent(log.user_agent || '');
            return [
                new Date(log.created_at).toLocaleString('pt-BR'),
                log.ip || '',
                device.os,
                device.browser,
                log.action,
                log.risk_score,
                log.latitude || '',
                log.longitude || ''
            ].join(',');
        });

        const csv = [headers.join(','), ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `antifraude_${dateRange.start}_${dateRange.end}.csv`;
        a.click();
    };

    // Handlers de gerenciamento de dispositivos/bloqueios
    const handleUnblockUser = async (block: SecurityBlock) => {
        try {
            const currentUser = JSON.parse(localStorage.getItem('user') || '{}');
            await deviceSecurityService.resolveBlock(block.id, currentUser.name || 'Admin', 'Liberado pelo admin');
            addToast('Usuário desbloqueado com sucesso!', 'success');
            loadAllData();
        } catch (error) {
            addToast('Erro ao desbloquear usuário', 'error');
        }
    };

    const handleLoadUserDevices = async (userId: string) => {
        const devices = await deviceSecurityService.getUserDevices(userId);
        setTrustedDevices(devices);
        setSelectedUserId(userId);
    };

    const handleRemoveDevice = async (deviceId: string) => {
        if (!confirm('Remover este dispositivo da lista de confiáveis?')) return;
        await deviceSecurityService.removeDevice(deviceId);
        addToast('Dispositivo removido', 'success');
        if (selectedUserId) handleLoadUserDevices(selectedUserId);
    };

    const handleResetUserDevices = async (userId: string) => {
        if (!confirm('Remover TODOS os dispositivos deste usuário? Ele precisará fazer login novamente.')) return;
        await deviceSecurityService.resetUserDevices(userId);
        addToast('Dispositivos resetados. Próximo login registrará novo dispositivo.', 'success');
        loadAllData();
    };

    const handleMarkAlertRead = async (alertId: string) => {
        await deviceSecurityService.markAlertRead(alertId);
        setSecurityAlerts(prev => prev.map(a => a.id === alertId ? { ...a, is_read: true } : a));
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-tinta flex items-center gap-3">
                        <Shield className="text-sinal-red-500" size={28} />
                        Monitor Antifraude
                    </h1>
                    <p className="text-z-secundario text-sm">Visualize IPs, dispositivos e localizações de acesso</p>
                </div>
                <div className="flex gap-2">
                    <Button
                        variant="secondary"
                        onClick={loadAllData}
                        className="flex items-center gap-2"
                    >
                        <RefreshCw size={16} /> Atualizar
                    </Button>
                    <Button
                        variant="secondary"
                        onClick={exportToCSV}
                        className="flex items-center gap-2"
                    >
                        <Download size={16} /> Exportar
                    </Button>
                </div>
            </div>

            {/* Estatísticas */}
            <div data-tb-tour="admin.antifraude.totais" className="grid grid-cols-2 md:grid-cols-5 gap-4">
                <div {...cartao('admin.antifraude.total', deEventos('Total de Acessos', 'Eventos registrados no período: entradas, localização, biometria e tentativas com falha. Uma pessoa pode gerar vários.', logs))} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Activity size={16} className="text-sinal-blue-400" />
                        <p className="text-z-secundario text-sm">Total de Acessos</p>
                    </div>
                    <p className="text-2xl font-bold text-tinta">{stats.total}</p>
                </div>
                <div {...cartao('admin.antifraude.alto', deEventos('Alto Risco', 'Eventos com nota de risco 50 ou mais.', logs.filter(l => l.risk_score >= 50), `${avisoTeto} ${SEM_NOTA}`))} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <AlertTriangle size={16} className="text-sinal-red-400" />
                        <p className="text-z-secundario text-sm">Alto Risco</p>
                    </div>
                    <p className="text-2xl font-bold text-sinal-red-400">{stats.highRisk}</p>
                </div>
                <div {...cartao('admin.antifraude.medio', deEventos('Médio Risco', 'Eventos com nota de risco de 30 a 49.', logs.filter(l => l.risk_score >= 30 && l.risk_score < 50), `${avisoTeto} ${SEM_NOTA}`))} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <AlertTriangle size={16} className="text-sinal-yellow-400" />
                        <p className="text-z-secundario text-sm">Médio Risco</p>
                    </div>
                    <p className="text-2xl font-bold text-sinal-yellow-400">{stats.mediumRisk}</p>
                </div>
                <div {...cartao('admin.antifraude.ips', () => ({
                    titulo: 'IPs Únicos', valor: String(stats.uniqueIps), definicao: 'Endereços de internet diferentes entre os eventos do período.', fonte: FONTE, periodo: noPeriodo, aviso: `${avisoTeto} Eventos sem IP contam juntos como um endereço.`, total: stats.uniqueIps,
                    registros: [...new Set(logs.map(l => l.ip))].map(ip => { const e = logs.filter(l => l.ip === ip); return { id: ip || 'sem-ip', titulo: ip || 'IP não informado', detalhe: `${e.length} evento(s)`, quando: e[0].created_at, soma: 1 }; })
                }))} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Globe size={16} className="text-sinal-purple-400" />
                        <p className="text-z-secundario text-sm">IPs Únicos</p>
                    </div>
                    <p className="text-2xl font-bold text-sinal-purple-400">{stats.uniqueIps}</p>
                </div>
                <div {...cartao('admin.antifraude.mobile', deEventos('Acessos Mobile', 'Eventos feitos por celular ou tablet, conforme o navegador informou.', logs.filter(l => parseUserAgent(l.user_agent || '').isMobile)))} className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-2 mb-1">
                        <Smartphone size={16} className="text-sinal-green-400" />
                        <p className="text-z-secundario text-sm">Acessos Mobile</p>
                    </div>
                    <p className="text-2xl font-bold text-sinal-green-400">{stats.mobileAccess}</p>
                </div>
            </div>

            {/* Filtros */}
            <div data-tb-tour="admin.antifraude.filtros" className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                <div className="flex flex-col md:flex-row gap-4">
                    <div className="flex-1">
                        <div className="relative">
                            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                            <input
                                type="text"
                                placeholder="Buscar por IP, ação, plataforma..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className={inputStyle + " pl-10"}
                            />
                        </div>
                    </div>
                    <div className="flex gap-2 items-center">
                        <input
                            type="date"
                            value={dateRange.start}
                            onChange={(e) => setDateRange({ ...dateRange, start: e.target.value })}
                            className={inputStyle + " w-40"}
                        />
                        <span className="text-z-apagado">até</span>
                        <input
                            type="date"
                            value={dateRange.end}
                            onChange={(e) => setDateRange({ ...dateRange, end: e.target.value })}
                            className={inputStyle + " w-40"}
                        />
                    </div>
                    <div className="flex gap-2">
                        {['ALL', 'HIGH', 'MEDIUM', 'LOW'].map(risk => (
                            <button
                                key={risk}
                                onClick={() => setFilterRisk(risk as any)}
                                className={`px-3 py-2 text-xs rounded-lg transition-colors ${filterRisk === risk
                                    ? risk === 'HIGH' ? 'bg-sinal-red-600 text-white'
                                        : risk === 'MEDIUM' ? 'bg-sinal-yellow-600 text-white'
                                            : risk === 'LOW' ? 'bg-sinal-green-600 text-white'
                                                : 'bg-z-trilho text-tinta'
                                    : 'bg-z-apoio text-z-secundario hover:bg-z-trilho'
                                    }`}
                            >
                                {risk === 'ALL' ? 'Todos' : risk === 'HIGH' ? 'Alto' : risk === 'MEDIUM' ? 'Médio' : 'Baixo'}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Lista de Logs */}
            <div data-tb-tour="admin.antifraude.acessos" className="bg-z-cartao border border-z-divisoria rounded-xl overflow-hidden">
                <div {...corpo('admin.antifraude.logs', deEventos('Logs de Acesso', 'Eventos do período que passam pela busca e pelo filtro de risco desta tela.', filteredLogs))} className="p-4 border-b border-z-divisoria">
                    <h3 className="text-tinta font-semibold flex items-center gap-2">
                        <Fingerprint size={18} className="text-sinal-red-500" />
                        Logs de Acesso ({filteredLogs.length})
                        <VerDetalhes chave="admin.antifraude.logs" origem={deEventos('Logs de Acesso', 'Eventos do período que passam pela busca e pelo filtro de risco desta tela.', filteredLogs)} rotulo="Logs de Acesso" className="ml-auto" />
                    </h3>
                </div>

                {loading ? (
                    <div className="p-8 text-center text-z-secundario">
                        <RefreshCw className="animate-spin mx-auto mb-2" />
                        Carregando...
                    </div>
                ) : filteredLogs.length === 0 ? (
                    <div className="p-8 text-center text-z-apagado">
                        <Shield size={48} className="mx-auto mb-3 opacity-30" />
                        <p>Nenhum log de acesso encontrado.</p>
                    </div>
                ) : (
                    <div className="divide-y divide-z-divisoria max-h-[600px] overflow-y-auto">
                        {filteredLogs.map((log) => {
                            const deviceInfo = parseUserAgent(log.user_agent || '');
                            const riskInfo = getRiskLevel(log.risk_score);

                            return (
                                <div
                                    key={log.id}
                                    className="p-4 hover:bg-z-apoio/50 transition-colors cursor-pointer"
                                    onClick={() => setSelectedLog(log)}
                                >
                                    <div className="flex items-center gap-4">
                                        {/* Ícone do dispositivo */}
                                        <div className="w-10 h-10 rounded-full bg-z-apoio flex items-center justify-center flex-shrink-0">
                                            {getDeviceIcon(deviceInfo)}
                                        </div>

                                        {/* Informações principais */}
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-center gap-2 mb-1">
                                                <span className="text-tinta font-medium">{log.ip || 'IP desconhecido'}</span>
                                                <span className={`text-xs px-2 py-0.5 rounded ${riskInfo.bgColor} ${riskInfo.color}`}>
                                                    {riskInfo.level} ({log.risk_score})
                                                </span>
                                            </div>
                                            <div className="flex items-center gap-4 text-sm text-z-secundario">
                                                <span className="flex items-center gap-1">
                                                    {getDeviceIcon(deviceInfo)}
                                                    {deviceInfo.os} • {deviceInfo.browser}
                                                </span>
                                                <span className="flex items-center gap-1 font-mono text-z-tinta-300">
                                                    <Clock size={12} />
                                                    {new Date(log.created_at).toLocaleString('pt-BR')}
                                                    <span className="text-z-apagado text-xs ml-1">
                                                        ({Math.floor((Date.now() - new Date(log.created_at).getTime()) / 60000)} min atrás)
                                                    </span>
                                                </span>
                                            </div>
                                            <div className="text-xs text-z-apagado mt-1 flex flex-wrap gap-x-3 gap-y-1 items-center">
                                                <span>Ação: <span className="text-z-secundario">{log.action}</span></span>
                                                {log.additional_data?.deviceModel && (
                                                    <span className="text-sinal-pink-400 font-medium">
                                                        📱 {log.additional_data.deviceModel}
                                                    </span>
                                                )}
                                                {log.additional_data?.battery && (
                                                    <span className={`${log.additional_data.battery.level > 20 ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>
                                                        🔋 {log.additional_data.battery.level}%
                                                    </span>
                                                )}
                                                {log.additional_data?.connection?.effectiveType && (
                                                    <span className="text-sinal-blue-400">
                                                        📶 {log.additional_data.connection.effectiveType.toUpperCase()}
                                                    </span>
                                                )}
                                                {log.latitude && log.longitude && (
                                                    <span className="flex items-center gap-1">
                                                        <MapPin size={10} className="inline text-sinal-red-400" />
                                                        <span className="text-z-secundario">{log.latitude.toFixed(4)}, {log.longitude.toFixed(4)}</span>
                                                    </span>
                                                )}
                                                <VerDetalhes chave="admin.antifraude.evento" origem={doEvento(log)} rotulo={`${log.action}, ${dataHora(log.created_at)}`} />
                                            </div>
                                        </div>

                                        {/* Seta */}
                                        <ChevronRight size={20} className="text-z-sutil" />
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* SEÇÃO: Bloqueios Pendentes */}
            {securityBlocks.length > 0 && (
                <div className="bg-gradient-to-br from-red-500/10 to-sinal-red-900/5 border border-red-500/30 rounded-2xl overflow-hidden">
                    <div {...corpo('admin.antifraude.bloqueios', dosBloqueios)} className="p-4 border-b border-red-500/20 flex items-center justify-between">
                        <h3 className="text-tinta font-bold flex items-center gap-2">
                            <Lock size={18} className="text-sinal-red-400" />
                            🚨 Bloqueios Pendentes ({securityBlocks.length})
                        </h3>
                        <VerDetalhes chave="admin.antifraude.bloqueios" origem={dosBloqueios} rotulo="Bloqueios Pendentes" />
                    </div>
                    <div className="divide-y divide-red-500/10">
                        {securityBlocks.map(block => (
                            <div key={block.id} {...corpo('admin.antifraude.bloqueio', doBloqueio(block))} className="p-4 hover:bg-sinal-red-900/10">
                                <div className="flex items-start justify-between gap-4">
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2 mb-2">
                                            <span className="px-2 py-1 bg-sinal-red-900/30 text-sinal-red-400 rounded text-xs font-bold">
                                                {block.block_type.replace('_', ' ').toUpperCase()}
                                            </span>
                                            <span className="text-z-apagado text-xs">
                                                {new Date(block.created_at).toLocaleString('pt-BR')}
                                            </span>
                                        </div>
                                        <p className="text-tinta font-medium">{block.block_reason}</p>
                                        <div className="flex items-center gap-4 mt-2 text-sm text-z-secundario">
                                            <span className="flex items-center gap-1">
                                                <Globe size={12} /> {block.ip_address || 'IP não capturado'}
                                            </span>
                                            {block.device_info?.model && (
                                                <span className="flex items-center gap-1">
                                                    <Smartphone size={12} /> {block.device_info.model}
                                                </span>
                                            )}
                                            <VerDetalhes chave="admin.antifraude.bloqueio" origem={doBloqueio(block)} rotulo={block.block_reason} />
                                        </div>
                                    </div>
                                    <Button
                                        variant="primary"
                                        onClick={() => handleUnblockUser(block)}
                                        className="flex items-center gap-1 text-sm"
                                    >
                                        <Unlock size={14} /> Liberar
                                    </Button>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* SEÇÃO: Alertas de Segurança */}
            {securityAlerts.length > 0 && (
                <div className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                    <div {...corpo('admin.antifraude.alertas', dosAlertas)} className="p-4 border-b border-z-divisoria flex items-center justify-between">
                        <h3 className="text-tinta font-bold flex items-center gap-2">
                            <Bell size={18} className="text-sinal-yellow-400" />
                            Alertas de Segurança
                            {securityAlerts.filter(a => !a.is_read).length > 0 && (
                                <span className="px-2 py-0.5 bg-yellow-500 text-black rounded-full text-xs font-bold">
                                    {securityAlerts.filter(a => !a.is_read).length} novos
                                </span>
                            )}
                        </h3>
                        <VerDetalhes chave="admin.antifraude.alertas" origem={dosAlertas} rotulo="Alertas de Segurança" />
                    </div>
                    <div className="divide-y divide-z-divisoria max-h-[300px] overflow-y-auto">
                        {securityAlerts.slice(0, 10).map(alert => (
                            <div
                                key={alert.id}
                                {...corpo('admin.antifraude.alerta', doAlerta(alert))}
                                className={`p-4 hover:bg-z-apoio/30 ${!alert.is_read ? 'bg-sinal-yellow-900/10 border-l-4 border-yellow-500' : ''}`}
                            >
                                <div className="flex items-start justify-between gap-4">
                                    <div className="flex-1">
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className={`px-2 py-0.5 rounded text-xs font-bold ${alert.severity === 'critical' ? 'bg-sinal-red-900/50 text-sinal-red-400' :
                                                alert.severity === 'high' ? 'bg-sinal-orange-900/50 text-sinal-orange-400' :
                                                    alert.severity === 'medium' ? 'bg-sinal-yellow-900/50 text-sinal-yellow-400' :
                                                        'bg-sinal-blue-900/50 text-sinal-blue-400'
                                                }`}>
                                                {alert.severity.toUpperCase()}
                                            </span>
                                            <span className="text-z-apagado text-xs">
                                                {new Date(alert.created_at).toLocaleString('pt-BR')}
                                            </span>
                                        </div>
                                        <p className="text-tinta font-medium">{alert.title}</p>
                                        <p className="text-z-secundario text-sm mt-1">{alert.description}</p>
                                        <div className="flex items-center gap-3 mt-2 text-xs text-z-apagado">
                                            <span>{alert.user_name}</span>
                                            <span>{alert.user_email}</span>
                                            <VerDetalhes chave="admin.antifraude.alerta" origem={doAlerta(alert)} rotulo={alert.title} />
                                        </div>
                                    </div>
                                    {!alert.is_read && (
                                        <button
                                            onClick={() => handleMarkAlertRead(alert.id)}
                                            className="p-2 bg-z-apoio rounded hover:bg-z-trilho text-z-secundario"
                                            title="Marcar como lido"
                                        >
                                            <CheckCircle size={16} />
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* SEÇÃO: Gerenciar Dispositivos por Usuário */}
            <div data-tb-tour="admin.antifraude.aparelhos" className="bg-z-cartao border border-z-divisoria rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-z-divisoria">
                    <h3 className="text-tinta font-bold flex items-center gap-2">
                        <Smartphone size={18} className="text-sinal-blue-400" />
                        Gerenciar Dispositivos Confiáveis
                    </h3>
                    <p className="text-z-apagado text-sm mt-1">Visualize e remova dispositivos autorizados de cada cliente</p>
                </div>
                <div className="p-4">
                    <div className="relative mb-2">
                        <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" />
                        <input
                            type="text"
                            placeholder="Pesquisar cliente por nome ou email..."
                            value={deviceUserSearch}
                            onChange={(e) => setDeviceUserSearch(e.target.value)}
                            className={inputStyle + " pl-10"}
                        />
                    </div>
                    <p {...cartao('admin.antifraude.clientes', () => ({
                        titulo: 'Clientes na busca de aparelhos', valor: `${filteredClientUsers.length} de ${clientUsers.length} clientes`, definicao: 'Contas com função de cliente que passam pela busca acima, sobre o total de contas de cliente.', fonte: 'Usuários (GET /users)', periodo: 'Posição de agora', aviso: 'Conta de acesso não é o mesmo que cadastro de cliente. Se a consulta falhar, aparece zero.',
                        total: filteredClientUsers.length, registros: filteredClientUsers.map(u => ({ id: u.id, titulo: u.name, detalhe: u.email, quando: u.createdAt, soma: 1 }))
                    }))} className="text-z-apagado text-xs mb-2">
                        {filteredClientUsers.length} de {clientUsers.length} clientes
                    </p>
                    <div className="flex gap-2 mb-4">
                        <select
                            className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta"
                            value={selectedUserId || ''}
                            onChange={(e) => e.target.value && handleLoadUserDevices(e.target.value)}
                        >
                            <option value="">
                                {filteredClientUsers.length === 0 ? 'Nenhum cliente encontrado' : 'Selecione um cliente...'}
                            </option>
                            {selectedUserId && !filteredClientUsers.some(u => u.id === selectedUserId) && (() => {
                                const current = clientUsers.find(u => u.id === selectedUserId);
                                return current ? <option value={current.id}>{current.name} ({current.email})</option> : null;
                            })()}
                            {filteredClientUsers.map(user => (
                                <option key={user.id} value={user.id}>{user.name} ({user.email})</option>
                            ))}
                        </select>
                        {selectedUserId && (
                            <Button
                                variant="secondary"
                                onClick={() => handleResetUserDevices(selectedUserId)}
                                className="text-sinal-red-400 whitespace-nowrap"
                            >
                                <Trash2 size={16} /> Resetar Todos
                            </Button>
                        )}
                    </div>

                    {trustedDevices.length > 0 ? (
                        <div className="space-y-3">
                            {trustedDevices.map(device => (
                                <div key={device.id} {...corpo('admin.antifraude.aparelho', doAparelho(device))} className="flex items-center justify-between p-3 bg-base-poco rounded-lg border border-z-divisoria">
                                    <div className="flex items-center gap-3">
                                        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${device.is_primary ? 'bg-acento-marca-suave/20' : 'bg-z-apoio'}`}>
                                            <Smartphone size={20} className={device.is_primary ? 'text-acento-marca' : 'text-z-secundario'} />
                                        </div>
                                        <div>
                                            <p className="text-tinta font-medium flex items-center gap-2">
                                                {device.device_name}
                                                {device.is_primary && (
                                                    <span className="px-1.5 py-0.5 bg-acento-ouro/20 text-acento-ouro rounded text-xs">PRINCIPAL</span>
                                                )}
                                                {device.is_verified && (
                                                    <CheckCircle size={14} className="text-sinal-green-400" />
                                                )}
                                            </p>
                                            <p className="text-z-apagado text-sm">
                                                {device.platform} • {device.browser} • {device.login_count} logins
                                            </p>
                                            <p className="text-z-sutil text-xs">
                                                Último: {new Date(device.last_seen_at).toLocaleString('pt-BR')} • IP: {device.last_ip}
                                            </p>
                                            <VerDetalhes chave="admin.antifraude.aparelho" origem={doAparelho(device)} rotulo={device.device_name} />
                                        </div>
                                    </div>
                                    <button
                                        onClick={() => handleRemoveDevice(device.id)}
                                        className="p-2 bg-sinal-red-900/30 text-sinal-red-400 rounded hover:bg-sinal-red-900/50"
                                        title="Remover dispositivo"
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                </div>
                            ))}
                        </div>
                    ) : selectedUserId ? (
                        <div className="text-center py-6 text-z-apagado">
                            <Smartphone size={32} className="mx-auto mb-2 opacity-50" />
                            <p>Nenhum dispositivo registrado para este cliente</p>
                        </div>
                    ) : (
                        <div className="text-center py-6 text-z-apagado">
                            <p>Selecione um cliente para ver seus dispositivos</p>
                        </div>
                    )}
                </div>
            </div>

            {/* Modal de Detalhes */}
            {selectedLog && (
                <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-2xl p-6 shadow-2xl animate-in zoom-in duration-200 max-h-[90vh] overflow-y-auto">
                        <div className="flex justify-between items-center mb-6 border-b border-z-divisoria pb-4">
                            <h3 className="text-xl font-bold text-tinta flex items-center gap-2">
                                <Eye size={20} className="text-sinal-blue-400" />
                                Detalhes do Acesso
                            </h3>
                            <button onClick={() => setSelectedLog(null)}>
                                <XCircle className="text-z-apagado hover:text-tinta" />
                            </button>
                        </div>

                        {(() => {
                            const deviceInfo = parseUserAgent(selectedLog.user_agent || '');
                            const riskInfo = getRiskLevel(selectedLog.risk_score);

                            return (
                                <div className="space-y-6">
                                    {/* Score de Risco */}
                                    <div {...cartao('admin.antifraude.acesso.nota', () => ({
                                        titulo: 'Score de Risco', valor: `${selectedLog.risk_score}/100`, definicao: 'Nota de risco gravada com o evento. Alto a partir de 50, médio de 30 a 49, baixo abaixo de 30.', fonte: FONTE, periodo: `Evento de ${dataHora(selectedLog.created_at)}`, aviso: SEM_NOTA,
                                        campos: [['Nível', riskInfo.level], ['Fatores', selectedLog.risk_factors?.length ? selectedLog.risk_factors.join(', ') : 'Nenhum informado']]
                                    }))} className={`p-4 rounded-xl ${riskInfo.bgColor} border border-z-borda`}>
                                        <div className="flex items-center justify-between">
                                            <div className="flex items-center gap-3">
                                                <Shield size={24} className={riskInfo.color} />
                                                <div>
                                                    <p className="text-tinta font-bold">Score de Risco: {selectedLog.risk_score}/100</p>
                                                    <p className={`text-sm ${riskInfo.color}`}>Nível: {riskInfo.level}</p>
                                                </div>
                                            </div>
                                            <div className={`text-4xl font-bold ${riskInfo.color}`}>
                                                {selectedLog.risk_score}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Grid de informações */}
                                    <div className="grid grid-cols-2 gap-4">
                                        {/* IP */}
                                        <div {...caixa('ip', 'Endereço IP', selectedLog.ip || 'Não capturado', 'Endereço de internet usado no acesso.', l => l.ip === selectedLog.ip)} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                <Globe size={16} className="text-sinal-purple-400" />
                                                <span className="text-z-secundario text-sm">Endereço IP</span>
                                            </div>
                                            <p className="text-tinta font-mono text-lg">{selectedLog.ip || 'Não capturado'}</p>
                                        </div>

                                        {/* Data/Hora */}
                                        <div {...caixa('quando', 'Data/Hora', dataHora(selectedLog.created_at), 'Momento em que o servidor registrou o evento, no horário de Brasília.')} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                <Clock size={16} className="text-sinal-blue-400" />
                                                <span className="text-z-secundario text-sm">Data/Hora</span>
                                            </div>
                                            <p className="text-tinta">{new Date(selectedLog.created_at).toLocaleString('pt-BR')}</p>
                                        </div>

                                        {/* Sistema Operacional */}
                                        <div {...caixa('sistema', 'Sistema Operacional', deviceInfo.os, 'Sistema do aparelho, conforme o navegador informou.', l => parseUserAgent(l.user_agent || '').os === deviceInfo.os)} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                <Cpu size={16} className="text-sinal-green-400" />
                                                <span className="text-z-secundario text-sm">Sistema Operacional</span>
                                            </div>
                                            <p className="text-tinta">{deviceInfo.os}</p>
                                        </div>

                                        {/* Navegador */}
                                        <div {...caixa('navegador', 'Navegador', `${deviceInfo.browser} ${deviceInfo.browserVersion}`.trim(), 'Navegador usado no acesso.', l => parseUserAgent(l.user_agent || '').browser === deviceInfo.browser)} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                <Globe size={16} className="text-sinal-orange-400" />
                                                <span className="text-z-secundario text-sm">Navegador</span>
                                            </div>
                                            <p className="text-tinta">{deviceInfo.browser} {deviceInfo.browserVersion}</p>
                                        </div>

                                        {/* Dispositivo */}
                                        <div {...caixa('tipo', 'Tipo de Dispositivo', deviceInfo.device, 'Computador, celular ou tablet, conforme o navegador informou.', l => parseUserAgent(l.user_agent || '').device === deviceInfo.device)} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                {deviceInfo.isMobile ? <Smartphone size={16} className="text-sinal-blue-400" /> : <Monitor size={16} className="text-z-secundario" />}
                                                <span className="text-z-secundario text-sm">Tipo de Dispositivo</span>
                                            </div>
                                            <p className="text-tinta">{deviceInfo.device}</p>
                                        </div>

                                        {/* Modelo do Dispositivo */}
                                        <div {...caixa('modelo', 'Modelo do Aparelho', selectedLog.additional_data?.deviceModel || selectedLog.additional_data?.fingerprint?.deviceModel || 'Não identificado', 'Modelo informado pelo navegador. Muitos aparelhos não informam.')} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                <Smartphone size={16} className="text-sinal-pink-400" />
                                                <span className="text-z-secundario text-sm">Modelo do Aparelho</span>
                                            </div>
                                            <p className="text-tinta font-semibold">
                                                {selectedLog.additional_data?.deviceModel ||
                                                    selectedLog.additional_data?.fingerprint?.deviceModel ||
                                                    'Não identificado'}
                                            </p>
                                        </div>

                                        {/* Resolução */}
                                        <div {...caixa('tela', 'Resolução de Tela', selectedLog.screen_resolution || 'Não informado', 'Tamanho da tela do aparelho.', selectedLog.screen_resolution ? l => l.screen_resolution === selectedLog.screen_resolution : undefined)} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                <ScreenShare size={16} className="text-sinal-cyan-400" />
                                                <span className="text-z-secundario text-sm">Resolução de Tela</span>
                                            </div>
                                            <p className="text-tinta">{selectedLog.screen_resolution || 'Não informado'}</p>
                                        </div>

                                        {/* Fuso Horário */}
                                        <div {...caixa('fuso', 'Fuso Horário', selectedLog.timezone || 'Não informado', 'Fuso configurado no aparelho.', selectedLog.timezone ? l => l.timezone === selectedLog.timezone : undefined)} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                <Clock size={16} className="text-sinal-yellow-400" />
                                                <span className="text-z-secundario text-sm">Fuso Horário</span>
                                            </div>
                                            <p className="text-tinta text-sm">{selectedLog.timezone || 'Não informado'}</p>
                                        </div>

                                        {/* Ação */}
                                        <div {...caixa('acao', 'Ação Realizada', selectedLog.action, 'Tipo de evento registrado pelo sistema.', l => l.action === selectedLog.action)} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-2">
                                                <Activity size={16} className="text-sinal-red-400" />
                                                <span className="text-z-secundario text-sm">Ação Realizada</span>
                                            </div>
                                            <p className="text-tinta">{selectedLog.action}</p>
                                        </div>
                                    </div>

                                    {/* Informações Extras do Dispositivo */}
                                    {selectedLog.additional_data && (
                                        <div className="grid grid-cols-2 gap-4">
                                            {/* Bateria */}
                                            <div {...caixa('bateria', 'Bateria', selectedLog.additional_data.battery ? `${selectedLog.additional_data.battery.level}%` : 'Não disponível', selectedLog.additional_data.battery ? `Carga no momento do acesso. ${selectedLog.additional_data.battery.charging ? 'Estava carregando.' : 'Estava fora da tomada.'}` : 'O aparelho não informou a carga.')} className="bg-z-apoio rounded-lg p-4">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <span className="text-sinal-yellow-400">🔋</span>
                                                    <span className="text-z-secundario text-sm">Bateria</span>
                                                </div>
                                                {selectedLog.additional_data.battery ? (
                                                    <div>
                                                        <p className={`text-lg font-bold ${selectedLog.additional_data.battery.level > 20 ? 'text-sinal-green-400' : 'text-sinal-red-400'}`}>
                                                            {selectedLog.additional_data.battery.level}%
                                                        </p>
                                                        <p className="text-xs text-z-apagado">
                                                            {selectedLog.additional_data.battery.charging ? '⚡ Carregando' : '🔌 Desconectado'}
                                                        </p>
                                                    </div>
                                                ) : (
                                                    <p className="text-z-apagado text-sm">Não disponível</p>
                                                )}
                                            </div>

                                            {/* Rede/Conexão */}
                                            <div {...caixa('conexao', 'Conexão', selectedLog.additional_data.connection ? String(selectedLog.additional_data.connection.effectiveType || 'N/A').toUpperCase() : 'Não disponível', `Qualidade da rede no momento do acesso.${selectedLog.additional_data.connection?.downlink ? ` Velocidade informada: ${selectedLog.additional_data.connection.downlink} Mbps.` : ''}`)} className="bg-z-apoio rounded-lg p-4">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <Wifi size={16} className="text-sinal-blue-400" />
                                                    <span className="text-z-secundario text-sm">Conexão</span>
                                                </div>
                                                {selectedLog.additional_data.connection ? (
                                                    <div>
                                                        <p className="text-tinta font-bold uppercase">
                                                            {selectedLog.additional_data.connection.effectiveType || 'N/A'}
                                                            {selectedLog.additional_data.connection.type ? ` (${selectedLog.additional_data.connection.type})` : ''}
                                                        </p>
                                                        {selectedLog.additional_data.connection.downlink && (
                                                            <p className="text-xs text-z-apagado">
                                                                {selectedLog.additional_data.connection.downlink} Mbps
                                                                {selectedLog.additional_data.connection.rtt ? ` • ${selectedLog.additional_data.connection.rtt}ms` : ''}
                                                            </p>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <p className="text-z-apagado text-sm">Não disponível</p>
                                                )}
                                            </div>

                                            {/* Memória do Dispositivo */}
                                            <div {...caixa('memoria', 'Memória RAM', (m => m ? `${m} GB` : 'Não informado')(selectedLog.additional_data.deviceMemory || selectedLog.additional_data.fingerprint?.deviceMemory), 'Memória que o navegador informou. O valor é aproximado.')} className="bg-z-apoio rounded-lg p-4">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <Cpu size={16} className="text-sinal-emerald-400" />
                                                    <span className="text-z-secundario text-sm">Memória RAM</span>
                                                </div>
                                                <p className="text-tinta font-bold">
                                                    {selectedLog.additional_data.deviceMemory
                                                        ? `${selectedLog.additional_data.deviceMemory} GB`
                                                        : selectedLog.additional_data.fingerprint?.deviceMemory
                                                            ? `${selectedLog.additional_data.fingerprint.deviceMemory} GB`
                                                            : 'Não informado'}
                                                </p>
                                            </div>

                                            {/* CPU Cores */}
                                            <div {...caixa('processador', 'Processador (Cores)', (n => n ? `${n} núcleos` : 'Não informado')(selectedLog.additional_data.cpuCores || selectedLog.additional_data.fingerprint?.hardwareConcurrency), 'Quantidade de núcleos que o navegador informou.')} className="bg-z-apoio rounded-lg p-4">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <Cpu size={16} className="text-sinal-purple-400" />
                                                    <span className="text-z-secundario text-sm">Processador (Cores)</span>
                                                </div>
                                                <p className="text-tinta font-bold">
                                                    {selectedLog.additional_data.cpuCores
                                                        ? `${selectedLog.additional_data.cpuCores} núcleos`
                                                        : selectedLog.additional_data.fingerprint?.hardwareConcurrency
                                                            ? `${selectedLog.additional_data.fingerprint.hardwareConcurrency} núcleos`
                                                            : 'Não informado'}
                                                </p>
                                            </div>

                                            {/* Idioma */}
                                            <div {...caixa('idioma', 'Idioma', selectedLog.additional_data.language || selectedLog.additional_data.fingerprint?.language || 'Não informado', 'Idioma configurado no navegador.')} className="bg-z-apoio rounded-lg p-4">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <Globe size={16} className="text-sinal-teal-400" />
                                                    <span className="text-z-secundario text-sm">Idioma</span>
                                                </div>
                                                <p className="text-tinta">
                                                    {selectedLog.additional_data.language
                                                        || selectedLog.additional_data.fingerprint?.language
                                                        || 'Não informado'}
                                                </p>
                                            </div>

                                            {/* Touch / Cookies */}
                                            <div {...caixa('recursos', 'Recursos', `${(selectedLog.additional_data.touchSupport ?? selectedLog.additional_data.fingerprint?.touchSupport) ? 'Com' : 'Sem'} toque, ${(selectedLog.additional_data.cookiesEnabled ?? selectedLog.additional_data.fingerprint?.cookiesEnabled) ? 'com' : 'sem'} cookies`, 'Recursos do navegador no acesso. Recurso não informado aparece como ausente.')} className="bg-z-apoio rounded-lg p-4">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <Fingerprint size={16} className="text-sinal-rose-400" />
                                                    <span className="text-z-secundario text-sm">Recursos</span>
                                                </div>
                                                <div className="flex flex-wrap gap-2">
                                                    <span className={`text-xs px-2 py-1 rounded ${(selectedLog.additional_data.touchSupport ?? selectedLog.additional_data.fingerprint?.touchSupport) ? 'bg-sinal-green-900/30 text-sinal-green-400' : 'bg-z-trilho text-z-secundario'}`}>
                                                        {(selectedLog.additional_data.touchSupport ?? selectedLog.additional_data.fingerprint?.touchSupport) ? '✓ Touch' : '✕ Touch'}
                                                    </span>
                                                    <span className={`text-xs px-2 py-1 rounded ${(selectedLog.additional_data.cookiesEnabled ?? selectedLog.additional_data.fingerprint?.cookiesEnabled) ? 'bg-sinal-green-900/30 text-sinal-green-400' : 'bg-sinal-red-900/30 text-sinal-red-400'}`}>
                                                        {(selectedLog.additional_data.cookiesEnabled ?? selectedLog.additional_data.fingerprint?.cookiesEnabled) ? '✓ Cookies' : '✕ Cookies'}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Localização com Mapa */}
                                    {selectedLog.latitude && selectedLog.longitude && (
                                        <div {...corpo('admin.antifraude.acesso.local', doLocal(selectedLog))} className="bg-z-apoio rounded-lg overflow-hidden">
                                            <div className="h-[200px]">
                                                <iframe
                                                    width="100%"
                                                    height="100%"
                                                    frameBorder="0"
                                                    scrolling="no"
                                                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${selectedLog.longitude - 0.003},${selectedLog.latitude - 0.003},${selectedLog.longitude + 0.003},${selectedLog.latitude + 0.003}&layer=mapnik&marker=${selectedLog.latitude},${selectedLog.longitude}`}
                                                    style={{ border: 0 }}
                                                />
                                            </div>
                                            <div className="p-4">
                                                <div className="flex items-center gap-2 mb-3">
                                                    <MapPin size={16} className="text-sinal-red-400" />
                                                    <span className="text-z-secundario text-sm">Localização do Acesso</span>
                                                    <VerDetalhes chave="admin.antifraude.acesso.local" origem={doLocal(selectedLog)} rotulo="Localização do Acesso" className="ml-auto" />
                                                </div>
                                                <div className="flex items-center justify-between">
                                                    <div>
                                                        <p className="text-tinta font-mono text-sm">
                                                            Lat: {selectedLog.latitude.toFixed(6)} • Lng: {selectedLog.longitude.toFixed(6)}
                                                        </p>
                                                    </div>
                                                    <a
                                                        href={`https://www.google.com/maps?q=${selectedLog.latitude},${selectedLog.longitude}`}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition-colors text-sm"
                                                    >
                                                        <MapPin size={14} />
                                                        Google Maps
                                                    </a>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* Fatores de Risco */}
                                    {selectedLog.risk_factors && selectedLog.risk_factors.length > 0 && (
                                        <div {...cartao('admin.antifraude.acesso.fatores', () => ({
                                            titulo: 'Fatores de Risco Identificados', valor: String(selectedLog.risk_factors.length), definicao: 'Motivos que o sistema gravou para a nota deste evento.', fonte: FONTE, periodo: `Evento de ${dataHora(selectedLog.created_at)}`,
                                            total: selectedLog.risk_factors.length, registros: selectedLog.risk_factors.map((f, i) => ({ id: String(i), titulo: f, soma: 1 }))
                                        }))} className="bg-z-apoio rounded-lg p-4">
                                            <div className="flex items-center gap-2 mb-3">
                                                <AlertTriangle size={16} className="text-sinal-yellow-400" />
                                                <span className="text-z-secundario text-sm">Fatores de Risco Identificados</span>
                                            </div>
                                            <div className="space-y-2">
                                                {selectedLog.risk_factors.map((factor, i) => (
                                                    <div key={i} className="flex items-center gap-2 text-sinal-yellow-400 text-sm">
                                                        <AlertTriangle size={12} />
                                                        {factor}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {/* User Agent Completo */}
                                    <div {...caixa('user_agent', 'User Agent Completo', selectedLog.user_agent ? `${deviceInfo.browser} em ${deviceInfo.os}` : 'Não disponível', 'Texto que o navegador envia para se identificar. O texto completo fica no próprio card.', selectedLog.user_agent ? l => l.user_agent === selectedLog.user_agent : undefined)} className="bg-z-apoio rounded-lg p-4">
                                        <div className="flex items-center gap-2 mb-2">
                                            <Fingerprint size={16} className="text-z-secundario" />
                                            <span className="text-z-secundario text-sm">User Agent Completo</span>
                                        </div>
                                        <p className="text-z-apagado text-xs font-mono break-all">
                                            {selectedLog.user_agent || 'Não disponível'}
                                        </p>
                                    </div>

                                    {/* Botão Fechar */}
                                    <Button
                                        variant="secondary"
                                        onClick={() => setSelectedLog(null)}
                                        className="w-full"
                                    >
                                        Fechar
                                    </Button>
                                </div>
                            );
                        })()}
                    </div>
                </div>
            )}
        </div>
    );
};

export default AntiFraudMonitor;
