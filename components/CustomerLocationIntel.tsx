// 📍 Inteligência de Localização do Cliente (admin)
// Mostra os locais precisos do cliente calculados a partir do GPS de cada login,
// com atalhos diretos para Waze e Google Maps.
import React, { useEffect, useMemo, useState } from 'react';
import { MapPin, Navigation, ExternalLink, RefreshCw, ChevronDown, ChevronUp, Copy, Globe, Clock } from 'lucide-react';
import { api } from '../services/apiClient';
import { cartao, dataHora, type DaTela } from './admin/investigacao/loja';

interface Cluster {
    id: string;
    latitude: number;
    longitude: number;
    points: number;
    logins: number;
    precisionMeters: number;
    maxSpreadMeters: number;
    firstSeen: string;
    lastSeen: string;
    ips: string[];
    hasLoanRequest: boolean;
    label: string;
    confidence: 'alta' | 'media' | 'baixa' | '';
}

interface LocationIntel {
    summary: {
        totalEvents: number;
        eventsWithGps: number;
        logins: number;
        distinctIps: number;
        lastAccess: string | null;
        lastIp: string | null;
    };
    clusters: Cluster[];
    declared: { source: string; address: string; date: string | null; latitude: number | null; longitude: number | null }[];
    timeline: { id: string; type: string; at: string; latitude: number | null; longitude: number | null; ip: string | null; clusterId: string | null }[];
}

const EVENT_LABEL: Record<string, string> = {
    LOGIN_SUCCESS: 'Login',
    LOGIN_LOCATION: 'GPS do login (servidor)',
    LOGIN_FAILED: 'Login falhou',
    LOGIN_BLOCKED_NO_LOCATION: 'Login bloqueado (sem localização)',
    BIOMETRIC_SUCCESS: 'Biometria OK',
    BIOMETRIC_CHALLENGE: 'Biometria solicitada',
    BIOMETRIC_FAILED: 'Biometria falhou',
    BIOMETRIC_SKIPPED_BY_USER: 'Biometria pulada',
    BIOMETRIC_UNAVAILABLE: 'Cadastro / biometria indisponível',
    form_submit: 'Envio de solicitação',
};

const fmtDateTime = (d: string | null) =>
    d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—');
const daysSince = (d: string | null) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / 86400000) : null);

export const wazeUrl = (lat: number, lng: number) => `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
export const mapsRouteUrl = (lat: number, lng: number) =>
    `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
const mapsViewUrl = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
const mapsEmbedUrl = (lat: number, lng: number) => `https://maps.google.com/maps?q=${lat},${lng}&z=17&output=embed`;

const confidenceStyle = (c: Cluster['confidence']) =>
    c === 'alta' ? 'bg-sinal-green-900/40 text-sinal-green-400' : c === 'media' ? 'bg-sinal-yellow-900/40 text-sinal-yellow-400' : 'bg-z-apoio text-z-secundario';

