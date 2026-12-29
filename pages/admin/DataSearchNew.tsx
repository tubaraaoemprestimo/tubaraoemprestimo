import React, { useState } from 'react';
import { Search, User, Phone, MapPin, Database, Copy, Building2, UserSearch, Car, Mail, Home, Briefcase, Users, Calendar, DollarSign, Shield, AlertTriangle, ExternalLink, FileText, CreditCard, Heart, GraduationCap, Skull, Check, Loader2, Download } from 'lucide-react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/Toast';
import { api } from '../../services/apiClient';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { brl, cartao, corpo, dataHora, dia, type DaTela, type Registro, type Texto } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

type TabType = 'cpf' | 'cnpj' | 'contatos' | 'nome-endereco' | 'veiculo';

interface TrackFlowResponse {
    success: boolean;
    api: string;
    data?: any;
    error?: string;
}

export const DataSearchNew: React.FC = () => {
    const { addToast } = useToast();
    const [activeTab, setActiveTab] = useState<TabType>('cpf');
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<any>(null);
    const [history, setHistory] = useState<any[]>([]);
    const [loadingHistory, setLoadingHistory] = useState(false);
    const [showHistory, setShowHistory] = useState(false);

    // Filtros do histórico
    const [filterPeriod, setFilterPeriod] = useState<'all' | 'today' | 'week' | 'month'>('all');
    const [filterStatus, setFilterStatus] = useState<'all' | 'success' | 'error'>('all');
    const [filterSearch, setFilterSearch] = useState('');

    // Form states
    const [cpf, setCpf] = useState('');
    const [cnpj, setCnpj] = useState('');
    const [telefone, setTelefone] = useState('');
    const [email, setEmail] = useState('');
    const [nome, setNome] = useState('');
    const [uf, setUf] = useState('');
    const [cidade, setCidade] = useState('');
    const [placa, setPlaca] = useState('');
    const [veiculoType, setVeiculoType] = useState<'placa' | 'cpf' | 'cnpj' | 'renavam' | 'chassi'>('placa');
    const [veiculoValue, setVeiculoValue] = useState('');

    // Carregar histórico ao montar componente
    React.useEffect(() => {
        loadHistory();
    }, [activeTab]);

    const handleSearch = async () => {
        setLoading(true);
        setResult(null);

        try {
            let apiType = '';
            let queryParams: any = {};

            switch (activeTab) {
                case 'cpf':
                    if (!cpf) {
                        addToast('Digite um CPF', 'warning');
                        setLoading(false);
                        return;
                    }
                    apiType = 'cpf';
                    queryParams.cpf = cpf.replace(/\D/g, '');
                    break;

                case 'cnpj':
                    if (!cnpj) {
                        addToast('Digite um CNPJ', 'warning');
                        setLoading(false);
                        return;
                    }
                    apiType = 'cnpj';
                    queryParams.cnpj = cnpj.replace(/\D/g, '');
                    break;

                case 'contatos':
                    if (cpf) queryParams.cpf = cpf.replace(/\D/g, '');
                    if (cnpj) queryParams.cnpj = cnpj.replace(/\D/g, '');
                    if (telefone) queryParams.telefone = telefone.replace(/\D/g, '');
                    if (email) queryParams.email = email;
                    if (nome) queryParams.nome = nome;

                    if (!cpf && !cnpj && !telefone && !email && !nome) {
                        addToast('Preencha pelo menos um campo', 'warning');
                        setLoading(false);
                        return;
                    }
                    apiType = 'contatos';
                    break;

                case 'nome-endereco':
                    if (nome) queryParams.nome = nome;
                    if (cpf) queryParams.cpf = cpf.replace(/\D/g, '');
                    if (uf) queryParams.uf = uf;
                    if (cidade) queryParams.cidade = cidade;

                    if (!nome && !cpf) {
                        addToast('Digite um nome ou CPF', 'warning');
                        setLoading(false);
                        return;
                    }
                    apiType = 'nome-endereco';
                    break;

                case 'veiculo':
                    if (!veiculoValue) {
                        addToast('Digite um valor para busca', 'warning');
                        setLoading(false);
                        return;
                    }
                    apiType = 'historico-veicular';
                    queryParams.tvalue = veiculoType;
                    // Placa e chassi precisam manter letras, só remove espaços e traços
                    if (veiculoType === 'placa' || veiculoType === 'chassi') {
                        queryParams.value = veiculoValue.replace(/[\s\-]/g, '').toUpperCase();
                    } else {
                        queryParams.value = veiculoValue.replace(/\D/g, '');
                    }
                    break;
            }

            // Chamar backend que salva no banco e consulta TrackFlow
            const { data: response, error } = await api.post<any>('/trackflow/query',
                { apiType, queryParams },
                { timeout: 90000 }
            );

            if (error) {
                addToast(error.error || 'Erro ao consultar API', 'error');
                setLoading(false);
                return;
            }

            if (response.success) {
                setResult(response.data);
                if (response.cached) {
                    addToast('Consulta em cache (últimas 24h)', 'info');
                } else {
                    addToast('Consulta realizada com sucesso!', 'success');
                }
                loadHistory(); // Recarregar histórico após nova consulta
            } else {
                addToast(response.error || 'Erro na consulta', 'error');
            }
        } catch (error: any) {
            console.error('Erro na consulta TrackFlow:', error);
            addToast(error?.error || 'Erro ao consultar API', 'error');
        } finally {
            setLoading(false);
        }
    };

    const loadHistory = async () => {
        setLoadingHistory(true);
        try {
            const apiTypeMap: any = {
                'cpf': 'cpf',
                'cnpj': 'cnpj',
                'contatos': 'contatos',
                'nome-endereco': 'nome-endereco',
                'veiculo': 'historico-veicular'
            };

            const { data: response } = await api.get<any>(`/trackflow/history`, {
                params: { apiType: apiTypeMap[activeTab], limit: 100 }
            });

            if (response && response.success) {
                setHistory(response.queries || []);
            }
        } catch (error) {
            console.error('Erro ao carregar histórico:', error);
        } finally {
            setLoadingHistory(false);
        }
    };

    // Calcular estatísticas do histórico
    const getStatistics = () => {
        const total = history.length;
        const success = history.filter(h => h.success).length;
        const error = history.filter(h => !h.success).length;
        const cached = history.filter(h => h.response?.cached).length;

        // Consultas por tipo
        const byType: any = {};
        history.forEach(h => {
            byType[h.apiType] = (byType[h.apiType] || 0) + 1;
        });

        // Consultas por dia (últimos 7 dias)
        const byDay: any = {};
        const last7Days = Array.from({ length: 7 }, (_, i) => {
            const date = new Date();
            date.setDate(date.getDate() - i);
            return date.toISOString().split('T')[0];
        }).reverse();

        last7Days.forEach(day => {
            byDay[day] = 0;
        });

        history.forEach(h => {
            const day = new Date(h.createdAt).toISOString().split('T')[0];
            if (byDay[day] !== undefined) {
                byDay[day]++;
            }
        });

        return {
            total,
            success,
            error,
            cached,
            successRate: total > 0 ? ((success / total) * 100).toFixed(1) : '0',
            byType,
            byDay
        };
    };

    const viewHistoryItem = (item: any) => {
        if (item.success && item.response) {
            setResult(item.response);
            setShowHistory(false);
            addToast('Consulta carregada do histórico', 'info');
        }
    };

    // Filtrar histórico
    const getFilteredHistory = () => {
        let filtered = [...history];

        // Filtro por período
        if (filterPeriod !== 'all') {
            const now = new Date();
            const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

            filtered = filtered.filter(item => {
                const itemDate = new Date(item.createdAt);

                if (filterPeriod === 'today') {
                    return itemDate >= today;
                } else if (filterPeriod === 'week') {
                    const weekAgo = new Date(today);
                    weekAgo.setDate(weekAgo.getDate() - 7);
                    return itemDate >= weekAgo;
                } else if (filterPeriod === 'month') {
                    const monthAgo = new Date(today);
                    monthAgo.setMonth(monthAgo.getMonth() - 1);
                    return itemDate >= monthAgo;
                }
                return true;
            });
        }

        // Filtro por status
        if (filterStatus !== 'all') {
            filtered = filtered.filter(item => {
                if (filterStatus === 'success') return item.success;
                if (filterStatus === 'error') return !item.success;
                return true;
            });
        }

        // Filtro por busca (CPF, CNPJ, Placa, etc)
        if (filterSearch.trim()) {
            const search = filterSearch.toLowerCase().replace(/\D/g, '');
            filtered = filtered.filter(item => {
                const params = JSON.stringify(item.queryParams).toLowerCase().replace(/\D/g, '');
                return params.includes(search);
            });
        }

        return filtered;
    };

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
        addToast('Copiado!', 'success');
    };

    const formatCPF = (cpf: string) => {
        return cpf?.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') || cpf;
    };

    const formatCNPJ = (cnpj: string) => {
        return cnpj?.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') || cnpj;
    };

    const formatPhone = (phone: string) => {
        const clean = phone?.replace(/\D/g, '') || '';
        if (clean.length === 11) {
            return clean.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
        } else if (clean.length === 10) {
            return clean.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
        }
        return phone;
    };

    const formatDate = (dateStr: string) => {
        if (!dateStr) return 'N/A';
        try {
            const date = new Date(dateStr);
            return date.toLocaleDateString('pt-BR');
        } catch {
            return dateStr;
        }
    };

    const resetForm = () => {
        setCpf('');
        setCnpj('');
        setTelefone('');
        setEmail('');
        setNome('');
        setUf('');
        setCidade('');
        setPlaca('');
        setVeiculoValue('');
        setResult(null);
    };

    // Exportar resultado para PDF
    const exportToPDF = async () => {
        if (!result) {
            addToast('Nenhum resultado para exportar', 'warning');
            return;
        }

        try {
            addToast('Gerando PDF...', 'info');

            const element = document.getElementById('result-container');
            if (!element) {
                addToast('Erro ao capturar resultado', 'error');
                return;
            }

            // Capturar o elemento como imagem
            const canvas = await html2canvas(element, {
                scale: 2,
                backgroundColor: '#000000',
                logging: false,
                useCORS: true,
                onclone: (copia: Document) => { copia.documentElement.setAttribute('data-tubarao-theme', 'preto'); copia.querySelectorAll('[data-ver-detalhes]').forEach(b => b.remove()); }
            });

            const imgData = canvas.toDataURL('image/png');
            const pdf = new jsPDF({
                orientation: 'portrait',
                unit: 'mm',
                format: 'a4'
            });

            const imgWidth = 210; // A4 width in mm
            const pageHeight = 297; // A4 height in mm
            const imgHeight = (canvas.height * imgWidth) / canvas.width;
            let heightLeft = imgHeight;
            let position = 0;

            // Adicionar primeira página
            pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
            heightLeft -= pageHeight;

            // Adicionar páginas extras se necessário
            while (heightLeft > 0) {
                position = heightLeft - imgHeight;
                pdf.addPage();
                pdf.addImage(imgData, 'PNG', 0, position, imgWidth, imgHeight);
                heightLeft -= pageHeight;
            }

            // Gerar nome do arquivo
            const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
            const apiType = result.api || 'consulta';
            const fileName = `TrackFlow_${apiType}_${timestamp}.pdf`;

            // Salvar PDF
            pdf.save(fileName);
            addToast('PDF exportado com sucesso!', 'success');
        } catch (error: any) {
            console.error('Erro ao exportar PDF:', error);
            addToast('Erro ao exportar PDF: ' + error.message, 'error');
        }
    };

    // Origem dos detalhes. Não faz consulta nova nem copia documento, chassi ou endereço completo.
    const FONTE_HIST = 'Consultas gravadas (GET /trackflow/history)';
    const AVISO_HIST = 'Só entram as 100 consultas mais recentes feitas por você, e só do tipo da aba aberta. Não é o total da empresa.';
    const dadoConsultado = (q: any) => Object.entries(q || {}).filter(([k]) => ['cpf', 'cnpj', 'telefone', 'value'].includes(k)).map(([k, v]) => `${String(k === 'value' ? q.tvalue || 'dado' : k).toUpperCase()} final ${String(v).slice(-4)}`).join(', ');
    const registroDaConsulta = (h: any): Registro => ({
        id: h.id, titulo: dadoConsultado(h.queryParams) || String(h.apiType).toUpperCase(), detalhe: h.success ? String(h.apiType).toUpperCase() : h.errorMsg || 'Erro sem descrição', quando: h.createdAt, situacao: h.success ? 'Sucesso' : 'Erro',
        campos: [['Tipo', String(h.apiType).toUpperCase()], ['Dado consultado', dadoConsultado(h.queryParams) || 'Nome ou e-mail'], ['Data e hora', dataHora(h.createdAt)], ['Resultado', h.success ? 'Sucesso' : 'Erro'], ['Erro', h.success ? null : h.errorMsg]]
    });
    const deConsultas = (titulo: string, definicao: string, lista: any[], extra: Partial<DaTela> = {}) => (): DaTela => ({
        titulo, valor: String(lista.length), definicao, fonte: FONTE_HIST, periodo: 'As 100 consultas mais recentes', aviso: AVISO_HIST, total: lista.length, registros: lista.map(h => ({ ...registroDaConsulta(h), soma: 1 })), ...extra
    });
    const daConsulta = (h: any) => (): DaTela => ({ titulo: `Consulta ${String(h.apiType).toUpperCase()}`, valor: h.success ? 'Sucesso' : 'Erro', definicao: 'Consulta feita ao fornecedor externo de dados.', fonte: FONTE_HIST, periodo: dataHora(h.createdAt), aviso: h.success ? 'Para rever o resultado, clique na consulta na lista. Isso não gera nova cobrança.' : 'Consulta com erro não tem resultado para abrir.', campos: registroDaConsulta(h).campos });
    const doFornecedor = (titulo: string, valor: string, definicao: string, extra: Partial<DaTela> = {}) => (): DaTela => ({ titulo, valor, definicao, fonte: 'TrackFlow, fornecedor externo (POST /trackflow/query)', periodo: 'Resposta da consulta que está na tela', ...extra });
    const doCadastro = (titulo: string, c: any) => doFornecedor(titulo, c.nome || 'Nome não informado', 'Dados cadastrais devolvidos pelo fornecedor para o documento consultado.', {
        aviso: 'Renda e classe social são estimativas do fornecedor. Os números de documento ficam só no card.',
        campos: [['Data de nascimento', c.dataNasc], ['Idade', c.idade ? `${c.idade} anos` : 'Indisponível'], ['Naturalidade', c.naturalidade], ['Escolaridade', c.escolaridade], ['Renda estimada', c.renda], ['Classe social', c.classeSocial]]
    });
    const deEnderecos = (titulo: string, lista: any[], visiveis: number) => doFornecedor(titulo, String(lista.length), 'Endereços que o fornecedor associa à pessoa.', {
        aviso: `A tela mostra os ${visiveis} primeiros. Rua, número e CEP ficam só no card.`, total: lista.length,
        registros: lista.map((e, i) => ({ id: String(i), titulo: [e.cidade, e.uf].filter(Boolean).join('/') || `Endereço ${i + 1}`, detalhe: [e.classificacao && `Classificação ${e.classificacao}`, e.dataInformacao && `informado em ${formatDate(e.dataInformacao)}`].filter(Boolean).join(', '), soma: 1 }))
    });
    const deTelefones = (titulo: string, lista: any[], visiveis: number) => doFornecedor(titulo, String(lista.length), 'Telefones que o fornecedor associa à pessoa.', {
        aviso: `A tela mostra os ${visiveis} primeiros. Os demais aparecem aqui só com o final do número.`, total: lista.length,
        registros: lista.map((t, i) => ({ id: String(i), titulo: i < visiveis ? formatPhone(t.telefone) : `Telefone final ${String(t.telefone || '').slice(-4)}`, detalhe: [t.tipo === 3 ? 'Celular' : t.tipo === 1 ? 'Fixo' : 'Outro', t.classificacao && `classificação ${t.classificacao}`].filter(Boolean).join(', '), soma: 1 }))
    });
    const dasFotos = (lista: string[]) => doFornecedor('Fotos do Veículo', String(lista.length), 'Fotos que o fornecedor enviou para este veículo.', { aviso: 'A tela mostra as 8 primeiras. Clique numa foto para abrir em tamanho maior.', campos: [['Fotos recebidas', lista.length], ['Fotos na tela', Math.min(8, lista.length)]] });
    const deEmails =(lista: any[]) => doFornecedor('E-mails', String(lista.length), 'E-mails que o fornecedor associa à pessoa.', { total: lista.length, registros: lista.map((e, i) => ({ id: String(i), titulo: e.email || 'Não informado', soma: 1 })) });
    const respostaBruta =(titulo: string, data: any) => doFornecedor(titulo, 'Resposta recebida', 'Resposta do fornecedor sem formatação.', { aviso: 'O conteúdo completo fica só no card, porque pode ter documentos e endereços.', campos: [['Grupos de dados recebidos', data && typeof data === 'object' ? Object.keys(data).length : 0]] });

    // Renderizar dados formatados baseado no tipo de consulta
    const renderFormattedData = (result: any) => {
        const data = result.data;

        // CPF ou Contatos (retorna dados de pessoa)
        if (result.api === 'cpf' || result.api === 'contatos') {
            const pessoa = data?.consulta || data?.consulta?.[0]?.consulta || {};
            const cadastral = pessoa?.cadastral || {};

            return (
                <div className="space-y-6">
                    {/* Dados Cadastrais */}
                    <div {...cartao('admin.investigacao.cadastro', doCadastro('Dados Cadastrais', cadastral))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                            <User size={24} /> Dados Cadastrais
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            <InfoCard label="Nome" value={cadastral.nome} icon={<User size={16} />} />
                            <InfoCard label="CPF" value={formatCPF(cadastral.cpf)} icon={<CreditCard size={16} />} />
                            <InfoCard label="Data Nascimento" value={cadastral.dataNasc} icon={<Calendar size={16} />} />
                            <InfoCard label="Idade" value={cadastral.idade ? `${cadastral.idade} anos` : 'Indisponível'} icon={<Calendar size={16} />} />
                            <InfoCard label="Sexo" value={cadastral.sexo === 'M' ? 'Masculino' : 'Feminino'} icon={<User size={16} />} />
                            <InfoCard label="Naturalidade" value={cadastral.naturalidade} icon={<MapPin size={16} />} />
                            <InfoCard label="Mãe" value={cadastral.mae?.nome} icon={<Heart size={16} />} />
                            <InfoCard label="Pai" value={cadastral.pai?.nome} icon={<Heart size={16} />} />
                            <InfoCard label="Renda Estimada" value={cadastral.renda} icon={<DollarSign size={16} />} />
                            <InfoCard label="Escolaridade" value={cadastral.escolaridade} icon={<GraduationCap size={16} />} />
                            <InfoCard label="Classe Social" value={`${cadastral.classeSocial} (${cadastral.subClasseSocial})`} icon={<Users size={16} />} />
                            <InfoCard label="RG" value={cadastral.rg?.numero} icon={<CreditCard size={16} />} />
                        </div>
                    </div>

                    {/* Endereços */}
                    {pessoa.enderecos && pessoa.enderecos.length > 0 && (
                        <div {...cartao('admin.investigacao.enderecos', deEnderecos('Endereços', pessoa.enderecos, 6))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                                <Home size={24} /> Endereços ({pessoa.enderecos.length})
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {pessoa.enderecos.slice(0, 6).map((end: any, idx: number) => (
                                    <div key={idx} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                        <div className="flex items-start justify-between mb-2">
                                            <span className={`text-xs px-2 py-1 rounded-full font-bold ${
                                                end.classificacao === 'A' ? 'bg-green-500/20 text-sinal-green-400' :
                                                end.classificacao === 'B' ? 'bg-yellow-500/20 text-sinal-yellow-400' :
                                                'bg-z-trilho text-z-secundario'
                                            }`}>
                                                {end.classificacao || 'N/A'}
                                            </span>
                                            <span className="text-xs text-z-apagado">
                                                {formatDate(end.dataInformacao)}
                                            </span>
                                        </div>
                                        <p className="text-tinta font-bold text-sm">
                                            {end.endereco}, {end.numero}
                                        </p>
                                        {end.complemento && (
                                            <p className="text-z-secundario text-xs">{end.complemento}</p>
                                        )}
                                        <p className="text-z-secundario text-sm mt-1">
                                            {end.bairro} - {end.cidade}/{end.uf}
                                        </p>
                                        <p className="text-z-apagado text-xs mt-1">CEP: {end.cep}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Telefones */}
                    {pessoa.telefones && pessoa.telefones.length > 0 && (
                        <div {...corpo('admin.investigacao.telefones', deTelefones('Telefones', pessoa.telefones, 12))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                                <Phone size={24} /> Telefones ({pessoa.telefones.length})
                                <VerDetalhes chave="admin.investigacao.telefones" origem={deTelefones('Telefones', pessoa.telefones, 12)} rotulo="Telefones" className="ml-auto" />
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                {pessoa.telefones.slice(0, 12).map((tel: any, idx: number) => (
                                    <div key={idx} className="bg-base-poco border border-z-divisoria rounded-xl p-3 flex items-center justify-between">
                                        <div>
                                            <p className="text-tinta font-bold">{formatPhone(tel.telefone)}</p>
                                            <p className="text-xs text-z-apagado">
                                                {tel.tipo === 3 ? 'Celular' : tel.tipo === 1 ? 'Fixo' : 'Outro'} - {tel.classificacao}
                                            </p>
                                        </div>
                                        <Button
                                            onClick={() => copyToClipboard(tel.telefone)}
                                            className="bg-z-apoio hover:bg-z-trilho p-2"
                                        >
                                            <Copy size={14} />
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Emails */}
                    {pessoa.emails && pessoa.emails.length > 0 && (
                        <div {...corpo('admin.investigacao.emails', deEmails(pessoa.emails))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                                <Mail size={24} /> E-mails ({pessoa.emails.length})
                                <VerDetalhes chave="admin.investigacao.emails" origem={deEmails(pessoa.emails)} rotulo="E-mails" className="ml-auto" />
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {pessoa.emails.map((email: any, idx: number) => (
                                    <div key={idx} className="bg-base-poco border border-z-divisoria rounded-xl p-3 flex items-center justify-between">
                                        <p className="text-tinta font-mono text-sm">{email.email}</p>
                                        <Button
                                            onClick={() => copyToClipboard(email.email)}
                                            className="bg-z-apoio hover:bg-z-trilho p-2"
                                        >
                                            <Copy size={14} />
                                        </Button>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Empregos */}
                    {pessoa.empregos && pessoa.empregos.length > 0 && (
                        <div {...cartao('admin.investigacao.empregos', doFornecedor('Vínculos Empregatícios', String(pessoa.empregos.length), 'Empregos atuais e anteriores que o fornecedor associa à pessoa.', {
                            aviso: 'A tela mostra os 5 primeiros. Salário é o valor informado pelo fornecedor e pode estar desatualizado.', total: pessoa.empregos.length,
                            registros: pessoa.empregos.map((e: any, i: number) => ({ id: String(i), titulo: e.razao_social || 'Empresa não informada', detalhe: [e.descricao_cbo, `admissão ${formatDate(e.data_admissao)}`, e.data_demissao && `saída ${formatDate(e.data_demissao)}`].filter(Boolean).join(', '), valor: e.salario ? String(e.salario) : undefined, soma: 1 }))
                        }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                                <Briefcase size={24} /> Vínculos Empregatícios ({pessoa.empregos.length})
                            </h3>
                            <div className="space-y-3">
                                {pessoa.empregos.slice(0, 5).map((emp: any, idx: number) => (
                                    <div key={idx} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                        <div className="flex items-start justify-between">
                                            <div>
                                                <p className="text-tinta font-bold">{emp.razao_social}</p>
                                                {emp.nome_fantasia && (
                                                    <p className="text-z-secundario text-sm">{emp.nome_fantasia}</p>
                                                )}
                                                <p className="text-z-apagado text-xs mt-1">
                                                    CNPJ: {formatCNPJ(emp.cnpj_empregador)}
                                                </p>
                                            </div>
                                            <div className="text-right">
                                                {emp.salario && (
                                                    <p className="text-sinal-green-400 font-bold">{emp.salario}</p>
                                                )}
                                                <p className="text-xs text-z-apagado">
                                                    {formatDate(emp.data_admissao)}
                                                    {emp.data_demissao && ` - ${formatDate(emp.data_demissao)}`}
                                                </p>
                                            </div>
                                        </div>
                                        {emp.descricao_cbo && (
                                            <p className="text-z-secundario text-sm mt-2">{emp.descricao_cbo}</p>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Veículos */}
                    {pessoa.placas && pessoa.placas.length > 0 && (
                        <div {...cartao('admin.investigacao.veiculos', doFornecedor('Veículos', String(pessoa.placas.length), 'Veículos que o fornecedor associa à pessoa.', {
                            aviso: 'Renavam e chassi ficam só no card.', total: pessoa.placas.length, registros: pessoa.placas.map((v: any, i: number) => ({ id: String(i), titulo: v.modelo || 'Modelo não informado', detalhe: [v.placa && `Placa ${v.placa}`, v.combustivel].filter(Boolean).join(', '), valor: [v.anoFab, v.anoModelo].filter(Boolean).join('/'), soma: 1 }))
                        }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                                <Car size={24} /> Veículos ({pessoa.placas.length})
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {pessoa.placas.map((veiculo: any, idx: number) => (
                                    <div key={idx} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                        <div className="flex items-center justify-between mb-3">
                                            <span className="bg-acento text-base-sobre-destaque px-3 py-1 rounded font-bold">
                                                {veiculo.placa}
                                            </span>
                                            <span className="text-xs text-z-apagado">
                                                {veiculo.anoFab}/{veiculo.anoModelo}
                                            </span>
                                        </div>
                                        <p className="text-tinta font-bold">{veiculo.modelo}</p>
                                        <p className="text-z-secundario text-sm">Renavam: {veiculo.renavam}</p>
                                        <p className="text-z-secundario text-sm">Chassi: {veiculo.chassi}</p>
                                        <p className="text-z-apagado text-xs mt-2">{veiculo.combustivel}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Dívida Ativa */}
                    {pessoa.dividaAtiva && pessoa.dividaAtiva.length > 0 && (
                        <div {...cartao('admin.investigacao.divida', doFornecedor('Dívida Ativa', String(pessoa.dividaAtiva.length), 'Inscrições em dívida ativa que o fornecedor associa à pessoa.', {
                            aviso: 'O número conta inscrições e não soma os valores. Inscrição sem valor aparece como Indisponível.', total: pessoa.dividaAtiva.length,
                            registros: pessoa.dividaAtiva.map((x: any, i: number) => ({ id: String(i), titulo: x.receita_principal || 'Dívida sem descrição', detalhe: [x.numero_inscricao && `Inscrição ${x.numero_inscricao}`, x.data_inscricao && formatDate(x.data_inscricao)].filter(Boolean).join(', '), situacao: x.situacao_inscricao, valor: brl(parseFloat(x.valor_consolidado)), soma: 1 }))
                        }))} className="bg-sinal-red-900/20 border border-red-500/50 rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-sinal-red-400 mb-4 flex items-center gap-2">
                                <AlertTriangle size={24} /> Dívida Ativa ({pessoa.dividaAtiva.length})
                            </h3>
                            <div className="space-y-3">
                                {pessoa.dividaAtiva.map((divida: any, idx: number) => (
                                    <div key={idx} className="bg-base-poco border border-sinal-red-900 rounded-xl p-4">
                                        <div className="flex items-start justify-between">
                                            <div>
                                                <p className="text-tinta font-bold">{divida.receita_principal}</p>
                                                <p className="text-z-secundario text-sm">Inscrição: {divida.numero_inscricao}</p>
                                                <p className="text-z-apagado text-xs">
                                                    {divida.situacao_inscricao} - {formatDate(divida.data_inscricao)}
                                                </p>
                                            </div>
                                            <p className="text-sinal-red-400 font-bold text-lg">
                                                {Number.isNaN(parseFloat(divida.valor_consolidado)) ? 'Indisponível' : `R$ ${parseFloat(divida.valor_consolidado).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
                                            </p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            );
        }

        // CNPJ
        if (result.api === 'cnpj') {
            return (
                <div {...corpo('admin.investigacao.empresa', respostaBruta('Dados da Empresa', data))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                        <Building2 size={24} /> Dados da Empresa
                        <VerDetalhes chave="admin.investigacao.empresa" origem={respostaBruta('Dados da Empresa', data)} rotulo="Dados da Empresa" className="ml-auto" />
                    </h3>
                    <pre className="bg-base-poco border border-z-divisoria rounded-xl p-4 text-xs text-z-tinta-300 overflow-auto max-h-[600px]">
                        {JSON.stringify(data, null, 2)}
                    </pre>
                </div>
            );
        }

        // Histórico Veicular
        if (result.api === 'historico-veicular') {
            const consultaArray = data?.consulta || [];

            // Placa não encontrada na base
            if (consultaArray.length === 0) {
                return (
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-8 text-center">
                        <div className="text-6xl mb-4">🚗</div>
                        <h3 className="text-xl font-bold text-z-tinta-300 mb-2">Nenhum dado encontrado</h3>
                        <p className="text-z-apagado text-sm">
                            A placa/veículo consultado não foi encontrado na base de dados da TrackFlow.
                        </p>
                        <p className="text-z-sutil text-xs mt-2">
                            Tente consultar por Renavam, Chassi, ou CPF/CNPJ do proprietário.
                        </p>
                    </div>
                );
            }

            const consulta = consultaArray[0] || {};
            const pf = consulta.pf || {};

            return (
                <div className="space-y-6">
                    {/* Dados do Veículo */}
                    <div {...cartao('admin.investigacao.veiculo', doFornecedor('Dados do Veículo', consulta.placa || 'Placa não informada', 'Dados do veículo devolvidos pelo fornecedor.', {
                        aviso: 'Chassi e Renavam ficam só no card.', campos: [['Modelo', consulta.modelo], ['Ano de fabricação', consulta.ano_fabricacao || 'Indisponível'], ['Ano do modelo', consulta.ano_modelo || 'Indisponível'], ['Combustível', consulta.combustivel], ['Tipo', consulta.tipo], ['Espécie', consulta.especie]] as [string, Texto][]
                    }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                            <Car size={24} /> Dados do Veículo
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            <InfoCard label="Placa" value={consulta.placa} icon={<Car size={16} />} />
                            <InfoCard label="Modelo" value={consulta.modelo} icon={<Car size={16} />} />
                            <InfoCard label="Ano Fab/Modelo" value={`${consulta.ano_fabricacao}/${consulta.ano_modelo}`} icon={<Calendar size={16} />} />
                            <InfoCard label="Chassi" value={consulta.chassi} icon={<Shield size={16} />} />
                            <InfoCard label="Renavam" value={consulta.renavam} icon={<FileText size={16} />} />
                            <InfoCard label="Combustível" value={consulta.combustivel} icon={<AlertTriangle size={16} />} />
                            <InfoCard label="Tipo" value={consulta.tipo} icon={<Car size={16} />} />
                            <InfoCard label="Espécie" value={consulta.especie} icon={<Car size={16} />} />
                        </div>
                    </div>

                    {/* Fotos do Veículo */}
                    {consulta.fotosVeiculo && consulta.fotosVeiculo.length > 0 && (
                        <div {...corpo('admin.investigacao.fotos', dasFotos(consulta.fotosVeiculo))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4">
                                Fotos do Veículo ({consulta.fotosVeiculo.length})
                                <VerDetalhes chave="admin.investigacao.fotos" origem={dasFotos(consulta.fotosVeiculo)} rotulo="Fotos do Veículo" className="ml-2" />
                            </h3>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                {consulta.fotosVeiculo.slice(0, 8).map((foto: string, idx: number) => (
                                    <img
                                        key={idx}
                                        src={foto}
                                        alt={`Veículo ${idx + 1}`}
                                        className="w-full h-32 object-cover rounded-xl border border-z-borda hover:border-acento-ouro transition-colors cursor-pointer"
                                        onClick={e => { e.stopPropagation(); window.open(foto, '_blank'); }}
                                    />
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Dados do Proprietário */}
                    {pf.cadastral && (
                        <div {...cartao('admin.investigacao.proprietario', doCadastro('Proprietário', pf.cadastral))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                                <User size={24} /> Proprietário
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                <InfoCard label="Nome" value={pf.cadastral.nome} icon={<User size={16} />} />
                                <InfoCard label="CPF" value={formatCPF(pf.cadastral.cpf)} icon={<CreditCard size={16} />} />
                                <InfoCard label="Data Nascimento" value={pf.cadastral.dataNasc} icon={<Calendar size={16} />} />
                                <InfoCard label="Idade" value={pf.cadastral.idade ? `${pf.cadastral.idade} anos` : 'Indisponível'} icon={<Calendar size={16} />} />
                                <InfoCard label="Naturalidade" value={pf.cadastral.naturalidade} icon={<MapPin size={16} />} />
                                <InfoCard label="Renda" value={pf.cadastral.renda} icon={<DollarSign size={16} />} />
                            </div>
                        </div>
                    )}

                    {/* Endereços do Proprietário */}
                    {pf.enderecos && pf.enderecos.length > 0 && (
                        <div {...cartao('admin.investigacao.proprietario.enderecos', deEnderecos('Endereços do Proprietário', pf.enderecos, 4))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                                <Home size={24} /> Endereços do Proprietário ({pf.enderecos.length})
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {pf.enderecos.slice(0, 4).map((end: any, idx: number) => (
                                    <div key={idx} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                        <p className="text-tinta font-bold text-sm">
                                            {end.endereco}, {end.numero}
                                        </p>
                                        {end.complemento && (
                                            <p className="text-z-secundario text-xs">{end.complemento}</p>
                                        )}
                                        <p className="text-z-secundario text-sm mt-1">
                                            {end.bairro} - {end.cidade}/{end.uf}
                                        </p>
                                        <p className="text-z-apagado text-xs mt-1">CEP: {end.cep}</p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Telefones do Proprietário */}
                    {pf.telefones && pf.telefones.length > 0 && (
                        <div {...cartao('admin.investigacao.proprietario.telefones', deTelefones('Telefones do Proprietário', pf.telefones, 9))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-xl font-bold text-acento-ouro mb-4 flex items-center gap-2">
                                <Phone size={24} /> Telefones do Proprietário ({pf.telefones.length})
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                {pf.telefones.slice(0, 9).map((tel: any, idx: number) => (
                                    <div key={idx} className="bg-base-poco border border-z-divisoria rounded-xl p-3">
                                        <p className="text-tinta font-bold">{formatPhone(tel.telefone)}</p>
                                        <p className="text-xs text-z-apagado">
                                            {tel.tipo === 3 ? 'Celular' : tel.tipo === 1 ? 'Fixo' : 'Outro'}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            );
        }

        // Fallback: JSON bruto
        return (
            <div {...corpo('admin.investigacao.resposta', respostaBruta('Resultado da consulta', data))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                <VerDetalhes chave="admin.investigacao.resposta" origem={respostaBruta('Resultado da consulta', data)} rotulo="Resultado da consulta" className="mb-2" />
                <pre className="bg-base-poco border border-z-divisoria rounded-xl p-4 text-xs text-z-tinta-300 overflow-auto max-h-[600px]">
                    {JSON.stringify(data, null, 2)}
                </pre>
            </div>
        );
    };

    // Componente auxiliar para cards de informação
    const InfoCard = ({ label, value, icon }: { label: string; value: any; icon: React.ReactNode }) => {
        if (!value || value === 'N/A' || value === '') return null;

        return (
            <div className="bg-base-poco border border-z-divisoria rounded-xl p-3">
                <div className="flex items-center gap-2 mb-1">
                    <span className="text-z-apagado">{icon}</span>
                    <p className="text-xs text-z-apagado uppercase">{label}</p>
                </div>
                <p className="text-tinta font-bold text-sm">{value}</p>
            </div>
        );
    };

    return (
        <div data-tb-ctx={`admin.investigacao.${showHistory ? 'historico' : activeTab}`} data-ui="module" className="p-8 bg-base-fundo min-h-screen text-tinta">
            <div data-ui="page-heading" className="mb-8 flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-3">
                        <Database size={32} /> Central de Investigação TrackFlow
                    </h1>
                    <p className="text-z-apagado mt-2">
                        5 APIs disponíveis: CPF, CNPJ, Contatos, Nome/Endereço e Histórico Veicular
                    </p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                {history.length > 0 && <VerDetalhes chave="admin.investigacao.historico" origem={deConsultas('Consultas no histórico', 'Consultas feitas nesta tela, com ou sem resultado.', history)} rotulo="consultas no histórico" />}
                <button data-tb-tour="admin.investigacao.alternar"
                    onClick={() => setShowHistory(!showHistory)}
                    className="px-4 py-2 bg-z-apoio hover:bg-z-trilho rounded-lg flex items-center gap-2 transition-colors"
                >
                    <FileText size={18} />
                    {showHistory ? 'Ocultar Histórico' : 'Ver Histórico'}
                    {history.length > 0 && (
                        <span className="bg-acento text-base-sobre-destaque px-2 py-0.5 rounded-full text-xs font-bold">
                            {history.length}
                        </span>
                    )}
                </button>
                </div>
            </div>

            {/* Histórico de Consultas */}
            {showHistory && (
                <div data-tb-tour="admin.investigacao.consultas" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6 mb-8">
                    <h2 className="text-xl font-bold text-acento-ouro mb-4">Histórico de Consultas</h2>

                    {/* Dashboard de Estatísticas */}
                    {history.length > 0 && (
                        <div className="mb-6 space-y-4">
                            {/* Cards de Estatísticas */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <div {...cartao('admin.investigacao.total', deConsultas('Total de Consultas', 'Consultas feitas nesta tela, com ou sem resultado.', history))} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                    <p className="text-xs text-z-secundario mb-1">Total de Consultas</p>
                                    <p className="text-2xl font-bold text-tinta">{getStatistics().total}</p>
                                </div>
                                <div {...cartao('admin.investigacao.sucesso', deConsultas('Sucesso', 'Consultas em que o fornecedor devolveu resultado.', history.filter(h => h.success)))} className="bg-base-poco border border-sinal-green-900/30 rounded-xl p-4">
                                    <p className="text-xs text-z-secundario mb-1">Sucesso</p>
                                    <p className="text-2xl font-bold text-sinal-green-400">{getStatistics().success}</p>
                                </div>
                                <div {...cartao('admin.investigacao.erros', deConsultas('Erros', 'Consultas que terminaram com erro ou sem resultado.', history.filter(h => !h.success)))} className="bg-base-poco border border-sinal-red-900/30 rounded-xl p-4">
                                    <p className="text-xs text-z-secundario mb-1">Erros</p>
                                    <p className="text-2xl font-bold text-sinal-red-400">{getStatistics().error}</p>
                                </div>
                                <div {...cartao('admin.investigacao.taxa', () => ({
                                    titulo: 'Taxa de Sucesso', valor: `${getStatistics().successRate}%`, definicao: 'Consultas com sucesso divididas pelo total de consultas.', fonte: FONTE_HIST, periodo: 'As 100 consultas mais recentes', aviso: AVISO_HIST,
                                    campos: [['Com sucesso', getStatistics().success], ['Total', getStatistics().total]], registros: history.map(registroDaConsulta)
                                }))} className="bg-base-poco border border-sinal-blue-900/30 rounded-xl p-4">
                                    <p className="text-xs text-z-secundario mb-1">Taxa de Sucesso</p>
                                    <p className="text-2xl font-bold text-sinal-blue-400">{getStatistics().successRate}%</p>
                                </div>
                            </div>

                            {/* Gráfico de Consultas por Tipo */}
                            <div {...cartao('admin.investigacao.por_tipo', deConsultas('Consultas por Tipo', 'Consultas separadas pelo tipo de busca.', history, {
                                aviso: `${AVISO_HIST} Como a lista já vem de um tipo só, o gráfico mostra uma barra com 100%.`, campos: Object.entries(getStatistics().byType).map(([t, n]) => [t.toUpperCase(), Number(n)] as [string, Texto])
                            }))} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                <h3 className="text-sm font-bold text-z-secundario mb-3">Consultas por Tipo</h3>
                                <div className="space-y-2">
                                    {Object.entries(getStatistics().byType).map(([type, count]: [string, any]) => (
                                        <div key={type} className="flex items-center gap-3">
                                            <div className="w-24 text-xs text-z-secundario uppercase">{type}</div>
                                            <div className="flex-1 bg-z-cartao rounded-full h-6 overflow-hidden">
                                                <div
                                                    className="bg-acento h-full flex items-center justify-end pr-2"
                                                    style={{ width: `${(count / getStatistics().total) * 100}%` }}
                                                >
                                                    <span className="text-xs font-bold text-base-sobre-destaque">{count}</span>
                                                </div>
                                            </div>
                                            <div className="w-12 text-xs text-z-secundario text-right">
                                                {((count / getStatistics().total) * 100).toFixed(0)}%
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* Gráfico de Consultas por Dia */}
                            <div {...cartao('admin.investigacao.por_dia', () => {
                                const porDia = getStatistics().byDay;
                                return deConsultas('Consultas nos Últimos 7 Dias', 'Consultas feitas em cada um dos últimos 7 dias.', history.filter(h => porDia[new Date(h.createdAt).toISOString().split('T')[0]] !== undefined), {
                                    periodo: 'Últimos 7 dias', aviso: `${AVISO_HIST} O dia segue o horário universal: consulta feita após 21h em Brasília conta no dia seguinte.`, campos: Object.entries(porDia).map(([d, n]) => [dia(d), Number(n)] as [string, Texto])
                                })();
                            })} className="bg-base-poco border border-z-divisoria rounded-xl p-4">
                                <h3 className="text-sm font-bold text-z-secundario mb-3">Consultas nos Últimos 7 Dias</h3>
                                <div className="flex items-end justify-between gap-2 h-32">
                                    {Object.entries(getStatistics().byDay).map(([day, count]: [string, any]) => {
                                        const maxCount = Math.max(...Object.values(getStatistics().byDay) as number[]);
                                        const height = maxCount > 0 ? (count / maxCount) * 100 : 0;
                                        return (
                                            <div key={day} className="flex-1 flex flex-col items-center gap-2">
                                                <div className="w-full bg-z-cartao rounded-t-lg relative" style={{ height: `${height}%`, minHeight: count > 0 ? '20px' : '0' }}>
                                                    {count > 0 && (
                                                        <div className="absolute inset-0 bg-acento rounded-t-lg flex items-center justify-center">
                                                            <span className="text-xs font-bold text-base-sobre-destaque">{count}</span>
                                                        </div>
                                                    )}
                                                </div>
                                                <p className="text-xs text-z-apagado text-center">
                                                    {new Date(day).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
                                                </p>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Créditos Economizados */}
                            {getStatistics().cached > 0 && (
                                <div {...cartao('admin.investigacao.cache', deConsultas('Consultas reaproveitadas', 'Consultas respondidas com o resultado das últimas 24 horas, sem nova cobrança.', history.filter(h => h.response?.cached), { aviso: `${AVISO_HIST} A economia em reais está Indisponível porque o preço de cada consulta não é gravado.` }))} className="bg-gradient-to-r from-sinal-green-900/20 to-sinal-emerald-900/20 border border-sinal-green-700/40 rounded-xl p-4">
                                    <div className="flex items-center justify-between">
                                        <div>
                                            <p className="text-xs text-sinal-green-400 mb-1">💰 Créditos Economizados (Cache 24h)</p>
                                            <p className="text-2xl font-bold text-sinal-green-400">{getStatistics().cached} consultas</p>
                                        </div>
                                        <div className="text-right">
                                            <p className="text-xs text-z-secundario">Economia estimada</p>
                                            <p className="text-lg font-bold text-sinal-green-400">
                                                Indisponível
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Filtros */}
                    <div data-tb-tour="admin.investigacao.filtros" className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
                        {/* Filtro por Período */}
                        <div>
                            <label className="block text-xs text-z-secundario mb-2">Período</label>
                            <select
                                value={filterPeriod}
                                onChange={(e) => setFilterPeriod(e.target.value as any)}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2 text-sm text-tinta focus:border-acento-foco outline-none"
                            >
                                <option value="all">Todos</option>
                                <option value="today">Hoje</option>
                                <option value="week">Última Semana</option>
                                <option value="month">Último Mês</option>
                            </select>
                        </div>

                        {/* Filtro por Status */}
                        <div>
                            <label className="block text-xs text-z-secundario mb-2">Status</label>
                            <select
                                value={filterStatus}
                                onChange={(e) => setFilterStatus(e.target.value as any)}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2 text-sm text-tinta focus:border-acento-foco outline-none"
                            >
                                <option value="all">Todos</option>
                                <option value="success">Sucesso</option>
                                <option value="error">Erro</option>
                            </select>
                        </div>

                        {/* Busca */}
                        <div className="md:col-span-2">
                            <label className="block text-xs text-z-secundario mb-2">Buscar (CPF, CNPJ, Placa, etc)</label>
                            <input
                                type="text"
                                value={filterSearch}
                                onChange={(e) => setFilterSearch(e.target.value)}
                                placeholder="Digite para buscar..."
                                className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-2 text-sm text-tinta focus:border-acento-foco outline-none"
                            />
                        </div>
                    </div>

                    {loadingHistory ? (
                        <div className="flex items-center justify-center py-8">
                            <Loader2 className="animate-spin text-acento-marca" size={32} />
                        </div>
                    ) : history.length === 0 ? (
                        <p className="text-z-apagado text-center py-8">Nenhuma consulta realizada ainda</p>
                    ) : (
                        <>
                            {/* Contador de resultados filtrados */}
                            <div className="flex items-center justify-between mb-4">
                                <p {...cartao('admin.investigacao.filtradas', () => deConsultas('Consultas no filtro', `Consultas que passam pelos filtros de período, status e busca, entre as ${history.length} carregadas.`, getFilteredHistory())())} className="text-sm text-z-secundario">
                                    {getFilteredHistory().length} de {history.length} consultas
                                </p>
                                {(filterPeriod !== 'all' || filterStatus !== 'all' || filterSearch) && (
                                    <button
                                        onClick={() => {
                                            setFilterPeriod('all');
                                            setFilterStatus('all');
                                            setFilterSearch('');
                                        }}
                                        className="text-xs text-acento-ouro hover:underline"
                                    >
                                        Limpar filtros
                                    </button>
                                )}
                            </div>

                            <div className="space-y-3">
                                {getFilteredHistory().length === 0 ? (
                                    <p className="text-z-apagado text-center py-8">Nenhuma consulta encontrada com os filtros aplicados</p>
                                ) : (
                                    getFilteredHistory().map((item) => (
                                        <div
                                            key={item.id}
                                            className="bg-base-poco border border-z-divisoria rounded-xl p-4 hover:border-acento-ouro transition-colors cursor-pointer"
                                            onClick={() => viewHistoryItem(item)}
                                        >
                                            <div className="flex items-center justify-between">
                                                <div className="flex items-center gap-3">
                                                    {item.success ? (
                                                        <Check className="text-sinal-green-400" size={20} />
                                                    ) : (
                                                        <AlertTriangle className="text-sinal-red-400" size={20} />
                                                    )}
                                                    <div>
                                                        <p className="font-bold text-tinta">
                                                            {item.apiType.toUpperCase()}
                                                        </p>
                                                        <p className="text-xs text-z-apagado">
                                                            {formatDate(item.createdAt)} - {new Date(item.createdAt).toLocaleTimeString('pt-BR')}
                                                        </p>
                                                    </div>
                                                </div>
                                                <div className="text-right">
                                                    <p className="text-sm text-z-secundario">
                                                        {JSON.stringify(item.queryParams).substring(0, 50)}...
                                                    </p>
                                                    {!item.success && item.errorMsg && (
                                                        <p className="text-xs text-sinal-red-400 mt-1">{item.errorMsg}</p>
                                                    )}
                                                    <VerDetalhes chave="admin.investigacao.consulta" origem={daConsulta(item)} rotulo={`consulta de ${dataHora(item.createdAt)}`} />
                                                </div>
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* Tabs */}
            <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6 mb-8">
                <div data-tb-tour="admin.investigacao.modalidades" className="flex gap-2 mb-6 border-b border-z-divisoria pb-1 overflow-x-auto">
                    <button
                        onClick={() => { setActiveTab('cpf'); resetForm(); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 whitespace-nowrap ${activeTab === 'cpf' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado hover:text-tinta'}`}
                    >
                        <User size={18} /> Consulta CPF
                    </button>
                    <button
                        onClick={() => { setActiveTab('cnpj'); resetForm(); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 whitespace-nowrap ${activeTab === 'cnpj' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado hover:text-tinta'}`}
                    >
                        <Building2 size={18} /> Consulta CNPJ
                    </button>
                    <button
                        onClick={() => { setActiveTab('contatos'); resetForm(); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 whitespace-nowrap ${activeTab === 'contatos' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado hover:text-tinta'}`}
                    >
                        <Phone size={18} /> Contatos
                    </button>
                    <button
                        onClick={() => { setActiveTab('nome-endereco'); resetForm(); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 whitespace-nowrap ${activeTab === 'nome-endereco' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado hover:text-tinta'}`}
                    >
                        <UserSearch size={18} /> Nome/Endereço
                    </button>
                    <button
                        onClick={() => { setActiveTab('veiculo'); resetForm(); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 whitespace-nowrap ${activeTab === 'veiculo' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado hover:text-tinta'}`}
                    >
                        <Car size={18} /> Veículo
                    </button>
                </div>

                {/* Form CPF */}
                {activeTab === 'cpf' && (
                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-bold text-z-secundario mb-2">CPF (apenas números)</label>
                            <input
                                type="text"
                                value={cpf}
                                onChange={(e) => setCpf(e.target.value)}
                                placeholder="00000000000"
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-4 text-tinta focus:border-acento-foco outline-none"
                                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                            />
                        </div>
                        <Button onClick={handleSearch} isLoading={loading} className="w-full bg-acento text-base-sobre-destaque hover:bg-acento-b5942f">
                            <Search size={20} className="mr-2" /> Consultar CPF
                        </Button>
                    </div>
                )}

                {/* Form CNPJ */}
                {activeTab === 'cnpj' && (
                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-bold text-z-secundario mb-2">CNPJ (apenas números)</label>
                            <input
                                type="text"
                                value={cnpj}
                                onChange={(e) => setCnpj(e.target.value)}
                                placeholder="00000000000000"
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-4 text-tinta focus:border-acento-foco outline-none"
                                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                            />
                        </div>
                        <Button onClick={handleSearch} isLoading={loading} className="w-full bg-acento text-base-sobre-destaque hover:bg-acento-b5942f">
                            <Search size={20} className="mr-2" /> Consultar CNPJ
                        </Button>
                    </div>
                )}

                {/* Form Contatos */}
                {activeTab === 'contatos' && (
                    <div className="space-y-4">
                        <p className="text-sm text-z-secundario">Preencha pelo menos um campo para buscar</p>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-bold text-z-secundario mb-2">CPF</label>
                                <input
                                    type="text"
                                    value={cpf}
                                    onChange={(e) => setCpf(e.target.value)}
                                    placeholder="00000000000"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-bold text-z-secundario mb-2">CNPJ</label>
                                <input
                                    type="text"
                                    value={cnpj}
                                    onChange={(e) => setCnpj(e.target.value)}
                                    placeholder="00000000000000"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-bold text-z-secundario mb-2">Telefone</label>
                                <input
                                    type="text"
                                    value={telefone}
                                    onChange={(e) => setTelefone(e.target.value)}
                                    placeholder="11999998888"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-bold text-z-secundario mb-2">E-mail</label>
                                <input
                                    type="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    placeholder="email@exemplo.com"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div className="col-span-2">
                                <label className="block text-sm font-bold text-z-secundario mb-2">Nome</label>
                                <input
                                    type="text"
                                    value={nome}
                                    onChange={(e) => setNome(e.target.value)}
                                    placeholder="João Silva"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                        </div>
                        <Button onClick={handleSearch} isLoading={loading} className="w-full bg-acento text-base-sobre-destaque hover:bg-acento-b5942f">
                            <Search size={20} className="mr-2" /> Buscar Contatos
                        </Button>
                    </div>
                )}

                {/* Form Nome/Endereço */}
                {activeTab === 'nome-endereco' && (
                    <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                            <div className="col-span-2">
                                <label className="block text-sm font-bold text-z-secundario mb-2">Nome *</label>
                                <input
                                    type="text"
                                    value={nome}
                                    onChange={(e) => setNome(e.target.value)}
                                    placeholder="João Silva"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-bold text-z-secundario mb-2">CPF (opcional)</label>
                                <input
                                    type="text"
                                    value={cpf}
                                    onChange={(e) => setCpf(e.target.value)}
                                    placeholder="00000000000"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-bold text-z-secundario mb-2">UF (opcional)</label>
                                <input
                                    type="text"
                                    value={uf}
                                    onChange={(e) => setUf(e.target.value.toUpperCase())}
                                    placeholder="SP"
                                    maxLength={2}
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div className="col-span-2">
                                <label className="block text-sm font-bold text-z-secundario mb-2">Cidade (opcional)</label>
                                <input
                                    type="text"
                                    value={cidade}
                                    onChange={(e) => setCidade(e.target.value)}
                                    placeholder="São Paulo"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                        </div>
                        <Button onClick={handleSearch} isLoading={loading} className="w-full bg-acento text-base-sobre-destaque hover:bg-acento-b5942f">
                            <Search size={20} className="mr-2" /> Buscar por Nome/Endereço
                        </Button>
                    </div>
                )}

                {/* Form Veículo */}
                {activeTab === 'veiculo' && (
                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-bold text-z-secundario mb-2">Tipo de Busca</label>
                            <select
                                value={veiculoType}
                                onChange={(e) => setVeiculoType(e.target.value as any)}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-3 text-tinta focus:border-acento-foco outline-none"
                            >
                                <option value="placa">Placa</option>
                                <option value="cpf">CPF do Proprietário</option>
                                <option value="cnpj">CNPJ do Proprietário</option>
                                <option value="renavam">Renavam</option>
                                <option value="chassi">Chassi</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-sm font-bold text-z-secundario mb-2">Valor</label>
                            <input
                                type="text"
                                value={veiculoValue}
                                onChange={(e) => setVeiculoValue(e.target.value)}
                                placeholder={veiculoType === 'placa' ? 'ABC1D23' : 'Digite o valor'}
                                className="w-full bg-base-campo border border-z-campo-700 rounded-xl p-4 text-tinta focus:border-acento-foco outline-none"
                                onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                            />
                        </div>
                        <Button onClick={handleSearch} isLoading={loading} className="w-full bg-acento text-base-sobre-destaque hover:bg-acento-b5942f">
                            <Search size={20} className="mr-2" /> Consultar Veículo
                        </Button>
                    </div>
                )}
            </div>

            {/* Results */}
            {result && result.success && (
                <div id="result-container" className="space-y-6">
                    {/* Header com ações */}
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center gap-3">
                                <h2 className="text-2xl font-bold text-acento-ouro">Resultado da Consulta</h2>
                                <span className="text-xs bg-emerald-500/20 text-sinal-emerald-400 px-3 py-1 rounded-full font-bold">
                                    {result.api?.toUpperCase()}
                                </span>
                            </div>
                            <div className="flex gap-2">
                                <Button
                                    onClick={() => copyToClipboard(JSON.stringify(result.data, null, 2))}
                                    className="bg-z-apoio text-tinta hover:bg-z-trilho"
                                >
                                    <Copy size={16} className="mr-2" /> Copiar JSON
                                </Button>
                                <Button
                                    onClick={exportToPDF}
                                    className="bg-acento text-base-sobre-destaque hover:bg-acento-b5942f"
                                >
                                    <Download size={16} className="mr-2" /> Exportar PDF
                                </Button>
                            </div>
                        </div>
                    </div>

                    {/* Renderizar dados formatados baseado no tipo de API */}
                    {renderFormattedData(result)}
                </div>
            )}
        </div>
    );
};
