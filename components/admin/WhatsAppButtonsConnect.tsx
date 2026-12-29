import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, QrCode, RefreshCw, MousePointerClick } from 'lucide-react';
import { Button } from '../Button';
import { apiService } from '../../services/apiService';
import { useToast } from '../Toast';
import { corpo, type DaTela } from './investigacao/loja';
import { VerDetalhes } from './investigacao/Investigacao';

type Status = { enabled: boolean; state?: string; qr?: string | null; pairingCode?: string | null; connected?: string | null };

/** Número do autoatendimento por botões (Evolution V2). Pareamento por QR ou código. */
export const WhatsAppButtonsConnect: React.FC = () => {
  const { addToast } = useToast();
  const [st, setSt] = useState<Status | null>(null);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);

  const [attempt, setAttempt] = useState<string | null>(null);
  const [hint, setHint] = useState('');
  const refresh = useCallback(async () => {
    try { const status: Status = await apiService.get('/whatsapp-buttons/status');
      setSt(prev => status.state === 'connecting' ? { ...status, qr: prev?.qr, pairingCode: prev?.pairingCode } : status);
      if(status.state === 'open') { setAttempt(null); setHint(''); }
    } catch { setSt({ enabled: true, state: 'erro' }); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (attempt === null) return;
    let cancelled = false; let timer: ReturnType<typeof setTimeout>; const until = Date.now() + 90000;
    const poll = async () => {
      try {
        const status: Status = await apiService.get('/whatsapp-buttons/status');
        if (cancelled) return;
        if(status.state !== 'connecting' || Date.now() >= until) {
          setSt(status); setAttempt(null); setHint(status.state === 'open' ? '' : 'Tentativa encerrada. Gere novamente para conectar.'); return;
        }
        const r = await apiService.post('/whatsapp-buttons/connect', {phone:attempt});
        if(cancelled) return;
        setSt({...status,...r});
        if(r.state === 'open'){ setAttempt(null); setHint('');return; }
        setHint(!r.pairingCode && r.qr ? 'QR disponível. Se a tentativa começou sem este número, use o QR ou aguarde expirar para gerar o código.' : '');
      } catch { if(cancelled) return; setHint('Não foi possível atualizar o pareamento. Gere novamente.');setSt(s=>s && ({...s,qr:null,pairingCode:null}));setAttempt(null);return; }
      if (!cancelled) timer = setTimeout(poll,5000);
    };
    timer = setTimeout(poll,3000);
    return () => { cancelled=true; clearTimeout(timer); };
  },[attempt]);
  const act = async (path: string, body: any = {}) => {
    setBusy(true); setHint(''); setAttempt(null);
    try { const r = await apiService.post(path, body);
      if (path.endsWith('disconnect') || r.state === 'open') { await refresh(); return; }
      setSt(s => ({ ...(s || { enabled: true }), ...r })); setAttempt(body.phone);
    } catch { addToast('Não foi possível iniciar o pareamento. Atualize o status e tente novamente.', 'error'); }
    finally { setBusy(false); }
  };
  const genCode = () => {
    const n = phone.replace(/\D/g, '');
    if (!/^55\d{10,11}$/.test(n)) { addToast('Informe o número com 55 + DDD.', 'warning'); return; }
    void act('/whatsapp-buttons/connect', { phone: n });
  };

  if (!st) return null;
  // QR e código de pareamento nunca entram no detalhe.
  const daConexao = (): DaTela => ({
    titulo: 'WhatsApp oficial', valor: ({ open: 'Conectado', connecting: 'Conectando', close: 'Desconectado', closed: 'Desconectado', erro: 'Sem resposta' } as Record<string, string>)[st.state || ''] || st.state || 'Não informado', definicao: 'Estado do número da empresa que atende por botões.', fonte: 'Estado da conexão (GET /whatsapp-buttons/status)', periodo: 'Última consulta desta tela. Use Atualizar status para consultar de novo',
    aviso: st.state === 'open' ? undefined : 'Sem conexão, os clientes não são atendidos por este número e os envios falham.', campos: [['Estado informado pelo serviço', st.state], ['Número conectado', st.connected ? `Final ${st.connected.slice(-4)}` : 'Nenhum']],
  });
  return (
    <>
    {renderMain()}
    {st.enabled && <AdminPhones />}
    </>
  );

  function renderMain() { return (
    <div className="mt-8 border-t border-z-divisoria pt-8">
      <h2 className="text-xl font-bold flex items-center gap-2 mb-2"><MousePointerClick size={20} className="text-sinal-green-500" /> WhatsApp oficial — Evolution V2</h2>
      <p className="text-z-secundario text-sm mb-6">Evolution V2 é o único provedor do WhatsApp por botões. Conecte o número oficial para ativar o atendimento e os envios.</p>
      {!st.enabled ? (
        <p className="text-sm text-sinal-yellow-400">Ainda não configurado no servidor.</p>
      ) : (
        <div {...corpo('admin.config.whatsapp_oficial', daConexao)} className="bg-base-poco p-6 rounded-xl border border-z-divisoria flex flex-col items-center max-w-md">
          <div className="mb-4 flex items-center gap-2">
            <div className={`w-3 h-3 rounded-full ${st.state === 'open' ? 'bg-sinal-green-500' : 'bg-sinal-red-500'}`} />
            <span className="text-sm font-mono uppercase text-z-secundario">Status: {st.state}</span>
            <button onClick={refresh} className="ml-2 p-1 hover:bg-z-apoio rounded-full text-z-apagado" aria-label="Atualizar status"><RefreshCw size={14} /></button>
            <VerDetalhes chave="admin.config.whatsapp_oficial" origem={daConexao} rotulo="WhatsApp oficial" />
          </div>
          {st.state === 'open' ? (
            <>
              <CheckCircle2 size={48} className="text-sinal-green-500 mb-2" />
              <p className="text-z-tinta-300 text-sm mb-4">Conectado {st.connected ? `(final ${st.connected.slice(-4)})` : ''}</p>
              <Button onClick={() => { if (confirm('Desconectar o WhatsApp por botões? Os clientes deixam de ser atendidos por ele.')) act('/whatsapp-buttons/disconnect'); }} variant="danger" isLoading={busy} className="w-full">Desconectar</Button>
            </>
          ) : (
            <div className="w-full flex flex-col items-center">
              {st.qr ? (
                <div className="bg-white p-2 rounded-lg mb-3"><img src={st.qr} alt="QR Code do WhatsApp por botões" className="w-48 h-48 object-contain" /></div>
              ) : <QrCode size={48} className="text-z-sutil mb-3 opacity-50" />}

              <div className="w-full mt-6 pt-6 border-t border-z-divisoria">
                <label htmlFor="wab-phone" className="text-xs text-z-apagado uppercase font-bold mb-1 block">Número do WhatsApp para pareamento</label>
                <input id="wab-phone" inputMode="numeric" autoComplete="off" placeholder="5511999999999 (número do chip)" value={phone} onChange={e => { setPhone(e.target.value); setAttempt(null); setHint(''); setSt(s=>s && ({...s,qr:null,pairingCode:null})); }}
                  className="w-full bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none" />
                <Button onClick={genCode} isLoading={busy} className="w-full mt-2 bg-sinal-green-600 hover:bg-sinal-green-700 border-none text-white">Gerar código e QR Code</Button>
                <p className="text-xs text-z-secundario mt-2" role="status">{hint || (attempt ? "Escaneie o QR ou use o código no WhatsApp." : "Informe o número para gerar as duas opções.")}</p>
                {st.pairingCode && (
                  <div className="mt-4 text-center" aria-live="polite">
                    <p className="font-mono text-3xl tracking-[0.3em] text-tinta select-all">{st.pairingCode.length === 8 ? `${st.pairingCode.slice(0, 4)}-${st.pairingCode.slice(4)}` : st.pairingCode}</p>
                    <p className="text-xs text-z-apagado mt-2">No celular: WhatsApp › Dispositivos conectados › Conectar dispositivo › <strong>Conectar com número de telefone</strong>.</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  ); }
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
  const doNumero = (r: AdminRow) => (): DaTela => ({
    titulo: r.label || r.user?.name || r.phone, valor: r.locked ? 'Bloqueado' : r.hasPin ? 'PIN criado' : 'Aguardando primeiro acesso', definicao: 'Número autorizado a usar o painel pelo WhatsApp de botões.', fonte: 'Números autorizados (GET /whatsapp-buttons/admins)', periodo: 'Posição de agora',
    campos: [['Número', r.phone], ['Usuário do painel', r.user?.name || 'Não ligado a um usuário'], ['Autorização', r.active ? 'Ativa' : 'Inativa'], ['Bloqueado por tentativas', r.locked ? 'Sim' : 'Não']],
  });
  return (
    <div className="mt-6 bg-base-poco p-6 rounded-xl border border-z-divisoria max-w-2xl">
      <h3 className="font-bold mb-1">🛠️ Administradores pelo WhatsApp</h3>
      <p className="text-z-secundario text-sm mb-4">Estes números entram no painel pelo WhatsApp de botões. Na primeira mensagem criam um PIN de 6 dígitos; a sessão expira em 15 min e aprovações pedem o PIN de novo.</p>
      <div className="flex flex-col md:flex-row gap-2 mb-4">
        <input aria-label="Número do administrador" inputMode="numeric" placeholder="5511999999999" value={phone} onChange={e => setPhone(e.target.value)} className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none" />
        <input aria-label="Nome ou apelido" placeholder="Ex.: Jefferson" value={label} onChange={e => setLabel(e.target.value)} className="flex-1 bg-base-campo border border-z-campo-700 rounded-lg p-3 text-tinta focus:border-acento-foco outline-none" />
        <Button onClick={add} isLoading={busy} className="bg-sinal-green-600 border-none text-white">Autorizar</Button>
      </div>
      {rows.length === 0 ? <p className="text-sm text-z-apagado">Nenhum número autorizado.</p> : (
        <ul className="divide-y divide-z-divisoria">
          {rows.map(r => (
            <li key={r.phone} {...corpo('admin.config.whatsapp_admin', doNumero(r))} className="py-3 flex flex-wrap items-center gap-2 justify-between">
              <div className="text-sm">
                <p className="font-mono">{r.phone}</p>
                <p className="text-z-apagado">{r.label || r.user?.name || '-'} · {r.locked ? '🔒 bloqueado' : r.hasPin ? 'PIN criado' : 'aguardando primeiro acesso'}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <VerDetalhes chave="admin.config.whatsapp_admin" origem={doNumero(r)} rotulo={r.label || r.phone} />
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
