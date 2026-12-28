import { recurrenceCount } from '../utils/recurrence';

import React, { useState, useEffect } from 'react';
import { DollarSign, Clock, AlertTriangle, CheckCircle, RefreshCw, Send } from 'lucide-react';
import { apiService } from '../services/apiService';
import { whatsappService } from '../services/whatsappService';
import { useToast } from './Toast';

interface TodaySummary {
  totalDueToday: number;
  installmentsDueCount: number;
  installmentsDueToday: Array<{
    installmentId: string;
    loanId: string;
    amount: number;
    cycleChargeBalance?: number;
    totalPayoffBalance?: number;
    dueDate?: string;
    label?: string;
    customer: { id: string; name: string; phone: string } | null;
  }>;
  loansInDefaultCount: number;
  loansInDefault: Array<{
    loanId: string;
    amount: number;
    remainingAmount: number;
    cycleChargeBalance?: number;
    totalPayoffBalance?: number;
    daysOverdue: number;
    label?: string;
    customer: { id: string; name: string; phone: string } | null;
    nextInstallment: any;
  }>;
  paymentsReceivedToday: number;
  paymentsReceivedCount: number;
}

const fmt = (v: number) => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const TodayFinancialDashboard: React.FC = () => {
  const { addToast } = useToast();
  const [summary, setSummary] = useState<TodaySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [sendingTo, setSendingTo] = useState<string | null>(null);

  const load = async (silent = false) => {
    if (!silent) setLoading(true);
    const data = await apiService.getTodaySummary();
    setSummary(data);
    if (!silent) setLoading(false);
  };

  useEffect(() => {
    load();
    const interval = setInterval(() => load(true), 30000);
    const onFocus = () => load(true);
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  const sendReminder = async (phone: string, name: string, amount: number, type: 'due' | 'overdue', daysOverdue?: number) => {
    if (!phone) { addToast('Cliente sem telefone cadastrado', 'warning'); return; }
    setSendingTo(phone);
    const msg = type === 'due'
      ? `Olá ${name.split(' ')[0]}! 🦈 Lembrete: sua recorrência de *${fmt(amount)}* vence hoje. Evite multas e juros.\n\nSe já pagou, desconsidere esta mensagem. ✅`
      : `Olá ${name.split(' ')[0]}! 🦈 Identificamos que sua recorrência de *${fmt(amount)}* está em atraso há *${daysOverdue} dias*.\n\nEntre em contato para evitar encargos adicionais. 📞`;

    const ok = await whatsappService.sendMessage(phone, msg);
    setSendingTo(null);
    if (ok) {
      addToast(`Mensagem enviada para ${name}!`, 'success');
    } else {
      addToast('Erro ao enviar mensagem', 'error');
    }
  };

  if (loading) {
    return (
      <div className="bg-z-poco-suave border border-z-divisoria rounded-2xl p-5 animate-pulse">
        <div className="h-6 bg-z-apoio rounded w-48 mb-4" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => <div key={i} className="h-20 bg-z-apoio rounded-xl" />)}
        </div>
      </div>
    );
  }

  if (!summary) return null;

  return (
    <div data-ui="today" className="bg-z-poco-suave border border-z-divisoria rounded-2xl p-5 space-y-5">
      {/* Header */}
      <div data-ui="today-heading" className="flex items-center justify-between">
        <div>
          <h2 className="font-bold text-lg text-tinta">📅 Operação de Hoje</h2>
          <p className="text-xs text-z-apagado">{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <button aria-label="Atualizar operação de hoje" onClick={load} className="text-z-apagado hover:text-tinta transition-colors">
          <RefreshCw size={16} />
        </button>
      </div>

      {/* KPI Cards */}
      <div data-tb-tour="admin.painel.cartoes" data-ui="today-metrics" className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div data-ui="today-charge" className="bg-sinal-yellow-900/20 border border-sinal-yellow-700/40 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <DollarSign size={18} className="text-sinal-yellow-400" />
            <p className="text-xs text-sinal-yellow-400 font-bold uppercase">Cobrança Hoje</p>
          </div>
          <p className="text-2xl font-bold text-tinta">{fmt(summary.totalDueToday)}</p>
          <p className="text-xs text-z-apagado mt-1">{recurrenceCount(summary.installmentsDueCount)}</p>
        </div>

        <div className="bg-sinal-blue-900/20 border border-sinal-blue-700/40 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <Clock size={18} className="text-sinal-blue-400" />
            <p className="text-xs text-sinal-blue-400 font-bold uppercase">Vencendo Hoje</p>
          </div>
          <p className="text-2xl font-bold text-tinta">{summary.installmentsDueCount}</p>
          <p className="text-xs text-z-apagado mt-1">clientes</p>
        </div>

        <div className="bg-sinal-red-900/20 border border-sinal-red-700/40 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle size={18} className="text-sinal-red-400" />
            <p className="text-xs text-sinal-red-400 font-bold uppercase">Em Atraso</p>
          </div>
          <p className="text-2xl font-bold text-tinta">{summary.loansInDefaultCount}</p>
          <p className="text-xs text-z-apagado mt-1">contratos</p>
        </div>

        <div className="bg-sinal-green-900/20 border border-sinal-green-700/40 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle size={18} className="text-sinal-green-400" />
            <p className="text-xs text-sinal-green-400 font-bold uppercase">Recebido Hoje</p>
          </div>
          <p className="text-2xl font-bold text-tinta">{fmt(summary.paymentsReceivedToday)}</p>
          <p className="text-xs text-z-apagado mt-1">{summary.paymentsReceivedCount} pagamento(s)</p>
        </div>
      </div>

      {/* Vencendo Hoje */}
      {summary.installmentsDueToday.length > 0 && (
        <div>
          <h3 className="text-sm font-bold text-sinal-yellow-400 mb-3 flex items-center gap-2">
            <Clock size={14} /> Recorrências Vencendo Hoje
          </h3>
          <div className="space-y-2">
            {summary.installmentsDueToday.map(inst => (
              <div key={inst.installmentId} className="flex items-center justify-between bg-z-cartao border border-z-divisoria rounded-lg px-4 py-3">
                <div>
                  <p className="font-bold text-sm text-tinta">{inst.customer?.name || '—'}</p>
                  <p className="text-xs text-z-apagado">{inst.customer?.phone}</p>
                </div>
                <div className="flex items-center gap-3">
                  <p className="font-bold text-acento-ouro">{fmt(inst.amount)}</p>
                  {inst.customer?.phone && (
                    <button
                      onClick={() => inst.customer && sendReminder(inst.customer.phone, inst.customer.name, inst.amount, 'due')}
                      disabled={sendingTo === inst.customer?.phone}
                      className="flex items-center gap-1 text-xs bg-green-800 hover:bg-sinal-green-700 text-white px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                    >
                      <Send size={12} /> {sendingTo === inst.customer?.phone ? '...' : 'Avisar'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Em Atraso */}
      {(summary.loansInDefault ?? []).length > 0 && (
        <div data-tb-tour="admin.painel.atrasos">
          <h3 className="text-sm font-bold text-sinal-red-400 mb-3 flex items-center gap-2">
            <AlertTriangle size={14} /> Contratos em Atraso
          </h3>
          <div className="space-y-2">
            {(summary.loansInDefault ?? []).slice(0, 10).map(loan => (
              <div key={loan.loanId} className="flex items-center justify-between bg-z-cartao border border-sinal-red-900/40 rounded-lg px-4 py-3">
                <div>
                  <p className="font-bold text-sm text-tinta">{loan.customer?.name || '—'}</p>
                  <p className="text-xs text-z-apagado">{loan.customer?.phone}</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-xs text-sinal-red-400 font-bold">{loan.daysOverdue}d atraso</p>
                    <p className="text-xs text-z-apagado">Restante: {fmt(loan.remainingAmount)}</p>
                  </div>
                  {loan.customer?.phone && (
                    <button
                      onClick={() => loan.customer && sendReminder(loan.customer.phone, loan.customer.name, loan.remainingAmount, 'overdue', loan.daysOverdue)}
                      disabled={sendingTo === loan.customer?.phone}
                      className="flex items-center gap-1 text-xs bg-sinal-red-900 hover:bg-sinal-red-800 text-tinta px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
                    >
                      <Send size={12} /> {sendingTo === loan.customer?.phone ? '...' : 'Cobrar'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {(summary.installmentsDueToday ?? []).length === 0 && (summary.loansInDefault ?? []).length === 0 && (
        <div className="text-center py-4 text-z-apagado text-sm">
          ✅ Nenhuma ação necessária para hoje
        </div>
      )}
    </div>
  );
};
