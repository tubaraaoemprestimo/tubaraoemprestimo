
import React, { useState } from 'react';
import { Search, User, Phone, MapPin, Database, Copy, Check, AlertTriangle, Building2, UserSearch, Settings, Users, Briefcase, DollarSign, Calendar, ExternalLink, Mail, Heart, GraduationCap, Shield, UserCheck, Skull, CreditCard, Home } from 'lucide-react';
import { Button } from '../../components/Button';
import { dataEnrichmentService, EnrichedCnpjData, EnrichedCpfData } from '../../services/dataEnrichmentService';
import { useToast } from '../../components/Toast';
import { cartao, corpo, type DaTela } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

export const DataSearch: React.FC = () => {
    const { addToast } = useToast();
    const [activeTab, setActiveTab] = useState<'cpf' | 'cnpj' | 'name' | 'phone'>('cnpj');
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(false);
    const [cpfResult, setCpfResult] = useState<EnrichedCpfData | null>(null);
    const [cnpjResult, setCnpjResult] = useState<EnrichedCnpjData | null>(null);

    const handleSearch = async () => {
        if (!query) return;

        setLoading(true);
        setCpfResult(null);
        setCnpjResult(null);

        try {
            if (activeTab === 'cpf') {
                const response = await dataEnrichmentService.searchByCpf(query);
                if (response?.success && response.data) {
                    setCpfResult(response.data);
                    addToast('Dados completos do CPF encontrados!', 'success');
                } else {
                    addToast(response?.error || 'CPF não encontrado.', 'error');
                }
            } else if (activeTab === 'cnpj') {
                const response = await dataEnrichmentService.searchByCnpj(query);
                if (response?.success && response.data) {
                    setCnpjResult(response.data);
                    addToast('Dados do CNPJ encontrados!', 'success');
                } else {
                    addToast(response?.error || 'CNPJ não encontrado.', 'error');
                }
            } else {
                await new Promise(r => setTimeout(r, 500));
                addToast('Busca por Nome/Telefone requer APIs avançadas.', 'error');
            }
        } catch (err) {
            console.error(err);
            addToast('Erro ao realizar busca.', 'error');
        } finally {
            setLoading(false);
        }
    };

    const copyToClipboard = (text: string) => {
        navigator.clipboard.writeText(text);
        addToast('Copiado!', 'success');
    };

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
    };

    const formatCep = (cep: string) => {
        return cep?.replace(/^(\d{5})(\d{3})$/, '$1-$2') || cep;
    };

    const formatPhone = (phone: any): string => {
        if (!phone) return '';
        // Se for objeto, tentar extrair número
        const phoneStr = typeof phone === 'object'
            ? (phone.numero || phone.telefone || phone.phone || phone.ddd + phone.numero || JSON.stringify(phone))
            : String(phone);
        const clean = phoneStr.replace(/\D/g, '');
        if (clean.length === 11) {
            return clean.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');
        } else if (clean.length === 10) {
            return clean.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3');
        }
        return phoneStr;
    };

    // Origem dos detalhes: só o que a consulta já devolveu. Documento e endereço completo ficam no card.
    const doCpf = (titulo: string, valor: string, definicao: string, extra: Partial<DaTela> = {}) => (): DaTela => ({ titulo, valor, definicao, fonte: 'Consulta de CPF em fornecedor externo', periodo: 'Resposta da consulta que está na tela', ...extra });
    const doCnpj = (titulo: string, valor: string, definicao: string, extra: Partial<DaTela> = {}) => (): DaTela => ({ titulo, valor, definicao, fonte: 'Receita Federal, pela BrasilAPI', periodo: 'Resposta da consulta que está na tela', ...extra });
    const nota = cpfResult?.score && typeof cpfResult.score === 'object' ? (cpfResult.score as any).scoreCSB || (cpfResult.score as any).score || 'Indisponível' : cpfResult?.score;
    const daPessoa = doCpf(cpfResult?.name || 'Nome não informado', cpfResult?.status || 'Situação não informada', 'Pessoa encontrada para o CPF consultado, com a situação cadastral.', {
        aviso: 'O número do CPF fica só no card.', campos: [['Situação cadastral', cpfResult?.status], ['Óbito informado', cpfResult?.isDead ? 'Sim' : 'Não'], ['Sexo', cpfResult?.gender], ['Nascimento', cpfResult?.birthDate], ['Score', nota ? String(nota) : null]]
    });
    const telefones: any[] = cpfResult?.phones || [], emails: string[] = cpfResult?.emails || [], enderecos: any[] = cpfResult?.addresses || [], parentes = cpfResult?.relatives || [];
    const dosTelefones = doCpf('Telefones', String(telefones.length), 'Telefones que o fornecedor associa à pessoa.', {
        total: telefones.length, registros: telefones.map((t, i) => ({ id: String(i), titulo: formatPhone(t && typeof t === 'object' ? t.numero : t) || 'Não informado', detalhe: t && typeof t === 'object' ? [t.tipo, t.whatsapp && 'WhatsApp'].filter(Boolean).join(', ') : undefined, soma: 1 }))
    });
    const dosEmails = doCpf('E-mails', String(emails.length), 'E-mails que o fornecedor associa à pessoa.', { total: emails.length, registros: emails.map((e, i) => ({ id: String(i), titulo: e, soma: 1 })) });
    const dosEnderecos = doCpf('Endereços', String(enderecos.length), 'Endereços que o fornecedor associa à pessoa.', {
        aviso: 'Rua, número e CEP ficam só no card.', total: enderecos.length, registros: enderecos.map((e, i) => ({ id: String(i), titulo: `Endereço ${i + 1}`, detalhe: e && typeof e === 'object' ? [e.cidade, e.uf].filter(Boolean).join('/') : undefined, soma: 1 }))
    });
    const dosParentes = doCpf('Parentes', String(parentes.length), 'Pessoas que o fornecedor indica como parentes.', { aviso: 'O CPF de cada parente fica só no card.', total: parentes.length, registros: parentes.map((p, i) => ({ id: String(i), titulo: p.name || 'Nome não informado', detalhe: p.relationship, soma: 1 })) });
    const daEmpresa = doCnpj(cnpjResult?.razaoSocial || 'Empresa', cnpjResult?.situacao || 'Situação não informada', 'Empresa encontrada para o CNPJ consultado, com a situação na Receita Federal.', { campos: [['Nome fantasia', cnpjResult?.nomeFantasia], ['CNPJ', cnpjResult?.cnpj], ['Porte', cnpjResult?.porte], ['Abertura', cnpjResult?.dataAbertura]] });
    const doLocal = doCnpj('Localização', cnpjResult?.endereco ? `${cnpjResult.endereco.cidade}/${cnpjResult.endereco.uf}` : 'Não informada', 'Cidade do endereço cadastrado na Receita Federal.', { aviso: 'Rua, número e CEP ficam só no card.' });
    const contatos = [['Telefone 1', cnpjResult?.telefone && formatPhone(cnpjResult.telefone)], ['Telefone 2', cnpjResult?.telefone2 && formatPhone(cnpjResult.telefone2)], ['E-mail', cnpjResult?.email]].filter(c => c[1]) as [string, string][];
    const dosContatos = doCnpj('Contatos', String(contatos.length), 'Telefones e e-mail que a empresa informou à Receita Federal.', { total: contatos.length, registros: contatos.map(([k, v]) => ({ id: k, titulo: v, detalhe: k, soma: 1 })) });

    return (
        <div data-tb-ctx={`admin.dados.${activeTab}`} data-ui="module" className="p-8 bg-base-fundo min-h-screen text-tinta">
            <div data-ui="page-heading" className="mb-8">
                <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-3">
                    <Database size={32} /> Central de Investigação e Dados
                </h1>
                <p className="text-z-apagado mt-2">
                    Consulte bases completas: CPF (InfoSeek - Receita Federal) e CNPJ (BrasilAPI - gratuito).
                </p>
            </div>

            {/* Search Box */}
            <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6 mb-8 shadow-xl">
                {/* Tabs */}
                <div data-tb-tour="admin.dados.modalidades" className="flex gap-2 mb-6 border-b border-z-divisoria pb-1 overflow-x-auto">
                    <button
                        onClick={() => { setActiveTab('cpf'); setCnpjResult(null); setCpfResult(null); setQuery(''); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 ${activeTab === 'cpf' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado hover:text-tinta'}`}
                    >
                        <User size={18} /> Por CPF
                        <span className="text-xs bg-purple-500/20 text-sinal-purple-400 px-2 py-0.5 rounded-full">Completo</span>
                    </button>
                    <button
                        onClick={() => { setActiveTab('cnpj'); setCnpjResult(null); setCpfResult(null); setQuery(''); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 ${activeTab === 'cnpj' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado hover:text-tinta'}`}
                    >
                        <Building2 size={18} /> Por CNPJ
                        <span className="text-xs bg-emerald-500/20 text-sinal-emerald-400 px-2 py-0.5 rounded-full">Gratuito</span>
                    </button>
                    <button
                        onClick={() => { setActiveTab('name'); setCnpjResult(null); setCpfResult(null); setQuery(''); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 opacity-50 cursor-not-allowed ${activeTab === 'name' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado'}`}
                        disabled
                    >
                        <UserSearch size={18} /> Por Nome
                    </button>
                    <button
                        onClick={() => { setActiveTab('phone'); setCnpjResult(null); setCpfResult(null); setQuery(''); }}
                        className={`px-4 py-2 text-sm font-bold flex items-center gap-2 transition-colors border-b-2 opacity-50 cursor-not-allowed ${activeTab === 'phone' ? 'border-acento-ouro text-acento-ouro' : 'border-transparent text-z-apagado'}`}
                        disabled
                    >
                        <Phone size={18} /> Por Telefone
                    </button>
                </div>

                <div data-tb-tour="admin.dados.busca" className="flex gap-4">
                    <input
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={activeTab === 'cpf' ? 'Digite o CPF (apenas números)...' : 'Digite o CNPJ (apenas números)...'}
                        className="flex-1 bg-base-campo border border-z-campo-700 rounded-xl p-4 text-lg text-tinta focus:border-acento-foco outline-none placeholder:text-z-sutil"
                        onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                    />
                    <Button
                        onClick={handleSearch}
                        isLoading={loading}
                        className="px-8 text-lg bg-acento text-base-sobre-destaque hover:bg-acento-b5942f"
                    >
                        <Search size={20} className="mr-2" /> Consultar
                    </Button>
                </div>

                {activeTab === 'cpf' && (
                    <div className="mt-3 p-3 bg-sinal-purple-900/20 border border-sinal-purple-700/50 rounded-lg">
                        <p className="text-sm text-sinal-purple-300 flex items-center gap-2">
                            <Shield size={16} />
                            <strong>Apify CPF API:</strong> Retorna dados completos - telefones, e-mails, endereços, parentes, score, renda.
                        </p>
                    </div>
                )}
                {activeTab === 'cnpj' && (
                    <div className="mt-3 p-3 bg-sinal-emerald-900/20 border border-sinal-emerald-700/50 rounded-lg">
                        <p className="text-sm text-sinal-emerald-300 flex items-center gap-2">
                            <Check size={16} />
                            <strong>BrasilAPI:</strong> 100% gratuita - Dados da Receita Federal com sócios, endereço e telefone.
                        </p>
                    </div>
                )}
            </div>

            {/* CPF Results - COMPLETO */}
            {cpfResult && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-6">
                    {/* Header com Status */}
                    <div {...corpo('admin.dados.pessoa', daPessoa)} className="bg-gradient-to-r from-z-cartao to-z-cartao/50 border border-z-divisoria rounded-2xl p-6">
                        <div className="flex items-start gap-6">
                            <div className="w-20 h-20 bg-acento-ouro/20 rounded-2xl flex items-center justify-center text-3xl font-bold text-acento-ouro">
                                {cpfResult.name?.[0] || '?'}
                            </div>
                            <div className="flex-1">
                                <div className="flex items-center gap-3 mb-2 flex-wrap">
                                    <h2 className="text-2xl font-bold text-tinta">{cpfResult.name}</h2>
                                    <span className={`px-3 py-1 rounded-full text-sm font-bold ${cpfResult.status === 'REGULAR'
                                        ? 'bg-emerald-500/20 text-sinal-emerald-400 border border-emerald-500/50'
                                        : 'bg-red-500/20 text-sinal-red-400 border border-red-500/50'
                                        }`}>
                                        {cpfResult.status}
                                    </span>
                                    {cpfResult.isDead && (
                                        <span className="px-3 py-1 rounded-full text-sm font-bold bg-red-500/20 text-sinal-red-400 border border-red-500/50 flex items-center gap-1">
                                            <Skull size={14} /> Óbito
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-4 text-sm text-z-secundario">
                                    <span className="font-mono">{cpfResult.cpf}</span>
                                    <button onClick={() => copyToClipboard(cpfResult.cpf || '')} className="text-z-sutil hover:text-tinta">
                                        <Copy size={14} />
                                    </button>
                                    <span>•</span>
                                    <span>{cpfResult.gender}</span>
                                    <span>•</span>
                                    <span>Nasc: {cpfResult.birthDate}</span>
                                    <VerDetalhes chave="admin.dados.pessoa" origem={daPessoa} rotulo={cpfResult.name} />
                                </div>
                            </div>
                            {cpfResult.score && (
                                <div {...cartao('admin.dados.score', doCpf('Score', String(nota), 'Pontuação de crédito calculada pelo fornecedor externo.', { aviso: 'O fornecedor não informa como a pontuação é calculada. Não é a análise da Tubarão.' }))} className="text-center p-4 bg-z-apoio rounded-xl">
                                    <div className="text-3xl font-bold text-acento-ouro">
                                        {nota}
                                    </div>
                                    <div className="text-xs text-z-apagado">Score</div>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {/* Filiação */}
                        <div {...cartao('admin.dados.filiacao', doCpf('Filiação', cpfResult.motherName || cpfResult.fatherName ? 'Informada' : 'Não informada', 'Nomes dos pais devolvidos pelo fornecedor.', { campos: [['Mãe', cpfResult.motherName || 'Não informado'], ['Pai', cpfResult.fatherName || 'Não informado']] }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <Heart size={16} /> Filiação
                            </h3>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-xs text-z-apagado block">Nome da Mãe</label>
                                    <div className="text-tinta">{cpfResult.motherName || 'N/A'}</div>
                                </div>
                                <div>
                                    <label className="text-xs text-z-apagado block">Nome do Pai</label>
                                    <div className="text-tinta">{cpfResult.fatherName || 'N/A'}</div>
                                </div>
                            </div>
                        </div>

                        {/* Informações Financeiras */}
                        <div {...cartao('admin.dados.renda', doCpf('Renda Estimada', cpfResult.income ? `R$ ${cpfResult.income}` : 'Não informada', 'Renda mensal estimada pelo fornecedor externo.', { aviso: 'É estimativa. Não comprova renda.', campos: [['Poder aquisitivo', cpfResult.purchasingPowerRange || 'Não informado']] }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <DollarSign size={16} /> Informações Financeiras
                            </h3>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-xs text-z-apagado block">Renda Estimada</label>
                                    <div className="text-sinal-emerald-400 font-bold">{cpfResult.income ? `R$ ${cpfResult.income}` : 'N/A'}</div>
                                </div>
                                <div>
                                    <label className="text-xs text-z-apagado block">Poder Aquisitivo</label>
                                    <div className="text-tinta">{cpfResult.purchasingPowerRange || 'N/A'}</div>
                                </div>
                            </div>
                        </div>

                        {/* Escolaridade e Documentos */}
                        <div {...cartao('admin.dados.outros', doCpf('Outros Dados', cpfResult.education || 'Escolaridade não informada', 'Escolaridade e título de eleitor devolvidos pelo fornecedor.', { aviso: 'O número do título fica só no card.', campos: [['Escolaridade', cpfResult.education || 'Não informada'], ['Título de eleitor', cpfResult.voterRegistration ? 'Informado' : 'Não informado']] }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <GraduationCap size={16} /> Outros Dados
                            </h3>
                            <div className="space-y-3">
                                <div>
                                    <label className="text-xs text-z-apagado block">Escolaridade</label>
                                    <div className="text-tinta">{cpfResult.education || 'N/A'}</div>
                                </div>
                                <div>
                                    <label className="text-xs text-z-apagado block">Título Eleitor</label>
                                    <div className="text-z-tinta-300 font-mono">
                                        {cpfResult.voterRegistration
                                            ? (typeof cpfResult.voterRegistration === 'object'
                                                ? (cpfResult.voterRegistration as any).titulo || (cpfResult.voterRegistration as any).numero || 'N/A'
                                                : cpfResult.voterRegistration)
                                            : 'N/A'}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Telefones e E-mails */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Telefones */}
                        <div {...corpo('admin.dados.telefones', dosTelefones)} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <Phone size={16} /> Telefones ({cpfResult.phones?.length || 0})
                                <VerDetalhes chave="admin.dados.telefones" origem={dosTelefones} rotulo="Telefones" className="ml-auto normal-case" />
                            </h3>
                            {cpfResult.phones && cpfResult.phones.length > 0 ? (
                                <div className="space-y-2 max-h-48 overflow-y-auto">
                                    {cpfResult.phones.map((phone: any, idx: number) => {
                                        const phoneNumber = typeof phone === 'object' ? phone.numero : phone;
                                        const phoneType = typeof phone === 'object' ? phone.tipo : '';
                                        const hasWhatsapp = typeof phone === 'object' ? phone.whatsapp : false;
                                        return (
                                            <div key={idx} className="flex items-center justify-between p-3 bg-z-apoio/50 rounded-lg">
                                                <div className="flex flex-col">
                                                    <span className="font-mono text-sinal-emerald-400">{formatPhone(phoneNumber)}</span>
                                                    {phoneType && <span className="text-xs text-z-apagado">{phoneType}</span>}
                                                </div>
                                                <div className="flex gap-2 items-center">
                                                    {hasWhatsapp && <span className="text-xs text-sinal-green-500">WhatsApp</span>}
                                                    <button onClick={() => copyToClipboard(String(phoneNumber))} className="p-1.5 text-z-apagado hover:text-tinta">
                                                        <Copy size={14} />
                                                    </button>
                                                    <a
                                                        href={`https://wa.me/55${String(phoneNumber).replace(/\D/g, '')}`}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                        className="p-1.5 bg-sinal-green-600 rounded text-white hover:bg-sinal-green-500"
                                                    >
                                                        <Phone size={14} />
                                                    </a>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <p className="text-z-apagado italic">Nenhum telefone encontrado.</p>
                            )}
                        </div>

                        {/* E-mails */}
                        <div {...corpo('admin.dados.emails', dosEmails)} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <Mail size={16} /> E-mails ({cpfResult.emails?.length || 0})
                                <VerDetalhes chave="admin.dados.emails" origem={dosEmails} rotulo="E-mails" className="ml-auto normal-case" />
                            </h3>
                            {cpfResult.emails && cpfResult.emails.length > 0 ? (
                                <div className="space-y-2 max-h-48 overflow-y-auto">
                                    {cpfResult.emails.map((email, idx) => (
                                        <div key={idx} className="flex items-center justify-between p-3 bg-z-apoio/50 rounded-lg">
                                            <span className="text-sinal-blue-400">{email}</span>
                                            <div className="flex gap-2">
                                                <button onClick={() => copyToClipboard(email)} className="p-1.5 text-z-apagado hover:text-tinta">
                                                    <Copy size={14} />
                                                </button>
                                                <a
                                                    href={`mailto:${email}`}
                                                    className="p-1.5 bg-blue-600 rounded text-white hover:bg-sinal-blue-500"
                                                >
                                                    <Mail size={14} />
                                                </a>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-z-apagado italic">Nenhum e-mail encontrado.</p>
                            )}
                        </div>
                    </div>

                    {/* Endereços */}
                    <div {...corpo('admin.dados.enderecos', dosEnderecos)} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                            <Home size={16} /> Endereços ({cpfResult.addresses?.length || 0})
                            <VerDetalhes chave="admin.dados.enderecos" origem={dosEnderecos} rotulo="Endereços" className="ml-auto normal-case" />
                        </h3>
                        {cpfResult.addresses && cpfResult.addresses.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-64 overflow-y-auto">
                                {cpfResult.addresses.map((address: any, idx: number) => {
                                    // Formatar endereço se for objeto
                                    const addressStr = typeof address === 'object'
                                        ? `${address.logradouro || ''}, ${address.numero || 'S/N'} - ${address.bairro || ''}, ${address.cidade || ''} - ${address.uf || ''} CEP: ${address.cep || ''}`
                                        : String(address);
                                    return (
                                        <div key={idx} className="p-4 bg-z-apoio/50 rounded-lg border border-z-borda/50">
                                            <div className="flex items-start justify-between">
                                                <div className="flex-1">
                                                    <span className="text-xs text-z-apagado block mb-1">Endereço {idx + 1}</span>
                                                    <p className="text-tinta">{addressStr}</p>
                                                </div>
                                                <a
                                                    href={`https://www.google.com/maps/search/${encodeURIComponent(addressStr)}`}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="p-2 text-z-apagado hover:text-acento-ouro"
                                                >
                                                    <ExternalLink size={16} />
                                                </a>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="text-z-apagado italic">Nenhum endereço encontrado.</p>
                        )}
                    </div>

                    {/* Parentes */}
                    {cpfResult.relatives && cpfResult.relatives.length > 0 && (
                        <div {...corpo('admin.dados.parentes', dosParentes)} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <Users size={16} /> Parentes ({cpfResult.relatives.length})
                                <VerDetalhes chave="admin.dados.parentes" origem={dosParentes} rotulo="Parentes" className="ml-auto normal-case" />
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {cpfResult.relatives.map((relative, idx) => (
                                    <div key={idx} className="bg-z-apoio/50 rounded-xl p-4 border border-z-borda/50">
                                        <div className="flex items-center gap-3 mb-2">
                                            <div className="w-10 h-10 bg-acento-ouro/20 rounded-full flex items-center justify-center text-acento-ouro font-bold">
                                                {relative.name?.[0] || '?'}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="font-bold text-tinta truncate">{relative.name}</div>
                                                <div className="text-xs text-z-apagado">{relative.relationship}</div>
                                            </div>
                                        </div>
                                        <div className="flex items-center justify-between text-sm">
                                            <span className="text-z-secundario font-mono">{relative.cpf}</span>
                                            <button
                                                onClick={() => {
                                                    setQuery(relative.cpf);
                                                    handleSearch();
                                                }}
                                                className="text-acento-ouro hover:underline text-xs"
                                            >
                                                Consultar →
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Ocupações */}
                    {cpfResult.occupations && cpfResult.occupations.length > 0 && (
                        <div {...cartao('admin.dados.ocupacoes', doCpf('Ocupações', String(cpfResult.occupations.length), 'Ocupações registradas para a pessoa, pelo código brasileiro de ocupações.', { total: cpfResult.occupations.length, registros: cpfResult.occupations.map((o, i) => ({ id: String(i), titulo: String(o), soma: 1 })) }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <Briefcase size={16} /> Ocupações (CBO)
                            </h3>
                            <div className="flex flex-wrap gap-2">
                                {cpfResult.occupations.map((occupation, idx) => (
                                    <span key={idx} className="px-3 py-1.5 bg-z-apoio text-z-tinta-300 rounded-lg text-sm">
                                        {occupation}
                                    </span>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* CNPJ Results */}
            {cnpjResult && (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-6">
                    {/* Header */}
                    <div {...corpo('admin.dados.empresa', daEmpresa)} className="bg-gradient-to-r from-z-cartao to-z-cartao/50 border border-z-divisoria rounded-2xl p-6">
                        <div className="flex items-start gap-6">
                            <div className="w-20 h-20 bg-acento-ouro/20 rounded-2xl flex items-center justify-center text-3xl font-bold text-acento-ouro">
                                {cnpjResult.razaoSocial?.[0] || 'E'}
                            </div>
                            <div className="flex-1">
                                <div className="flex items-center gap-3 mb-2">
                                    <h2 className="text-2xl font-bold text-tinta">{cnpjResult.razaoSocial}</h2>
                                    <span className={`px-3 py-1 rounded-full text-sm font-bold ${cnpjResult.situacao === 'ATIVA'
                                        ? 'bg-emerald-500/20 text-sinal-emerald-400 border border-emerald-500/50'
                                        : 'bg-red-500/20 text-sinal-red-400 border border-red-500/50'
                                        }`}>
                                        {cnpjResult.situacao}
                                    </span>
                                </div>
                                <p className="text-z-secundario">{cnpjResult.nomeFantasia}</p>
                                <div className="flex items-center gap-4 mt-2 text-sm text-z-apagado">
                                    <span className="font-mono">{cnpjResult.cnpj}</span>
                                    <button onClick={() => copyToClipboard(cnpjResult.cnpj || '')} className="text-z-sutil hover:text-tinta">
                                        <Copy size={14} />
                                    </button>
                                    <VerDetalhes chave="admin.dados.empresa" origem={daEmpresa} rotulo={cnpjResult.razaoSocial} />
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {/* Informações Gerais */}
                        <div {...cartao('admin.dados.empresa.geral', doCnpj('Capital Social', cnpjResult.capitalSocial ? formatCurrency(cnpjResult.capitalSocial) : 'Não informado', 'Capital declarado pela empresa na Receita Federal.', {
                            aviso: 'Capital social é declarado pela empresa. Não é faturamento nem dinheiro em caixa.', campos: [['Natureza jurídica', cnpjResult.naturezaJuridica], ['Porte', cnpjResult.porte], ['Abertura', cnpjResult.dataAbertura], ['Simples Nacional', cnpjResult.simples ? 'Sim' : 'Não informado'], ['MEI', cnpjResult.mei ? 'Sim' : 'Não informado']]
                        }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <Briefcase size={16} /> Informações Gerais
                            </h3>
                            <div className="space-y-4">
                                <div>
                                    <label className="text-xs text-z-apagado block">Natureza Jurídica</label>
                                    <div className="text-tinta text-sm">{cnpjResult.naturezaJuridica}</div>
                                </div>
                                <div>
                                    <label className="text-xs text-z-apagado block">Porte</label>
                                    <div className="text-tinta">{cnpjResult.porte}</div>
                                </div>
                                <div>
                                    <label className="text-xs text-z-apagado block">Capital Social</label>
                                    <div className="text-sinal-emerald-400 font-bold text-lg">
                                        {cnpjResult.capitalSocial ? formatCurrency(cnpjResult.capitalSocial) : 'N/A'}
                                    </div>
                                </div>
                                <div>
                                    <label className="text-xs text-z-apagado block">Data de Abertura</label>
                                    <div className="text-tinta flex items-center gap-2">
                                        <Calendar size={14} className="text-z-apagado" />
                                        {cnpjResult.dataAbertura}
                                    </div>
                                </div>
                                <div className="flex gap-2 pt-2">
                                    {cnpjResult.simples && (
                                        <span className="px-2 py-1 bg-blue-500/20 text-sinal-blue-400 text-xs rounded-full border border-blue-500/50">
                                            Simples Nacional
                                        </span>
                                    )}
                                    {cnpjResult.mei && (
                                        <span className="px-2 py-1 bg-purple-500/20 text-sinal-purple-400 text-xs rounded-full border border-purple-500/50">
                                            MEI
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Endereço */}
                        <div {...corpo('admin.dados.empresa.local', doLocal)} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <MapPin size={16} /> Localização
                                <VerDetalhes chave="admin.dados.empresa.local" origem={doLocal} rotulo="Localização" className="ml-auto normal-case" />
                            </h3>
                            {cnpjResult.endereco ? (
                                <div className="space-y-3">
                                    <div>
                                        <label className="text-xs text-z-apagado block">Logradouro</label>
                                        <div className="text-tinta">
                                            {cnpjResult.endereco.logradouro}, {cnpjResult.endereco.numero}
                                            {cnpjResult.endereco.complemento && ` - ${cnpjResult.endereco.complemento}`}
                                        </div>
                                    </div>
                                    <div>
                                        <label className="text-xs text-z-apagado block">Bairro</label>
                                        <div className="text-z-tinta-300">{cnpjResult.endereco.bairro}</div>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                        <div>
                                            <label className="text-xs text-z-apagado block">Cidade</label>
                                            <div className="text-z-tinta-300">{cnpjResult.endereco.cidade}/{cnpjResult.endereco.uf}</div>
                                        </div>
                                        <div>
                                            <label className="text-xs text-z-apagado block">CEP</label>
                                            <div className="text-z-tinta-300 font-mono">{formatCep(cnpjResult.endereco.cep)}</div>
                                        </div>
                                    </div>
                                    <a
                                        href={`https://www.google.com/maps/search/${encodeURIComponent(`${cnpjResult.endereco.logradouro}, ${cnpjResult.endereco.numero}, ${cnpjResult.endereco.cidade} ${cnpjResult.endereco.uf}`)}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-2 text-sm text-acento-ouro hover:underline mt-2"
                                    >
                                        <ExternalLink size={14} /> Ver no Google Maps
                                    </a>
                                </div>
                            ) : (
                                <p className="text-z-apagado italic">Endereço não informado.</p>
                            )}
                        </div>

                        {/* Contato */}
                        <div {...corpo('admin.dados.empresa.contatos', dosContatos)} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <Phone size={16} /> Contatos
                                <VerDetalhes chave="admin.dados.empresa.contatos" origem={dosContatos} rotulo="Contatos" className="ml-auto normal-case" />
                            </h3>
                            <div className="space-y-4">
                                {cnpjResult.telefone && (
                                    <div className="flex items-center justify-between p-3 bg-z-apoio/50 rounded-lg">
                                        <div>
                                            <label className="text-xs text-z-apagado block">Telefone 1</label>
                                            <span className="font-mono text-sinal-emerald-400">{formatPhone(cnpjResult.telefone)}</span>
                                        </div>
                                        <a
                                            href={`https://wa.me/55${cnpjResult.telefone.replace(/\D/g, '')}`}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="p-2 bg-sinal-green-600 rounded-lg text-white hover:bg-sinal-green-500"
                                        >
                                            <Phone size={16} />
                                        </a>
                                    </div>
                                )}
                                {cnpjResult.telefone2 && (
                                    <div className="flex items-center justify-between p-3 bg-z-apoio/50 rounded-lg">
                                        <div>
                                            <label className="text-xs text-z-apagado block">Telefone 2</label>
                                            <span className="font-mono text-sinal-emerald-400">{formatPhone(cnpjResult.telefone2)}</span>
                                        </div>
                                        <a
                                            href={`tel:${cnpjResult.telefone2.replace(/\D/g, '')}`}
                                            className="p-2 bg-z-trilho rounded-lg text-tinta hover:bg-z-trilho-forte"
                                        >
                                            <Phone size={16} />
                                        </a>
                                    </div>
                                )}
                                {cnpjResult.email && (
                                    <div className="flex items-center justify-between p-3 bg-z-apoio/50 rounded-lg">
                                        <div>
                                            <label className="text-xs text-z-apagado block">E-mail</label>
                                            <span className="text-sinal-blue-400">{cnpjResult.email}</span>
                                        </div>
                                        <a
                                            href={`mailto:${cnpjResult.email}`}
                                            className="p-2 bg-blue-600 rounded-lg text-white hover:bg-sinal-blue-500"
                                        >
                                            <Mail size={16} />
                                        </a>
                                    </div>
                                )}
                                {!cnpjResult.telefone && !cnpjResult.telefone2 && !cnpjResult.email && (
                                    <p className="text-z-apagado italic">Nenhum contato informado.</p>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Atividade Principal */}
                    <div {...cartao('admin.dados.empresa.atividade', doCnpj('Atividade Econômica', cnpjResult.atividadePrincipal || 'Não informada', 'Atividade principal e atividades secundárias registradas na Receita Federal.', {
                        campos: [['Atividades secundárias', cnpjResult.atividadesSecundarias?.length || 0]], registros: (cnpjResult.atividadesSecundarias || []).map((a, i) => ({ id: String(i), titulo: a.descricao, detalhe: `Código ${a.codigo}` }))
                    }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                            <DollarSign size={16} /> Atividade Econômica
                        </h3>
                        <div className="mb-4">
                            <label className="text-xs text-z-apagado block mb-1">Atividade Principal</label>
                            <div className="text-tinta bg-acento-ouro/10 border border-acento-ouro/30 rounded-lg p-3">
                                {cnpjResult.atividadePrincipal}
                            </div>
                        </div>
                        {cnpjResult.atividadesSecundarias && cnpjResult.atividadesSecundarias.length > 0 && (
                            <div>
                                <label className="text-xs text-z-apagado block mb-2">Atividades Secundárias ({cnpjResult.atividadesSecundarias.length})</label>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-40 overflow-y-auto">
                                    {cnpjResult.atividadesSecundarias.map((atividade, idx) => (
                                        <div key={idx} className="text-sm text-z-secundario bg-z-apoio/50 rounded-lg p-2">
                                            <span className="text-z-sutil font-mono text-xs">{atividade.codigo}</span>
                                            <span className="mx-2">-</span>
                                            {atividade.descricao}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Sócios */}
                    {cnpjResult.socios && cnpjResult.socios.length > 0 && (
                        <div {...cartao('admin.dados.empresa.socios', doCnpj('Quadro Societário', String(cnpjResult.socios.length), 'Sócios e administradores registrados na Receita Federal.', {
                            total: cnpjResult.socios.length, registros: cnpjResult.socios.map((s, i) => ({ id: String(i), titulo: s.nome, detalhe: [s.qualificacao, s.dataEntrada && `entrada ${s.dataEntrada}`, s.faixaEtaria].filter(Boolean).join(', '), soma: 1 }))
                        }))} className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-z-secundario text-sm uppercase font-bold mb-4 flex items-center gap-2">
                                <Users size={16} /> Quadro Societário ({cnpjResult.socios.length} sócios)
                            </h3>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {cnpjResult.socios.map((socio, idx) => (
                                    <div key={idx} className="bg-z-apoio/50 rounded-xl p-4 border border-z-borda/50">
                                        <div className="flex items-center gap-3 mb-3">
                                            <div className="w-10 h-10 bg-acento-ouro/20 rounded-full flex items-center justify-center text-acento-ouro font-bold">
                                                {socio.nome?.[0] || '?'}
                                            </div>
                                            <div className="flex-1">
                                                <div className="font-bold text-tinta">{socio.nome}</div>
                                                <div className="text-xs text-z-apagado">{socio.faixaEtaria}</div>
                                            </div>
                                        </div>
                                        <div className="space-y-1 text-sm">
                                            <div className="flex justify-between">
                                                <span className="text-z-apagado">Qualificação:</span>
                                                <span className="text-z-tinta-300">{socio.qualificacao}</span>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-z-apagado">Entrada:</span>
                                                <span className="text-z-tinta-300">{socio.dataEntrada}</span>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};
