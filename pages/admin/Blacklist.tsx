// 🚫 Blacklist Management - Gerenciamento de CPFs bloqueados
import React, { useState, useEffect } from 'react';
import { Ban, Plus, Trash2, ToggleLeft, ToggleRight, Search, AlertTriangle, Shield, X } from 'lucide-react';
import { Button } from '../../components/Button';
import { blacklistService } from '../../services/adminService';
import { BlacklistEntry } from '../../types';
import { useToast } from '../../components/Toast';

export const BlacklistPage: React.FC = () => {
    const { addToast } = useToast();
    const [entries, setEntries] = useState<BlacklistEntry[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [newEntry, setNewEntry] = useState({ cpf: '', name: '', reason: '' });

    useEffect(() => {
        loadBlacklist();
    }, []);

    const loadBlacklist = async () => {
        const data = await blacklistService.getAll();
        setEntries(data);
    };

    const handleAdd = async () => {
        if (!newEntry.cpf || !newEntry.name || !newEntry.reason) {
            addToast('Preencha todos os campos', 'warning');
            return;
        }

        // Check if already exists
        const exists = await blacklistService.check(newEntry.cpf);
        if (exists) {
            addToast('Este CPF já está na blacklist', 'warning');
            return;
        }

        const user = JSON.parse(localStorage.getItem('tubarao_user') || '{}');
        await blacklistService.add({
            cpf: newEntry.cpf,
            name: newEntry.name,
            reason: newEntry.reason,
            addedBy: user.name || 'Admin'
        });

        addToast('CPF adicionado à blacklist', 'success');
        setNewEntry({ cpf: '', name: '', reason: '' });
        setIsModalOpen(false);
        loadBlacklist();
    };

    const handleRemove = async (id: string) => {
        if (confirm('Tem certeza que deseja remover este CPF da blacklist?')) {
            await blacklistService.remove(id);
            addToast('CPF removido da blacklist', 'info');
            loadBlacklist();
        }
    };

    const handleToggle = async (id: string) => {
        await blacklistService.toggle(id);
        loadBlacklist();
    };

    const filteredEntries = entries.filter(e =>
        e.cpf.includes(searchTerm) ||
        e.name.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const formatCPF = (cpf: string) => {
        const cleaned = cpf.replace(/\D/g, '');
        return cleaned.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
    };

    return (
        <div className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                    <Ban size={32} /> Blacklist de CPFs
                </h1>
                <Button onClick={() => setIsModalOpen(true)}>
                    <Plus size={18} /> Adicionar CPF
                </Button>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <Shield className="text-acento-marca" size={24} />
                        <span className="text-z-secundario">Total na Blacklist</span>
                    </div>
                    <p className="text-3xl font-bold text-tinta">{entries.length}</p>
                </div>
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <AlertTriangle className="text-sinal-red-400" size={24} />
                        <span className="text-z-secundario">Ativos</span>
                    </div>
                    <p className="text-3xl font-bold text-sinal-red-400">{entries.filter(e => e.active).length}</p>
                </div>
                <div className="bg-z-cartao border border-z-divisoria rounded-xl p-6">
                    <div className="flex items-center gap-3 mb-2">
                        <ToggleLeft className="text-z-secundario" size={24} />
                        <span className="text-z-secundario">Inativos</span>
                    </div>
                    <p className="text-3xl font-bold text-z-secundario">{entries.filter(e => !e.active).length}</p>
                </div>
            </div>

            {/* Search */}
            <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                <div className="flex gap-4 mb-6">
                    <div className="relative flex-1">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-z-apagado" size={20} />
                        <input
                            type="text"
                            placeholder="Buscar por CPF ou nome..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full bg-base-campo border border-z-campo-700 rounded-lg pl-10 pr-4 py-3 text-tinta focus:border-acento-foco outline-none"
                        />
                    </div>
                </div>

                {/* List */}
                <div className="divide-y divide-z-divisoria">
                    {filteredEntries.length === 0 ? (
                        <div className="text-center py-12 text-z-apagado">
                            <Ban size={48} className="mx-auto mb-4 opacity-50" />
                            <p>Nenhum CPF na blacklist</p>
                        </div>
                    ) : (
                        filteredEntries.map(entry => (
                            <div key={entry.id} className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                                <div className="flex items-center gap-4">
                                    <div className={`p-3 rounded-full ${entry.active ? 'bg-sinal-red-900/50' : 'bg-z-apoio'}`}>
                                        <Ban className={entry.active ? 'text-sinal-red-400' : 'text-z-apagado'} size={24} />
                                    </div>
                                    <div>
                                        <p className="font-bold text-tinta text-lg">{entry.name}</p>
                                        <p className="text-z-secundario font-mono">{formatCPF(entry.cpf)}</p>
                                        <p className="text-sm text-z-apagado mt-1">
                                            Motivo: <span className="text-z-tinta-300">{entry.reason}</span>
                                        </p>
                                        <p className="text-xs text-z-sutil mt-1">
                                            Adicionado por {entry.addedBy} em {new Date(entry.addedAt).toLocaleDateString('pt-BR')}
                                        </p>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        onClick={() => handleToggle(entry.id)}
                                        className={`p-2 rounded-lg transition-colors ${entry.active ? 'bg-sinal-red-900/50 text-sinal-red-400 hover:bg-sinal-red-900' : 'bg-z-apoio text-z-secundario hover:bg-z-trilho'
                                            }`}
                                        title={entry.active ? 'Desativar' : 'Ativar'}
                                    >
                                        {entry.active ? <ToggleRight size={24} /> : <ToggleLeft size={24} />}
                                    </button>
                                    <button
                                        onClick={() => handleRemove(entry.id)}
                                        className="p-2 rounded-lg bg-z-apoio text-z-secundario hover:bg-sinal-red-900 hover:text-sinal-red-400 transition-colors"
                                        title="Remover permanentemente"
                                    >
                                        <Trash2 size={20} />
                                    </button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>

            {/* Modal */}
            {isModalOpen && (
                <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-z-cartao border border-z-divisoria rounded-2xl w-full max-w-md p-6">
                        <div className="flex justify-between items-center mb-6">
                            <h2 className="text-xl font-bold text-acento-ouro">Adicionar à Blacklist</h2>
                            <button onClick={() => setIsModalOpen(false)} className="text-z-apagado hover:text-tinta">
                                <X size={24} />
                            </button>
                        </div>
                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm text-z-secundario mb-2">CPF</label>
                                <input
                                    type="text"
                                    value={newEntry.cpf}
                                    onChange={(e) => setNewEntry({ ...newEntry, cpf: e.target.value })}
                                    placeholder="000.000.000-00"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm text-z-secundario mb-2">Nome</label>
                                <input
                                    type="text"
                                    value={newEntry.name}
                                    onChange={(e) => setNewEntry({ ...newEntry, name: e.target.value })}
                                    placeholder="Nome completo"
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none"
                                />
                            </div>
                            <div>
                                <label className="block text-sm text-z-secundario mb-2">Motivo</label>
                                <textarea
                                    value={newEntry.reason}
                                    onChange={(e) => setNewEntry({ ...newEntry, reason: e.target.value })}
                                    placeholder="Motivo do bloqueio..."
                                    className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none h-24 resize-none"
                                />
                            </div>
                            <Button onClick={handleAdd} className="w-full">
                                <Ban size={18} /> Adicionar à Blacklist
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
