import React, { useState, useEffect } from 'react';
import { Users, CheckCircle2, XCircle, Clock, Eye, DollarSign, Calendar, AlertCircle } from 'lucide-react';
import { api } from '../../services/apiClient';

interface Migration {
  id: string;
  loan_request_id: string;
  customer_id: string;
  loan_amount: number;
  interest_rate: number;
  due_date: string;
  charge_type: string;
  notes: string;
  status: string;
  created_at: string;
  client_name: string;
  cpf: string;
  email: string;
  phone: string;
  customer_name: string;
}

export function ContractMigrations() {
  const [migrations, setMigrations] = useState<Migration[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedMigration, setSelectedMigration] = useState<Migration | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [adjustedAmount, setAdjustedAmount] = useState('');
  const [adjustedRate, setAdjustedRate] = useState('');
  const [adjustedDueDate, setAdjustedDueDate] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [filter, setFilter] = useState<'PENDENTE_VALIDACAO' | 'VALIDADO' | 'REJEITADO'>('PENDENTE_VALIDACAO');

  useEffect(() => {
    loadMigrations();
  }, [filter]);

  const loadMigrations = async () => {
    try {
      setLoading(true);
      const response = await api.get(`/api/returning-clients?status=${filter}`);
      setMigrations(response.data.migrations || []);
    } catch (error) {
      console.error('Erro ao carregar migrações:', error);
    } finally {
      setLoading(false);
    }
  };

  const openModal = async (migration: Migration) => {
    setSelectedMigration(migration);
    setAdjustedAmount(migration.loan_amount.toString());
    setAdjustedRate(migration.interest_rate.toString());
    setAdjustedDueDate(migration.due_date.split('T')[0]);
    setRejectReason('');
    setShowModal(true);
  };

  const handleValidate = async () => {
    if (!selectedMigration) return;

    try {
      await api.patch(`/api/returning-clients/${selectedMigration.id}/validate`, {
        adjustedAmount: parseFloat(adjustedAmount),
        adjustedRate: parseFloat(adjustedRate),
        adjustedDueDate
      });

      alert('Contrato validado e ativado com sucesso!');
      setShowModal(false);
      loadMigrations();
    } catch (error: any) {
      alert('Erro ao validar contrato: ' + (error.response?.data?.error || error.message));
    }
  };

  const handleReject = async () => {
    if (!selectedMigration) return;
    if (!rejectReason.trim()) {
      alert('Por favor, informe o motivo da rejeição');
      return;
    }

    try {
      await api.patch(`/api/returning-clients/${selectedMigration.id}/reject`, {
        reason: rejectReason
      });

      alert('Solicitação rejeitada');
      setShowModal(false);
      loadMigrations();
    } catch (error: any) {
      alert('Erro ao rejeitar: ' + (error.response?.data?.error || error.message));
    }
  };

  const formatCurrency = (value: number) => {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(value);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('pt-BR');
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'PENDENTE_VALIDACAO':
        return 'text-sinal-yellow-500';
      case 'VALIDADO':
        return 'text-sinal-green-500';
      case 'REJEITADO':
        return 'text-sinal-red-500';
      default:
        return 'text-z-secundario';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'PENDENTE_VALIDACAO':
        return <Clock className="w-5 h-5" />;
      case 'VALIDADO':
        return <CheckCircle2 className="w-5 h-5" />;
      case 'REJEITADO':
        return <XCircle className="w-5 h-5" />;
      default:
        return <AlertCircle className="w-5 h-5" />;
    }
  };

  return (
    <div className="min-h-screen bg-base-fundo text-tinta p-6">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <Users className="w-8 h-8 text-acento-marca" />
            <h1 className="text-3xl font-bold">Migração de Contratos</h1>
          </div>
          <p className="text-z-secundario">
            Gerenciar solicitações de clientes recorrentes (já eram clientes antes do sistema)
          </p>
        </div>

        {/* Filters */}
        <div className="flex gap-4 mb-6">
          <button
            onClick={() => setFilter('PENDENTE_VALIDACAO')}
            className={`px-4 py-2 rounded-lg transition-colors ${
              filter === 'PENDENTE_VALIDACAO'
                ? 'bg-yellow-500 text-black font-bold'
                : 'bg-z-cartao text-z-secundario hover:bg-z-apoio'
            }`}
          >
            Pendentes
          </button>
          <button
            onClick={() => setFilter('VALIDADO')}
            className={`px-4 py-2 rounded-lg transition-colors ${
              filter === 'VALIDADO'
                ? 'bg-sinal-green-500 text-black font-bold'
                : 'bg-z-cartao text-z-secundario hover:bg-z-apoio'
            }`}
          >
            Validados
          </button>
          <button
            onClick={() => setFilter('REJEITADO')}
            className={`px-4 py-2 rounded-lg transition-colors ${
              filter === 'REJEITADO'
                ? 'bg-sinal-red-500 text-black font-bold'
                : 'bg-z-cartao text-z-secundario hover:bg-z-apoio'
            }`}
          >
            Rejeitados
          </button>
        </div>

        {/* List */}
        {loading ? (
          <div className="text-center py-12">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-acento mx-auto"></div>
            <p className="text-z-secundario mt-4">Carregando...</p>
          </div>
        ) : migrations.length === 0 ? (
          <div className="bg-z-cartao rounded-xl p-12 text-center">
            <AlertCircle className="w-16 h-16 text-z-sutil mx-auto mb-4" />
            <p className="text-z-secundario">Nenhuma solicitação encontrada</p>
          </div>
        ) : (
          <div className="grid gap-4">
            {migrations.map((migration) => (
              <div
                key={migration.id}
                className="bg-z-cartao rounded-xl p-6 hover:bg-z-apoio transition-colors"
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-3">
                      <div className={getStatusColor(migration.status)}>
                        {getStatusIcon(migration.status)}
                      </div>
                      <h3 className="text-xl font-bold">
                        {migration.client_name || migration.customer_name}
                      </h3>
                      <span className={`text-sm ${getStatusColor(migration.status)}`}>
                        {migration.status.replace('_', ' ')}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                      <div>
                        <p className="text-xs text-z-apagado mb-1">CPF</p>
                        <p className="text-sm font-mono">{migration.cpf}</p>
                      </div>
                      <div>
                        <p className="text-xs text-z-apagado mb-1">Telefone</p>
                        <p className="text-sm">{migration.phone}</p>
                      </div>
                      <div>
                        <p className="text-xs text-z-apagado mb-1">Email</p>
                        <p className="text-sm truncate">{migration.email}</p>
                      </div>
                      <div>
                        <p className="text-xs text-z-apagado mb-1">Criado em</p>
                        <p className="text-sm">{formatDate(migration.created_at)}</p>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-base-rebaixo/30 rounded-lg p-4">
                      <div>
                        <p className="text-xs text-z-apagado mb-1 flex items-center gap-1">
                          <DollarSign className="w-3 h-3" />
                          Valor
                        </p>
                        <p className="text-lg font-bold text-acento-ouro">
                          {formatCurrency(migration.loan_amount)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-z-apagado mb-1">Taxa de Juros</p>
                        <p className="text-lg font-bold">{migration.interest_rate}%</p>
                      </div>
                      <div>
                        <p className="text-xs text-z-apagado mb-1 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          Vencimento
                        </p>
                        <p className="text-lg font-bold">{formatDate(migration.due_date)}</p>
                      </div>
                      <div>
                        <p className="text-xs text-z-apagado mb-1">Tipo de Cobrança</p>
                        <p className="text-lg font-bold">{migration.charge_type}</p>
                      </div>
                    </div>

                    {migration.notes && (
                      <div className="mt-4 bg-base-rebaixo/30 rounded-lg p-3">
                        <p className="text-xs text-z-apagado mb-1">Observações</p>
                        <p className="text-sm text-z-tinta-300">{migration.notes}</p>
                      </div>
                    )}
                  </div>

                  {migration.status === 'PENDENTE_VALIDACAO' && (
                    <button
                      onClick={() => openModal(migration)}
                      className="ml-4 bg-acento text-base-sobre-destaque px-4 py-2 rounded-lg font-bold hover:bg-acento-c4a037 transition-colors flex items-center gap-2"
                    >
                      <Eye className="w-4 h-4" />
                      Analisar
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal */}
      {showModal && selectedMigration && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center p-4 z-50">
          <div className="bg-z-cartao rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-6 border-b border-z-divisoria">
              <h2 className="text-2xl font-bold">Validar Contrato</h2>
              <p className="text-z-secundario mt-1">{selectedMigration.client_name}</p>
            </div>

            <div className="p-6 space-y-6">
              {/* Dados do Cliente */}
              <div>
                <h3 className="text-lg font-bold mb-3">Dados do Cliente</h3>
                <div className="grid grid-cols-2 gap-4 bg-base-rebaixo/30 rounded-lg p-4">
                  <div>
                    <p className="text-xs text-z-apagado">CPF</p>
                    <p className="font-mono">{selectedMigration.cpf}</p>
                  </div>
                  <div>
                    <p className="text-xs text-z-apagado">Telefone</p>
                    <p>{selectedMigration.phone}</p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-xs text-z-apagado">Email</p>
                    <p>{selectedMigration.email}</p>
                  </div>
                </div>
              </div>

              {/* Ajustar Valores */}
              <div>
                <h3 className="text-lg font-bold mb-3">Ajustar Valores (Opcional)</h3>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm text-z-secundario mb-2">
                      Valor do Empréstimo
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={adjustedAmount}
                      onChange={(e) => setAdjustedAmount(e.target.value)}
                      className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta focus:border-acento-foco focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-sm text-z-secundario mb-2">
                      Taxa de Juros (%)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={adjustedRate}
                      onChange={(e) => setAdjustedRate(e.target.value)}
                      className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta focus:border-acento-foco focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-sm text-z-secundario mb-2">
                      Data de Vencimento
                    </label>
                    <input
                      type="date"
                      value={adjustedDueDate}
                      onChange={(e) => setAdjustedDueDate(e.target.value)}
                      className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta focus:border-acento-foco focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Observações */}
              {selectedMigration.notes && (
                <div>
                  <h3 className="text-lg font-bold mb-3">Observações do Cliente</h3>
                  <div className="bg-base-rebaixo/30 rounded-lg p-4">
                    <p className="text-z-tinta-300">{selectedMigration.notes}</p>
                  </div>
                </div>
              )}

              {/* Rejeitar */}
              <div>
                <h3 className="text-lg font-bold mb-3 text-sinal-red-500">Ou Rejeitar</h3>
                <textarea
                  placeholder="Motivo da rejeição..."
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg px-4 py-3 text-tinta focus:border-red-500 focus:outline-none resize-none"
                  rows={3}
                />
              </div>
            </div>

            {/* Actions */}
            <div className="p-6 border-t border-z-divisoria flex gap-3">
              <button
                onClick={() => setShowModal(false)}
                className="flex-1 bg-z-apoio text-tinta px-6 py-3 rounded-lg font-bold hover:bg-z-trilho transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleReject}
                disabled={!rejectReason.trim()}
                className="flex-1 bg-sinal-red-500 text-white px-6 py-3 rounded-lg font-bold hover:bg-sinal-red-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                <XCircle className="w-5 h-5" />
                Rejeitar
              </button>
              <button
                onClick={handleValidate}
                className="flex-1 bg-acento text-base-sobre-destaque px-6 py-3 rounded-lg font-bold hover:bg-acento-c4a037 transition-colors flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-5 h-5" />
                Validar e Ativar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
