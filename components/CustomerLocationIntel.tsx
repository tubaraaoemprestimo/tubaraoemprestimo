// 📍 Inteligência de Localização do Cliente (admin)
// Mostra os locais precisos do cliente calculados a partir do GPS de cada login,
// com atalhos diretos para Waze e Google Maps.
import React, { useEffect, useMemo, useState } from 'react';
import { MapPin, Navigation, ExternalLink, RefreshCw, ChevronDown, ChevronUp, Copy, Globe, Clock } from 'lucide-react';
import { api } from '../services/apiClient';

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
    c === 'alta' ? 'bg-green-900/40 text-green-400' : c === 'media' ? 'bg-yellow-900/40 text-yellow-400' : 'bg-zinc-800 text-zinc-400';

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
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-zinc-500 text-sm flex items-center gap-2">
                <RefreshCw size={14} className="animate-spin" /> Calculando localizações...
            </div>
        );
    }

    if (error) {
        return (
            <div className="bg-red-900/20 border border-red-700/40 rounded-xl p-4 flex items-center justify-between">
                <span className="text-red-400 text-sm">{error}</span>
                <button onClick={load} className="text-xs bg-zinc-800 text-zinc-300 px-3 py-1.5 rounded-lg hover:bg-zinc-700">Tentar novamente</button>
            </div>
        );
    }

    if (!data) return null;
    const { summary, clusters, declared, timeline } = data;
    const stale = daysSince(summary.lastAccess);

    return (
        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
                <h4 className="text-white font-bold text-sm flex items-center gap-2">
                    <MapPin size={16} className="text-[#D4AF37]" /> Localizações precisas (GPS dos logins)
                </h4>
                <button onClick={load} className="text-xs text-zinc-500 hover:text-white flex items-center gap-1">
                    <RefreshCw size={12} /> Atualizar
                </button>
            </div>

            {/* Resumo */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                <div className="bg-black rounded-lg p-3">
                    <p className="text-white font-bold text-lg">{summary.logins}</p>
                    <p className="text-zinc-500 text-xs">logins registrados</p>
                </div>
                <div className="bg-black rounded-lg p-3">
                    <p className="text-white font-bold text-lg">{clusters.filter(c => c.points > 1).length}</p>
                    <p className="text-zinc-500 text-xs">locais recorrentes</p>
                </div>
                <div className="bg-black rounded-lg p-3">
                    <p className="text-white font-bold text-lg">{summary.distinctIps}</p>
                    <p className="text-zinc-500 text-xs">IPs distintos</p>
                </div>
                <div className="bg-black rounded-lg p-3">
                    <p className={`font-bold text-lg ${stale != null && stale > 30 ? 'text-orange-400' : 'text-white'}`}>{fmtDate(summary.lastAccess)}</p>
                    <p className="text-zinc-500 text-xs">último acesso{stale != null ? ` (há ${stale} dias)` : ''}</p>
                </div>
            </div>

            {clusters.length === 0 ? (
                <p className="text-zinc-500 text-sm py-4 text-center">Nenhum login com GPS registrado para este cliente.</p>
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
                                    className={`rounded-xl p-3 border cursor-pointer transition-colors ${active ? 'border-[#D4AF37] bg-[#D4AF37]/5' : 'border-zinc-800 bg-black hover:border-zinc-600'}`}
                                >
                                    <div className="flex items-center gap-2 flex-wrap mb-1">
                                        {i === 0 && c.confidence !== 'baixa' && (
                                            <span className="text-[10px] font-bold uppercase bg-[#D4AF37] text-black px-2 py-0.5 rounded-full">Principal</span>
                                        )}
                                        <span className="text-white font-semibold text-sm">{c.label}</span>
                                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${confidenceStyle(c.confidence)}`}>confiança {c.confidence}</span>
                                    </div>
                                    <p className="font-mono text-xs text-zinc-300 flex items-center gap-2">
                                        {coord}
                                        <button
                                            onClick={e => { e.stopPropagation(); copy(coord, c.id); }}
                                            className="text-zinc-500 hover:text-white"
                                            title="Copiar coordenada"
                                        >
                                            <Copy size={11} />
                                        </button>
                                        {copied === c.id && <span className="text-green-400 font-sans">copiado</span>}
                                    </p>
                                    <p className="text-zinc-500 text-xs mt-1">
                                        {c.logins} logins · {c.points} pontos · ± {c.precisionMeters} m · {fmtDate(c.firstSeen)} – {fmtDate(c.lastSeen)}
                                    </p>
                                    {c.ips.length > 0 && (
                                        <p className="text-zinc-600 text-[11px] mt-0.5 truncate" title={c.ips.join(', ')}>
                                            <Globe size={10} className="inline mr-1" />{c.ips.join(', ')}
                                        </p>
                                    )}
                                    <div className="flex gap-2 mt-2" onClick={e => e.stopPropagation()}>
                                        <a href={wazeUrl(c.latitude, c.longitude)} target="_blank" rel="noopener noreferrer"
                                            className="flex-1 text-center text-xs font-bold py-2 rounded-lg bg-[#33ccff] text-black hover:opacity-90 flex items-center justify-center gap-1">
                                            <Navigation size={12} /> Waze
                                        </a>
                                        <a href={mapsRouteUrl(c.latitude, c.longitude)} target="_blank" rel="noopener noreferrer"
                                            className="flex-1 text-center text-xs font-bold py-2 rounded-lg bg-blue-600 text-white hover:bg-blue-500 flex items-center justify-center gap-1">
                                            <MapPin size={12} /> Google Maps
                                        </a>
                                        <a href={mapsViewUrl(c.latitude, c.longitude)} target="_blank" rel="noopener noreferrer"
                                            className="px-3 text-xs py-2 rounded-lg border border-zinc-700 text-zinc-300 hover:border-zinc-500 flex items-center" title="Ver no mapa">
                                            <ExternalLink size={12} />
                                        </a>
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    {/* Mapa do local selecionado */}
                    <div className="rounded-xl overflow-hidden border border-zinc-800 min-h-[300px] bg-black">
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
                            <div className="h-full flex items-center justify-center text-zinc-600 text-sm">Selecione um local</div>
                        )}
                    </div>
                </div>
            )}

            {/* Endereços declarados */}
            {declared.length > 0 && (
                <div>
                    <p className="text-zinc-400 text-xs font-bold uppercase mb-2">Endereços declarados</p>
                    <div className="space-y-1">
                        {declared.map((d, i) => (
                            <div key={i} className="bg-black rounded-lg px-3 py-2 text-sm flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                    <p className="text-zinc-500 text-xs">{d.source}{d.date ? ` · ${fmtDate(d.date)}` : ''}</p>
                                    <p className="text-white break-words">{d.address}</p>
                                </div>
                                {d.latitude != null && d.longitude != null && (
                                    <a href={wazeUrl(d.latitude, d.longitude)} target="_blank" rel="noopener noreferrer"
                                        className="text-[#33ccff] text-xs font-bold whitespace-nowrap hover:underline">Waze</a>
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
                    className="text-xs text-zinc-400 hover:text-white flex items-center gap-1"
                >
                    <Clock size={12} /> Histórico de acessos ({timeline.length})
                    {showTimeline ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
                {showTimeline && (
                    <div className="mt-2 max-h-[320px] overflow-auto border border-zinc-800 rounded-lg">
                        <table className="w-full text-xs">
                            <thead className="sticky top-0 bg-zinc-900 text-zinc-500">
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
                                        <tr key={t.id} className="border-t border-zinc-800/60 text-zinc-300">
                                            <td className="p-2 whitespace-nowrap">{fmtDateTime(t.at)}</td>
                                            <td className="p-2 whitespace-nowrap">{EVENT_LABEL[t.type] || t.type}</td>
                                            <td className="p-2 whitespace-nowrap">
                                                {t.latitude != null && t.longitude != null ? (
                                                    <a href={mapsViewUrl(t.latitude, t.longitude)} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">
                                                        {cl ? cl.label : `${t.latitude.toFixed(5)}, ${t.longitude.toFixed(5)}`}
                                                    </a>
                                                ) : <span className="text-red-400">sem GPS</span>}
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

            <p className="text-zinc-600 text-[11px]">
                Ponto calculado pela mediana do GPS de todos os acessos em cada local. Uso restrito a crédito e cobrança (LGPD).
            </p>
        </div>
    );
};

export default CustomerLocationIntel;
