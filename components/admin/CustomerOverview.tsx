// 📋 Ficha do cliente (admin): resumo financeiro, pagamentos, conversas e linha do tempo.
// Só exibe o que está registrado no sistema (parcelas, comprovantes, cobranças, mensagens); não recalcula dívida.
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Wallet, Receipt, MessageSquare, History, AlertTriangle, CalendarClock, ExternalLink } from 'lucide-react';
import { api } from '../../services/apiClient';

type Summary = {
  loansTotal: number; loansActive: number; totalBorrowed: number; totalPaid: number; outstanding: number;
  installmentsPaid: number; installmentsOpen: number; installmentsOverdue: number; overdueAmount: number;
  maxDaysOverdue: number; nextDue: { date: string; amount: number; loanId: string } | null; lastPayment: string | null;
  paidWithoutValue: number;
  requestsTotal: number; receiptsPending: number;
};
type Payment = { kind: 'INSTALLMENT' | 'RECEIPT' | 'CHARGE'; id: string; loanId: string | null; date: string; amount: number | null; status: string; method: string; proofUrl: string | null };
type Conversation = { id: string; instance: string; mode: string; lastMessageAt: string | null; lastMessagePreview: string | null; lastMessageFromMe: boolean | null; unreadCount: number; archived: boolean };
type Message = { id: string; conversationId: string; fromMe: boolean; origin: string; type: string; text: string | null; timestamp: string };
type Event = { date: string; type: string; title: string; detail?: string | null; loanId?: string | null };
type Overview = { summary: Summary; payments: Payment[]; conversations: Conversation[]; recentMessages: Message[]; timeline: Event[] };

