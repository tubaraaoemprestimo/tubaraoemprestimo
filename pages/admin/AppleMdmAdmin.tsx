import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, ChevronLeft, RefreshCw, Server, KeyRound, FlaskConical, X, Download, MapPin, AlertTriangle } from 'lucide-react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/Toast';
import { Badge, ErrorBox, Field, Loading, Row, inputCls, cardCls } from '../../components/PhoneFinancingUi';
import {
    phoneFinancingService as svc, formatDate, formatDateTime, SENSITIVE_MDM_COMMANDS,
    type MdmStatus, type MdmDevice, type MdmCapability, type MdmCommand, type MdmCommandStatus,
} from '../../services/phoneFinancingService';
import { cartao, corpo, dataHora, type DaTela } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

const COMMAND_STATUS: Record<MdmCommandStatus, string> = {
    requested: 'Solicitado', authorized: 'Autorizado', queued: 'Na fila', dispatched: 'Enviado',
    acknowledged: 'Confirmado', failed: 'Falhou', expired: 'Expirado', unknown: 'Desconhecido',
};

const OWNERSHIP: Record<string, string> = { ORG_OWNED: 'Da empresa', CUSTOMER_OWNED: 'Do cliente' };

// Bloqueio de propósito ligado a cobrança (o servidor também recusa).
const COLLECTION_WORDS = /inadimpl|cobran|d[ée]bito|atras|d[íi]vida|pagamento|recorr[eê]ncia|parcela/i;

const daysUntil = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);

const FONTE_STATUS = 'Situação do MDM (GET /admin/mdm/status)';
const nomeDoAparelho = (d: MdmDevice) => d.deviceName || d.model || 'iPhone';
const simNao = (v?: boolean | null) => (v == null ? 'Sem informação' : v ? 'Sim' : 'Não');
const origemDoAparelho = (d: MdmDevice): DaTela => ({
    titulo: nomeDoAparelho(d), valor: d.unenrolledAt ? 'Perfil removido' : d.lostMode ? 'Modo Perdido' : 'Registrado', definicao: 'Aparelho registrado na gestão da Apple. Os dados são os do último contato, não os de agora.', fonte: 'Aparelhos do MDM (GET /admin/mdm/devices)', periodo: `Último contato: ${dataHora(d.lastSeenAt)}`,
    campos: [['Propriedade', d.corporate ? 'Corporativo (funcionário)' : OWNERSHIP[d.ownership] || d.ownership], ['Responsável', d.assignedTo], ['Modelo', d.model || 'Sem informação'], ['iOS', d.osVersion || 'Sem informação'], ['Supervisionado', simNao(d.supervised)], ['Bateria no último inventário', d.inventory?.BatteryLevel == null ? 'Sem informação' : `${Math.round(Number(d.inventory.BatteryLevel) * 100)}%`], ['Perfil removido em', d.unenrolledAt ? dataHora(d.unenrolledAt) : null]],
});
const origemDoComando = (c: MdmCommand, d: MdmDevice): DaTela => ({
    titulo: c.requestType || 'Comando', valor: COMMAND_STATUS[c.status] || c.status, definicao: c.purpose || 'Comando enviado sem propósito registrado.', fonte: 'Comandos do aparelho (GET /admin/mdm/devices/:id/commands)', periodo: 'Posição de agora',
    aviso: 'A lista traz no máximo os 100 comandos mais recentes deste aparelho.',
    campos: [['Aparelho', nomeDoAparelho(d)], ['Pedido em', dataHora(c.createdAt)], ['Exige segundo administrador', SENSITIVE_MDM_COMMANDS.includes(c.requestType || '') ? 'Comando sensível' : 'Não'], ['Aprovação de segundo administrador', c.approvedBy ? 'Registrada' : 'Não registrada'], ['Erro', c.error]],
});

