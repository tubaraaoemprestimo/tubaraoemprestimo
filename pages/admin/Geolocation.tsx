import React, { useState, useEffect, useRef } from 'react';
import {
    MapPin, Navigation, Route, Users, AlertTriangle,
    Clock, Target, Play, CheckCircle, Trash2, Plus,
    Filter, RefreshCw, Download, Eye, ChevronRight, ExternalLink, Navigation2, X
} from 'lucide-react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/Toast';
import { Customer, GeoCluster, CollectionRoute } from '../../types';
import { geolocationService } from '../../services/geolocationService';
import { apiService } from '../../services/apiService';
import { locationTrackingService, CustomerLocation } from '../../services/locationTrackingService';

export const GeolocationPage: React.FC = () => {
    const { addToast } = useToast();
    const mapRef = useRef<HTMLDivElement>(null);

    const [customers, setCustomers] = useState<Customer[]>([]);
    const [customerLocations, setCustomerLocations] = useState<CustomerLocation[]>([]);
    const [clusters, setClusters] = useState<GeoCluster[]>([]);
    const [routes, setRoutes] = useState<CollectionRoute[]>([]);
    const [selectedCluster, setSelectedCluster] = useState<GeoCluster | null>(null);
    const [activeTab, setActiveTab] = useState<'map' | 'clusters' | 'routes'>('map');
    const [filterStatus, setFilterStatus] = useState<'all' | 'defaulted'>('all');
    const [isCreatingRoute, setIsCreatingRoute] = useState(false);
    const [selectedCustomersForRoute, setSelectedCustomersForRoute] = useState<Customer[]>([]);
    const [routeName, setRouteName] = useState('');

    useEffect(() => {
        loadData();
    }, []);

    const loadData = async () => {
        try {
            const [customersData, locationsData] = await Promise.all([
                apiService.getCustomers(),
                locationTrackingService.getAllLocations()
            ]);

            setCustomerLocations(locationsData);

            // Mesclar dados de localização real com clientes
            const customersWithGeo = customersData.map((c, index) => {
                // Buscar localização real do cliente
                const realLocation = locationsData.find(loc => loc.customerEmail === c.email);

                if (realLocation) {
                    // Usar localização real (GPS)
                    return {
                        ...c,
                        neighborhood: realLocation.address || c.neighborhood || 'Localização GPS',
                        city: realLocation.city || c.city || '',
                        state: realLocation.state || c.state || '',
                        latitude: realLocation.latitude,
                        longitude: realLocation.longitude,
                        lastLocationUpdate: realLocation.updatedAt,
                        hasRealTimeLocation: true
                    };
                } else {
                    // Fallback para dados cadastrais ou mock
                    const neighborhoods = Object.keys(geolocationService.neighborhoodCoordinates);
                    const randomNeighborhood = neighborhoods[index % neighborhoods.length];
                    const coords = geolocationService.neighborhoodCoordinates[randomNeighborhood];

                    return {
                        ...c,
                        neighborhood: c.neighborhood || randomNeighborhood,
                        city: c.city || 'Recife',
                        state: c.state || 'PE',
                        latitude: c.latitude || (coords.lat + (Math.random() - 0.5) * 0.01),
                        longitude: c.longitude || (coords.lng + (Math.random() - 0.5) * 0.01),
                        hasRealTimeLocation: false
                    };
                }
            });

            setCustomers(customersWithGeo);
            setClusters(geolocationService.generateClusters(customersWithGeo));
            setRoutes(geolocationService.getRoutes());
        } catch (error) {
            console.error('Error loading data:', error);
            addToast('Erro ao carregar dados', 'error');
        }
    };

    // Helper para obter localização de um cliente
    const getCustomerLocation = (email: string): CustomerLocation | undefined => {
        return customerLocations.find(loc => loc.customerEmail === email);
    };

    // Estado para cliente selecionado (modal de detalhes)
    const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

    // Funções de navegação
    const openInGoogleMaps = (lat: number, lng: number, name?: string) => {
        const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
        window.open(url, '_blank');
    };

    const openInWaze = (lat: number, lng: number) => {
        const url = `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
        window.open(url, '_blank');
    };

    const openInAppleMaps = (lat: number, lng: number, name?: string) => {
        const url = `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=d`;
        window.open(url, '_blank');
    };

    const filteredCustomers = filterStatus === 'defaulted'
        ? customers.filter(c => c.totalDebt > 0 || c.status === 'BLOCKED')
        : customers;

    const handleCreateRoute = () => {
        if (!routeName.trim()) {
            addToast('Digite um nome para a rota', 'warning');
            return;
        }
        if (selectedCustomersForRoute.length < 2) {
            addToast('Selecione pelo menos 2 clientes', 'warning');
            return;
        }

        const route = geolocationService.createCollectionRoute(routeName, selectedCustomersForRoute);
        setRoutes([...routes, route]);
        setIsCreatingRoute(false);
        setSelectedCustomersForRoute([]);
        setRouteName('');
        addToast(`Rota "${route.name}" criada com ${route.stops.length} paradas!`, 'success');
    };

    const handleDeleteRoute = (routeId: string) => {
        geolocationService.deleteRoute(routeId);
        setRoutes(routes.filter(r => r.id !== routeId));
        addToast('Rota excluída', 'success');
    };

    const handleStartRoute = (routeId: string) => {
        geolocationService.updateRouteStatus(routeId, 'IN_PROGRESS');
        setRoutes(routes.map(r => r.id === routeId ? { ...r, status: 'IN_PROGRESS' } : r));
        addToast('Rota iniciada!', 'success');
    };

    const handleCompleteRoute = (routeId: string) => {
        geolocationService.updateRouteStatus(routeId, 'COMPLETED');
        setRoutes(routes.map(r => r.id === routeId ? { ...r, status: 'COMPLETED' } : r));
        addToast('Rota concluída!', 'success');
    };

    const toggleCustomerForRoute = (customer: Customer) => {
        if (selectedCustomersForRoute.find(c => c.id === customer.id)) {
            setSelectedCustomersForRoute(selectedCustomersForRoute.filter(c => c.id !== customer.id));
        } else {
            setSelectedCustomersForRoute([...selectedCustomersForRoute, customer]);
        }
    };

    const getStatusColor = (customer: Customer) => {
        if (customer.status === 'BLOCKED') return '#ef4444';
        if (customer.totalDebt > 0) return '#f97316';
        return '#22c55e';
    };

    const getRiskColor = (rate: number) => {
        if (rate >= 50) return '#ef4444';
        if (rate >= 30) return '#f97316';
        if (rate >= 15) return '#eab308';
        return '#22c55e';
    };

    return (
        <div className="p-4 md:p-8 space-y-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                    <h1 className="text-2xl md:text-3xl font-bold text-acento-ouro flex items-center gap-3">
                        <MapPin size={32} /> Geolocalização e Rotas
                    </h1>
                    <p className="text-z-secundario mt-1">
                        Mapa de clientes, análise de inadimplência por região e otimização de rotas de cobrança
                    </p>
                </div>
                <div className="flex gap-2">
                    <Button variant="outline" onClick={loadData}>
                        <RefreshCw size={18} /> Atualizar
                    </Button>
                    <Button onClick={() => setIsCreatingRoute(!isCreatingRoute)}>
                        <Plus size={18} /> Nova Rota
                    </Button>
                </div>
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-blue-500/20 rounded-lg">
                            <Users size={20} className="text-sinal-blue-400" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-tinta">{customers.length}</p>
                            <p className="text-xs text-z-secundario">Clientes Mapeados</p>
                        </div>
                    </div>
                </div>

                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-purple-500/20 rounded-lg">
                            <Target size={20} className="text-sinal-purple-400" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-tinta">{clusters.length}</p>
                            <p className="text-xs text-z-secundario">Bairros</p>
                        </div>
                    </div>
                </div>

                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-orange-500/20 rounded-lg">
                            <AlertTriangle size={20} className="text-sinal-orange-400" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-tinta">
                                {customers.filter(c => c.totalDebt > 0).length}
                            </p>
                            <p className="text-xs text-z-secundario">Inadimplentes</p>
                        </div>
                    </div>
                </div>

                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-4">
                    <div className="flex items-center gap-3">
                        <div className="p-2 bg-green-500/20 rounded-lg">
                            <Route size={20} className="text-sinal-green-400" />
                        </div>
                        <div>
                            <p className="text-2xl font-bold text-tinta">{routes.length}</p>
                            <p className="text-xs text-z-secundario">Rotas Criadas</p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Tabs */}
            <div className="flex gap-2 border-b border-z-divisoria pb-2">
                {[
                    { id: 'map', label: 'Mapa', icon: MapPin },
                    { id: 'clusters', label: 'Clusters por Bairro', icon: Target },
                    { id: 'routes', label: 'Rotas de Cobrança', icon: Route },
                ].map(tab => (
                    <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id as any)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg transition-all ${activeTab === tab.id
                            ? 'bg-acento text-base-sobre-destaque font-medium'
                            : 'text-z-secundario hover:text-tinta hover:bg-z-apoio'
                            }`}
                    >
                        <tab.icon size={18} />
                        {tab.label}
                    </button>
                ))}
            </div>

            {/* Route Creation Panel */}
            {isCreatingRoute && (
                <div className="bg-z-cartao border border-acento-ouro rounded-xl p-6 animate-in slide-in-from-top">
                    <h3 className="text-lg font-bold text-acento-ouro mb-4 flex items-center gap-2">
                        <Navigation size={20} /> Criar Nova Rota de Cobrança
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                        <div>
                            <label className="block text-sm text-z-secundario mb-2">Nome da Rota</label>
                            <input
                                type="text"
                                value={routeName}
                                onChange={(e) => setRouteName(e.target.value)}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                placeholder="Ex: Rota Boa Viagem - Segunda"
                            />
                        </div>
                        <div className="flex items-end">
                            <p className="text-z-secundario">
                                <span className="text-acento-ouro font-bold">{selectedCustomersForRoute.length}</span> clientes selecionados
                            </p>
                        </div>
                        <div className="flex items-end gap-2">
                            <Button onClick={handleCreateRoute} className="flex-1">
                                <CheckCircle size={18} /> Criar Rota Otimizada
                            </Button>
                            <Button variant="outline" onClick={() => {
                                setIsCreatingRoute(false);
                                setSelectedCustomersForRoute([]);
                            }}>
                                Cancelar
                            </Button>
                        </div>
                    </div>
                    <p className="text-xs text-z-apagado">
                        Clique nos clientes no mapa ou na lista abaixo para adicioná-los à rota. O sistema otimizará automaticamente a ordem de visitas.
                    </p>
                </div>
            )}

            {/* Map Tab */}
            {activeTab === 'map' && (
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                    {/* Map Container */}
                    <div className="lg:col-span-2 bg-z-cartao border border-z-divisoria rounded-xl overflow-hidden">
                        <div className="bg-z-apoio p-4 flex justify-between items-center">
                            <h3 className="text-tinta font-medium flex items-center gap-2">
                                <MapPin size={18} className="text-acento-marca" /> Mapa de Clientes
                            </h3>
                            <div className="flex gap-2">
                                <button
                                    onClick={() => setFilterStatus('all')}
                                    className={`px-3 py-1 rounded-lg text-sm transition-all ${filterStatus === 'all' ? 'bg-acento text-base-sobre-destaque' : 'bg-z-trilho text-z-tinta-300'
                                        }`}
                                >
                                    Todos
                                </button>
                                <button
                                    onClick={() => setFilterStatus('defaulted')}
                                    className={`px-3 py-1 rounded-lg text-sm transition-all ${filterStatus === 'defaulted' ? 'bg-sinal-red-500 text-white' : 'bg-z-trilho text-z-tinta-300'
                                        }`}
                                >
                                    Inadimplentes
                                </button>
                            </div>
                        </div>

                        {/* Mapa Real com OpenStreetMap */}
                        <div
                            ref={mapRef}
                            className="h-[500px] bg-z-apoio relative overflow-hidden"
                        >
                            {/* OpenStreetMap Embed - visão geral da região */}
                            {(() => {
                                const customersWithCoords = filteredCustomers.filter(c => c.latitude && c.longitude);
                                const centerLat = customersWithCoords.length > 0
                                    ? customersWithCoords.reduce((s, c) => s + (c.latitude || 0), 0) / customersWithCoords.length
                                    : -8.0476;
                                const centerLng = customersWithCoords.length > 0
                                    ? customersWithCoords.reduce((s, c) => s + (c.longitude || 0), 0) / customersWithCoords.length
                                    : -34.8770;
                                return (
                                    <iframe
                                        width="100%"
                                        height="100%"
                                        frameBorder="0"
                                        scrolling="no"
                                        src={`https://www.openstreetmap.org/export/embed.html?bbox=${centerLng - 0.08},${centerLat - 0.06},${centerLng + 0.08},${centerLat + 0.06}&layer=mapnik`}
                                        style={{ border: 0 }}
                                    />
                                );
                            })()}

                            {/* Overlay com marcadores posicionados por GPS real */}
                            <div className="absolute inset-0 pointer-events-none">
                                {filteredCustomers.slice(0, 60).map((customer) => {
                                    if (!customer.latitude || !customer.longitude) return null;
                                    const customersWithCoords = filteredCustomers.filter(c => c.latitude && c.longitude);
                                    const centerLat = customersWithCoords.length > 0
                                        ? customersWithCoords.reduce((s, c) => s + (c.latitude || 0), 0) / customersWithCoords.length
                                        : -8.0476;
                                    const centerLng = customersWithCoords.length > 0
                                        ? customersWithCoords.reduce((s, c) => s + (c.longitude || 0), 0) / customersWithCoords.length
                                        : -34.8770;
                                    // Converter lat/lng para posição relativa no mapa
                                    const x = ((customer.longitude - (centerLng - 0.08)) / 0.16) * 100;
                                    const y = (1 - (customer.latitude - (centerLat - 0.06)) / 0.12) * 100;
                                    if (x < 0 || x > 100 || y < 0 || y > 100) return null;
                                    const isSelected = selectedCustomersForRoute.find(c => c.id === customer.id);

                                    return (
                                        <div
                                            key={customer.id}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                if (isCreatingRoute) {
                                                    toggleCustomerForRoute(customer);
                                                } else {
                                                    setSelectedCustomer(customer);
                                                }
                                            }}
                                            className={`absolute transform -translate-x-1/2 -translate-y-1/2 cursor-pointer pointer-events-auto transition-all hover:scale-150 hover:z-10 group`}
                                            style={{ left: `${x}%`, top: `${y}%` }}
                                            title={`${customer.name} - ${customer.neighborhood || ''}`}
                                        >
                                            <div
                                                className={`w-4 h-4 rounded-full shadow-lg border-2 border-base-fundo ${isSelected ? 'ring-2 ring-acento ring-offset-1 ring-offset-fundo' : ''}`}
                                                style={{ backgroundColor: getStatusColor(customer) }}
                                            />
                                            <div className="hidden group-hover:block absolute bottom-full left-1/2 -translate-x-1/2 mb-1 bg-black/90 text-white text-[10px] px-2 py-1 rounded whitespace-nowrap z-20">
                                                {customer.name}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            {/* Legend */}
                            <div className="absolute bottom-4 left-4 bg-black/80 backdrop-blur-sm rounded-lg p-3 text-xs z-10">
                                <p className="text-zinc-400 mb-2 font-medium">Legenda:</p>
                                <div className="flex items-center gap-2 mb-1">
                                    <div className="w-3 h-3 rounded-full bg-sinal-green-500" />
                                    <span className="text-zinc-300">Adimplente</span>
                                </div>
                                <div className="flex items-center gap-2 mb-1">
                                    <div className="w-3 h-3 rounded-full bg-orange-500" />
                                    <span className="text-zinc-300">Com Débito</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <div className="w-3 h-3 rounded-full bg-sinal-red-500" />
                                    <span className="text-zinc-300">Bloqueado</span>
                                </div>
                            </div>

                            {/* Info */}
                            <div className="absolute top-4 right-4 bg-black/80 backdrop-blur-sm rounded-lg p-3 text-xs z-10">
                                <p className="text-[#D4AF37] font-medium">
                                    {filteredCustomers.length} clientes exibidos
                                </p>
                                <p className="text-zinc-400">
                                    Clique no ponto para detalhes
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Customer List */}
                    <div className="bg-z-cartao border border-z-divisoria rounded-xl overflow-hidden">
                        <div className="bg-z-apoio p-4">
                            <h3 className="text-tinta font-medium flex items-center gap-2">
                                <Users size={18} className="text-acento-marca" /> Lista de Clientes
                            </h3>
                        </div>
                        <div className="max-h-[500px] overflow-y-auto divide-y divide-z-divisoria">
                            {filteredCustomers.map(customer => {
                                const location = getCustomerLocation(customer.email);
                                return (
                                    <div
                                        key={customer.id}
                                        onClick={() => {
                                            if (isCreatingRoute) {
                                                toggleCustomerForRoute(customer);
                                            } else {
                                                setSelectedCustomer(customer);
                                            }
                                        }}
                                        className={`p-4 hover:bg-z-apoio/50 transition-all cursor-pointer ${selectedCustomersForRoute.find(c => c.id === customer.id)
                                            ? 'bg-acento-ouro/10 border-l-4 border-acento-ouro'
                                            : ''
                                            }`}
                                    >
                                        <div className="flex items-start gap-3">
                                            <div className="flex flex-col items-center gap-1 mt-1">
                                                <div
                                                    className="w-3 h-3 rounded-full"
                                                    style={{ backgroundColor: getStatusColor(customer) }}
                                                />
                                                {location && (
                                                    <MapPin size={12} className="text-sinal-green-400" title="Localização GPS ativa" />
                                                )}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <p className="text-tinta font-medium truncate">{customer.name}</p>
                                                    {location && (
                                                        <span className="text-[10px] bg-green-500/20 text-sinal-green-400 px-1.5 py-0.5 rounded flex items-center gap-1">
                                                            📍 GPS
                                                        </span>
                                                    )}
                                                </div>
                                                {/* Endereço atual (GPS ou cadastro) */}
                                                <p className="text-xs text-z-secundario mt-0.5">
                                                    {location?.address || customer.neighborhood || 'Sem localização'}
                                                </p>
                                                {location?.city && (
                                                    <p className="text-[10px] text-z-apagado">
                                                        {location.city}{location.state ? `, ${location.state}` : ''}
                                                    </p>
                                                )}
                                                {/* Horário da última atualização */}
                                                {location?.updatedAt && (
                                                    <p className="text-[10px] text-sinal-green-500 mt-1">
                                                        🕐 {locationTrackingService.formatTimeAgo(location.updatedAt)}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="flex flex-col items-end gap-2">
                                                {customer.totalDebt > 0 && (
                                                    <span className="text-xs bg-red-500/20 text-sinal-red-400 px-2 py-1 rounded whitespace-nowrap">
                                                        R$ {customer.totalDebt.toLocaleString()}
                                                    </span>
                                                )}
                                                {/* Botão para abrir detalhes/mapa */}
                                                {location && (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setSelectedCustomer(customer);
                                                        }}
                                                        className="flex items-center gap-1 text-[10px] bg-blue-500/20 text-sinal-blue-400 px-2 py-1 rounded hover:bg-blue-500/30 transition-colors"
                                                    >
                                                        <Navigation2 size={10} /> Ir até
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* Clusters Tab */}
            {activeTab === 'clusters' && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {clusters.map(cluster => (
                        <div
                            key={cluster.id}
                            onClick={() => setSelectedCluster(selectedCluster?.id === cluster.id ? null : cluster)}
                            className={`bg-z-cartao border rounded-xl p-6 cursor-pointer transition-all hover:scale-[1.02] ${selectedCluster?.id === cluster.id
                                ? 'border-acento-ouro ring-2 ring-acento/20'
                                : 'border-z-divisoria hover:border-z-borda'
                                }`}
                        >
                            <div className="flex items-start justify-between mb-4">
                                <div>
                                    <h3 className="text-lg font-bold text-tinta">{cluster.neighborhood}</h3>
                                    <p className="text-sm text-z-apagado">{cluster.city}</p>
                                </div>
                                <div
                                    className="px-3 py-1 rounded-full text-sm font-medium"
                                    style={{
                                        backgroundColor: `${getRiskColor(cluster.defaultRate)}20`,
                                        color: getRiskColor(cluster.defaultRate)
                                    }}
                                >
                                    {cluster.defaultRate}% risco
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-4">
                                <div className="bg-base-rebaixo/30 rounded-lg p-3">
                                    <p className="text-2xl font-bold text-tinta">{cluster.customerCount}</p>
                                    <p className="text-xs text-z-apagado">Clientes</p>
                                </div>
                                <div className="bg-base-rebaixo/30 rounded-lg p-3">
                                    <p className="text-2xl font-bold text-sinal-red-400">
                                        R$ {(cluster.totalDebt / 1000).toFixed(1)}k
                                    </p>
                                    <p className="text-xs text-z-apagado">Dívida Total</p>
                                </div>
                            </div>

                            {/* Risk Bar */}
                            <div className="mt-4">
                                <div className="flex justify-between text-xs text-z-apagado mb-1">
                                    <span>Risco de Inadimplência</span>
                                    <span>{cluster.defaultRate}%</span>
                                </div>
                                <div className="h-2 bg-z-apoio rounded-full overflow-hidden">
                                    <div
                                        className="h-full rounded-full transition-all"
                                        style={{
                                            width: `${cluster.defaultRate}%`,
                                            backgroundColor: getRiskColor(cluster.defaultRate)
                                        }}
                                    />
                                </div>
                            </div>

                            {selectedCluster?.id === cluster.id && (
                                <div className="mt-4 pt-4 border-t border-z-divisoria">
                                    <p className="text-sm text-z-secundario mb-2">Clientes neste bairro:</p>
                                    <div className="flex flex-wrap gap-1">
                                        {cluster.customers.slice(0, 5).map(c => (
                                            <span key={c.id} className="text-xs bg-z-apoio text-z-tinta-300 px-2 py-1 rounded">
                                                {c.name.split(' ')[0]}
                                            </span>
                                        ))}
                                        {cluster.customers.length > 5 && (
                                            <span className="text-xs bg-acento-ouro/20 text-acento-ouro px-2 py-1 rounded">
                                                +{cluster.customers.length - 5}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {/* Routes Tab */}
            {activeTab === 'routes' && (
                <div className="space-y-4">
                    {routes.length === 0 ? (
                        <div className="bg-z-cartao border border-z-divisoria rounded-xl p-12 text-center">
                            <Route size={48} className="text-z-sutil mx-auto mb-4" />
                            <h3 className="text-xl font-bold text-z-secundario mb-2">Nenhuma rota criada</h3>
                            <p className="text-z-apagado mb-4">
                                Crie rotas otimizadas para cobrança presencial
                            </p>
                            <Button onClick={() => { setActiveTab('map'); setIsCreatingRoute(true); }}>
                                <Plus size={18} /> Criar Primeira Rota
                            </Button>
                        </div>
                    ) : (
                        routes.map(route => (
                            <div key={route.id} className="bg-z-cartao border border-z-divisoria rounded-xl overflow-hidden">
                                <div className="bg-z-apoio p-4 flex flex-wrap items-center justify-between gap-4">
                                    <div className="flex items-center gap-4">
                                        <div className={`p-2 rounded-lg ${route.status === 'COMPLETED' ? 'bg-green-500/20' :
                                            route.status === 'IN_PROGRESS' ? 'bg-yellow-500/20' : 'bg-z-trilho'
                                            }`}>
                                            <Route size={20} className={
                                                route.status === 'COMPLETED' ? 'text-sinal-green-400' :
                                                    route.status === 'IN_PROGRESS' ? 'text-sinal-yellow-400' : 'text-z-secundario'
                                            } />
                                        </div>
                                        <div>
                                            <h3 className="text-tinta font-bold">{route.name}</h3>
                                            <p className="text-xs text-z-apagado">
                                                Criada em {new Date(route.date).toLocaleDateString()}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-6 text-sm">
                                        <div className="text-z-secundario">
                                            <span className="text-tinta font-bold">{route.stops.length}</span> paradas
                                        </div>
                                        <div className="text-z-secundario">
                                            <span className="text-tinta font-bold">{route.totalDistance.toFixed(1)}</span> km
                                        </div>
                                        <div className="text-z-secundario">
                                            <span className="text-tinta font-bold">{route.totalTime}</span> min
                                        </div>

                                        <div className="flex gap-2">
                                            {route.status === 'PLANNED' && (
                                                <Button size="sm" onClick={() => handleStartRoute(route.id)}>
                                                    <Play size={14} /> Iniciar
                                                </Button>
                                            )}
                                            {route.status === 'IN_PROGRESS' && (
                                                <Button size="sm" onClick={() => handleCompleteRoute(route.id)}>
                                                    <CheckCircle size={14} /> Concluir
                                                </Button>
                                            )}
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() => handleDeleteRoute(route.id)}
                                                className="text-sinal-red-400 border-red-400/50 hover:bg-red-500/10"
                                            >
                                                <Trash2 size={14} />
                                            </Button>
                                        </div>
                                    </div>
                                </div>

                                {/* Route Stops */}
                                <div className="p-4">
                                    <div className="flex items-center gap-2 text-sm text-z-apagado mb-4">
                                        <Clock size={14} />
                                        <span>Ordem otimizada de visitas:</span>
                                    </div>

                                    <div className="space-y-2">
                                        {route.stops.map((stop, index) => (
                                            <div key={stop.customer.id} className="flex items-center gap-4 p-3 bg-base-rebaixo/30 rounded-lg">
                                                <div className="w-8 h-8 rounded-full bg-acento flex items-center justify-center text-base-sobre-destaque font-bold text-sm">
                                                    {stop.order}
                                                </div>
                                                <div className="flex-1">
                                                    <p className="text-tinta font-medium">{stop.customer.name}</p>
                                                    <p className="text-xs text-z-apagado">{stop.customer.neighborhood || 'Sem bairro'}</p>
                                                </div>
                                                <div className="text-right text-sm">
                                                    <p className="text-z-secundario">{stop.distance} km</p>
                                                    <p className="text-xs text-z-apagado">~{stop.estimatedTime} min</p>
                                                </div>
                                                {stop.customer.totalDebt > 0 && (
                                                    <div className="text-right">
                                                        <p className="text-sinal-red-400 font-bold">R$ {stop.customer.totalDebt.toLocaleString()}</p>
                                                        <p className="text-xs text-z-apagado">a cobrar</p>
                                                    </div>
                                                )}
                                                {index < route.stops.length - 1 && (
                                                    <ChevronRight size={16} className="text-z-sutil" />
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            )}

            {/* Modal de Localização do Cliente */}
            {selectedCustomer && (() => {
                const loc = getCustomerLocation(selectedCustomer.email);
                const hasGPS = !!loc;
                const lat = loc?.latitude || selectedCustomer.latitude;
                const lng = loc?.longitude || selectedCustomer.longitude;
                const hasCoords = !!(lat && lng);

                return (
                    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                        <div className="bg-z-cartao rounded-2xl border border-z-divisoria w-full max-w-2xl max-h-[90vh] overflow-y-auto">
                            {/* Header */}
                            <div className="bg-z-apoio p-4 flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className={`p-2 rounded-lg ${hasGPS ? 'bg-green-500/20' : 'bg-z-trilho'}`}>
                                        <MapPin size={20} className={hasGPS ? 'text-sinal-green-400' : 'text-z-secundario'} />
                                    </div>
                                    <div>
                                        <h3 className="text-tinta font-bold">{selectedCustomer.name}</h3>
                                        <p className="text-xs text-z-secundario">
                                            {loc?.address || selectedCustomer.neighborhood || selectedCustomer.city || 'Sem endereço registrado'}
                                        </p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => setSelectedCustomer(null)}
                                    className="p-2 hover:bg-z-trilho rounded-lg transition-colors"
                                >
                                    <X size={20} className="text-z-secundario" />
                                </button>
                            </div>

                            {/* Mapa Embed (OpenStreetMap) */}
                            {hasCoords && (
                                <div className="h-[300px] bg-z-apoio">
                                    <iframe
                                        width="100%"
                                        height="100%"
                                        frameBorder="0"
                                        scrolling="no"
                                        src={`https://www.openstreetmap.org/export/embed.html?bbox=${lng! - 0.005},${lat! - 0.005},${lng! + 0.005},${lat! + 0.005}&layer=mapnik&marker=${lat},${lng}`}
                                        style={{ border: 0 }}
                                    />
                                </div>
                            )}

                            {!hasCoords && (
                                <div className="h-[150px] bg-z-apoio flex items-center justify-center">
                                    <div className="text-center text-z-apagado">
                                        <MapPin size={32} className="mx-auto mb-2 opacity-40" />
                                        <p className="text-sm">Localização GPS não disponível</p>
                                        <p className="text-xs mt-1">O cliente ainda não compartilhou a localização</p>
                                    </div>
                                </div>
                            )}

                            {/* Informações do Cliente */}
                            <div className="p-4 space-y-4">
                                <div className="grid grid-cols-2 gap-4 text-sm">
                                    <div className="bg-z-apoio rounded-lg p-3">
                                        <p className="text-z-apagado text-xs">Nome</p>
                                        <p className="text-tinta font-medium">{selectedCustomer.name}</p>
                                    </div>
                                    <div className="bg-z-apoio rounded-lg p-3">
                                        <p className="text-z-apagado text-xs">CPF</p>
                                        <p className="text-tinta font-mono">{selectedCustomer.cpf}</p>
                                    </div>
                                    <div className="bg-z-apoio rounded-lg p-3">
                                        <p className="text-z-apagado text-xs">Telefone</p>
                                        <p className="text-tinta font-medium">{selectedCustomer.phone || 'Não informado'}</p>
                                    </div>
                                    <div className="bg-z-apoio rounded-lg p-3">
                                        <p className="text-z-apagado text-xs">Status</p>
                                        <p className={`font-bold ${selectedCustomer.status === 'BLOCKED' ? 'text-sinal-red-400' : 'text-sinal-green-400'}`}>
                                            {selectedCustomer.status === 'BLOCKED' ? 'Bloqueado' : 'Ativo'}
                                        </p>
                                    </div>
                                    {selectedCustomer.totalDebt > 0 && (
                                        <div className="bg-sinal-red-900/20 border border-sinal-red-800 rounded-lg p-3">
                                            <p className="text-z-apagado text-xs">Dívida</p>
                                            <p className="text-sinal-red-400 font-bold">R$ {selectedCustomer.totalDebt.toLocaleString()}</p>
                                        </div>
                                    )}
                                    {loc?.address && (
                                        <div className="bg-z-apoio rounded-lg p-3">
                                            <p className="text-z-apagado text-xs">Endereço (GPS)</p>
                                            <p className="text-tinta font-medium">{loc.address}</p>
                                        </div>
                                    )}
                                    {hasCoords && (
                                        <>
                                            <div className="bg-z-apoio rounded-lg p-3">
                                                <p className="text-z-apagado text-xs">Coordenadas GPS</p>
                                                <p className="text-tinta font-mono text-xs">{lat!.toFixed(6)}, {lng!.toFixed(6)}</p>
                                            </div>
                                            <div className="bg-z-apoio rounded-lg p-3">
                                                <p className="text-z-apagado text-xs">Última Atualização</p>
                                                <p className="text-sinal-green-400 font-medium">
                                                    {loc?.updatedAt ? locationTrackingService.formatTimeAgo(loc.updatedAt) : 'Dados cadastrais'}
                                                </p>
                                            </div>
                                        </>
                                    )}
                                </div>

                                {/* Botões de Navegação */}
                                {hasCoords && (
                                    <div className="border-t border-z-divisoria pt-4">
                                        <p className="text-z-secundario text-sm mb-3 flex items-center gap-2">
                                            <Navigation2 size={14} /> Ir até o cliente:
                                        </p>
                                        <div className="grid grid-cols-3 gap-3">
                                            <button
                                                onClick={() => openInGoogleMaps(lat!, lng!, selectedCustomer.name)}
                                                className="flex flex-col items-center gap-2 p-4 bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors"
                                            >
                                                <img src="https://www.gstatic.com/images/branding/product/2x/maps_48dp.png" alt="Google Maps" className="w-8 h-8" />
                                                <span className="text-white text-sm font-medium">Google Maps</span>
                                            </button>
                                            <button
                                                onClick={() => openInWaze(lat!, lng!)}
                                                className="flex flex-col items-center gap-2 p-4 bg-sinal-cyan-600 hover:bg-cyan-700 rounded-xl transition-colors"
                                            >
                                                <span className="text-2xl">🚗</span>
                                                <span className="text-white text-sm font-medium">Waze</span>
                                            </button>
                                            <button
                                                onClick={() => openInAppleMaps(lat!, lng!, selectedCustomer.name)}
                                                className="flex flex-col items-center gap-2 p-4 bg-z-trilho hover:bg-z-trilho-forte rounded-xl transition-colors"
                                            >
                                                <span className="text-2xl">🗺️</span>
                                                <span className="text-tinta text-sm font-medium">Apple Maps</span>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
};
