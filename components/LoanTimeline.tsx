import React from 'react';
import { Check, Search, FileText, DollarSign, Clock, XCircle, CheckCircle2, Loader2, CreditCard, AlertTriangle } from 'lucide-react';
import { LoanStatus } from '../types';

interface LoanTimelineProps {
  status: LoanStatus;
  date: string;
  amount?: number;
  installments?: number;
  /** Esconder valores ligado na tela inicial. */
  oculto?: boolean;
}

export const LoanTimeline: React.FC<LoanTimelineProps> = ({ status, date, amount, installments, oculto }) => {
  const steps = [
    { id: 1, label: 'Enviado', icon: FileText, done: true },
    { id: 2, label: 'Análise Docs', icon: Search, done: true },
    { id: 3, label: 'Análise Crédito', icon: Clock, done: status !== LoanStatus.PENDING && status !== LoanStatus.WAITING_DOCS },
    { id: 4, label: status === LoanStatus.PENDING_ACCEPTANCE ? 'Aceite' : 'Liberação', icon: CreditCard, done: status === LoanStatus.APPROVED || status === LoanStatus.PAID },
  ];

  // Determine active step index
  let activeIndex = 1; // Default to Analysis
  if (status === LoanStatus.WAITING_DOCS) activeIndex = 1;
  if (status === LoanStatus.PENDING) activeIndex = 2;
  if (status === LoanStatus.PENDING_ACCEPTANCE) activeIndex = 3; // Awaiting client acceptance
  if (status === LoanStatus.APPROVED || status === LoanStatus.PAID) activeIndex = 3;
  if (status === LoanStatus.REJECTED) activeIndex = 2; // Stop at credit analysis

  // Status label and color
  const getStatusInfo = () => {
    switch (status) {
      case LoanStatus.PENDING:
        return { label: 'Em Análise', color: 'text-sinal-yellow-400', bgColor: 'bg-yellow-500/10', borderColor: 'border-yellow-500/30', icon: Loader2, iconClass: 'animate-spin' };
      case LoanStatus.WAITING_DOCS:
        return { label: 'Aguard. Documentos', color: 'text-sinal-blue-400', bgColor: 'bg-blue-500/10', borderColor: 'border-blue-500/30', icon: AlertTriangle, iconClass: '' };
      case LoanStatus.PENDING_ACCEPTANCE:
        return { label: 'Pré-Aprovado!', color: 'text-sinal-orange-400', bgColor: 'bg-orange-500/10', borderColor: 'border-orange-500/30', icon: DollarSign, iconClass: 'animate-pulse' };
      case LoanStatus.APPROVED:
        return { label: 'Aprovado!', color: 'text-sinal-green-400', bgColor: 'bg-green-500/10', borderColor: 'border-green-500/30', icon: CheckCircle2, iconClass: '' };
      case LoanStatus.REJECTED:
        return { label: 'Não Aprovado', color: 'text-sinal-red-400', bgColor: 'bg-red-500/10', borderColor: 'border-red-500/30', icon: XCircle, iconClass: '' };
      case LoanStatus.PAID:
        return { label: 'Quitado', color: 'text-sinal-purple-400', bgColor: 'bg-purple-500/10', borderColor: 'border-purple-500/30', icon: CheckCircle2, iconClass: '' };
      default:
        return { label: 'Pendente', color: 'text-z-secundario', bgColor: 'bg-z-trilho-extra/10', borderColor: 'border-z-borda-extra/30', icon: Clock, iconClass: '' };
    }
  };

  const statusInfo = getStatusInfo();
  const StatusIcon = statusInfo.icon;

  return (
    <div data-ui="timeline" className={`${statusInfo.bgColor} border ${statusInfo.borderColor} rounded-2xl p-6 mb-6 relative overflow-hidden`}>
      {/* Top bar with status */}
      <div className="flex justify-between items-start mb-6">
        <div>
          <p className="text-xs text-z-apagado uppercase tracking-wider mb-1">Sua Solicitação</p>
          <div className="flex items-center gap-2">
            <StatusIcon size={20} className={`${statusInfo.color} ${statusInfo.iconClass}`} />
            <h3 className={`font-bold text-lg ${statusInfo.color}`}>{statusInfo.label}</h3>
          </div>
        </div>
        <span className="text-xs text-z-apagado bg-base-rebaixo/30 px-3 py-1 rounded-full border border-z-divisoria">
          {date && !Number.isNaN(Date.parse(date)) ? new Date(date).toLocaleDateString('pt-BR') : 'Data não informada'}
        </span>
      </div>

      {/* Amount requested */}
      {amount && (
        <div data-ui="request-amount" className="bg-base-rebaixo/30 rounded-xl p-4 mb-6 border border-z-divisoria/50">
          <p className="text-xs text-z-apagado uppercase mb-1">Valor Solicitado</p>
          <div className="flex items-center justify-between">
            <span className="text-2xl font-bold text-tinta">
              {oculto ? 'R$ ••••' : `R$ ${amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`}
            </span>
          </div>
        </div>
      )}

      {/* Timeline */}
      <div data-ui="steps" className="relative flex justify-between px-2 mb-4">
        {/* Connecting Line background */}
        <div className="absolute top-5 left-0 w-full h-0.5 bg-z-apoio z-0"></div>
        {/* Connecting Line progress */}
        <div
          className="absolute top-5 left-0 h-0.5 bg-acento z-0 transition-all duration-1000"
          style={{ width: `${(activeIndex / (steps.length - 1)) * 100}%` }}
        ></div>

        {steps.map((step, idx) => {
          const Icon = step.icon;
          const isActive = idx === activeIndex;
          const isDone = idx <= activeIndex;
          const isRejected = status === LoanStatus.REJECTED && idx === activeIndex;

          return (
            <div key={step.id} className="relative z-10 flex flex-col items-center gap-2">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center border-2 transition-all duration-500 ${isRejected ? 'bg-sinal-red-600 border-red-600 text-white' :
                  isActive ? 'bg-acento border-acento text-base-sobre-destaque shadow-[0_0_20px_rgba(212,175,55,0.5)] scale-110' :
                    isDone ? 'bg-base-poco border-acento-ouro text-acento-ouro' :
                      'bg-base-poco border-z-borda text-z-sutil'
                }`}>
                {isRejected ? <XCircle size={18} /> : isDone && !isActive ? <Check size={14} /> : <Icon size={16} />}
              </div>
              <span className={`text-[10px] font-bold uppercase tracking-wider ${isActive ? 'text-acento-ouro' : isDone ? 'text-z-secundario' : 'text-z-minimo'
                }`}>
                {step.label}
              </span>
            </div>
          );
        })}
      </div>

      {/* Status Messages */}
      {status === LoanStatus.REJECTED && (
        <div className="mt-4 p-3 bg-sinal-red-900/20 border border-sinal-red-900/50 rounded-lg text-sinal-red-400 text-xs text-center">
          Infelizmente não pudemos aprovar seu pedido neste momento. Tente novamente em 30 dias.
        </div>
      )}

      {status === LoanStatus.APPROVED && (
        <div className="mt-4 p-3 bg-sinal-green-900/20 border border-sinal-green-900/50 rounded-lg text-sinal-green-400 text-xs text-center flex items-center justify-center gap-2">
          <CheckCircle2 size={16} />
          Seu empréstimo foi aprovado! O valor será liberado em breve.
        </div>
      )}

      {status === LoanStatus.PENDING && (
        <div className="mt-4 p-3 bg-sinal-yellow-900/20 border border-sinal-yellow-900/50 rounded-lg text-sinal-yellow-400 text-xs text-center flex items-center justify-center gap-2">
          <Loader2 size={16} className="animate-spin" />
          Estamos analisando sua solicitação. Você será notificado em breve.
        </div>
      )}

      {status === LoanStatus.WAITING_DOCS && (
        <div className="mt-4 p-3 bg-sinal-blue-900/20 border border-sinal-blue-900/50 rounded-lg text-sinal-blue-400 text-xs text-center flex items-center justify-center gap-2">
          <AlertTriangle size={16} />
          Precisamos de um documento adicional para continuar a análise.
        </div>
      )}

      {status === LoanStatus.PENDING_ACCEPTANCE && (
        <div className="mt-4 p-3 bg-sinal-orange-900/20 border border-sinal-orange-900/50 rounded-lg text-sinal-orange-400 text-xs text-center flex items-center justify-center gap-2">
          <DollarSign size={16} className="animate-pulse" />
          Seu crédito foi pré-aprovado! Aceite o contrato acima para liberar o saldo.
        </div>
      )}
    </div>
  );
};