const StatusPanel: React.FC<{ status: MdmStatus }> = ({ status: s }) => {
    const certDays = s.pushCert ? daysUntil(s.pushCert.notAfter) : null;
    return (
        <section data-tb-tour="admin.mdm.situacao" className={`${cardCls} grid sm:grid-cols-2 lg:grid-cols-4 gap-4`} aria-label="Status do MDM">
            <div {...cartao('admin.mdm.adaptador', () => ({
                titulo: 'Adaptador', valor: s.adapter === 'mock' ? 'Simulado' : 'NanoHUB (real)', definicao: 'Serviço que fala com os aparelhos. No modo simulado, nenhum aparelho real é afetado.', fonte: FONTE_STATUS, periodo: 'Posição da última carga',
                campos: [['MDM ligado', simNao(s.enabled)], ['Comandos reais', s.realCommandsEnabled ? 'Habilitados' : 'Desabilitados'], ['Modo laboratório', simNao(s.labMode)]],
            }))}>
                <p className="text-xs text-z-secundario mb-1">Adaptador</p>
                {s.adapter === 'mock'
                    ? <Badge status="pending">Simulado (mock) — nenhum aparelho real é afetado</Badge>
                    : <Badge status="active">NanoHUB (real)</Badge>}
                {!s.enabled && <p className="text-xs text-sinal-red-300 mt-1">MDM desligado (APPLE_MDM_ENABLED).</p>}
            </div>
            <div {...cartao('admin.mdm.comandos_reais', () => ({
                titulo: 'Comandos reais', valor: s.realCommandsEnabled ? 'Habilitados' : 'Desabilitados', definicao: 'Diz se um comando enviado aqui chega a um aparelho de verdade.', fonte: FONTE_STATUS, periodo: 'Posição da última carga',
                aviso: 'Esta opção é definida na configuração do servidor. Não há botão para mudar aqui.',
                campos: [['Adaptador', s.adapter === 'mock' ? 'Simulado' : 'NanoHUB (real)'], ['Modo laboratório', simNao(s.labMode)]],
            }))}>
                <p className="text-xs text-z-secundario mb-1">Comandos reais</p>
                <Badge status={s.realCommandsEnabled ? 'failed' : 'zinc'}>{s.realCommandsEnabled ? 'Habilitados' : 'Desabilitados'}</Badge>
                {s.labMode && <p className="flex items-center gap-1 text-xs text-sinal-yellow-300 mt-1"><FlaskConical size={12} aria-hidden="true" /> Modo laboratório</p>}
            </div>
            <div {...cartao('admin.mdm.servidor', () => ({
                titulo: 'Servidor', valor: s.server.reachable ? 'Acessível' : 'Inacessível', definicao: 'Resposta do servidor de gestão da Apple quando a tela foi carregada.', fonte: FONTE_STATUS, periodo: 'Posição da última carga',
                campos: [['Versão', s.server.version || 'Sem informação'], ['Erro', s.server.error]],
            }))}>
                <p className="flex items-center gap-1 text-xs text-z-secundario mb-1"><Server size={12} aria-hidden="true" /> Servidor</p>
                <Badge status={s.server.reachable ? 'active' : 'failed'}>{s.server.reachable ? 'Acessível' : 'Inacessível'}</Badge>
                {s.server.version && <p className="text-xs text-z-apagado mt-1">Versão {s.server.version}</p>}
                {s.server.error && <p className="text-xs text-sinal-red-300 mt-1">{s.server.error}</p>}
            </div>
            <div {...cartao('admin.mdm.certificado', () => ({
                titulo: 'Certificado push (APNs)', valor: certDays == null ? 'Não configurado' : certDays <= 0 ? 'Expirado' : `${certDays} dia(s) restantes`, definicao: 'Certificado da Apple que permite falar com os aparelhos. Vencido, os comandos deixam de chegar.', fonte: FONTE_STATUS, periodo: 'Posição da última carga',
                campos: [['Válido até', s.pushCert ? dataHora(s.pushCert.notAfter) : 'Sem certificado'], ['Aviso de renovação', 'A partir de 30 dias do vencimento']],
            }))}>
                <p className="flex items-center gap-1 text-xs text-z-secundario mb-1"><KeyRound size={12} aria-hidden="true" /> Certificado push (APNs)</p>
                {s.pushCert ? (
                    <>
                        <Badge status={certDays! <= 0 ? 'failed' : certDays! <= 30 ? 'pending' : 'active'}>
                            {certDays! <= 0 ? 'Expirado' : `Válido até ${formatDate(s.pushCert.notAfter)}`}
                        </Badge>
                        {certDays! > 0 && certDays! <= 30 && <p className="text-xs text-sinal-yellow-300 mt-1">Renovar em {certDays} dia(s).</p>}
                        <p className="text-xs text-z-apagado mt-1 break-all">{s.pushCert.topic}</p>
                    </>
                ) : <Badge status="zinc">Não configurado</Badge>}
            </div>
        </section>
    );
};

