import { recurrenceCount } from '../utils/recurrence';

import React, { useState } from 'react';
import { DollarSign, Clock, AlertTriangle, CheckCircle, Send } from 'lucide-react';
import { whatsappService } from '../services/whatsappService';
import { useToast } from './Toast';
import { brl, cartao, corpo, evento, type Registro } from './admin/investigacao/loja';
import { useIndicadores, useVivo } from './admin/investigacao/useIndicadores';
import { AtualizadoEm } from './admin/investigacao/AtualizadoEm';
import { VerDetalhes } from './admin/investigacao/Investigacao';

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
  const hoje = useVivo<TodaySummary>('/finance/today-summary'), caixa = useIndicadores(['recebido_bruto'], { periodo: 'hoje' });
  const summary = hoje.dados, recebido = caixa.i('recebido_bruto');
  const [sendingTo, setSendingTo] = useState<string | null>(null);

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

  if (!summary && !hoje.erro) {
    return (
      <div className="bg-z-poco-suave border border-z-divisoria rounded-2xl p-5 animate-pulse">
        <div className="h-6 bg-z-apoio rounded w-48 mb-4" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => <div key={i} className="h-20 bg-z-apoio rounded-xl" />)}
        </div>
      </div>
    );
  }

  if (!summary) return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-z-divisoria bg-z-poco-suave p-5 text-sm">
      <span>A operação de hoje não carregou. {hoje.erro}</span><button type="button" onClick={hoje.atualizar} className="min-h-[44px] font-semibold text-acento-ouro underline">Tentar de novo</button>
    </div>
  );

  const vencendo = summary.installmentsDueToday ?? [], atrasados = summary.loansInDefault ?? [], pessoas = (l: { customer: { id: string } | null }[]) => new Set(l.map(x => x.customer?.id).filter(Boolean)).size;
  const linha = (x: any, valor: number): Registro => ({ id: x.loanId, titulo: x.customer?.name || 'Sem nome', detalhe: [x.label, x.daysOverdue > 0 && `${x.daysOverdue} dia(s) de atraso`, `saldo do contrato ${brl(x.remainingAmount)}`].filter(Boolean).join(', '), valor: brl(valor), evento: { familia: 'contratos', id: x.loanId } });
  const fonte = 'Operação de hoje (GET /finance/today-summary)', excluidos = ['Contratos que já têm pagamento lançado hoje.', 'Contratos encerrados.'];

  return (
    <div data-ui="today" className="bg-z-poco-suave border border-z-divisoria rounded-2xl p-5 space-y-5">
      {/* Header */}
      <div data-ui="today-heading" className="flex items-center justify-between">
        <div>
          <h2 className="font-bold text-lg text-tinta">📅 Operação de Hoje</h2>
          <p className="text-xs text-z-apagado">{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        <AtualizadoEm corte={caixa.dados?.corte} erro={hoje.erro || caixa.erro} carregando={hoje.carregando || caixa.carregando} onAtualizar={() => { void hoje.atualizar(); void caixa.atualizar(); }} />
      </div>

      {/* KPI Cards */}
      <div data-tb-tour="admin.painel.cartoes" data-ui="today-metrics" className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div data-ui="today-charge" {...cartao('admin.painel.cobranca_hoje', () => ({ titulo: 'A cobrar hoje', valor: fmt(summary.totalDueToday), definicao: 'O que vence hoje e ainda não foi pago, com multa e mora quando houver.', fonte, periodo: 'Vencimento de hoje', exclui: excluidos, total: summary.totalDueToday, formatar: fmt, registros: vencendo.map(x => ({ ...linha(x, Number(x.cycleChargeBalance || 0)), soma: Number(x.cycleChargeBalance || 0) })) }))} className="bg-sinal-yellow-900/20 border border-sinal-yellow-700/40 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <DollarSign size={18} className="text-sinal-yellow-400" />
            <p className="text-xs text-sinal-yellow-400 font-bold uppercase">A cobrar hoje</p>
          </div>
          <p className="text-2xl font-bold text-tinta">{fmt(summary.totalDueToday)}</p>
          <p className="text-xs text-z-apagado mt-1">{recurrenceCount(summary.installmentsDueCount)}</p>
        </div>

        <div {...cartao('admin.painel.vencendo_hoje', () => ({ titulo: 'Vencendo hoje', valor: String(summary.installmentsDueCount), definicao: 'Contratos com vencimento hoje e ainda sem pagamento.', fonte, periodo: 'Vencimento de hoje', exclui: excluidos, total: summary.installmentsDueCount, registros: vencendo.map(x => ({ ...linha(x, Number(x.cycleChargeBalance || 0)), soma: 1 })) }))} className="bg-sinal-blue-900/20 border border-sinal-blue-700/40 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <Clock size={18} className="text-sinal-blue-400" />
            <p className="text-xs text-sinal-blue-400 font-bold uppercase">Vencendo Hoje</p>
          </div>
          <p className="text-2xl font-bold text-tinta">{summary.installmentsDueCount}</p>
          <p className="text-xs text-z-apagado mt-1">contrato(s), {pessoas(vencendo)} cliente(s)</p>
        </div>

        <div {...cartao('admin.painel.em_atraso', () => ({ titulo: 'Em atraso', valor: String(summary.loansInDefaultCount), definicao: 'Contratos cuja parcela mais antiga em aberto venceu antes de hoje.', fonte, periodo: 'Posição de agora', exclui: excluidos, total: summary.loansInDefaultCount, registros: atrasados.map(x => ({ ...linha(x, Number(x.cycleChargeBalance || 0)), soma: 1 })) }))} className="bg-sinal-red-900/20 border border-sinal-red-700/40 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle size={18} className="text-sinal-red-400" />
            <p className="text-xs text-sinal-red-400 font-bold uppercase">Em Atraso</p>
          </div>
          <p className="text-2xl font-bold text-tinta">{summary.loansInDefaultCount}</p>
          <p className="text-xs text-z-apagado mt-1">contrato(s), {pessoas(atrasados)} cliente(s)</p>
        </div>

        <div {...cartao('admin.painel.recebido_hoje', caixa.origem('recebido_bruto'))} className="bg-sinal-green-900/20 border border-sinal-green-700/40 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle size={18} className="text-sinal-green-400" />
            <p className="text-xs text-sinal-green-400 font-bold uppercase">Recebido Hoje</p>
          </div>
          <p className="text-2xl font-bold text-tinta">{recebido ? fmt(recebido.valor! / 100) : caixa.erro ? 'Indisponível' : '...'}</p>
          <p className="text-xs text-z-apagado mt-1">{recebido ? `${recebido.quantidade} pagamento(s) lançados` : ''}</p>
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
              <div key={inst.installmentId || inst.loanId} {...corpo('admin.painel.linha_vencendo', evento('contratos', inst.loanId))} className="flex flex-wrap items-center justify-between gap-2 bg-z-cartao border border-z-divisoria rounded-lg px-4 py-3">
                <div>
                  <p className="font-bold text-sm text-tinta">{inst.customer?.name || '—'}</p>
                  <p className="text-xs text-z-apagado">{inst.customer?.phone}</p>
                </div>
                <div className="flex items-center gap-3">
                  <p className="font-bold text-acento-ouro">{fmt(Number(inst.cycleChargeBalance ?? inst.amount))}</p>
                  <VerDetalhes chave="admin.painel.linha_vencendo" origem={evento('contratos', inst.loanId)} rotulo={inst.customer?.name || 'contrato'} />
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
            <AlertTriangle size={14} /> Contratos em Atraso{atrasados.length > 10 && <span className="font-normal text-z-secundario">10 de {atrasados.length}. A lista completa abre no card Em Atraso.</span>}
          </h3>
          <div className="space-y-2">
            {(summary.loansInDefault ?? []).slice(0, 10).map(loan => (
              <div key={loan.loanId} {...corpo('admin.painel.linha_atraso', evento('contratos', loan.loanId))} className="flex flex-wrap items-center justify-between gap-2 bg-z-cartao border border-sinal-red-900/40 rounded-lg px-4 py-3">
                <div>
                  <p className="font-bold text-sm text-tinta">{loan.customer?.name || '—'}</p>
                  <p className="text-xs text-z-apagado">{loan.customer?.phone}</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-xs text-sinal-red-400 font-bold">{loan.daysOverdue}d atraso</p>
                    <p className="text-xs text-z-apagado">Restante: {fmt(loan.remainingAmount)}</p>
                  </div>
                  <VerDetalhes chave="admin.painel.linha_atraso" origem={evento('contratos', loan.loanId)} rotulo={loan.customer?.name || 'contrato'} />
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
