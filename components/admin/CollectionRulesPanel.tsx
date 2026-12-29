import React, { useEffect, useState } from 'react';
import { Settings, CalendarClock, Send, AlertTriangle, Save } from 'lucide-react';
import { api } from '../../services/apiClient';
import { brl, cartao, dataHora, type DaTela, type Registro } from './investigacao/loja';
import { VerDetalhes } from './investigacao/Investigacao';

// Configuração da régua (liga/desliga, dias de antecedência, hora, template por dia),
// mensagens programadas (com motivo quando não sairão) e histórico de envios/falhas.

type Rules = { enabled: boolean; reminderDays: number[]; sendHour: number; templates: Record<string, string> };
type Scheduled = { sendOn: string; dueDate: string; trigger: string; daysBefore: number; amount: number; loanId: string; installmentId?: string; customerName: string; whatsapp: boolean; status: string; reason: string | null };
type Dispatch = { id: string; createdAt: string; triggerEvent: string; dueDate: string; status: string; error: string | null; attempts: number; customerName: string | null; loanId: string; channels: any };

const TRIGGER_LABEL = (t: string) => {
  const m = t.match(/^INSTALLMENT_DUE_(\d+)_DAYS$/); if (m) return `${m[1]} dias antes`;
  if (t === 'INSTALLMENT_DUE_TODAY') return 'Vence hoje';
  const o = t.match(/^INSTALLMENT_OVERDUE_(\d+)_DAYS?$/); if (o) return `${o[1]} dia(s) de atraso`;
  return t;
};
const fmtD = (s: string) => new Date(s).toLocaleDateString('pt-BR');
const card = 'bg-z-cartao border border-z-divisoria rounded-xl p-4';
const btn = 'inline-flex items-center justify-center gap-2 rounded-lg px-4 min-h-[44px] font-semibold disabled:opacity-50';
const CHOICES = [10, 7, 5, 3, 2, 1];

// Investigação: os mesmos registros que as listas mostram.
const FONTE_FILA = 'Mensagens programadas (GET /collection-automation/scheduled)';
const FONTE_ENVIOS = 'Envios registrados (GET /collection-automation/dispatches)';
const situacaoDaFila = (s: Scheduled) => (s.status === 'PROGRAMADA' ? (s.whatsapp ? 'Programada' : 'Programada (sem WhatsApp)') : s.reason || s.status);
const origemDaProgramada = (s: Scheduled): DaTela => ({
  titulo: `Aviso para ${s.customerName || 'cliente sem nome'}`, valor: situacaoDaFila(s), definicao: 'Previsão de envio com as regras gravadas agora. Muda se o cliente pagar ou se a regra mudar.', fonte: FONTE_FILA, periodo: `Sai em ${fmtD(s.sendOn)}`,
  campos: [['Aviso', TRIGGER_LABEL(s.trigger)], ['Vencimento', fmtD(s.dueDate)], ['Valor da recorrência', brl(s.amount)], ['WhatsApp', s.whatsapp ? 'Pode receber' : 'Não recebe']],
  registros: [
    ...(s.installmentId ? [{ id: s.installmentId, titulo: 'Recorrência', valor: brl(s.amount), evento: { familia: 'parcelas' as const, id: s.installmentId } }] : []),
    { id: `contrato-${s.loanId}`, titulo: 'Contrato', detalhe: s.customerName, evento: { familia: 'contratos', id: s.loanId } },
  ],
});
const origemDoEnvio = (d: Dispatch): DaTela => ({
  titulo: `Envio para ${d.customerName || `contrato ${d.loanId.slice(0, 8)}`}`, valor: d.status === 'SENT' ? 'Enviada' : 'Falhou', definicao: 'Registro de um envio da régua. Enviada não quer dizer lida.', fonte: FONTE_ENVIOS, periodo: dataHora(d.createdAt),
  campos: [['Aviso', TRIGGER_LABEL(d.triggerEvent)], ['Vencimento', fmtD(d.dueDate)], ['WhatsApp', d.channels?.whatsapp ? 'Sim' : 'Não'], ['Tentativas', d.attempts], ['Erro', d.error]],
  registros: [{ id: d.loanId, titulo: 'Contrato', detalhe: d.customerName || undefined, evento: { familia: 'contratos', id: d.loanId } }],
});