// Inscrição de aparelho corporativo: perfis para baixar e passo a passo.
const EnrollPanel: React.FC = () => {
    const { addToast } = useToast();
    const [busy, setBusy] = useState<string | null>(null);
    const get = async (key: string, kind: 'enrollment' | 'restrictions', locked = false) => {
        setBusy(key);
        try { await svc.mdm.downloadProfile(kind, locked); }
        catch (e: any) { addToast(e.message, 'error'); }
        finally { setBusy(null); }
    };
    return (
        <section data-tb-tour="admin.mdm.inscricao" className={`${cardCls} space-y-3`} aria-label="Inscrever aparelho">
            <h2 className="text-lg font-bold">Inscrever iPhone de funcionário</h2>
            <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="gold" isLoading={busy === 'e'} onClick={() => get('e', 'enrollment')}><Download size={14} aria-hidden="true" /> Perfil de inscrição</Button>
                <Button size="sm" variant="secondary" isLoading={busy === 'el'} onClick={() => get('el', 'enrollment', true)}><Download size={14} aria-hidden="true" /> Inscrição travada (Configurator)</Button>
                <Button size="sm" variant="secondary" isLoading={busy === 'r'} onClick={() => get('r', 'restrictions')}><Download size={14} aria-hidden="true" /> Restrições (Configurator)</Button>
            </div>
            <ol className="list-decimal pl-5 text-sm text-z-secundario space-y-1">
                <li>Sem Mac: envie o <b>perfil de inscrição</b> ao iPhone (AirDrop ou e-mail) e instale em Ajustes → Perfil baixado. O funcionário consegue remover; se remover, você recebe alerta.</li>
                <li>Com Mac (Apple Configurator): Preparar → Supervisionar (apaga o aparelho). Depois adicione os perfis <b>Inscrição travada</b> e <b>Restrições</b>. Em aparelho supervisionado o funcionário não remove e não sai do iCloud.</li>
                <li>Sempre: iCloud da empresa com Buscar iPhone ligado; o funcionário não sabe a senha.</li>
            </ol>
            <p className="text-xs text-z-apagado">O arquivo de inscrição contém um segredo: não publique nem envie para grupos.</p>
        </section>
    );
};

const LocationRow: React.FC<{ loc: NonNullable<MdmDevice['lastLocation']> }> = ({ loc }) => (
    <a href={`https://www.google.com/maps?q=${loc.lat},${loc.lng}`} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-sm text-acento-ouro underline">
        <MapPin size={14} aria-hidden="true" /> {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}{loc.accuracy ? ` (±${Math.round(loc.accuracy)} m)` : ''} · {formatDateTime(loc.at)}
    </a>
);