export const CustomerLocationIntel: React.FC<{ customerId: string }> = ({ customerId }) => {
    const [data, setData] = useState<LocationIntel | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [showTimeline, setShowTimeline] = useState(false);
    const [copied, setCopied] = useState('');

    const load = async () => {
        setLoading(true);
        setError('');
        const { data: resp, error: err } = await api.get<LocationIntel>(`/customers/${customerId}/location-intel`);
        if (err || !resp) {
            setError((err as any)?.error || 'Erro ao carregar localizações');
        } else {
            setData(resp);
            setSelectedId(resp.clusters[0]?.id || null);
        }
        setLoading(false);
    };

    useEffect(() => {
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [customerId]);

    const selected = useMemo(() => data?.clusters.find(c => c.id === selectedId) || null, [data, selectedId]);

    const copy = async (text: string, key: string) => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(key);
            setTimeout(() => setCopied(''), 1500);
        } catch { /* clipboard indisponível */ }
    };

    if (loading) {
        return (
            <div className="bg-z-poco-suave border border-z-divisoria rounded-xl p-4 text-z-apagado text-sm flex items-center gap-2">
                <RefreshCw size={14} className="animate-spin" /> Calculando localizações...
            </div>
        );
    }

    if (error) {
        return (
            <div className="bg-sinal-red-900/20 border border-sinal-red-700/40 rounded-xl p-4 flex items-center justify-between">
                <span className="text-sinal-red-400 text-sm">{error}</span>
                <button onClick={load} className="text-xs bg-z-apoio text-z-tinta-300 px-3 py-1.5 rounded-lg hover:bg-z-trilho">Tentar novamente</button>
            </div>
        );
    }

    if (!data) return null;
    const { summary, clusters, declared, timeline } = data;
    const stale = daysSince(summary.lastAccess);
    const fonte = 'Acessos do cliente com localização (GET /customers/:id/location-intel)', locais = (l: Cluster[]) => l.map(c => ({ id: c.id, titulo: c.label || 'Local', detalhe: `${c.logins} login(s), confiança ${c.confidence || 'não informada'}`, quando: c.lastSeen }));
    const detalhe = (titulo: string, valor: string, definicao: string, x: Partial<DaTela> = {}) => ({ titulo, valor, definicao, fonte, periodo: 'Todo o histórico registrado', ...x });

    return (
        <div className="bg-z-poco-suave border border-z-divisoria rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-tinta font-bold text-sm flex items-center gap-2">
                    <MapPin size={16} className="text-acento-marca" /> Localizações precisas (GPS dos logins)
                </h4>
                <button onClick={load} className="text-xs text-z-apagado hover:text-tinta flex items-center gap-1">
                    <RefreshCw size={12} /> Atualizar
                </button>
            </div>

            {/* Resumo */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                <div {...cartao('admin.clientes.localizacao_logins', () => (detalhe('Logins registrados', String(summary.logins), 'Entradas deste cliente no aplicativo.', { campos: [['Eventos registrados', summary.totalEvents], ['Com localização', summary.eventsWithGps], ['Último acesso', summary.lastAccess ? dataHora(summary.lastAccess) : null]] })))} className="bg-base-poco rounded-lg p-3">
                    <p className="text-tinta font-bold text-lg">{summary.logins}</p>
                    <p className="text-z-apagado text-xs">logins registrados</p>
                </div>
                <div {...cartao('admin.clientes.localizacao_locais', () => (detalhe('Locais recorrentes', String(clusters.filter(c => c.points > 1).length), 'Lugares de onde o cliente acessou mais de uma vez.', { registros: locais(clusters.filter(c => c.points > 1)) })))} className="bg-base-poco rounded-lg p-3">
                    <p className="text-tinta font-bold text-lg">{clusters.filter(c => c.points > 1).length}</p>
                    <p className="text-z-apagado text-xs">locais recorrentes</p>
                </div>
                <div {...cartao('admin.clientes.localizacao_redes', () => (detalhe('Redes distintas', String(summary.distinctIps), 'Endereços de rede diferentes usados nos acessos.', { aviso: 'A lista de endereços não aparece aqui por ser dado técnico do aparelho.', registros: locais(clusters) })))} className="bg-base-poco rounded-lg p-3">
                    <p className="text-tinta font-bold text-lg">{summary.distinctIps}</p>
                    <p className="text-z-apagado text-xs">IPs distintos</p>
                </div>
                <div {...cartao('admin.clientes.localizacao_ultimo', () => (detalhe('Último acesso', fmtDate(summary.lastAccess), 'Data do acesso mais recente registrado.', { campos: [['Data e hora', summary.lastAccess ? dataHora(summary.lastAccess) : 'Sem registro'], ['Dias desde então', stale]] })))} className="bg-base-poco rounded-lg p-3">
                    <p className={`font-bold text-lg ${stale != null && stale > 30 ? 'text-sinal-orange-400' : 'text-tinta'}`}>{fmtDate(summary.lastAccess)}</p>
                    <p className="text-z-apagado text-xs">último acesso{stale != null ? ` (há ${stale} dias)` : ''}</p>
                </div>
            </div>

            {clusters.length === 0 ? (
                <p className="text-z-apagado text-sm py-4 text-center">Nenhum login com GPS registrado para este cliente.</p>
            ) : (
                <div className="grid md:grid-cols-2 gap-4">
                    {/* Lista de locais */}
                    <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                        {clusters.map((c, i) => {
                            const active = c.id === selectedId;
                            const coord = `${c.latitude}, ${c.longitude}`;
                            return (
                                <div
                                    key={c.id}
                                    onClick={() => setSelectedId(c.id)}
                                    className={`rounded-xl p-3 border cursor-pointer transition-colors ${active ? 'border-acento-ouro bg-acento-ouro/5' : 'border-z-divisoria bg-base-poco hover:border-z-borda-forte'}`}
                                >
                                    <div className="flex items-center gap-2 flex-wrap mb-1">
                                        {i === 0 && c.confidence !== 'baixa' && (
                                            <span className="text-[10px] font-bold uppercase bg-acento text-base-sobre-destaque px-2 py-0.5 rounded-full">Principal</span>
                                        )}
                                        <span className="text-tinta font-semibold text-sm">{c.label}</span>
                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${confidenceStyle(c.confidence)}`}>confiança {c.confidence}</span>
                                    </div>
                                    <p className="font-mono text-xs text-z-tinta-300 flex items-center gap-2">
                                        {coord}
                                        <button
                                            onClick={e => { e.stopPropagation(); copy(coord, c.id); }}
                                            className="text-z-apagado hover:text-tinta"
                                            title="Copiar coordenada"
                                        >
                                            <Copy size={11} />
                                        </button>
                                        {copied === c.id && <span className="text-sinal-green-400 font-sans">copiado</span>}
                                    </p>
                                    <p className="text-z-apagado text-xs mt-1">
                                        {c.logins} logins · {c.points} pontos · ± {c.precisionMeters} m · {fmtDate(c.firstSeen)} – {fmtDate(c.lastSeen)}
                                    </p>
                                    {c.ips.length > 0 && (
                                        <p className="text-z-sutil text-[11px] mt-0.5 truncate" title={c.ips.join(', ')}>
                                            <Globe size={10} className="inline mr-1" />{c.ips.join(', ')}
                                        </p>
                                    )}
                                    <div className="flex gap-2 mt-2" onClick={e => e.stopPropagation()}>
                                        <a href={wazeUrl(c.latitude, c.longitude)} target="_blank" rel="noopener noreferrer"
                                            className="flex-1 text-center text-xs font-bold py-2 rounded-lg bg-[#33ccff] text-black hover:opacity-90 flex items-center justify-center gap-1">
                                            <Navigation size={12} /> Waze
                                        </a>
                                        <a href={mapsRouteUrl(c.latitude, c.longitude)} target="_blank" rel="noopener noreferrer"
                                            className="flex-1 text-center text-xs font-bold py-2 rounded-lg bg-blue-600 text-white hover:bg-sinal-blue-500 flex items-center justify-center gap-1">
                                            <MapPin size={12} /> Google Maps
                                        </a>
                                        <a href={mapsViewUrl(c.latitude, c.longitude)} target="_blank" rel="noopener noreferrer"
                                            className="px-3 text-xs py-2 rounded-lg border border-z-borda text-z-tinta-300 hover:border-z-borda-extra flex items-center" title="Ver no mapa">
                                            <ExternalLink size={12} />
                                        </a>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Mapa do local selecionado */}
                    <div className="rounded-xl overflow-hidden border border-z-divisoria min-h-[300px] bg-base-poco">
                        {selected ? (
                            <iframe
                                key={selected.id}
                                src={mapsEmbedUrl(selected.latitude, selected.longitude)}
                                width="100%"
                                height="100%"
                                style={{ border: 'none', minHeight: 300 }}
                                title={`Mapa ${selected.label}`}
                                loading="lazy"
                            />
                        ) : (
                            <div className="h-full flex items-center justify-center text-z-sutil text-sm">Selecione um local</div>
                        )}
                    </div>
                </div>
            )}

            {/* Endereços declarados */}
            {declared.length > 0 && (
                <div>
                    <p className="text-z-secundario text-xs font-bold uppercase mb-2">Endereços declarados</p>
                    <div className="space-y-1">
                        {declared.map((d, i) => (
                            <div key={i} className="bg-base-poco rounded-lg px-3 py-2 text-sm flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-z-apagado text-xs">{d.source}{d.date ? ` · ${fmtDate(d.date)}` : ''}</p>
                                    <p className="text-tinta break-words">{d.address}</p>
                                </div>
                                {d.latitude != null && d.longitude != null && (
                                    <a href={wazeUrl(d.latitude, d.longitude)} target="_blank" rel="noopener noreferrer"
                                        className="text-sinal-33ccff text-xs font-bold whitespace-nowrap hover:underline">Waze</a>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {/* Histórico */}
            <div>
                <button
                    onClick={() => setShowTimeline(v => !v)}
                    className="text-xs text-z-secundario hover:text-tinta flex items-center gap-1"
                >
                    <Clock size={12} /> Histórico de acessos ({timeline.length})
                    {showTimeline ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
                {showTimeline && (
                    <div className="mt-2 max-h-[320px] overflow-auto border border-z-divisoria rounded-lg">
                        <table className="w-full text-xs">
                            <thead className="sticky top-0 bg-z-cartao text-z-apagado">
                                <tr>
                                    <th className="text-left p-2">Data</th>
                                    <th className="text-left p-2">Evento</th>
                                    <th className="text-left p-2">Local</th>
                                    <th className="text-left p-2">IP</th>
                                </tr>
                            </thead>
                            <tbody>
                                {timeline.map(t => {
                                    const cl = clusters.find(c => c.id === t.clusterId);
                                    return (
                                        <tr key={t.id} className="border-t border-z-divisoria/60 text-z-tinta-300">
                                            <td className="p-2 whitespace-nowrap">{fmtDateTime(t.at)}</td>
                                            <td className="p-2 whitespace-nowrap">{EVENT_LABEL[t.type] || t.type}</td>
                                            <td className="p-2 whitespace-nowrap">
                                                {t.latitude != null && t.longitude != null ? (
                                                    <a href={mapsViewUrl(t.latitude, t.longitude)} target="_blank" rel="noopener noreferrer" className="text-sinal-blue-400 hover:underline">
                                                        {cl ? cl.label : `${t.latitude.toFixed(5)}, ${t.longitude.toFixed(5)}`}
                                                    </a>
                                                ) : <span className="text-sinal-red-400">sem GPS</span>}
                                            </td>
                                            <td className="p-2 whitespace-nowrap">{t.ip || '—'}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            <p className="text-z-sutil text-[11px]">
                Ponto calculado pela mediana do GPS de todos os acessos em cada local. Uso restrito a crédito e cobrança (LGPD).
            </p>
        </div>
    );
};

export default CustomerLocationIntel;