const brl = (v: number | null | undefined) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—');
const dtt = (d?: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

const STATUS_LABEL: Record<string, string> = {
  PAID: 'Pago', PENDING: 'Pendente', APPROVED: 'Aprovado', REJECTED: 'Recusado', EXPIRED: 'Expirado', CANCELLED: 'Cancelado', FAILED: 'Falhou',
};
const statusStyle = (s: string) =>
  s === 'PAID' || s === 'APPROVED' ? 'bg-green-900/40 text-green-400'
    : s === 'PENDING' ? 'bg-yellow-900/40 text-yellow-400'
      : s === 'REJECTED' || s === 'FAILED' ? 'bg-red-900/40 text-red-400' : 'bg-zinc-800 text-zinc-400';

const EVENT_STYLE: Record<string, string> = {
  SIGNUP: 'bg-zinc-500', PREAPPROVED: 'bg-purple-500', REQUEST: 'bg-blue-500', APPROVED: 'bg-green-500',
  LOAN: 'bg-[#D4AF37]', PAYMENT: 'bg-green-400', RECEIPT: 'bg-yellow-400', MESSAGE: 'bg-sky-400',
};
const INSTANCE_LABEL = (i: string) => (/botoes|whaileys/i.test(i) ? 'WhatsApp de botões' : 'WhatsApp');

const Stat: React.FC<{ label: string; value: React.ReactNode; tone?: 'red' | 'gold' | 'green' }> = ({ label, value, tone }) => (
  <div className="bg-black rounded-lg p-3 min-w-0">
    <p className={`font-bold text-base truncate ${tone === 'red' ? 'text-red-400' : tone === 'gold' ? 'text-[#D4AF37]' : tone === 'green' ? 'text-green-400' : 'text-white'}`}>{value}</p>
    <p className="text-zinc-500 text-xs">{label}</p>
  </div>
);

type Tab = 'payments' | 'messages' | 'timeline';

export const CustomerOverview: React.FC<{ customerId: string; renderDoc?: (url: string, label: string) => React.ReactNode }> = ({ customerId, renderDoc }) => {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('payments');

  const load = async () => {
    setLoading(true); setError('');
    const { data: resp, error: err } = await api.get<Overview>(`/customers/${customerId}/overview`);
    if (err || !resp) setError((err as any)?.error || 'Erro ao carregar a ficha');
    else setData(resp);
    setLoading(false);
  };
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [customerId]);

  const convById = useMemo(() => new Map((data?.conversations || []).map(c => [c.id, c])), [data]);

  if (loading) {
    return <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 text-zinc-500 text-sm flex items-center gap-2"><RefreshCw size={14} className="animate-spin" /> Carregando resumo do cliente...</div>;
  }
  if (error || !data) {
    return (
      <div className="bg-red-900/20 border border-red-700/40 rounded-xl p-4 flex items-center justify-between gap-2">
        <span className="text-red-400 text-sm">{error || 'Sem dados'}</span>
        <button onClick={load} className="text-xs bg-zinc-800 text-zinc-300 px-3 py-1.5 rounded-lg hover:bg-zinc-700">Tentar novamente</button>
      </div>
    );
  }

  const s = data.summary;
  const tabs: { id: Tab; label: string; icon: React.ReactNode; count: number }[] = [
    { id: 'payments', label: 'Pagamentos', icon: <Receipt size={14} />, count: data.payments.length },
    { id: 'messages', label: 'Conversas', icon: <MessageSquare size={14} />, count: data.recentMessages.length },
    { id: 'timeline', label: 'Linha do tempo', icon: <History size={14} />, count: data.timeline.length },
  ];

  return (
    <section aria-label="Resumo do cliente" className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h4 className="text-white font-bold text-sm flex items-center gap-2"><Wallet size={16} className="text-[#D4AF37]" /> Resumo financeiro</h4>
        <button onClick={load} className="text-xs text-zinc-500 hover:text-white flex items-center gap-1"><RefreshCw size={12} /> Atualizar</button>
      </div>

      {s.installmentsOverdue > 0 && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-700/50 bg-red-900/20 p-3 text-sm text-red-300">
          <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
          <span>{s.installmentsOverdue} recorrência(s) vencida(s) somando {brl(s.overdueAmount)}{s.maxDaysOverdue ? ` · até ${s.maxDaysOverdue} dia(s) de atraso` : ''}.</span>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Stat label="Total emprestado" value={brl(s.totalBorrowed)} />
        <Stat label={s.paidWithoutValue ? `Total pago registrado (${s.paidWithoutValue} baixa(s) sem valor)` : 'Total pago'} value={brl(s.totalPaid)} tone="green" />
        <Stat label="Saldo devedor (contratos ativos)" value={brl(s.outstanding)} tone="gold" />
        <Stat label="Contratos ativos / total" value={`${s.loansActive} / ${s.loansTotal}`} />
        <Stat label="Recorrências pagas" value={s.installmentsPaid} />
        <Stat label="Recorrências em aberto" value={s.installmentsOpen} />
        <Stat label="Recorrências vencidas" value={s.installmentsOverdue} tone={s.installmentsOverdue ? 'red' : undefined} />
        <Stat label="Último pagamento" value={dt(s.lastPayment)} />
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        <span className="inline-flex items-center gap-1.5 rounded-lg bg-black px-3 py-2 text-zinc-300">
          <CalendarClock size={14} className="text-[#D4AF37]" />
          Próxima recorrência: {s.nextDue ? <strong className="text-white">{dt(s.nextDue.date)} · {brl(s.nextDue.amount)}</strong> : <span className="text-zinc-500">nenhuma em aberto</span>}
        </span>
        <span className="rounded-lg bg-black px-3 py-2 text-zinc-300">Solicitações: <strong className="text-white">{s.requestsTotal}</strong></span>
        {s.receiptsPending > 0 && <span className="rounded-lg bg-yellow-900/30 px-3 py-2 text-yellow-300">{s.receiptsPending} comprovante(s) aguardando conferência</span>}
      </div>

      <div className="flex gap-1 border-b border-zinc-800 overflow-x-auto" role="tablist">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`min-h-[40px] px-3 text-sm whitespace-nowrap flex items-center gap-1.5 border-b-2 -mb-px ${tab === t.id ? 'border-[#D4AF37] text-white' : 'border-transparent text-zinc-500 hover:text-zinc-300'}`}>
            {t.icon} {t.label} <span className="text-xs opacity-70">({t.count})</span>
          </button>
        ))}
      </div>

      {tab === 'payments' && (
        data.payments.length === 0 ? <p className="text-zinc-600 text-sm py-3">Nenhum pagamento registrado.</p> : (
          <div className="max-h-[360px] overflow-auto border border-zinc-800 rounded-lg">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-zinc-900 text-zinc-500">
                <tr><th className="text-left p-2">Data</th><th className="text-left p-2">Tipo</th><th className="text-right p-2">Valor</th><th className="text-left p-2">Situação</th><th className="text-left p-2">Comprovante</th></tr>
              </thead>
              <tbody>
                {data.payments.map(p => (
                  <tr key={`${p.kind}-${p.id}`} className="border-t border-zinc-800/60 text-zinc-300">
                    <td className="p-2 whitespace-nowrap">{dtt(p.date)}</td>
                    <td className="p-2 whitespace-nowrap">{p.method}</td>
                    <td className="p-2 whitespace-nowrap text-right">{p.amount != null ? brl(p.amount) : <span className="text-zinc-500" title="A baixa foi feita sem registrar o valor">não registrado</span>}</td>
                    <td className="p-2 whitespace-nowrap"><span className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${statusStyle(p.status)}`}>{STATUS_LABEL[p.status] || p.status}</span></td>
                    <td className="p-2 whitespace-nowrap">
                      {p.proofUrl ? (renderDoc ? renderDoc(p.proofUrl, 'Comprovante') : <a href={p.proofUrl} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline">Ver</a>) : <span className="text-zinc-600">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {tab === 'messages' && (
        data.conversations.length === 0 ? <p className="text-zinc-600 text-sm py-3">Nenhuma conversa na Central para este cliente.</p> : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {data.conversations.map(c => (
                <span key={c.id} className="text-xs rounded-lg bg-black px-3 py-2 text-zinc-300">
                  {INSTANCE_LABEL(c.instance)} · última {dtt(c.lastMessageAt)}{c.unreadCount ? <strong className="text-yellow-400"> · {c.unreadCount} não lida(s)</strong> : null}
                </span>
              ))}
              <Link to="/admin/ai-hub?tab=conversations" className="text-xs rounded-lg border border-zinc-700 px-3 py-2 text-[#D4AF37] hover:border-[#D4AF37] inline-flex items-center gap-1">
                Abrir Central <ExternalLink size={12} />
              </Link>
            </div>
            <div className="max-h-[360px] overflow-auto space-y-2 pr-1">
              {data.recentMessages.length === 0 ? <p className="text-zinc-600 text-sm">Sem mensagens recentes.</p> : data.recentMessages.map(m => (
                <div key={m.id} className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.fromMe ? 'bg-[#D4AF37]/15 text-zinc-100' : 'bg-zinc-800 text-zinc-100'}`}>
                    <p className="whitespace-pre-wrap break-words">{m.text || <em className="text-zinc-400">[{m.type}]</em>}</p>
                    <p className="text-[10px] text-zinc-500 mt-1">
                      {dtt(m.timestamp)} · {m.fromMe ? (m.origin === 'AUTOMACAO' ? 'Robô' : m.origin === 'IA' ? 'IA' : 'Equipe') : 'Cliente'} · {INSTANCE_LABEL(convById.get(m.conversationId)?.instance || '')}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      )}

      {tab === 'timeline' && (
        data.timeline.length === 0 ? <p className="text-zinc-600 text-sm py-3">Sem eventos.</p> : (
          <ol className="max-h-[360px] overflow-auto pr-1 space-y-0">
            {data.timeline.map((e, i) => (
              <li key={i} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className={`w-2.5 h-2.5 rounded-full mt-1.5 ${EVENT_STYLE[e.type] || 'bg-zinc-500'}`} />
                  {i < data.timeline.length - 1 && <span className="w-px flex-1 bg-zinc-800" />}
                </div>
                <div className="pb-3 min-w-0">
                  <p className="text-sm text-white">{e.title}</p>
                  <p className="text-xs text-zinc-500 break-words">{dtt(e.date)}{e.detail ? ` · ${e.detail}` : ''}</p>
                </div>
              </li>
            ))}
          </ol>
        )
      )}
    </section>
  );
};

export default CustomerOverview;
