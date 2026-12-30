import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../../../services/apiClient';
import { IndicadoresAtendimento } from '../AtendimentoWhatsApp';
import { cartao, corpo, dataHora, type DaTela } from '../investigacao/loja';
import { VerDetalhes } from '../investigacao/Investigacao';
import { Botao, lerErro } from './comum';
import { esquecerRespostas } from './Compositor';

/** Áreas da Central fora da conversa: regras do atendimento, respostas rápidas e indicadores. */
export function AjustesDaCentral() {
  const [s, setS] = useState<any>(null); const [msg, setMsg] = useState(''); const [health, setHealth] = useState<any>(null); const [days, setDays] = useState(30);
  const load = async () => { const [a, h] = await Promise.all([api.get<any>('/inbox/settings'), api.get<any>('/inbox/health')]); setS(a.data?.settings); setHealth(h.data); };
  useEffect(() => { load(); }, []);
  useEffect(() => { if (health?.import?.status !== 'RUNNING') return; const t = setInterval(async () => { const h = await api.get<any>('/inbox/health'); setHealth(h.data); }, 4000); return () => clearInterval(t); }, [health?.import?.status]);
  if (!s) return <p className="text-sm text-z-secundario">Carregando…</p>;
  const save = async (patch: any) => { const { error } = await api.put<any>('/inbox/settings', patch); setMsg(error ? lerErro(error) : 'Salvo.'); load(); };
  const imp = health?.import;
  const daSincronia = (): DaTela => ({
    titulo: 'Sincronizar histórico', valor: imp ? `${imp.imported} novas` : 'Nenhuma sincronização registrada', definicao: 'Resultado da última importação de conversas guardadas no serviço de WhatsApp.', fonte: 'Saúde da Central (GET /inbox/health)', periodo: imp?.finishedAt ? `Concluída em ${dataHora(imp.finishedAt)}` : 'Última sincronização', aviso: 'Só os totais chegam a esta tela. As mensagens importadas aparecem nas próprias conversas.',
    campos: [['Situação', !imp ? null : imp.status === 'RUNNING' ? 'Em andamento' : imp.status === 'DONE' ? 'Concluída' : 'Erro'], ['Mensagens lidas', imp?.scanned], ['Mensagens novas', imp?.imported], ['Já existentes ou ignoradas', imp?.skipped], ['Último aviso do WhatsApp', health?.lastWebhookAt ? dataHora(health.lastWebhookAt) : 'Nenhum desde o último reinício'], ['Última recebida', dataHora(health?.lastInboundAt)], ['Última enviada', dataHora(health?.lastOutboundAt)], ['Painéis conectados', health?.realtimeClients ?? 0]],
  });
  return (
    <div className="space-y-4 text-sm">
      <section data-tb-tour="admin.central.historico" {...corpo('admin.central.sincronia', daSincronia)} className="space-y-2 rounded-xl border border-z-divisoria bg-z-cartao p-4">
        <h3 className="font-bold">Sincronizar histórico</h3>
        <p className="text-z-secundario">Importa conversas guardadas pela Evolution (só leitura). Mensagens importadas não acionam a IA, não geram cobrança e não contam como não lidas. Mensagens anteriores à conexão do WhatsApp na Evolution não existem lá e não podem ser recuperadas.</p>
        <div className="flex flex-wrap items-center gap-2"><label>Últimos <select value={days} onChange={e => setDays(Number(e.target.value))} className="min-h-[40px] rounded bg-base-campo px-2">{[7, 30, 90, 180, 365].map(d => <option key={d} value={d}>{d} dias</option>)}</select></label>
          <Botao disabled={imp?.status === 'RUNNING'} onClick={async () => { const { error } = await api.post<any>('/inbox/import', { days }); setMsg(error ? lerErro(error) : 'Sincronização iniciada.'); load(); }} tom="ouro"><RefreshCw size={16} /> Sincronizar conversas</Botao>
          <VerDetalhes chave="admin.central.sincronia" origem={daSincronia} rotulo="Sincronizar histórico" /></div>
        {imp && <p className={imp.status === 'ERROR' ? 'text-sinal-red-300' : 'text-z-tinta-300'}>{imp.status === 'RUNNING' ? '⏳ Em andamento' : imp.status === 'DONE' ? '✅ Concluída' : `⚠️ Erro: ${imp.error}`} · {imp.scanned} lidas · {imp.imported} novas · {imp.skipped} já existentes/ignoradas{imp.finishedAt ? ` · ${new Date(imp.finishedAt).toLocaleString('pt-BR')}` : ''}</p>}
        <p className="text-xs text-z-secundario">Último webhook: {health?.lastWebhookAt ? new Date(health.lastWebhookAt).toLocaleString('pt-BR') : 'desde o último reinício, nenhum'} · Última recebida: {health?.lastInboundAt ? new Date(health.lastInboundAt).toLocaleString('pt-BR') : '—'} · Última enviada: {health?.lastOutboundAt ? new Date(health.lastOutboundAt).toLocaleString('pt-BR') : '—'} · Painéis conectados: {health?.realtimeClients ?? 0}</p>
      </section>
      <section data-tb-tour="admin.central.atendimento" className="space-y-3 rounded-xl border border-z-divisoria bg-z-cartao p-4">
        <h3 className="font-bold">Atendimento</h3>
        <label className="block">Nova mensagem em conversa finalizada vai para
          <select value={s.reopenMode} onChange={e => save({ reopenMode: e.target.value })} className="mt-1 block min-h-[44px] w-full rounded bg-base-campo px-2"><option value="AI_ACTIVE">IA (atende sozinha)</option><option value="WAITING_HUMAN">Fila de atendimento humano</option></select></label>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1 h-5 w-5" checked={s.pauseRemindersDuringHuman} onChange={e => save({ pauseRemindersDuringHuman: e.target.checked })} /><span>Pausar lembretes de vencimento (7/5/3 dias) enquanto o cliente está com um atendente. <span className="text-z-secundario">Cobranças de atraso continuam.</span></span></label>
        <label className="block">Mensagem quando o cliente pede atendente
          <textarea data-tb-blur="" defaultValue={s.handoffMessage} onBlur={e => e.target.value !== s.handoffMessage && save({ handoffMessage: e.target.value })} rows={2} className="mt-1 w-full rounded bg-base-campo p-2 text-base" /></label>
      </section>
      {msg && <p role="status" className="text-sinal-green-300">{msg}</p>}
    </div>
  );
}