/** onRegra: avisa a regra gravada no servidor (não a que está sendo editada). */
export function CollectionRulesPanel({ onRegra }: { onRegra?: (r: { enabled: boolean; sendHour: number }) => void }) {
  const [rules, setRules] = useState<Rules | null>(null);
  const [templates, setTemplates] = useState<{ triggerEvent: string; channel: string; name: string }[]>([]);
  const [waConnected, setWaConnected] = useState(false);
  const [scheduled, setScheduled] = useState<Scheduled[]>([]);
  const [dispatches, setDispatches] = useState<{ items: Dispatch[]; byStatus: Record<string, number> }>({ items: [], byStatus: {} });
  const [dispFilter, setDispFilter] = useState('');
  const [tab, setTab] = useState<'config' | 'scheduled' | 'history'>('config');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const r = await api.get<any>('/collection-automation/rules');
    if (r.data) { setRules(r.data.rules); onRegra?.(r.data.rules); setTemplates(r.data.templates); setWaConnected(r.data.whatsappConnected); }
    const s = await api.get<any>('/collection-automation/scheduled?days=7');
    if (s.data) setScheduled(s.data.items);
  };
  const loadDispatches = async () => {
    const d = await api.get<any>(`/collection-automation/dispatches?limit=100${dispFilter ? `&status=${dispFilter}` : ''}`);
    if (d.data) setDispatches(d.data);
  };
  useEffect(() => { load(); }, []);
  useEffect(() => { loadDispatches(); }, [dispFilter]);

  const save = async () => {
    if (!rules) return;
    setSaving(true);
    const { data, error } = await api.put<any>('/collection-automation/rules', rules);
    setSaving(false);
    setMsg(error ? (error.error || 'Erro ao salvar') : 'Regras salvas. Valem a partir da próxima rodada.');
    if (data) { setRules(data.rules); load(); }
  };

  const toggleDay = (d: number) => rules && setRules({ ...rules, reminderDays: rules.reminderDays.includes(d) ? rules.reminderDays.filter(x => x !== d) : [...rules.reminderDays, d].sort((a, b) => b - a) });
  const reminderTriggers = () => [...new Set(templates.map(t => t.triggerEvent))].filter(t => t.startsWith('INSTALLMENT_DUE_') && t !== 'INSTALLMENT_DUE_TODAY');
  const hasTemplate = (t: string) => templates.some(x => x.triggerEvent === t);

  if (!rules) return <div className={card}>Carregando configuração da régua…</div>;
  const willSend = scheduled.filter(s => s.status === 'PROGRAMADA').length;
  const origemDasProgramadas = (): DaTela => ({
    titulo: 'Programadas', valor: String(willSend), definicao: 'Lembretes que devem sair nos próximos 7 dias com as regras gravadas agora.', fonte: FONTE_FILA, periodo: 'Próximos 7 dias, pela data do envio', exclui: ['Mensagens bloqueadas por alguma regra.', 'Cobranças de atraso.'],
    aviso: 'O servidor lê até 300 recorrências por tipo de aviso. Se a consulta falhar, o número aparece como zero.', campos: [['Bloqueadas no mesmo período', scheduled.length - willSend]], total: willSend,
    registros: scheduled.filter(s => s.status === 'PROGRAMADA').map((s, i): Registro => ({ id: `${s.installmentId || s.loanId}-${s.trigger}-${i}`, titulo: s.customerName || 'Cliente sem nome', detalhe: `${TRIGGER_LABEL(s.trigger)}. Sai em ${fmtD(s.sendOn)}`, situacao: situacaoDaFila(s), valor: brl(s.amount), soma: 1, evento: s.installmentId ? { familia: 'parcelas', id: s.installmentId } : { familia: 'contratos', id: s.loanId } })),
  });
  const origemDosEnvios = (): DaTela => ({
    titulo: 'Enviadas e falhas', valor: `${dispatches.byStatus.SENT || 0} enviadas e ${dispatches.byStatus.FAILED || 0} falhas`, definicao: 'Envios da régua registrados pelo sistema, com o resultado de cada um.', fonte: FONTE_ENVIOS, periodo: 'Todo o histórico registrado',
    aviso: `Os totais contam todos os envios. A lista abaixo traz só os ${dispatches.items.length} carregados nesta tela, no máximo 100 e com o filtro escolhido. Se a consulta falhar, os totais aparecem como zero.`,
    campos: [['Enviadas', dispatches.byStatus.SENT || 0], ['Falhas', dispatches.byStatus.FAILED || 0]],
    registros: dispatches.items.map((d): Registro => ({ id: d.id, titulo: d.customerName || `Contrato ${d.loanId.slice(0, 8)}`, detalhe: `${TRIGGER_LABEL(d.triggerEvent)}${d.error ? `. ${d.error}` : ''}`, quando: d.createdAt, situacao: d.status === 'SENT' ? 'Enviada' : 'Falhou', evento: { familia: 'contratos', id: d.loanId } })),
  });

  return (
    <section data-tb-ctx={`admin.reguas.${tab}`} className="space-y-4" aria-label="Configuração da régua">
      <div data-tb-tour="admin.reguas.abas" data-ui="tabs" className="flex gap-2 overflow-x-auto" role="tablist">
        {([['config', 'Configuração', Settings], ['scheduled', `Programadas (${willSend})`, CalendarClock], ['history', 'Enviadas e falhas', Send]] as const).map(([k, label, Icon]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`${btn} shrink-0 ${tab === k ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-tinta-200'}`}><Icon size={16} /> {label}</button>
        ))}
      </div>
      {msg && <p role="status" className="text-sm text-sinal-green-300">{msg}</p>}

      {tab === 'config' && (
        <div data-tb-tour="admin.reguas.config" className={`${card} space-y-4`}>
          <label className="flex items-center justify-between gap-3">
            <span><b>Régua automática</b><span className="block text-sm text-z-secundario">Desligada: nenhuma mensagem automática sai (multas e juros continuam sendo calculados).</span></span>
            <input type="checkbox" className="w-6 h-6" checked={rules.enabled} onChange={e => setRules({ ...rules, enabled: e.target.checked })} aria-label="Régua automática ligada" />
          </label>
          {!waConnected && <p className="flex items-center gap-2 text-sm text-sinal-amber-300"><AlertTriangle size={16} /> WhatsApp desconectado: lembretes saem só por e-mail/app.</p>}
          <div data-tb-tour="admin.reguas.lembretes">
            <b>Lembretes antes do vencimento</b>
            <div className="flex flex-wrap gap-2 mt-2">
              {CHOICES.map(d => (
                <button key={d} type="button" aria-pressed={rules.reminderDays.includes(d)} onClick={() => toggleDay(d)}
                  className={`${btn} ${rules.reminderDays.includes(d) ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-tinta-300'}`}>{d} dias</button>
              ))}
            </div>
          </div>
          {rules.reminderDays.map(d => {
            const current = rules.templates[String(d)] || `INSTALLMENT_DUE_${d}_DAYS`;
            const opts = [...new Set([`INSTALLMENT_DUE_${d}_DAYS`, ...reminderTriggers()])];
            return (
              <label key={d} className="block text-sm">Mensagem do aviso de {d} dias
                <select className="w-full bg-z-poco-suave border border-z-campo-700 rounded-lg px-3 min-h-[44px] mt-1" value={current}
                  onChange={e => setRules({ ...rules, templates: { ...rules.templates, [String(d)]: e.target.value } })}>
                  {opts.map(t => <option key={t} value={t}>{TRIGGER_LABEL(t)} ({t}){hasTemplate(t) ? '' : ' — sem template cadastrado'}</option>)}
                </select>
                {!hasTemplate(current) && <span className="text-xs text-sinal-red-300">Sem template ativo: este aviso não sai.</span>}
              </label>
            );
          })}
          <label className="block text-sm">Horário da rodada diária (Brasília)
            <select className="w-full bg-z-poco-suave border border-z-campo-700 rounded-lg px-3 min-h-[44px] mt-1" value={rules.sendHour} onChange={e => setRules({ ...rules, sendHour: Number(e.target.value) })}>
              {Array.from({ length: 14 }, (_, i) => i + 7).map(h => <option key={h} value={h}>{String(h).padStart(2, '0')}h</option>)}
            </select>
          </label>
          <p className="text-xs text-z-apagado">Cada contrato recebe no máximo 1 cobrança de atraso por dia e cada lembrete sai uma única vez por vencimento. Não envia para contratos quitados, com saldo zero, saldo antigo não conferido, mensagens pausadas, pagamento aguardando conferência ou cliente que pediu para não receber WhatsApp.</p>
          <button onClick={save} disabled={saving} className={`${btn} w-full bg-acento text-base-sobre-destaque`}><Save size={16} /> {saving ? 'Salvando…' : 'Salvar regras'}</button>
        </div>
      )}

      {tab === 'scheduled' && (
        <div data-tb-tour="admin.reguas.fila" className={`${card} space-y-2`}>
          <p className="text-sm text-z-secundario">Próximos 7 dias. Atrasos não aparecem aqui (dependem do pagamento até lá).</p>
          <VerDetalhes chave="admin.reguas.programadas" origem={origemDasProgramadas} rotulo={`${willSend} mensagens programadas`} className="-ml-2" />
          {scheduled.length === 0 && <p className="text-z-apagado text-sm">Nada programado.</p>}
          {scheduled.map((s, i) => (
            <div key={i} {...cartao('admin.reguas.programada', () => origemDaProgramada(s))} className="flex flex-wrap justify-between gap-2 border-t border-z-divisoria pt-2 text-sm">
              <span><b>{fmtD(s.sendOn)}</b> · {TRIGGER_LABEL(s.trigger)} · {s.customerName} · vence {fmtD(s.dueDate)}</span>
              <span className={s.status === 'PROGRAMADA' ? 'text-sinal-green-400' : 'text-z-secundario'}>{s.status === 'PROGRAMADA' ? (s.whatsapp ? 'Programada' : 'Programada (sem WhatsApp)') : s.reason}</span>
            </div>
          ))}
        </div>
      )}

      {tab === 'history' && (
        <div data-tb-tour="admin.reguas.envios" className={`${card} space-y-2`}>
          <div className="flex flex-wrap gap-2">
            {[['', `Todas`], ['SENT', `Enviadas (${dispatches.byStatus.SENT || 0})`], ['FAILED', `Falhas (${dispatches.byStatus.FAILED || 0})`]].map(([k, l]) => (
              <button key={k} onClick={() => setDispFilter(k)} aria-pressed={dispFilter === k} className={`${btn} text-sm ${dispFilter === k ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio'}`}>{l}</button>
            ))}
            <VerDetalhes chave="admin.reguas.envios" origem={origemDosEnvios} rotulo="enviadas e falhas" />
          </div>
          {dispatches.items.length === 0 && <p className="text-z-apagado text-sm">Nenhum envio registrado ainda (o registro começa a partir desta versão).</p>}
          {dispatches.items.map(d => (
            <div key={d.id} {...cartao('admin.reguas.envio', () => origemDoEnvio(d))} className="flex flex-wrap justify-between gap-2 border-t border-z-divisoria pt-2 text-sm">
              <span>{new Date(d.createdAt).toLocaleString('pt-BR')} · {TRIGGER_LABEL(d.triggerEvent)} · {d.customerName || d.loanId.slice(0, 8)}</span>
              <span className={d.status === 'SENT' ? 'text-sinal-green-400' : 'text-sinal-red-300'}>{d.status === 'SENT' ? `Enviada${d.channels?.whatsapp ? ' (WhatsApp)' : ''}` : `Falha: ${d.error}`}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
