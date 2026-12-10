import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, QrCode, RefreshCw, MousePointerClick, ShieldCheck } from 'lucide-react';
import { Button } from '../Button';
import { apiService } from '../../services/apiService';
import { useToast } from '../Toast';

type EngineId = 'evolution' | 'whaileys';
type EngineStatus = {
  enabled: boolean;
  instance?: string;
  state?: string;
  qr?: string | null;
  pairingCode?: string | null;
  connected?: string | null;
  error?: string;
};
type StatusResponse = EngineStatus & {
  activeEngine?: EngineId;
  engines?: { evolution: EngineStatus; whaileys: EngineStatus };
};

const LABELS: Record<EngineId, { title: string; subtitle: string }> = {
  evolution: {
    title: 'Evolution V2 (Botões e Listas Nativos)',
    subtitle: 'Motor novo na Evolution customizada (botões, listas, mídia e carrossel).',
  },
  whaileys: {
    title: 'Whaileys (Motor Anterior)',
    subtitle: 'Motor dedicado de botões em container separado.',
  },
};

/** Número(s) do autoatendimento por botões (Evolution V2 e/ou Whaileys). */
export const WhatsAppButtonsConnect: React.FC = () => {
  const { addToast } = useToast();
  const [st, setSt] = useState<StatusResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<EngineId, { qr?: string | null; pairingCode?: string | null; phone: string }>>({
    evolution: { phone: '' },
    whaileys: { phone: '' },
  });
  const [busyEngine, setBusyEngine] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const r: StatusResponse = await apiService.get('/whatsapp-buttons/status');
      setSt(r);
      setDrafts(prev => ({
        evolution: { ...prev.evolution, ...(r.engines?.evolution?.state === 'open' ? { qr: null, pairingCode: null } : {}) },
        whaileys: { ...prev.whaileys, ...(r.engines?.whaileys?.state === 'open' ? { qr: null, pairingCode: null } : {}) },
      }));
    } catch {
      setSt({ enabled: true, state: 'erro' });
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    const evoOpen = st?.engines?.evolution?.state === 'open';
    const whOpen = st?.engines?.whaileys?.state === 'open';
    if (evoOpen && whOpen) return;
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, [st?.engines?.evolution?.state, st?.engines?.whaileys?.state, refresh]);

  const switchOfficial = async (engine: EngineId) => {
    const target = st?.engines?.[engine];
    const warn = target?.state !== 'open'
      ? `Atenção: ${LABELS[engine].title} não está conectado (${target?.state || 'fechado'}). Deseja mesmo torná-lo o motor oficial dos disparos?`
      : `Tornar ${LABELS[engine].title} (${target?.connected || target?.instance || engine}) o motor OFICIAL para cobranças, lembretes, avisos e novos envios?`;
    if (!window.confirm(warn)) return;
    setBusyEngine(`switch:${engine}`);
    try {
      const r: StatusResponse = await apiService.post('/whatsapp-buttons/engine', { engine });
      setSt(r);
      addToast(`Motor oficial alterado para ${LABELS[engine].title}.`, 'success');
    } catch (e: any) {
      addToast(e?.message || 'Não foi possível trocar o motor oficial', 'error');
    } finally {
      setBusyEngine(null);
    }
  };

  const connectEngine = async (engine: EngineId, withCode = false) => {
    const rawPhone = drafts[engine].phone.replace(/\D/g, '');
    if (withCode && !/^55\d{10,11}$/.test(rawPhone)) {
      addToast('Informe o número com 55 + DDD, ex.: 5511999999999', 'warning');
      return;
    }
    setBusyEngine(`conn:${engine}`);
    try {
      const r = await apiService.post('/whatsapp-buttons/connect', { engine, ...(withCode ? { phone: rawPhone } : {}) });
      setDrafts(prev => ({
        ...prev,
        [engine]: { ...prev[engine], qr: r?.qr ?? null, pairingCode: r?.pairingCode ?? null },
      }));
      await refresh();
    } catch (e: any) {
      addToast(e?.message || 'Falha ao iniciar conexão', 'error');
    } finally {
      setBusyEngine(null);
    }
  };

  const disconnectEngine = async (engine: EngineId) => {
    if (!window.confirm(`Desconectar ${LABELS[engine].title}? Esse número deixará de atender até ser pareado novamente.`)) return;
    setBusyEngine(`disc:${engine}`);
    try {
      await apiService.post('/whatsapp-buttons/disconnect', { engine });
      setDrafts(prev => ({ ...prev, [engine]: { ...prev[engine], qr: null, pairingCode: null } }));
      await refresh();
      addToast('Sessão desconectada.', 'success');
    } catch (e: any) {
      addToast(e?.message || 'Falha ao desconectar', 'error');
    } finally {
      setBusyEngine(null);
    }
  };

  if (!st) return null;
  const active: EngineId = st.activeEngine || 'whaileys';
  const engines: Record<EngineId, EngineStatus> = st.engines || {
    evolution: { enabled: false },
    whaileys: { enabled: st.enabled, state: st.state, qr: st.qr, pairingCode: st.pairingCode, connected: st.connected },
  };
  const anyEnabled = engines.evolution.enabled || engines.whaileys.enabled;

  return (
    <>
      <div className="mt-8 border-t border-zinc-800 pt-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <MousePointerClick size={20} className="text-green-500" /> WhatsApp por botões (autoatendimento)
          </h2>
          <button onClick={refresh} className="px-3 py-1.5 rounded-lg border border-zinc-800 bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-300 flex items-center gap-1.5">
            <RefreshCw size={13} /> Atualizar status
          </button>
        </div>
        <p className="text-zinc-400 text-sm mb-6">
          Qualquer chip conectado abaixo já atende automaticamente com o menu completo da Tubarão (empréstimos, saldo/quitação, Pix, comprovante e PIN de admin).
          O motor marcado como <strong className="text-green-400">OFICIAL</strong> também envia cobranças, lembretes, avisos e status. Use sempre um chip em apenas um motor por vez.
        </p>

        {!anyEnabled ? (
          <p className="text-sm text-yellow-400">Nenhum motor de botões configurado no servidor.</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-4xl">
            {(['evolution', 'whaileys'] as EngineId[]).map(id => {
              const info = engines[id];
              const isOfficial = active === id;
              const qr = drafts[id].qr || info?.qr || null;
              const code = drafts[id].pairingCode || info?.pairingCode || null;
              const loading = busyEngine?.endsWith(id);
              return (
                <div key={id} className={`bg-black p-6 rounded-xl border flex flex-col ${isOfficial ? 'border-green-500/70' : 'border-zinc-800'}`}>
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <h3 className="font-bold text-base text-white">{LABELS[id].title}</h3>
                      <p className="text-xs text-zinc-500">{LABELS[id].subtitle}</p>
                      {info.instance && <p className="text-xs font-mono text-zinc-500 mt-1">Instância: {info.instance}</p>}
                    </div>
                    {isOfficial ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-green-500/20 text-green-400 border border-green-500/40 shrink-0">
                        <ShieldCheck size={13} /> OFICIAL
                      </span>
                    ) : info.enabled ? (
                      <Button size="sm" variant="secondary" isLoading={busyEngine === `switch:${id}`} onClick={() => switchOfficial(id)}>
                        Tornar Oficial
                      </Button>
                    ) : null}
                  </div>

                  {!info.enabled ? (
                    <p className="text-sm text-zinc-500 mt-4">Não configurado no servidor.</p>
                  ) : (
                    <>
                      <div className="my-3 flex items-center gap-2">
                        <div className={`w-3 h-3 rounded-full ${info.state === 'open' ? 'bg-green-500' : info.state === 'connecting' ? 'bg-yellow-500' : 'bg-red-500'}`} />
                        <span className="text-sm font-mono uppercase text-zinc-300">Status: {info.state || 'desconhecido'}</span>
                      </div>

                      {info.state === 'open' ? (
                        <div className="flex flex-col items-center py-4">
                          <CheckCircle2 size={44} className="text-green-500 mb-2" />
                          <p className="text-zinc-300 text-sm mb-4">
                            Conectado {info.connected ? `(final ${info.connected.slice(-4)})` : ''}
                          </p>
                          <Button onClick={() => disconnectEngine(id)} variant="danger" isLoading={!!loading} className="w-full">
                            Desconectar
                          </Button>
                        </div>
                      ) : (
                        <div className="w-full flex flex-col items-center mt-2">
                          {qr ? (
                            <div className="bg-white p-2 rounded-lg mb-3">
                              <img src={qr} alt={`QR Code ${LABELS[id].title}`} className="w-48 h-48 object-contain" />
                            </div>
                          ) : (
                            <QrCode size={44} className="text-zinc-600 mb-3 opacity-50" />
                          )}
                          <Button onClick={() => connectEngine(id, false)} isLoading={!!loading} className="w-full bg-green-600 hover:bg-green-700 border-none text-white">
                            {qr ? 'Gerar novo QR' : 'Conectar / Gerar QR'}
                          </Button>

                          <div className="w-full mt-5 pt-5 border-t border-zinc-800">
                            <label htmlFor={`wab-phone-${id}`} className="text-xs text-zinc-500 uppercase font-bold mb-1 block">
                              Ou conectar com código
                            </label>
                            <input
                              id={`wab-phone-${id}`}
                              inputMode="numeric"
                              autoComplete="off"
                              placeholder="5511999999999 (número do chip)"
                              value={drafts[id].phone}
                              onChange={e => setDrafts(prev => ({ ...prev, [id]: { ...prev[id], phone: e.target.value } }))}
                              className="w-full bg-black border border-zinc-700 rounded-lg p-3 text-white focus:border-[#D4AF37] outline-none"
                            />
                            <Button onClick={() => connectEngine(id, true)} isLoading={!!loading} variant="secondary" className="w-full mt-2">
                              Gerar código
                            </Button>
                            {code && (
                              <div className="mt-4 text-center" aria-live="polite">
                                <p className="font-mono text-2xl tracking-[0.25em] text-white select-all">
                                  {code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code}
                                </p>
                                <p className="text-xs text-zinc-500 mt-2">
                                  No celular: WhatsApp › Aparelhos conectados › Conectar aparelho › <strong>Conectar com número de telefone</strong>.
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {anyEnabled && <AdminPhones />}
    </>
  );
};

type AdminRow = { phone: string; label: string | null; active: boolean; hasPin: boolean; locked: boolean; user: { name: string; email: string } | null };

/** Números que podem usar o painel pelo WhatsApp de botões (com PIN de 6 dígitos). */
const AdminPhones: React.FC = () => {
  const { addToast } = useToast();
  const [rows, setRows] = useState<AdminRow[]>([]);
  const [phone, setPhone] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { try { setRows((await apiService.get('/whatsapp-buttons/admins')).items || []); } catch { /* sem acesso */ } }, []);
  useEffect(() => { load(); }, [load]);
  const run = async (fn: () => Promise<any>, ok: string) => { setBusy(true); try { await fn(); addToast(ok, 'success'); await load(); } catch (e: any) { addToast(e?.message || 'Falha', 'error'); } finally { setBusy(false); } };
  const add = () => {
    const n = phone.replace(/\D/g, '');
    if (!/^55\d{10,11}$/.test(n)) { addToast('Use 55 + DDD + número', 'warning'); return; }
    run(() => apiService.post('/whatsapp-buttons/admins', { phone: n, label }), 'Número autorizado. Ele cria o PIN no primeiro acesso.').then(() => { setPhone(''); setLabel(''); });
  };
  return (
    <div className="mt-6 bg-black p-6 rounded-xl border border-zinc-800 max-w-4xl">
      <h3 className="font-bold mb-1">🛠️ Administradores pelo WhatsApp</h3>
      <p className="text-zinc-400 text-sm mb-4">Estes números entram no painel pelo WhatsApp de botões (funciona tanto na Evolution V2 quanto no Whaileys). Na primeira mensagem criam um PIN de 6 dígitos; a sessão expira em 15 min e aprovações pedem o PIN de novo.</p>
      <div className="flex flex-col md:flex-row gap-2 mb-4">
        <input aria-label="Número do administrador" inputMode="numeric" placeholder="5511999999999" value={phone} onChange={e => setPhone(e.target.value)} className="flex-1 bg-black border border-zinc-700 rounded-lg p-3 text-white focus:border-[#D4AF37] outline-none" />
        <input aria-label="Nome ou apelido" placeholder="Ex.: Jefferson" value={label} onChange={e => setLabel(e.target.value)} className="flex-1 bg-black border border-zinc-700 rounded-lg p-3 text-white focus:border-[#D4AF37] outline-none" />
        <Button onClick={add} isLoading={busy} className="bg-green-600 border-none text-white">Autorizar</Button>
      </div>
      {rows.length === 0 ? <p className="text-sm text-zinc-500">Nenhum número autorizado.</p> : (
        <ul className="divide-y divide-zinc-800">
          {rows.map(r => (
            <li key={r.phone} className="py-3 flex flex-wrap items-center gap-2 justify-between">
              <div className="text-sm">
                <p className="font-mono">{r.phone}</p>
                <p className="text-zinc-500">{r.label || r.user?.name || '-'} · {r.locked ? '🔒 bloqueado' : r.hasPin ? 'PIN criado' : 'aguardando primeiro acesso'}</p>
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" isLoading={busy} onClick={() => run(() => apiService.post(`/whatsapp-buttons/admins/${r.phone}/reset-pin`, {}), 'PIN apagado; será criado de novo no próximo acesso.')}>Redefinir PIN</Button>
                <Button size="sm" variant="danger" isLoading={busy} onClick={() => { if (confirm(`Remover o acesso de admin de ${r.phone}?`)) run(() => apiService.delete(`/whatsapp-buttons/admins/${r.phone}`), 'Acesso removido.'); }}>Remover</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