export function RespostasRapidas() {
  const [items, setItems] = useState<any[] | null>(null); const [form, setForm] = useState({ title: '', body: '' }); const [msg, setMsg] = useState('');
  const load = async () => { esquecerRespostas(); const { data, error } = await api.get<any>('/inbox/quick-replies?all=1'); if (error) setMsg(lerErro(error)); setItems(data?.items || []); };
  useEffect(() => { load(); }, []);
  const add = async (e: React.FormEvent) => { e.preventDefault(); const { error } = await api.post<any>('/inbox/quick-replies', form); setMsg(error ? lerErro(error) : 'Resposta rápida criada.'); if (!error) setForm({ title: '', body: '' }); load(); };
  const daResposta = (r: any) => (): DaTela => ({ titulo: r.title, valor: r.active ? 'Ativa' : 'Desativada', definicao: 'Texto pronto que o atendente pode usar na conversa.', fonte: 'Respostas rápidas (GET /inbox/quick-replies)', periodo: 'Posição de agora', campos: [['Texto pronto', r.body], ['Criada em', r.createdAt ? dataHora(r.createdAt) : null]] });
  if (!items) return <p className="text-sm text-z-secundario">Carregando…</p>;
  return (
    <div className="space-y-4 text-sm">
      <section data-tb-tour="admin.central.respostas" className="space-y-2 rounded-xl border border-z-divisoria bg-z-cartao p-4">
        <h3 className="font-bold">Respostas rápidas</h3>
        <form onSubmit={add} className="grid gap-2 sm:grid-cols-[180px_1fr_auto]"><input required placeholder="Título" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="min-h-[44px] rounded bg-base-campo px-2" /><input required placeholder="Texto (pode usar {nome}, {primeiro_nome}, {app})" value={form.body} onChange={e => setForm({ ...form, body: e.target.value })} className="min-h-[44px] rounded bg-base-campo px-2" /><Botao type="submit" tom="ouro">Adicionar</Botao></form>
        {items.map(r => <div key={r.id} {...corpo('admin.central.resposta', daResposta(r))} className="flex items-center justify-between gap-2 border-t border-z-divisoria pt-2"><span className={r.active ? '' : 'text-z-apagado line-through'}><b>{r.title}</b> — {r.body}</span><VerDetalhes chave="admin.central.resposta" origem={daResposta(r)} rotulo={r.title} className="ml-auto shrink-0" /><button onClick={async () => { await api.put<any>(`/inbox/quick-replies/${r.id}`, { active: !r.active }); load(); }} className="min-h-[44px] px-2 text-sm underline">{r.active ? 'Desativar' : 'Ativar'}</button></div>)}
        <p className="text-xs text-z-secundario">Não coloque valores, saldo ou CPF em respostas rápidas: o número pode não ser do titular.</p>
      </section>
      {msg && <p role="status" className="text-sinal-green-300">{msg}</p>}
    </div>
  );
}