const DeviceDetail: React.FC<{ id: string; status: MdmStatus; onClose: () => void }> = ({ id, status, onClose }) => {
    const { addToast } = useToast();
    const [device, setDevice] = useState<MdmDevice | null>(null);
    const [caps, setCaps] = useState<MdmCapability[]>([]);
    const [history, setHistory] = useState<MdmCommand[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [requestType, setRequestType] = useState('');
    const [purpose, setPurpose] = useState('');
    const [ack, setAck] = useState(false);
    const [lostMsg, setLostMsg] = useState('Este iPhone pertence à Tubarão Empréstimos. Se encontrou, ligue para o número abaixo.');
    const [lostPhone, setLostPhone] = useState('');
    const [assignee, setAssignee] = useState('');

    const load = useCallback(async () => {
        setError(null);
        try {
            const [d, c, h] = await Promise.all([svc.mdm.getDevice(id), svc.mdm.getCapabilities(id), svc.mdm.listCommands(id)]);
            setDevice(d); setCaps(c); setHistory(h); setAssignee(d.assignedTo || '');
        } catch (e: any) { setError(e.message); }
    }, [id]);

    useEffect(() => { load(); }, [load]);

    const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
        setBusy(key);
        try { await fn(); addToast(ok, 'success'); await load(); return true; }
        catch (e: any) { addToast(e.message, 'error'); return false; }
        finally { setBusy(null); }
    };

    if (error) return <section className={cardCls}><ErrorBox message={error} onRetry={load} /></section>;
    if (!device) return <section className={cardCls}><Loading /></section>;

    const orgOwned = device.ownership === 'ORG_OWNED';
    const sensitive = SENSITIVE_MDM_COMMANDS.includes(requestType);
    // Corporativo: o servidor despacha direto (sem 2º admin), salvo modo laboratório.
    const needsSecond = sensitive && (!device.corporate || status.labMode);
    const lost = requestType === 'EnableLostMode';
    const purposeError = purpose && COLLECTION_WORDS.test(purpose) ? 'Propósito ligado a cobrança é proibido.' : purpose && purpose.trim().length < 10 ? 'Descreva o propósito (mín. 10 caracteres).' : null;
    const canSend = orgOwned && requestType && purpose.trim().length >= 10 && !purposeError && (!sensitive || ack) && (!lost || lostMsg.trim() || lostPhone.trim());

    const send = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!canSend) return;
        const params = lost ? { Message: lostMsg.trim(), PhoneNumber: lostPhone.trim() } : undefined;
        const ok = await run('cmd', () => svc.mdm.sendCommand(id, { requestType, purpose: purpose.trim(), idempotencyKey: crypto.randomUUID(), params }),
            needsSecond ? 'Comando registrado. Aguarda aprovação de um segundo administrador.' : 'Comando enviado.');
        if (ok) { setRequestType(''); setPurpose(''); setAck(false); }
    };

    return (
        <section className={`${cardCls} space-y-5`} aria-label="Detalhe do dispositivo">
            <div {...corpo('admin.mdm.aparelho_aberto', () => origemDoAparelho(device))} className="space-y-5">
            <div className="flex justify-between items-start">
                <div>
                    <p className="text-tinta font-semibold">{device.deviceName || device.model || 'iPhone'}</p>
                    <p className="font-mono text-sm text-z-tinta-300">{device.serialMasked}</p>
                    <p className="text-xs text-z-apagado">Registro {device.enrollmentId || '—'}</p>
                    <VerDetalhes chave="admin.mdm.aparelho_aberto" origem={() => origemDoAparelho(device)} rotulo={nomeDoAparelho(device)} className="-ml-2" />
                </div>
                <button type="button" onClick={onClose} aria-label="Fechar detalhe" className="text-z-secundario hover:text-tinta"><X size={20} /></button>
            </div>
            {device.unenrolledAt && (
                <p role="alert" className="flex items-center gap-2 text-sm text-sinal-red-300"><AlertTriangle size={16} aria-hidden="true" /> Perfil MDM removido em {formatDateTime(device.unenrolledAt)}. Use o Buscar iPhone (icloud.com/find) e reinscreva.</p>
            )}
            {device.lostMode && <p role="status" className="text-sm font-semibold text-sinal-yellow-300">Modo Perdido ATIVO</p>}
            {device.lastLocation && <LocationRow loc={device.lastLocation} />}
            <div className="grid sm:grid-cols-2 gap-x-6">
                <Row label="Propriedade" value={device.corporate ? 'Corporativo (funcionário)' : OWNERSHIP[device.ownership] || device.ownership} />
                <Row label="Supervisionado" value={device.supervised == null ? '—' : device.supervised ? 'Sim' : 'Não'} />
                <Row label="Modelo" value={device.model || '—'} />
                <Row label="iOS" value={device.osVersion || '—'} />
                <Row label="Último contato" value={formatDateTime(device.lastSeenAt)} />
                {device.inventory?.BatteryLevel != null && <Row label="Bateria" value={`${Math.round(Number(device.inventory.BatteryLevel) * 100)}%`} />}
                {device.inventory?.PhoneNumber && <Row label="Número" value={String(device.inventory.PhoneNumber)} />}
                {device.inventory?.IMEI && <Row label="IMEI" value={String(device.inventory.IMEI)} />}
                {device.inventory?.IsActivationLockEnabled != null && <Row label="Bloqueio de Ativação" value={device.inventory.IsActivationLockEnabled ? 'Ativo' : 'DESLIGADO'} />}
                {!device.corporate && <Row label="Apple Business Manager" value={device.abmAssigned ? 'Atribuído' : 'Não atribuído'} />}
            </div>
            </div>
            {device.corporate && (
                <form className="flex gap-2 items-end" onSubmit={e => { e.preventDefault(); run('assign', () => svc.mdm.assignDevice(id, assignee), 'Responsável salvo.'); }}>
                    <Field id="assignee" label="Funcionário responsável">
                        <input id="assignee" className={inputCls} value={assignee} maxLength={120} onChange={e => setAssignee(e.target.value)} />
                    </Field>
                    <Button type="submit" size="sm" variant="secondary" isLoading={busy === 'assign'}>Salvar</Button>
                </form>
            )}
            <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" isLoading={busy === 'sync'} onClick={() => run('sync', () => svc.mdm.syncDevice(id), 'Sincronização de inventário enfileirada.')}>
                    <RefreshCw size={14} aria-hidden="true" /> Sincronizar inventário
                </Button>
                {!device.corporate && (
                    <Button size="sm" variant="outline" isLoading={busy === 'release'} onClick={() => run('release', () => svc.mdm.releaseReview(id), 'Marcado para revisão de liberação.')}>
                        Marcar para liberação
                    </Button>
                )}
            </div>

            <div>
                <h3 className="text-sm font-semibold text-z-tinta-300 mb-2">Capacidades</h3>
                <ul className="flex flex-wrap gap-2">{caps.map(c => (
                    <li key={c.requestType} title={c.reason}><Badge status={c.allowed ? 'active' : 'zinc'}>{c.requestType}{!c.allowed && c.reason ? ` — ${c.reason}` : ''}</Badge></li>
                ))}</ul>
            </div>

            <form onSubmit={send} className="space-y-3 pt-3 border-t border-z-divisoria">
                <h3 className="text-sm font-semibold text-z-tinta-300">Enviar comando</h3>
                {!orgOwned && <p role="alert" className="text-sm text-sinal-yellow-300">Comandos só podem ser enviados para aparelhos da empresa (ORG_OWNED).</p>}
                {status.adapter === 'mock' && <p className="text-xs text-z-secundario">Adaptador simulado: o comando não chega a nenhum aparelho real.</p>}
                <Field id="cmd-type" label="Comando">
                    <select id="cmd-type" className={inputCls} disabled={!orgOwned} value={requestType} onChange={e => { setRequestType(e.target.value); setAck(false); }}>
                        <option value="">Selecione</option>
                        {caps.filter(c => c.allowed).map(c => <option key={c.requestType} value={c.requestType}>{c.requestType}{SENSITIVE_MDM_COMMANDS.includes(c.requestType) && (!device.corporate || status.labMode) ? ' (exige 2º admin)' : ''}</option>)}
                    </select>
                </Field>
                {lost && (
                    <>
                        <Field id="lost-msg" label="Mensagem na tela bloqueada">
                            <textarea id="lost-msg" rows={2} maxLength={200} className={inputCls} value={lostMsg} onChange={e => setLostMsg(e.target.value)} />
                        </Field>
                        <Field id="lost-phone" label="Telefone para contato (opcional)">
                            <input id="lost-phone" type="tel" maxLength={30} className={inputCls} value={lostPhone} onChange={e => setLostPhone(e.target.value)} />
                        </Field>
                        <p className="text-xs text-z-secundario">Depois de ativado, envie "DeviceLocation" para obter a localização.</p>
                    </>
                )}
                <Field id="cmd-purpose" label="Propósito (obrigatório)" error={purposeError} hint="Ex.: aparelho de estoque extraviado durante transporte.">
                    <textarea id="cmd-purpose" rows={2} className={inputCls} disabled={!orgOwned} value={purpose} aria-invalid={!!purposeError} onChange={e => setPurpose(e.target.value)} />
                </Field>
                {sensitive && (
                    <label className="flex items-start gap-2 text-sm text-sinal-yellow-200">
                        <input type="checkbox" className="mt-1 accent-acento" checked={ack} onChange={e => setAck(e.target.checked)} />
                        {device.corporate
                            ? 'Confirmo que este aparelho é da empresa e que o comando é por perda, roubo ou segurança.'
                            : 'Confirmo que este aparelho é da empresa e que o comando não tem relação com inadimplência ou cobrança.'}
                    </label>
                )}
                <Button type="submit" size="sm" variant={sensitive ? 'danger' : 'gold'} isLoading={busy === 'cmd'} disabled={!canSend}>Enviar comando</Button>
            </form>

            <div className="pt-3 border-t border-z-divisoria">
                <h3 className="text-sm font-semibold text-z-tinta-300 mb-2">Histórico de comandos</h3>
                {!history.length ? <p className="text-sm text-z-apagado">Nenhum comando.</p> : (
                    <ul className="space-y-2">{history.map(c => (
                        <li key={c.id} {...corpo('admin.mdm.comando', () => origemDoComando(c, device))} className="bg-z-cartao rounded-xl p-3 text-sm space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-tinta">{c.requestType || '—'}</span>
                                <Badge status={c.status}>{COMMAND_STATUS[c.status] || c.status}</Badge>
                                <span className="text-xs text-z-apagado ml-auto">{formatDateTime(c.createdAt)}</span>
                            </div>
                            {c.purpose && <p className="text-z-secundario">{c.purpose}</p>}
                            <p className="text-xs text-z-apagado">
                                {c.requestedBy && <>Solicitado por {c.requestedBy}. </>}
                                {c.approvedBy && <>Aprovado por {c.approvedBy}. </>}
                                {c.commandUuid && <span className="font-mono">{c.commandUuid}</span>}
                            </p>
                            {c.error && <p className="text-xs text-sinal-red-300">{c.error}</p>}
                            <VerDetalhes chave="admin.mdm.comando" origem={() => origemDoComando(c, device)} rotulo={`comando ${c.requestType || ''}`} className="-ml-2" />
                            {c.status === 'requested' && SENSITIVE_MDM_COMMANDS.includes(c.requestType || '') && !c.approvedBy && (
                                <Button size="sm" variant="outline" isLoading={busy === `ap-${c.id}`}
                                    onClick={() => run(`ap-${c.id}`, () => svc.mdm.approveCommand(c.id), 'Comando aprovado.')}>
                                    Aprovar (2º administrador)
                                </Button>
                            )}
                        </li>
                    ))}</ul>
                )}
            </div>
        </section>
    );
};

