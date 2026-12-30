// 📋 Ficha do cliente (admin): resumo financeiro, pagamentos, conversas e linha do tempo.
// Só exibe o que está registrado no sistema (parcelas, comprovantes, cobranças, mensagens); não recalcula dívida.
import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, RefreshCw, Wallet, Receipt, MessageSquare, History, AlertTriangle, CalendarClock, ExternalLink } from 'lucide-react';
import { api } from '../../services/apiClient';
import { cartao, corpo, evento, type DaTela, type Familia, type Origem, type Registro } from './investigacao/loja';
import { VerDetalhes } from './investigacao/Investigacao';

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
type Overview = { summary: Summary; payments: Payment[]; conversations: Conversation[]; recentMessages: Message[]; timeline: Event[]; acesso?: Acesso | null };
/** Como o cliente entra. O servidor manda só situação, datas e o e-mail mascarado. */
type Acesso = { conta: boolean; metodo: string; google: null | { email: string; emailVerificado: boolean; desde: string; ultimaEntrada: string | null }; senha: boolean; ultimoAcesso: string | null; completo: boolean; faltam: string[]; cpfInformado?: string | null };

const brl = (v: number | null | undefined) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dt = (d?: string | null) => (d ? new Date(d).toLocaleDateString('pt-BR') : '—');
const dtt = (d?: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

const STATUS_LABEL: Record<string, string> = {
  PAID: 'Pago', PENDING: 'Pendente', APPROVED: 'Aprovado', REJECTED: 'Recusado', EXPIRED: 'Expirado', CANCELLED: 'Cancelado', FAILED: 'Falhou',
};
const statusStyle = (s: string) =>
  s === 'PAID' || s === 'APPROVED' ? 'bg-sinal-green-900/40 text-sinal-green-400'
    : s === 'PENDING' ? 'bg-sinal-yellow-900/40 text-sinal-yellow-400'
      : s === 'REJECTED' || s === 'FAILED' ? 'bg-sinal-red-900/40 text-sinal-red-400' : 'bg-z-apoio text-z-secundario';

const EVENT_STYLE: Record<string, string> = {
  SIGNUP: 'bg-z-trilho-extra', PREAPPROVED: 'bg-sinal-purple-500', REQUEST: 'bg-sinal-blue-500', APPROVED: 'bg-sinal-green-500',
  LOAN: 'bg-acento', PAYMENT: 'bg-green-400', RECEIPT: 'bg-yellow-400', MESSAGE: 'bg-sky-400',
};
const INSTANCE_LABEL = (i: string) => (/botoes|whaileys/i.test(i) ? 'WhatsApp de botões' : 'WhatsApp');

const FAMILIA: Record<Payment['kind'], Familia> = { INSTALLMENT: 'parcelas', RECEIPT: 'comprovantes', CHARGE: 'cobrancas' };
const EM_ABERTO = ['OPEN', 'LATE', 'AWAITING_CONFIRMATION', 'PENDING'], COM_SALDO = ['ACTIVE', 'LATE', 'DEFAULTED', 'OVERDUE']; // as mesmas listas que o servidor usa no resumo

const Stat: React.FC<{ label: string; value: React.ReactNode; tone?: 'red' | 'gold' | 'green'; detalhe?: { chave: string; origem: Origem | (() => Origem) } }> = ({ label, value, tone, detalhe }) => (
  <div {...(detalhe ? cartao(detalhe.chave, detalhe.origem) : {})} className="bg-base-poco rounded-lg p-3 min-w-0">
    <p className={`font-bold text-base truncate ${tone === 'red' ? 'text-sinal-red-400' : tone === 'gold' ? 'text-acento-ouro' : tone === 'green' ? 'text-sinal-green-400' : 'text-tinta'}`}>{value}</p>
    <p className="text-z-apagado text-xs">{label}</p>
  </div>
);

type Tab = 'payments' | 'messages' | 'timeline';

export const CustomerOverview: React.FC<{ customerId: string; /** Contratos e solicitações que a ficha já carregou: viram a lista de registros de cada número. */ customer?: any; renderDoc?: (url: string, label: string) => React.ReactNode }> = ({ customerId, customer, renderDoc }) => {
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
    return <div className="bg-z-poco-suave border border-z-divisoria rounded-xl p-4 text-z-apagado text-sm flex items-center gap-2"><RefreshCw size={14} className="animate-spin" /> Carregando resumo do cliente...</div>;
  }
  if (error || !data) {
    return (
      <div className="bg-sinal-red-900/20 border border-sinal-red-700/40 rounded-xl p-4 flex items-center justify-between gap-2">
        <span className="text-sinal-red-400 text-sm">{error || 'Sem dados'}</span>
        <button onClick={load} className="text-xs bg-z-apoio text-z-tinta-300 px-3 py-1.5 rounded-lg hover:bg-z-trilho">Tentar novamente</button>
      </div>
    );
  }

  const s = data.summary;
  // ── Investigação: cada número com os registros que já estão no navegador ──
  const contratos: any[] | undefined = customer?.loans, parcelas: any[] | undefined = contratos?.flatMap((l: any) => l.installments || []);
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  const abertas = parcelas?.filter(i => EM_ABERTO.includes(i.status)), vencidas = abertas?.filter(i => new Date(i.dueDate) < hoje);
  const deContrato = (l: any, valor: number, soma?: number): Registro => ({ id: l.id, titulo: `Contrato final ${String(l.id).slice(-4)}`, quando: l.startDate || l.createdAt, situacao: l.status, valor: brl(valor), soma, evento: { familia: 'contratos', id: l.id } });
  const deParcela = (i: any, soma: number): Registro => ({ id: i.id, titulo: `Parcela de ${dt(i.dueDate)}`, situacao: i.status, valor: brl(i.amount), soma, evento: { familia: 'parcelas', id: i.id } });
  const doPagamento = (p: Payment, soma?: number): Registro => ({ id: `${p.kind}-${p.id}`, titulo: p.method, quando: p.date, situacao: p.status, valor: p.amount != null ? brl(p.amount) : 'Não registrado', soma, evento: { familia: FAMILIA[p.kind], id: p.id } });
  const baixas = data.payments.filter(p => p.kind === 'INSTALLMENT'), online = data.payments.filter(p => p.kind === 'CHARGE' && p.status === 'PAID'), recibos = data.payments.filter(p => p.kind === 'RECEIPT' && p.status === 'PENDING');
  const cortada = data.payments.length >= 300 ? 'A lista traz só os 300 lançamentos mais recentes deste cliente.' : '';
  const numero = (nome: string, o: Omit<DaTela, 'fonte'>) => ({ chave: `admin.clientes.${nome}`, origem: (): Origem => ({ fonte: 'Resumo da ficha (GET /customers/:id/overview)', ...o }) });
  const vencido = numero('valor_vencido', { titulo: 'Recorrências vencidas', valor: brl(s.overdueAmount), definicao: 'Valor das recorrências em aberto com vencimento anterior a hoje.', periodo: 'Posição de agora, pela data de vencimento', inclui: ['Recorrências de todos os contratos, inclusive cancelados.'], exclui: ['Multa e juros de atraso.'], total: s.overdueAmount, formatar: brl, campos: [['Quantidade', s.installmentsOverdue], ['Maior atraso gravado nos contratos', s.maxDaysOverdue ? `${s.maxDaysOverdue} dia(s)` : null]], registros: vencidas?.map(i => deParcela(i, Number(i.amount) || 0)) });
  const detalheDe = (p: Payment) => evento(FAMILIA[p.kind], p.id, p.method);
  const tabs: { id: Tab; label: string; icon: React.ReactNode; count: number }[] = [
    { id: 'payments', label: 'Pagamentos', icon: <Receipt size={14} />, count: data.payments.length },
    { id: 'messages', label: 'Conversas', icon: <MessageSquare size={14} />, count: data.recentMessages.length },
    { id: 'timeline', label: 'Linha do tempo', icon: <History size={14} />, count: data.timeline.length },
  ];

  return (
    <section aria-label="Resumo do cliente" className="bg-z-poco-suave border border-z-divisoria rounded-xl p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h4 className="text-tinta font-bold text-sm flex items-center gap-2"><Wallet size={16} className="text-acento-marca" /> Resumo financeiro</h4>
        <button onClick={load} className="text-xs text-z-apagado hover:text-tinta flex items-center gap-1"><RefreshCw size={12} /> Atualizar</button>
      </div>

      {s.installmentsOverdue > 0 && (
        <div {...corpo(vencido.chave, vencido.origem)} role="alert" className="flex flex-wrap items-start gap-2 rounded-lg border border-sinal-red-700/50 bg-sinal-red-900/20 p-3 text-sm text-sinal-red-300">
          <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
          <span className="min-w-0 flex-1">{s.installmentsOverdue} recorrência(s) vencida(s) somando {brl(s.overdueAmount)}{s.maxDaysOverdue ? ` · até ${s.maxDaysOverdue} dia(s) de atraso` : ''}.</span>
          <VerDetalhes chave={vencido.chave} origem={vencido.origem} rotulo="recorrências vencidas" className="-my-3" />
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Stat label="Total emprestado" value={brl(s.totalBorrowed)} detalhe={numero('total_emprestado', { titulo: 'Total emprestado', valor: brl(s.totalBorrowed), definicao: 'Soma do principal de todos os contratos deste cliente.', periodo: 'Todo o histórico', inclui: ['Contratos ativos, quitados, cancelados e de investimento.'], exclui: ['Solicitações que não viraram contrato.'], total: s.totalBorrowed, formatar: brl, registros: contratos?.map(l => deContrato(l, l.principalAmount || l.amount, Number(l.principalAmount || l.amount) || 0)) })} />
        <Stat label={s.paidWithoutValue ? `Total pago registrado (${s.paidWithoutValue} baixa(s) sem valor)` : 'Total pago'} value={brl(s.totalPaid)} tone="green" detalhe={numero('total_pago', { titulo: 'Total pago', valor: brl(s.totalPaid), definicao: 'Recorrências pagas mais as cobranças online pagas que não estão ligadas a uma recorrência.', periodo: 'Todo o histórico', inclui: ['Baixa com valor zerado usa o valor do comprovante aprovado ou da cobrança online.'], exclui: ['Comprovante, que é documento do mesmo pagamento.'], aviso: [s.paidWithoutValue ? `${s.paidWithoutValue} baixa(s) sem valor gravado entram como zero.` : '', online.length ? 'Cobrança online aparece na lista sem somar: a ficha não informa quais já estão contadas na recorrência.' : '', cortada].filter(Boolean).join(' ') || undefined, total: s.totalPaid, formatar: brl, registros: [...baixas.map(p => doPagamento(p, p.amount || 0)), ...online.map(p => doPagamento(p))] })} />
        <Stat label="Saldo devedor (contratos ativos)" value={brl(s.outstanding)} tone="gold" detalhe={numero('saldo_devedor', { titulo: 'Saldo devedor (contratos ativos)', valor: brl(s.outstanding), definicao: 'Principal que ainda falta nos contratos ativos ou em atraso.', periodo: 'Posição de agora', inclui: ['Contratos ativos, em atraso e inadimplentes.'], exclui: ['Juros e multas do dia: a Dívida Total Atualizada fica no contrato.'], total: s.outstanding, formatar: brl, registros: contratos?.filter(l => COM_SALDO.includes(l.status)).map(l => deContrato(l, l.remainingAmount, Number(l.remainingAmount) || 0)) })} />
        <Stat label="Contratos ativos / total" value={`${s.loansActive} / ${s.loansTotal}`} detalhe={numero('contratos_do_cliente', { titulo: 'Contratos ativos / total', valor: `${s.loansActive} / ${s.loansTotal}`, definicao: 'Contratos ativos ou em atraso sobre todos os contratos já criados.', periodo: 'Posição de agora', campos: [['Ativos', s.loansActive], ['Todos', s.loansTotal]], registros: contratos?.map(l => deContrato(l, l.principalAmount || l.amount)) })} />
        <Stat label="Recorrências pagas" value={s.installmentsPaid} detalhe={numero('recorrencias_pagas', { titulo: 'Recorrências pagas', valor: String(s.installmentsPaid), definicao: 'Recorrências com situação paga, em todos os contratos.', periodo: 'Todo o histórico', aviso: cortada || undefined, total: s.installmentsPaid, registros: baixas.map(p => doPagamento(p, 1)) })} />
        <Stat label="Recorrências em aberto" value={s.installmentsOpen} detalhe={numero('recorrencias_abertas', { titulo: 'Recorrências em aberto', valor: String(s.installmentsOpen), definicao: 'Recorrências ainda não pagas, vencidas ou por vencer.', periodo: 'Posição de agora', inclui: ['Recorrências de contratos cancelados que continuam em aberto.', 'Recorrências com comprovante em conferência.'], total: s.installmentsOpen, registros: abertas?.map(i => deParcela(i, 1)) })} />
        <Stat label="Recorrências vencidas" value={s.installmentsOverdue} tone={s.installmentsOverdue ? 'red' : undefined} detalhe={numero('recorrencias_vencidas', { titulo: 'Recorrências vencidas', valor: String(s.installmentsOverdue), definicao: 'Recorrências em aberto com vencimento anterior a hoje.', periodo: 'Posição de agora, pela data de vencimento', inclui: ['Recorrências de contratos cancelados que continuam em aberto.'], total: s.installmentsOverdue, registros: vencidas?.map(i => deParcela(i, 1)) })} />
        <Stat label="Último pagamento" value={dt(s.lastPayment)} detalhe={numero('ultimo_pagamento', { titulo: 'Último pagamento', valor: s.lastPayment ? dt(s.lastPayment) : 'Nenhum', definicao: 'Data da baixa mais recente de uma recorrência.', periodo: 'Todo o histórico', exclui: ['Cobrança online sem recorrência ligada.', 'Comprovante ainda não aprovado.'], registros: baixas.filter(p => p.date === s.lastPayment).map(p => doPagamento(p)) })} />
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        <span {...cartao('admin.clientes.proxima_recorrencia', (): Origem => ({ titulo: 'Próxima recorrência', valor: s.nextDue ? dt(s.nextDue.date) : 'Nenhuma em aberto', definicao: 'Recorrência em aberto com o vencimento mais próximo, de hoje em diante.', fonte: 'Resumo da ficha (GET /customers/:id/overview)', periodo: 'Posição de agora', exclui: ['Recorrências já vencidas.', 'Multa e juros de atraso.'], campos: [['Valor', s.nextDue ? brl(s.nextDue.amount) : null]], registros: s.nextDue ? [{ id: s.nextDue.loanId, titulo: `Contrato final ${s.nextDue.loanId.slice(-4)}`, detalhe: 'Contrato desta recorrência', evento: { familia: 'contratos', id: s.nextDue.loanId } }] : [] }))} className="inline-flex items-center gap-1.5 rounded-lg bg-base-poco px-3 py-2 text-z-tinta-300">
          <CalendarClock size={14} className="text-acento-marca" />
          Próxima recorrência: {s.nextDue ? <strong className="text-tinta">{dt(s.nextDue.date)} · {brl(s.nextDue.amount)}</strong> : <span className="text-z-apagado">nenhuma em aberto</span>}
        </span>
        <span {...cartao('admin.clientes.solicitacoes_do_cliente', (): Origem => ({ titulo: 'Solicitações', valor: String(s.requestsTotal), definicao: 'Pedidos que este cliente já enviou, em qualquer situação.', fonte: 'Resumo da ficha (GET /customers/:id/overview)', periodo: 'Todo o histórico', total: s.requestsTotal, registros: customer?.loanRequests?.map((r: any): Registro => ({ id: r.id, titulo: `Solicitação final ${String(r.id).slice(-4)}`, quando: r.createdAt, situacao: r.status, valor: brl(r.amount), soma: 1, evento: { familia: 'pedidos', id: r.id } })) }))} className="rounded-lg bg-base-poco px-3 py-2 text-z-tinta-300">Solicitações: <strong className="text-tinta">{s.requestsTotal}</strong></span>
        {s.receiptsPending > 0 && <span {...cartao('admin.clientes.comprovantes_pendentes', (): Origem => ({ titulo: 'Comprovantes aguardando conferência', valor: String(s.receiptsPending), definicao: 'Comprovantes enviados que a equipe ainda não conferiu. Não é dinheiro confirmado.', fonte: 'Resumo da ficha (GET /customers/:id/overview)', periodo: 'Entre os 200 comprovantes mais recentes do cliente', aviso: cortada || undefined, total: s.receiptsPending, registros: recibos.map(p => doPagamento(p, 1)) }))} className="rounded-lg bg-sinal-yellow-900/30 px-3 py-2 text-sinal-yellow-300">{s.receiptsPending} comprovante(s) aguardando conferência</span>}
      </div>

      {data.acesso && (() => { const a = data.acesso, origem = (): Origem => ({
        titulo: 'Acesso ao aplicativo', valor: a.conta ? (a.google ? 'Com Google' : 'Com senha') : 'Sem conta', definicao: 'Como este cliente entra no aplicativo e o que falta no cadastro.', fonte: 'Resumo da ficha (GET /customers/:id/overview)', periodo: 'Posição de agora', aviso: 'Vincular ou desvincular o Google é feito só pelo próprio cliente, no perfil dele.',
        campos: [['Método de cadastro', a.metodo], ['Google', a.google ? `Vinculado (${a.google.email})` : 'Não vinculado'], ['E-mail verificado pelo Google', a.google ? 'Sim' : 'Não'], ['Vinculado em', a.google ? dtt(a.google.desde) : null], ['Última entrada com Google', a.google?.ultimaEntrada ? dtt(a.google.ultimaEntrada) : null], ['Tem senha', a.senha ? 'Sim' : 'Não'], ['Último acesso', a.ultimoAcesso ? dtt(a.ultimoAcesso) : 'Não registrado'], ['CPF informado, a conferir', a.cpfInformado], ['Cadastro', a.completo ? 'Completo' : `Falta ${a.faltam.join(', ')}`]],
      }); return (
        <p {...cartao('admin.clientes.acesso', origem)} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-z-secundario">
          <KeyRound size={14} className="text-acento-marca" aria-hidden="true" /> <span className="text-tinta">{a.metodo}</span>
          <span>{a.google ? `Google vinculado (${a.google.email})` : 'Google não vinculado'}</span>
          <span className={a.completo ? '' : 'text-sinal-amber-300'}>{a.completo ? 'Cadastro completo' : `Falta ${a.faltam.join(', ')}`}</span>
          {a.cpfInformado && <span className="text-sinal-amber-300">CPF a conferir: {a.cpfInformado}</span>}
          {a.ultimoAcesso && <span>Último acesso em {dtt(a.ultimoAcesso)}</span>}
        </p>); })()}

      <div className="flex gap-1 border-b border-z-divisoria overflow-x-auto" role="tablist">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`min-h-[40px] px-3 text-sm whitespace-nowrap flex items-center gap-1.5 border-b-2 -mb-px ${tab === t.id ? 'border-acento-ouro text-tinta' : 'border-transparent text-z-apagado hover:text-z-tinta-300'}`}>
            {t.icon} {t.label} <span className="text-xs opacity-70">({t.count})</span>
          </button>
        ))}
      </div>

      {tab === 'payments' && (
        data.payments.length === 0 ? <p className="text-z-sutil text-sm py-3">Nenhum pagamento registrado.</p> : (
          <div className="max-h-[360px] overflow-auto border border-z-divisoria rounded-lg">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-z-cartao text-z-apagado">
                <tr><th className="text-left p-2">Data</th><th className="text-left p-2">Tipo</th><th className="text-right p-2">Valor</th><th className="text-left p-2">Situação</th><th className="text-left p-2">Comprovante</th></tr>
              </thead>
              <tbody>
                {data.payments.map(p => (
                  <tr key={`${p.kind}-${p.id}`} {...corpo('admin.clientes.pagamento', detalheDe(p))} className="border-t border-z-divisoria/60 text-z-tinta-300">
                    <td className="p-2 whitespace-nowrap">{dtt(p.date)}</td>
                    <td className="p-2 whitespace-nowrap">{p.method}</td>
                    <td className="p-2 whitespace-nowrap text-right">{p.amount != null ? brl(p.amount) : <span className="text-z-apagado" title="A baixa foi feita sem registrar o valor">não registrado</span>}</td>
                    <td className="p-2 whitespace-nowrap"><span className={`px-1.5 py-0.5 rounded text-[11px] font-bold ${statusStyle(p.status)}`}>{STATUS_LABEL[p.status] || p.status}</span></td>
                    <td className="p-2 whitespace-nowrap">
                      {p.proofUrl ? (renderDoc ? renderDoc(p.proofUrl, 'Comprovante') : <a href={p.proofUrl} target="_blank" rel="noopener noreferrer" className="text-sinal-blue-400 hover:underline">Ver</a>) : <span className="text-z-sutil">—</span>}
                      <VerDetalhes chave="admin.clientes.pagamento" origem={detalheDe(p)} rotulo={`${p.method} de ${dt(p.date)}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}

      {tab === 'messages' && (
        data.conversations.length === 0 ? <p className="text-z-sutil text-sm py-3">Nenhuma conversa na Central para este cliente.</p> : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {data.conversations.map(c => (
                <span key={c.id} {...cartao('admin.clientes.conversa', (): Origem => ({ titulo: INSTANCE_LABEL(c.instance), valor: `${c.unreadCount || 0} não lida(s)`, definicao: 'Conversa ligada ao cadastro ou ao telefone deste cliente.', fonte: 'Conversas da Central (GET /customers/:id/overview)', periodo: 'As 10 conversas mais recentes', campos: [['Última mensagem', c.lastMessageAt ? dtt(c.lastMessageAt) : 'Sem mensagem'], ['Quem falou por último', c.lastMessageFromMe == null ? null : c.lastMessageFromMe ? 'Equipe ou robô' : 'Cliente'], ['Arquivada', c.archived ? 'Sim' : 'Não']], rota: { rotulo: 'Abrir a Central de conversas', para: '/admin/ai-hub?tab=conversations' } }))} className="text-xs rounded-lg bg-base-poco px-3 py-2 text-z-tinta-300">
                  {INSTANCE_LABEL(c.instance)} · última {dtt(c.lastMessageAt)}{c.unreadCount ? <strong className="text-sinal-yellow-400"> · {c.unreadCount} não lida(s)</strong> : null}
                </span>
              ))}
              <Link to="/admin/ai-hub?tab=conversations" className="text-xs rounded-lg border border-z-borda px-3 py-2 text-acento-ouro hover:border-acento-ouro inline-flex items-center gap-1">
                Abrir Central <ExternalLink size={12} />
              </Link>
            </div>
            <div className="max-h-[360px] overflow-auto space-y-2 pr-1">
              {data.recentMessages.length === 0 ? <p className="text-z-sutil text-sm">Sem mensagens recentes.</p> : data.recentMessages.map(m => (
                <div key={m.id} className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}>
                  <div {...cartao('admin.clientes.mensagem', (): Origem => ({ titulo: m.fromMe ? 'Mensagem enviada' : 'Mensagem recebida', valor: dtt(m.timestamp), definicao: 'Mensagem registrada em uma conversa deste cliente. O texto fica na tela anterior.', fonte: 'Conversas da Central (GET /customers/:id/overview)', periodo: 'As 30 mensagens mais recentes', campos: [['Quem enviou', m.fromMe ? (m.origin === 'AUTOMACAO' ? 'Robô' : m.origin === 'IA' ? 'IA' : 'Equipe') : 'Cliente'], ['Canal', INSTANCE_LABEL(convById.get(m.conversationId)?.instance || '')], ['Tipo', m.type]], rota: { rotulo: 'Abrir a Central de conversas', para: '/admin/ai-hub?tab=conversations' } }))} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.fromMe ? 'bg-acento-ouro/15 text-z-tinta-100' : 'bg-z-apoio text-z-tinta-100'}`}>
                    <p className="whitespace-pre-wrap break-words">{m.text || <em className="text-z-secundario">[{m.type}]</em>}</p>
                    <p className="text-[10px] text-z-apagado mt-1">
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
        data.timeline.length === 0 ? <p className="text-z-sutil text-sm py-3">Sem eventos.</p> : (
          <ol className="max-h-[360px] overflow-auto pr-1 space-y-0">
            {data.timeline.map((e, i) => (
              <li key={i} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span className={`w-2.5 h-2.5 rounded-full mt-1.5 ${EVENT_STYLE[e.type] || 'bg-z-trilho-extra'}`} />
                  {i < data.timeline.length - 1 && <span className="w-px flex-1 bg-z-apoio" />}
                </div>
                <div {...cartao('admin.clientes.linha_do_tempo', (): Origem => ({ titulo: e.title, valor: dtt(e.date), definicao: 'Evento da história deste cliente, montado com os registros do sistema.', fonte: 'Linha do tempo da ficha (GET /customers/:id/overview)', periodo: 'Os 150 eventos mais recentes', campos: [['Detalhe', e.detail]], registros: e.loanId ? [{ id: e.loanId, titulo: `Contrato final ${e.loanId.slice(-4)}`, detalhe: 'Contrato ligado a este evento', evento: { familia: 'contratos', id: e.loanId } }] : undefined }))} className="pb-3 min-w-0">
                  <p className="text-sm text-tinta">{e.title}</p>
                  <p className="text-xs text-z-apagado break-words">{dtt(e.date)}{e.detail ? ` · ${e.detail}` : ''}</p>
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