const minutos = (s: number | null) => (s == null ? 'Sem dados' : s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);
/** Números do dia, que antes ficavam no alto da conversa, e os indicadores por período. */
export function IndicadoresDaCentral() {
  const [dash, setDash] = useState<any>(null), [erro, setErro] = useState(false);
  const ler = async () => { const { data } = await api.get<any>('/inbox/dashboard'); setErro(!data); if (data) setDash(data); };
  useEffect(() => { ler(); const t = setInterval(() => { if (document.visibilityState === 'visible') ler(); }, 60000); return () => clearInterval(t); }, []);
  const linhas: [string, React.ReactNode][] = dash ? [['Mensagens recebidas', dash.receivedToday], ['Mensagens enviadas', dash.sentToday], ['Falhas de envio', dash.failed], ['Aguardando atendente agora', dash.waiting], ['Com atendimento humano agora', dash.human], ['Não lidas agora', dash.unread], ['Primeira resposta, em média', minutos(dash.avgFirstResponseSec)], ['Espera de quem está na fila', minutos(dash.avgWaitingSec)]] : [];
  return (
    <div className="space-y-4 text-sm">
      <section aria-label="Movimento de hoje" data-tb-tour="admin.central.indicadores" className="space-y-3 rounded-xl border border-z-divisoria bg-z-cartao p-4">
        <h3 className="font-bold">Hoje</h3>
        {erro && <p role="alert" className="text-sinal-red-300">{dash ? 'Os números não atualizaram agora.' : 'Não foi possível carregar os números de hoje.'}</p>}
        {!dash && !erro && <p className="text-z-secundario">Carregando…</p>}
        {dash && <div {...cartao('admin.central.hoje', () => ({
          titulo: 'Movimento da Central', valor: `${dash.receivedToday} recebidas, ${dash.sentToday} enviadas`, definicao: 'Mensagens de hoje e situação atual das conversas, somando todos os números da empresa.', fonte: 'Painel da Central (GET /inbox/dashboard)', periodo: 'Mensagens: hoje. Conversas: posição de agora', exclui: ['Mensagens importadas do histórico, nas recebidas e enviadas'],
          aviso: 'Hoje começa à meia-noite do relógio do servidor. A lista não vem junto: use os filtros da conversa para ver cada uma.', campos: linhas.map(([k, v]) => [k, v as string | number]),
        }))}><dl className="grid gap-x-8 sm:grid-cols-2">{linhas.map(([k, v]) => <div key={k} className="flex items-baseline justify-between gap-3 border-b border-z-linha py-2"><dt>{k}</dt><dd className="shrink-0 font-bold tabular-nums">{v}</dd></div>)}</dl></div>}
        {!!dash?.perOperator?.length && <p className="text-z-secundario">Mensagens por pessoa: {dash.perOperator.map((p: any) => `${p.name} (${p.messages})`).join(', ')}.</p>}
      </section>
      <IndicadoresAtendimento />
    </div>
  );
}