export const AppleMdmAdmin: React.FC = () => {
    const [status, setStatus] = useState<MdmStatus | null>(null);
    const [devices, setDevices] = useState<MdmDevice[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [sel, setSel] = useState<string | null>(null);

    const load = useCallback(async () => {
        setError(null);
        try {
            const [s, d] = await Promise.all([svc.mdm.getStatus(), svc.mdm.listDevices()]);
            setStatus(s); setDevices(d);
        } catch (e: any) {
            setError(e.code === 'FEATURE_DISABLED' ? 'Apple MDM está desligado neste ambiente (APPLE_MDM_ENABLED).' : e.message);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    return (
        <div data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta space-y-4">
            <div data-ui="page-heading" className="flex flex-wrap items-center gap-3">
                <Link to="/admin/phone-financing" aria-label="Voltar ao financiamento de celulares" className="p-2 rounded-full bg-z-cartao text-z-tinta-300 hover:text-tinta focus-visible:ring-2 focus-visible:ring-acento-foco">
                    <ChevronLeft size={20} />
                </Link>
                <h1 className="flex-1 text-2xl md:text-3xl font-bold text-acento-ouro">Apple / MDM</h1>
                <Button size="sm" variant="secondary" onClick={load}><RefreshCw size={16} aria-hidden="true" /> Recarregar</Button>
            </div>

            <div role="note" className="sticky top-0 z-10 flex items-start gap-3 p-4 rounded-2xl border-2 border-red-500/60 bg-sinal-red-950/80 backdrop-blur">
                <ShieldAlert className="text-sinal-red-400 shrink-0" aria-hidden="true" />
                <p className="text-sm font-semibold text-sinal-red-100">Comandos de segurança apenas para aparelhos da empresa. Proibido usar por inadimplência.</p>
            </div>

            {error ? <ErrorBox message={error} onRetry={load} /> : !status || !devices ? <Loading /> : (
                <>
                    <StatusPanel status={status} />
                    <EnrollPanel />
                    <div className="grid lg:grid-cols-[2fr_3fr] gap-4">
                        <section data-tb-tour="admin.mdm.dispositivos" className={cardCls} aria-label="Dispositivos">
                            <h2 className="text-lg font-bold mb-3">Dispositivos</h2>
                            {!devices.length ? <p className="text-sm text-z-apagado">Nenhum dispositivo registrado.</p> : (
                                <ul className="space-y-2">{devices.map(d => (
                                    <li key={d.id}>
                                        <button type="button" onClick={() => setSel(d.id)}
                                            className={`w-full text-left p-3 rounded-xl border focus-visible:ring-2 focus-visible:ring-acento-foco ${sel === d.id ? 'border-acento-ouro' : 'border-z-divisoria hover:border-z-borda-forte'}`}>
                                            <div className="flex justify-between gap-2">
                                                <span className="text-sm text-tinta">{d.deviceName || d.model || <span className="font-mono">{d.serialMasked}</span>}</span>
                                                {d.unenrolledAt ? <Badge status="failed">Perfil removido</Badge>
                                                    : d.lostMode ? <Badge status="pending">Modo Perdido</Badge>
                                                    : <Badge status={d.ownership === 'ORG_OWNED' ? 'submitted' : 'zinc'}>{d.corporate ? 'Corporativo' : OWNERSHIP[d.ownership] || d.ownership}</Badge>}
                                            </div>
                                            {d.assignedTo && <p className="text-xs text-z-tinta-300">{d.assignedTo}</p>}
                                            <p className="text-xs text-z-secundario">iOS {d.osVersion || '—'} · {d.supervised ? 'supervisionado' : 'não supervisionado'} · visto {formatDateTime(d.lastSeenAt)}</p>
                                        </button>
                                        <VerDetalhes chave="admin.mdm.aparelho" origem={() => origemDoAparelho(d)} rotulo={nomeDoAparelho(d)} />
                                    </li>
                                ))}</ul>
                            )}
                        </section>
                        {sel && <DeviceDetail key={sel} id={sel} status={status} onClose={() => setSel(null)} />}
                    </div>
                </>
            )}
        </div>
    );
};

export default AppleMdmAdmin;
