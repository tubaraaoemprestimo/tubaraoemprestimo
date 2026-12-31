import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CalendarPlus, ChevronDown, ClipboardCopy, ExternalLink, FileText, Lock, MessageSquare, Pencil, Receipt, Send, Ticket } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../services/apiClient';
import { apiService } from '../../../services/apiService';
import { abrirPrivado } from '../../../services/documentosConta';
import { diaBR, Ficha, hojeSP, lerEquipe, lerErro, momento, novaChave, reais, somarDias } from '../../../services/operacao360';
import { Aviso, Botao, Campo, campo, Janela } from './Janela';

/** Atendimento dentro do Cliente 360. Nada aqui cobra, baixa ou envia WhatsApp. Cada parte carrega sozinha e só quando é aberta. */
export type Leitura<T> = { dados: T | null; erro: string | null; carregando: boolean; recarregar: () => void };
/** A resposta só vale para o cliente e o filtro que a pediram: trocar de ficha rápido nunca mistura dados. */
export function useLeitura<T>(rota: string | null, corpo: object = {}): Leitura<T> {
  const alvo = rota && `${rota} ${JSON.stringify(corpo)}`, [vez, setVez] = useState(0), [e, setE] = useState<{ de: string | null; dados: T | null; erro: string | null; carregando: boolean }>({ de: null, dados: null, erro: null, carregando: !!rota });
  useEffect(() => {
    if (!rota) return; const c = new AbortController(); setE(x => (x.de === alvo ? { ...x, carregando: true } : { de: alvo, dados: null, erro: null, carregando: true }));
    api.post<T>(`/operacao${rota}`, corpo, { signal: c.signal, timeout: 20000 }).then(({ data, error }) => { if (!c.signal.aborted) setE(x => ({ de: alvo, dados: data ?? x.dados, erro: data ? null : lerErro(error).mensagem, carregando: false })); });
    return () => c.abort();
  }, [alvo, vez]);
  const minha = e.de === alvo;
  return { dados: minha ? e.dados : null, erro: minha ? e.erro : null, carregando: !!rota && (!minha || e.carregando), recarregar: useCallback(() => setVez(v => v + 1), []) };
}
const acao = async <T,>(rota: string, corpo: object): Promise<{ dados?: T; erro?: string }> => { const { data, error } = await api.post<T>(`/operacao${rota}`, corpo); return data ? { dados: data } : { erro: lerErro(error).mensagem }; };
const mudou = new Set<() => void>();
/** Uma ação em um lugar (ficha, Central, janela) atualiza os outros. */
export const aoMudarAtendimento = (f: () => void) => { mudou.add(f); return () => { mudou.delete(f); }; };
const avisar = () => mudou.forEach(f => f());

const texto = 'text-z-secundario', elo = 'min-h-[44px] text-left text-sm font-semibold text-acento-ouro hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento-foco rounded';
function Corpo<T>({ l, vazio, textoVazio, children }: { l: Leitura<T>; vazio?: (d: T) => boolean; textoVazio?: string; children: (d: T) => React.ReactNode }) {
  return <>{l.erro && <Aviso tom="erro">{l.erro} <button type="button" onClick={l.recarregar} className="min-h-[44px] font-semibold underline">Tentar de novo</button></Aviso>}{!l.dados ? l.carregando && <p role="status" className={texto}>Carregando…</p> : vazio?.(l.dados) ? <p className={texto}>{textoVazio}</p> : children(l.dados)}</>;
}

export type Secao360 = 'resumo' | 'retornos' | 'protocolos' | 'notas' | 'linha' | 'alteracoes' | 'duplicidades';
const SECOES: [Secao360, string][] = [['resumo', 'Resumo do atendimento'], ['protocolos', 'Protocolos'], ['retornos', 'Retornos agendados'], ['notas', 'Anotações internas'], ['linha', 'Linha do tempo'], ['alteracoes', 'Alterações do cadastro'], ['duplicidades', 'Possíveis duplicidades']];
export type JanelaAtendimento = null | { protocolo: string } | { retorno: Retorno | 'novo'; protocoloId?: string };

export function AtendimentoDoCliente({ clienteId, abrirSecao }: { clienteId: string; abrirSecao?: Secao360 | null }) {
  const [abertas, setAbertas] = useState<Set<Secao360>>(new Set(['resumo', ...(abrirSecao ? [abrirSecao] : [])])), [janela, setJanela] = useState<JanelaAtendimento>(null), alvo = useRef<HTMLDivElement>(null);
  useEffect(() => { if (abrirSecao) { setAbertas(s => new Set(s).add(abrirSecao)); requestAnimationFrame(() => alvo.current?.scrollIntoView({ block: 'start' })); } }, [abrirSecao]);
  const conteudo = (s: Secao360) => s === 'resumo' ? <Resumo clienteId={clienteId} onAbrir={setJanela} /> : s === 'protocolos' ? <Protocolos clienteId={clienteId} onAbrir={setJanela} /> : s === 'retornos' ? <Retornos clienteId={clienteId} onAbrir={setJanela} /> : s === 'notas' ? <Notas clienteId={clienteId} /> : s === 'linha' ? <Linha clienteId={clienteId} onAbrir={setJanela} /> : s === 'alteracoes' ? <Alteracoes clienteId={clienteId} /> : <Duplicidades clienteId={clienteId} />;
  return (
    <section aria-label="Atendimento" data-tb-tour="admin.cliente360.atendimento" className="space-y-2">
      {SECOES.map(([id, nome]) => { const on = abertas.has(id); return (
        <div key={id} ref={id === abrirSecao ? alvo : undefined} className="rounded-xl border border-z-divisoria text-sm">
          <h4><button type="button" aria-expanded={on} onClick={() => setAbertas(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; })} className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl px-3 text-left font-semibold hover:bg-z-cartao">{nome}<ChevronDown size={16} aria-hidden="true" className={on ? 'rotate-180' : ''} /></button></h4>
          {on && <div className="space-y-3 px-3 pb-3">{conteudo(id)}</div>}
        </div>); })}
      <JanelasAtendimento clienteId={clienteId} janela={janela} setJanela={setJanela} />
    </section>
  );
}
export function JanelasAtendimento({ clienteId, janela, setJanela }: { clienteId: string | null; janela: JanelaAtendimento; setJanela: (j: JanelaAtendimento) => void }) {
  if (!janela) return null;
  if ('protocolo' in janela) return <JanelaProtocolo key={janela.protocolo} id={janela.protocolo} onFechar={() => setJanela(null)} onRetorno={protocoloId => setJanela({ retorno: 'novo', protocoloId })} />;
  return <JanelaRetorno clienteId={clienteId} retorno={janela.retorno} protocoloId={janela.protocoloId} onFechar={() => setJanela(null)} />;
}

// ───────── Resumo ─────────
type DadosResumo = { geradoEm: string; assunto: string | null; ultimoPedido: { texto: string; em: string } | null; encaminhamento: string | null; responsavel: string | null; prazo: string | null; atrasado: boolean; proximaAcao: string; situacao: { contratosVigentes: number; emAtraso: number; comprovantesEmAnalise: number }; fontes: { nome: string; em: string | null; destino: { tipo: string; id: string } | null }[]; lacunas: string[] };
function Resumo({ clienteId, onAbrir }: { clienteId: string; onAbrir: (j: JanelaAtendimento) => void }) {
  const l = useLeitura<DadosResumo>(`/clientes/${clienteId}/resumo`), navigate = useNavigate(), [copiado, setCopiado] = useState(false); useEffect(() => aoMudarAtendimento(l.recarregar), [l.recarregar]);
  const vazio = <span className={texto}>não registrado</span>;
  const copiar = async (d: DadosResumo) => { try { await navigator.clipboard.writeText([`Assunto: ${d.assunto || 'não registrado'}`, `Último pedido: ${d.ultimoPedido?.texto || 'não registrado'}`, `Encaminhamento: ${d.encaminhamento || 'não registrado'}`, `Responsável: ${d.responsavel || 'sem responsável'}`, `Prazo: ${d.prazo || 'sem prazo'}`, `Próxima ação: ${d.proximaAcao}`, `Montado em ${momento(d.geradoEm)}. Revise antes de usar.`].join('\n')); setCopiado(true); } catch { setCopiado(false); } };
  return <Corpo l={l}>{d => <>
    <dl className="grid gap-2">{([['Assunto', d.assunto || vazio], ['Último pedido', d.ultimoPedido ? <>“{d.ultimoPedido.texto}” <span className={`text-xs ${texto}`}>{momento(d.ultimoPedido.em)}</span></> : vazio], ['Encaminhamento', d.encaminhamento || vazio], ['Responsável', d.responsavel || 'Sem responsável'], ['Prazo', d.prazo ? <span className={d.atrasado ? 'text-sinal-red-300' : ''}>{d.prazo}{d.atrasado && ', atrasado'}</span> : 'Sem prazo'], ['Próxima ação', <strong key="p">{d.proximaAcao}</strong>]] as [string, React.ReactNode][]).map(([k, v]) => <div key={k}><dt className={`text-xs ${texto}`}>{k}</dt><dd className="whitespace-pre-wrap break-words">{v}</dd></div>)}</dl>
    <p className="text-xs">{d.situacao.contratosVigentes} contrato(s) vigente(s), {d.situacao.emAtraso} em atraso, {d.situacao.comprovantesEmAnalise} comprovante(s) em análise.</p>
    <div><p className={`text-xs ${texto}`}>Fontes</p><ul className="flex flex-wrap gap-x-4">{d.fontes.map(f => <li key={f.nome} className="text-xs">{f.destino && f.destino.tipo !== 'retorno' ? <button type="button" className={`${elo} text-xs`} onClick={() => (f.destino!.tipo === 'protocolo' ? onAbrir({ protocolo: f.destino!.id }) : navigate(`/admin/ai-hub?tab=conversations&conversa=${f.destino!.id}`))}>{f.nome}</button> : <span className="inline-flex min-h-[44px] items-center">{f.nome}</span>} {f.em && <span className={texto}>{momento(f.em)}</span>}</li>)}</ul></div>
    {d.lacunas.length > 0 && <p className={`text-xs ${texto}`}>Lacunas: {d.lacunas.join(' ')}</p>}
    <div className="flex flex-wrap items-center gap-3"><Botao onClick={() => copiar(d)}><ClipboardCopy size={14} aria-hidden="true" /> {copiado ? 'Copiado' : 'Copiar rascunho'}</Botao><p className={`text-xs ${texto}`}>Montado com os registros do sistema, sem IA, em {momento(d.geradoEm)}. Revise antes de usar.</p></div>
  </>}</Corpo>;
}

// ───────── Protocolos ─────────
type Anexo = { url: string; nome: string };
type ProtocoloLista = { id: string; protocolo: string; tipoRotulo: string; assunto: string; status: string; statusRotulo: string; desfecho: string | null; atualizadoEm: string; pedido: string | null };
type ProtocoloEquipe = ProtocoloLista & { tipo: string; versao: number; clienteId: string | null; cliente: string; contaSemCadastro: boolean; contato: string; pedido: { rotulo: string; novo?: string } | null; conversaId: string | null; responsavel: { id: string; nome: string | null } | null; abertoEm: string; mensagens: { id: string; de: string; texto: string; em: string; anexos: Anexo[]; autor: string | null }[] };
const doTime = (s: string, r: string) => (s === 'AGUARDANDO_CLIENTE' ? 'Aguardando o cliente' : r);
function Protocolos({ clienteId, onAbrir }: { clienteId: string; onAbrir: (j: JanelaAtendimento) => void }) {
  const l = useLeitura<{ itens: ProtocoloLista[] }>(`/clientes/${clienteId}/protocolos`); useEffect(() => aoMudarAtendimento(l.recarregar), [l.recarregar]);
  return <Corpo l={l} vazio={d => !d.itens.length} textoVazio="Nenhum protocolo deste cliente.">{d => <ul className="divide-y divide-z-linha">{d.itens.map(p => <li key={p.id}><button type="button" onClick={() => onAbrir({ protocolo: p.id })} className="flex min-h-[52px] w-full items-center justify-between gap-3 py-2 text-left hover:bg-z-cartao"><span className="min-w-0"><span className="block truncate font-semibold">{p.assunto}</span><span className={`block text-xs ${texto}`}>{p.protocolo}, {p.tipoRotulo}. {momento(p.atualizadoEm)}</span></span><span className="shrink-0 rounded bg-z-apoio px-2 py-0.5 text-xs">{p.desfecho === 'RECUSADO' ? 'Recusado' : doTime(p.status, p.statusRotulo)}</span></button></li>)}</ul>}</Corpo>;
}

export function JanelaProtocolo({ id, onFechar, onRetorno }: { id: string; onFechar: () => void; onRetorno?: (id: string) => void }) {
  const l = useLeitura<{ protocolo: ProtocoloEquipe }>(`/protocolos/${id}`), [local, setLocal] = useState<ProtocoloEquipe | null>(null), p = local || l.dados?.protocolo || null, [resposta, setResposta] = useState(''), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), [confirmar, setConfirmar] = useState<'resolver' | 'recusar' | null>(null), [equipe, setEquipe] = useState<{ id: string; nome: string }[] | null>(null), chave = useRef(novaChave()), navigate = useNavigate();
  const muda = p?.tipo === 'CADASTRO' || p?.tipo === 'APARELHO';
  const fazer = async (qual: string, extra: object = {}) => {
    if (ocupado || !p) return; setOcupado(true); setErro(''); const r = await acao<{ protocolo: ProtocoloEquipe }>(`/protocolos/${id}/${qual}`, { chave: chave.current, versao: p.versao, ...extra }); setOcupado(false);
    if (r.dados) { setLocal(r.dados.protocolo); setResposta(''); setConfirmar(null); setEquipe(null); chave.current = novaChave(); avisar(); } else { setErro(r.erro!); chave.current = novaChave(); setLocal(null); l.recarregar(); }
  };
  return (
    <Janela titulo={p ? `Protocolo ${p.protocolo}` : 'Protocolo'} onFechar={onFechar}><Corpo l={l}>{() => p && <>
      <div className="text-sm"><p className="break-words font-bold">{p.assunto}</p><p className={texto}>{p.tipoRotulo}, aberto em {momento(p.abertoEm)}. {doTime(p.status, p.statusRotulo)}. {p.responsavel ? `Com ${p.responsavel.nome || 'responsável não encontrado'}` : 'Sem responsável'}.</p>
        <div className="flex flex-wrap gap-x-4">{p.clienteId ? <button type="button" className={elo} onClick={() => { onFechar(); navigate(`/admin/customers?open=${p.clienteId}`); }}>Ficha de {p.cliente}</button> : <span className={`inline-flex min-h-[44px] items-center ${texto}`}>{p.cliente}, conta sem cadastro ligado ({p.contato})</span>}{p.conversaId && <button type="button" className={elo} onClick={() => { onFechar(); navigate(`/admin/ai-hub?tab=conversations&conversa=${p.conversaId}`); }}>Abrir conversa vinculada</button>}</div></div>
      {p.pedido && <Aviso>{p.pedido.rotulo}{p.pedido.novo && <>: <strong className="break-all">{p.pedido.novo}</strong></>}. {p.status !== 'RESOLVIDO' && 'O dado só muda quando você aprovar.'}</Aviso>}
      <ol className="space-y-2">{p.mensagens.map(m => m.de === 'SISTEMA' ? <li key={m.id} className={`text-center text-xs ${texto}`}>{m.texto} {momento(m.em)}</li> : <li key={m.id} className={`rounded-xl p-3 text-sm ${m.de === 'EQUIPE' ? 'ml-6 border border-acento-ouro/40' : 'mr-6 bg-z-apoio'}`}><p className={`mb-1 text-xs font-semibold ${texto}`}>{m.de === 'EQUIPE' ? m.autor : p.cliente}, {momento(m.em)}</p><p className="whitespace-pre-wrap break-words">{m.texto}</p>{m.anexos.map((a, i) => <button key={i} type="button" onClick={() => abrirPrivado(a.url)} className={`${elo} mt-1 flex items-center gap-1 text-xs`}><FileText size={14} aria-hidden="true" /> {a.nome}</button>)}</li>)}</ol>
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {p.status !== 'RESOLVIDO' && (equipe ? <div className="space-y-2 border-t border-z-divisoria pt-3"><Campo rotulo="Transferir para" ajuda="Os retornos abertos deste protocolo vão junto, com o mesmo prazo."><select className={campo} defaultValue="" onChange={e => e.target.value && fazer('transferir', { responsavelId: e.target.value })}><option value="">Escolha a pessoa</option>{equipe.map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></Campo><Botao onClick={() => setEquipe(null)}>Voltar</Botao></div> : <div className="space-y-3 border-t border-z-divisoria pt-3">
        <Campo rotulo={confirmar === 'recusar' ? 'Motivo da recusa, para o cliente' : 'Resposta para o cliente'} ajuda="O cliente lê este texto no aplicativo. Para algo só da equipe, use Anotações internas."><textarea rows={3} maxLength={4000} value={resposta} onChange={e => setResposta(e.target.value)} className={`${campo} py-2`} /></Campo>
        {confirmar ? <div className="space-y-2"><p className="text-sm">{confirmar === 'recusar' ? 'O pedido será encerrado sem mudar nada.' : muda ? 'O pedido será aplicado agora e o protocolo encerrado.' : 'O protocolo será encerrado.'}</p><div className="flex flex-wrap gap-2"><Botao onClick={() => setConfirmar(null)}>Voltar</Botao><Botao tom={confirmar === 'recusar' ? 'perigo' : 'dourado'} disabled={ocupado || resposta.trim().length < 2} onClick={() => fazer(confirmar, { texto: resposta })}>{confirmar === 'recusar' ? 'Recusar pedido' : muda ? 'Aprovar e resolver' : 'Resolver'}</Botao></div></div>
          : <div className="flex flex-wrap gap-2"><Botao tom="dourado" disabled={ocupado || resposta.trim().length < 2} onClick={() => fazer('responder', { texto: resposta })}><Send size={14} aria-hidden="true" /> Responder</Botao><Botao disabled={ocupado || resposta.trim().length < 2} onClick={() => fazer('pedir', { texto: resposta })}>Pedir informação</Botao><Botao disabled={ocupado} onClick={() => setConfirmar('resolver')}>{muda ? 'Aprovar pedido' : 'Resolver'}</Botao>{muda && <Botao disabled={ocupado} onClick={() => setConfirmar('recusar')}>Recusar pedido</Botao>}
            {!p.responsavel && <Botao disabled={ocupado} onClick={() => fazer('assumir')}>Assumir</Botao>}<Botao disabled={ocupado} onClick={async () => { const { data } = await lerEquipe(); if (data) setEquipe(data.itens); else setErro('A equipe não carregou. Tente de novo.'); }}>Transferir</Botao>{onRetorno && p.clienteId && <Botao onClick={() => onRetorno(p.id)}><CalendarPlus size={14} aria-hidden="true" /> Agendar retorno</Botao>}</div>}
      </div>)}
    </>}</Corpo></Janela>
  );
}

// ───────── Retornos ─────────
export type Retorno = { id: string; versao: number; clienteId: string; cliente: string | null; assunto: string; prioridade: string; data: string; hora: string | null; estado: string; prazo: string | null; responsavel: { id: string; nome: string | null }; criadoPor: string | null; protocolo: string | null; historico: { acao: string; por: string; em: string; nota?: string | null; de?: string; para?: string }[] };
const PRIORIDADE: Record<string, string> = { ALTA: 'Alta', NORMAL: 'Normal', BAIXA: 'Baixa' }, ESTADO: Record<string, string> = { CONCLUIDO: 'Concluído', CANCELADO: 'Cancelado' }, PRAZO: Record<string, string> = { AGENDADA: 'Próximo', PARA_HOJE: 'Para hoje', PRAZO_PASSADO: 'Atrasado' }, FEITO: Record<string, string> = { remarcar: 'Remarcado', responsavel: 'Passado para outra pessoa', concluir: 'Concluído', cancelar: 'Cancelado' };
const situacao = (r: Retorno) => ESTADO[r.estado] || PRAZO[r.prazo || 'AGENDADA'];
function Retornos({ clienteId, onAbrir }: { clienteId: string; onAbrir: (j: JanelaAtendimento) => void }) {
  const l = useLeitura<{ itens: Retorno[] }>(`/clientes/${clienteId}/retornos`); useEffect(() => aoMudarAtendimento(l.recarregar), [l.recarregar]);
  return <><Botao onClick={() => onAbrir({ retorno: 'novo' })}><CalendarPlus size={14} aria-hidden="true" /> Agendar retorno</Botao><Corpo l={l} vazio={d => !d.itens.length} textoVazio="Nenhum retorno agendado.">{d => <ul className="divide-y divide-z-linha">{d.itens.map(r => <li key={r.id}><button type="button" onClick={() => onAbrir({ retorno: r })} className="flex min-h-[52px] w-full items-center justify-between gap-3 py-2 text-left hover:bg-z-cartao"><span className="min-w-0"><span className="block truncate font-semibold">{r.assunto}</span><span className={`block text-xs ${texto}`}>{diaBR(r.data)}{r.hora && ` às ${r.hora}`}, com {r.responsavel.nome || 'responsável não encontrado'}</span></span><span className={`shrink-0 rounded px-2 py-0.5 text-xs ${r.prazo === 'PRAZO_PASSADO' ? 'bg-sinal-red-900/60 text-sinal-red-200' : 'bg-z-apoio'}`}>{situacao(r)}</span></button></li>)}</ul>}</Corpo></>;
}
export function JanelaRetorno({ clienteId, retorno, protocoloId, onFechar }: { clienteId: string | null; retorno: Retorno | 'novo'; protocoloId?: string; onFechar: () => void }) {
  const novo = retorno === 'novo', [r, setR] = useState(novo ? null : retorno), [modo, setModo] = useState<'ver' | 'remarcar' | 'responsavel' | 'cancelar'>('ver'), [f, setF] = useState({ assunto: '', data: r?.data || somarDias(hojeSP(), 1), hora: r?.hora || '', prioridade: 'NORMAL', responsavelId: '', nota: '' }), [equipe, setEquipe] = useState<{ id: string; nome: string }[]>([]), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), chave = useRef(novaChave());
  useEffect(() => { let vivo = true; lerEquipe().then(({ data }) => { if (vivo && data) setEquipe(data.itens); }); return () => { vivo = false; }; }, []);
  const m = (k: keyof typeof f) => (e: React.ChangeEvent<any>) => setF({ ...f, [k]: e.target.value });
  const enviar = async (rota: string, corpo: object, fechar = false) => { if (ocupado) return; setOcupado(true); setErro(''); const x = await acao<{ retorno: Retorno }>(rota, corpo); setOcupado(false); if (x.dados) { avisar(); if (fechar) onFechar(); else { setR(x.dados.retorno); setModo('ver'); } } else setErro(x.erro!); };
  const quando = <div className="grid grid-cols-2 gap-3"><Campo rotulo="Data"><input type="date" required min={hojeSP()} value={f.data} onChange={m('data')} className={campo} /></Campo><Campo rotulo="Hora (opcional)"><input type="time" value={f.hora} onChange={m('hora')} className={campo} /></Campo></div>;
  const quem = <Campo rotulo="Responsável"><select value={f.responsavelId} onChange={m('responsavelId')} className={campo}><option value="">Eu</option>{equipe.map(u => <option key={u.id} value={u.id}>{u.nome}</option>)}</select></Campo>;
  if (novo) return (
    <Janela titulo="Agendar retorno" onFechar={onFechar}><form className="space-y-4" onSubmit={e => { e.preventDefault(); void enviar(`/clientes/${clienteId}/retornos/novo`, { assunto: f.assunto, data: f.data, hora: f.hora, prioridade: f.prioridade, responsavelId: f.responsavelId, protocoloId, chave: chave.current }, true); }}>
      <p className={`text-sm ${texto}`}>Lembrete interno da equipe, no horário de Brasília. Não é promessa de pagamento e não envia mensagem.</p>
      <Campo rotulo="Assunto"><input required autoFocus minLength={3} maxLength={160} value={f.assunto} onChange={m('assunto')} className={campo} /></Campo>{quando}{quem}<Campo rotulo="Prioridade"><select value={f.prioridade} onChange={m('prioridade')} className={campo}>{Object.entries(PRIORIDADE).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo>
      {erro && <Aviso tom="erro">{erro}</Aviso>}<div className="flex justify-end gap-2"><Botao onClick={onFechar}>Cancelar</Botao><Botao type="submit" tom="dourado" disabled={ocupado}>Agendar</Botao></div></form></Janela>);
  if (!r) return null;
  const agir = (qual: string, corpo: object = {}) => enviar(`/retornos/${r.id}/${qual}`, { versao: r.versao, ...corpo });
  return (
    <Janela titulo="Retorno agendado" onFechar={onFechar}>
      <div className="text-sm"><p className="break-words font-bold">{r.assunto}</p><p className={texto}>{r.cliente}. {diaBR(r.data)}{r.hora && ` às ${r.hora}`}. {situacao(r)}. Prioridade {PRIORIDADE[r.prioridade].toLowerCase()}.</p><p className={texto}>Com {r.responsavel.nome || 'responsável não encontrado'}. Criado por {r.criadoPor || 'equipe'}.{r.protocolo && ` Protocolo ${r.protocolo}.`}</p></div>
      {r.historico.length > 0 && <ul className={`space-y-1 text-xs ${texto}`}>{r.historico.map((h, i) => <li key={i}>{momento(h.em)}: {FEITO[h.acao] || h.acao}{h.para && ` para ${/^\d{4}-/.test(h.para) ? `${diaBR(h.para)}${h.para.slice(10)}` : h.para}`} por {h.por}.{h.nota && ` ${h.nota}.`}</li>)}</ul>}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      {r.estado === 'ABERTO' && (modo === 'ver' ? <div className="flex flex-wrap gap-2"><Botao tom="dourado" disabled={ocupado} onClick={() => agir('concluir')}>Concluir</Botao><Botao onClick={() => setModo('remarcar')}>Remarcar</Botao><Botao onClick={() => setModo('responsavel')}>Passar para outra pessoa</Botao><Botao onClick={() => setModo('cancelar')}>Cancelar retorno</Botao></div>
        : <div className="space-y-3">{modo === 'remarcar' ? quando : modo === 'responsavel' ? quem : null}<Campo rotulo={modo === 'cancelar' ? 'Motivo' : 'Observação (opcional)'}><input maxLength={300} value={f.nota} onChange={m('nota')} className={campo} /></Campo><div className="flex gap-2"><Botao onClick={() => setModo('ver')}>Voltar</Botao><Botao tom="dourado" disabled={ocupado} onClick={() => agir(modo, modo === 'remarcar' ? { data: f.data, hora: f.hora, nota: f.nota } : modo === 'responsavel' ? { responsavelId: f.responsavelId, nota: f.nota } : { nota: f.nota })}>Confirmar</Botao></div></div>)}
    </Janela>
  );
}

// ───────── Anotações ─────────
type Nota = { id: string; texto: string; autor: string; autorId: string; em: string; versao: number; editadaEm: string | null; versoes: { texto: string; por: string; ate: string }[] };
function Notas({ clienteId }: { clienteId: string }) {
  const l = useLeitura<{ itens: Nota[] }>(`/clientes/${clienteId}/notas`), [local, setLocal] = useState<Nota[] | null>(null), itens = local || l.dados?.itens || [], [novo, setNovo] = useState(''), [editando, setEditando] = useState<{ id: string; texto: string; versao: number } | null>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), chave = useRef(novaChave()), eu = apiService.auth.getUser()?.id;
  const salvar = async (rota: string, corpo: object, limpar: () => void) => { if (ocupado) return; setOcupado(true); setErro(''); const r = await acao<{ itens: Nota[] }>(rota, corpo); setOcupado(false); if (r.dados) { setLocal(r.dados.itens); limpar(); chave.current = novaChave(); } else setErro(r.erro!); };
  return <>
    <p className="flex items-center gap-2 rounded-lg bg-z-apoio px-3 py-2 text-xs font-semibold"><Lock size={14} aria-hidden="true" /> Somente equipe. O cliente não vê, e nada daqui vai em mensagem, PDF ou IA.</p>
    <form className="space-y-2" onSubmit={e => { e.preventDefault(); void salvar(`/clientes/${clienteId}/notas/nova`, { texto: novo, chave: chave.current }, () => setNovo('')); }}><textarea aria-label="Nova anotação interna" rows={2} maxLength={2000} value={novo} onChange={e => setNovo(e.target.value)} placeholder="Escreva para a equipe" className={`${campo} py-2`} /><Botao type="submit" disabled={ocupado || novo.trim().length < 2}>Salvar anotação</Botao></form>
    {erro && <Aviso tom="erro">{erro}</Aviso>}
    <Corpo l={l} vazio={() => !itens.length} textoVazio="Nenhuma anotação.">{() => <ul className="divide-y divide-z-linha">{itens.map(n => <li key={n.id} className="py-2">
      {editando?.id === n.id ? <form className="space-y-2" onSubmit={e => { e.preventDefault(); void salvar(`/notas/${n.id}/editar`, { texto: editando.texto, versao: editando.versao }, () => setEditando(null)); }}><textarea aria-label="Editar anotação" rows={3} maxLength={2000} value={editando.texto} onChange={e => setEditando({ ...editando, texto: e.target.value })} className={`${campo} py-2`} /><div className="flex gap-2"><Botao onClick={() => setEditando(null)}>Cancelar</Botao><Botao type="submit" tom="dourado" disabled={ocupado}>Salvar</Botao></div></form>
        : <><p className="whitespace-pre-wrap break-words">{n.texto}</p><p className={`text-xs ${texto}`}>{n.autor}, {momento(n.em)}{n.editadaEm && `. Editada em ${momento(n.editadaEm)}`}</p>
          <div className="flex flex-wrap gap-x-4">{n.autorId === eu && <button type="button" onClick={() => setEditando({ id: n.id, texto: n.texto, versao: n.versao })} className={`${elo} inline-flex items-center gap-1 text-xs`}><Pencil size={12} aria-hidden="true" /> Editar</button>}{n.versoes.length > 0 && <details className="text-xs"><summary className="flex min-h-[44px] cursor-pointer items-center">Versões anteriores ({n.versoes.length})</summary>{n.versoes.map((v, i) => <p key={i} className={`mb-1 whitespace-pre-wrap ${texto}`}>{v.texto} ({v.por}, até {momento(v.ate)})</p>)}</details>}</div></>}
    </li>)}</ul>}</Corpo></>;
}

// ───────── Linha do tempo ─────────
type Evento = { id: string; tipo: string; em: string; titulo: string; detalhe: string | null; situacao: string | null; origem: string; valorCentavos: number | null; destino: { tipo: string; id: string } | null };
type PaginaLinha = { total: number; itens: Evento[]; depois: string | null };
const TIPO: Record<string, string> = { CADASTRO: 'Cadastro', DOCUMENTO: 'Solicitações e documentos', CONTRATO: 'Contratos', PAGAMENTO: 'Pagamentos', PROMESSA: 'Promessas', COMPROVANTE: 'Comprovantes', PROTOCOLO: 'Protocolos', ATENDIMENTO: 'Atendimentos' };
const ROTA: Record<string, (id: string) => string> = { contrato: id => `/admin/contracts?loan=${id}`, pedido: () => '/admin/requests', comprovante: () => '/admin/finance-hub?tab=receipts', conversa: id => `/admin/ai-hub?tab=conversations&conversa=${id}`, celular: () => '/admin/phone-financing' };
function Linha({ clienteId, onAbrir }: { clienteId: string; onAbrir: (j: JanelaAtendimento) => void }) {
  const [tipo, setTipo] = useState(''), [de, setDe] = useState(''), [ate, setAte] = useState(''), filtro = { ...(tipo && { tipos: [tipo] }), ...(de && { de }), ...(ate && { ate }) }, l = useLeitura<PaginaLinha>(`/clientes/${clienteId}/linha`, filtro), marca = JSON.stringify([clienteId, filtro]), [mais, setMais] = useState<{ de: string; itens: Evento[]; depois: string | null } | null>(null), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), navigate = useNavigate(), vivo = useRef(marca); vivo.current = marca;
  const extra = mais?.de === marca ? mais : null, depois = extra ? extra.depois : l.dados?.depois || null, itens = [...(l.dados?.itens || []), ...(extra?.itens || [])];
  const carregarMais = async () => { setOcupado(true); setErro(''); const r = await acao<PaginaLinha>(`/clientes/${clienteId}/linha`, { ...filtro, depois }); setOcupado(false); if (vivo.current !== marca) return; if (r.dados) setMais({ de: marca, itens: [...(extra?.itens || []), ...r.dados.itens], depois: r.dados.depois }); else setErro(r.erro!); };
  return <>
    <div className="grid gap-2 sm:grid-cols-3"><select aria-label="Tipo de evento" value={tipo} onChange={e => setTipo(e.target.value)} className={campo}><option value="">Todos os tipos</option>{Object.entries(TIPO).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select><input type="date" aria-label="De" value={de} onChange={e => setDe(e.target.value)} className={campo} /><input type="date" aria-label="Até" value={ate} onChange={e => setAte(e.target.value)} className={campo} /></div>
    <Corpo l={l} vazio={d => !d.itens.length} textoVazio="Nada com esses filtros.">{d => <><p className={`text-xs ${texto}`}>{d.total} evento(s), do mais recente para o mais antigo.</p><ol className="space-y-3 border-l border-z-divisoria pl-4">{itens.map(e => <li key={e.id}>
      <p className="font-semibold">{e.titulo}{e.valorCentavos !== null && <span className="font-normal">, {reais(e.valorCentavos)}</span>}</p><p className={`break-words text-xs ${texto}`}>{momento(e.em)}. {[e.detalhe, e.situacao, `Origem: ${e.origem}`].filter(Boolean).join('. ')}</p>
      {e.destino && e.destino.tipo !== 'promessa' && <button type="button" className={`${elo} text-xs`} onClick={() => (e.destino!.tipo === 'protocolo' ? onAbrir({ protocolo: e.destino!.id }) : navigate(ROTA[e.destino!.tipo](e.destino!.id)))}>Abrir registro</button>}
    </li>)}</ol>{erro && <Aviso tom="erro">{erro}</Aviso>}{depois && <Botao className="w-full" disabled={ocupado} onClick={carregarMais}>{ocupado ? 'Carregando…' : 'Ver anteriores'}</Botao>}</>}</Corpo></>;
}

// ───────── Alterações do cadastro ─────────
type Alteracao = { id: string; em: string; acao: string; origem: string; autor: string; protocolo: string | null; mudancas: { campo: string; antes: string | null; depois: string | null }[] };
function Alteracoes({ clienteId }: { clienteId: string }) {
  const [pagina, setPagina] = useState(1), l = useLeitura<{ itens: Alteracao[]; haMais: boolean }>(`/clientes/${clienteId}/alteracoes`, { pagina });
  return <Corpo l={l} vazio={d => !d.itens.length} textoVazio="Nenhuma alteração registrada. O que mudou antes deste registro não aparece.">{d => <><ul className="divide-y divide-z-linha">{d.itens.map(a => <li key={a.id} className="py-2"><p className="font-semibold">{a.acao}</p><p className={`text-xs ${texto}`}>{momento(a.em)}, por {a.autor}. {a.origem}.{a.protocolo && ` Protocolo ${a.protocolo}.`}</p>{a.mudancas.map(m => <p key={m.campo} className="text-xs">{m.campo}: {m.antes || 'vazio'} para {m.depois || 'vazio'}</p>)}</li>)}</ul><div className="flex justify-between">{pagina > 1 ? <Botao onClick={() => setPagina(p => p - 1)}>Mais recentes</Botao> : <span />}{d.haMais && <Botao onClick={() => setPagina(p => p + 1)}>Mais antigas</Botao>}</div></>}</Corpo>;
}

// ───────── Duplicidades ─────────
type Parte = { id: string; nome: string; cpf: string | null; telefone: string | null; email: string | null; conta: boolean; antigo: boolean };
type Par = { a: Parte; b: Parte; motivos: string[]; marca: string; estado: 'NOVO' | 'EM_ANALISE' | 'FALSO_POSITIVO'; reavaliar: boolean; analise: { decisao: string; justificativa: string; por: string; em: string } | null };
const DECISAO: Record<string, string> = { NOVO: 'Sem análise', EM_ANALISE: 'Em análise', FALSO_POSITIVO: 'Falso positivo' };
export function Duplicidades({ clienteId }: { clienteId?: string }) {
  const l = useLeitura<{ total: number; abertos: number; itens: Par[]; parcial: boolean }>('/duplicidades', clienteId ? { clienteId } : {}), [todos, setTodos] = useState(!!clienteId), navigate = useNavigate();
  const lado = (p: Parte) => <div className="min-w-0 rounded-lg bg-base-poco p-2 text-xs"><p className="break-words text-sm font-semibold">{p.nome}</p><p className={texto}>CPF {p.cpf || 'não informado'}</p><p className={texto}>{p.telefone || 'Sem telefone'}</p><p className={`break-all ${texto}`}>{p.email || 'Sem e-mail'}</p><p className={texto}>{p.conta ? 'Com conta no app' : 'Sem conta'}{p.antigo && ', cliente antigo'}</p>{p.id !== clienteId && <button type="button" className={`${elo} inline-flex items-center gap-1 text-xs`} onClick={() => navigate(`/admin/customers?open=${p.id}`)}>Abrir ficha <ExternalLink size={12} aria-hidden="true" /></button>}</div>;
  return <><p className={`text-xs ${texto}`}>Indícios para uma pessoa conferir. Nenhum cadastro é unido, e contratos, fotos e conversas não mudam de lugar. Telefone ou nome igual, sozinho, não entra aqui.</p>
    <Corpo l={l} vazio={d => !d.itens.length} textoVazio="Nenhum indício de duplicidade.">{d => { const itens = todos ? d.itens : d.itens.filter(i => i.estado !== 'FALSO_POSITIVO'); return <>{!clienteId && <label className="flex min-h-[44px] items-center gap-2 text-xs"><input type="checkbox" checked={todos} onChange={e => setTodos(e.target.checked)} className="h-5 w-5" /> Mostrar também os descartados ({d.total - d.abertos})</label>}{d.parcial && <Aviso>Aqui estão os 200 pares com mais indícios.</Aviso>}
      <ul className="space-y-3">{itens.map(p => <li key={p.a.id + p.b.id} className="space-y-2 rounded-xl border border-z-divisoria p-3"><p className="flex items-start gap-2 text-xs"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-sinal-amber-200" aria-hidden="true" /><span>{p.motivos.join('. ')}.</span></p><div className="grid gap-2 sm:grid-cols-2">{lado(p.a)}{lado(p.b)}</div><p className="text-xs"><strong>{DECISAO[p.estado]}</strong>{p.reavaliar && '. Os dados mudaram depois da última análise: confira de novo'}{p.analise && `. ${p.analise.por}, ${momento(p.analise.em)}: ${p.analise.justificativa}`}</p><Analise par={p} onFeito={l.recarregar} /></li>)}</ul>{!itens.length && <p className={texto}>Nenhum par em aberto.</p>}</>; }}</Corpo></>;
}
function Analise({ par, onFeito }: { par: Par; onFeito: () => void }) {
  const [aberta, setAberta] = useState(false), [t, setT] = useState(''), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false);
  const decidir = async (decisao: string) => { if (ocupado) return; setOcupado(true); setErro(''); const r = await acao('/duplicidades/analise', { a: par.a.id, b: par.b.id, marca: par.marca, decisao, justificativa: t }); setOcupado(false); if (r.dados) { setAberta(false); setT(''); onFeito(); } else setErro(r.erro!); };
  if (!aberta) return <Botao onClick={() => setAberta(true)}>Registrar análise</Botao>;
  return <div className="space-y-2"><Campo rotulo="Justificativa"><input maxLength={500} value={t} onChange={e => setT(e.target.value)} className={campo} /></Campo>{erro && <Aviso tom="erro">{erro}</Aviso>}<div className="flex flex-wrap gap-2"><Botao onClick={() => setAberta(false)}>Voltar</Botao><Botao disabled={ocupado || t.trim().length < 5} onClick={() => decidir('EM_ANALISE')}>Manter em análise</Botao><Botao tom="dourado" disabled={ocupado || t.trim().length < 5} onClick={() => decidir('FALSO_POSITIVO')}>São pessoas diferentes</Botao></div></div>;
}

// ───────── Situação do cadastro e atalhos ─────────
export type Indicadores = { contratos: { vigentes: number; emAtraso: number; quitados: number; cancelados: number; diasAtraso: number }; acesso: { situacao: 'ACESSOU' | 'NUNCA' | 'SEM_HISTORICO' | 'SEM_CONTA'; em: string | null }; ativacao: string; faltas: string[] };
export const textoAcesso = (a: Indicadores['acesso']) => (a.situacao === 'ACESSOU' ? `Último acesso em ${momento(a.em)}` : a.situacao === 'NUNCA' ? 'Ainda não acessou' : a.situacao === 'SEM_CONTA' ? 'Sem conta no app' : 'Sem histórico disponível');
export const ATIVACAO: Record<string, string> = { CONTA_ATIVA: 'Conta ativada', SEM_CONTA: 'Sem conta', CONVITE_GERADO: 'Convite gerado, não enviado', CONVITE_ENVIADO: 'Convite enviado', CONVITE_EXPIRADO: 'Convite expirado', CONVITE_REVOGADO: 'Convite revogado' };

export function SituacaoDoCadastro({ d }: { d: Indicadores }) {
  const navigate = useNavigate(), c = d.contratos;
  return <div className="space-y-1 text-sm">
    <p>{c.vigentes ? `${c.vigentes} contrato(s) vigente(s)` : 'Sem contrato vigente'}{c.emAtraso > 0 && <span className="text-sinal-red-300">, {c.emAtraso} em atraso há {c.diasAtraso} dia(s)</span>}{c.quitados > 0 && `, ${c.quitados} concluído(s)`}{c.cancelados > 0 && `, ${c.cancelados} cancelado(s)`}</p>
    <p className={texto}>{textoAcesso(d.acesso)}</p>
    <p className={texto}>{ATIVACAO[d.ativacao]}{d.ativacao !== 'CONTA_ATIVA' && <> <button type="button" className={`${elo} ml-2 text-xs`} onClick={() => navigate('/admin/legacy-clients?tab=clientes')}>Ver convite</button></>}</p>
    {d.faltas.length > 0 && <p className="text-sinal-amber-200">Falta no cadastro ou no pedido: {d.faltas.join(', ')}.</p>}
  </div>;
}

type Alvo = { id: string; nome: string; telefone?: string | null };
/** Atalhos do cliente. Abrir o WhatsApp não envia mensagem nem muda quem atende. */
export function JanelaAtalhos({ cliente, onFicha, onFechar, extras = [], semAtendimento }: { /** Sem a permissão de cliente: só os atalhos que a pessoa já tinha. */ semAtendimento?: boolean; cliente: Alvo; onFicha: (s: Secao360) => void; onFechar: () => void; extras?: { rotulo: string; icone?: React.ReactNode; fazer: () => void; perigo?: boolean }[] }) {
  const l = useLeitura<{ ficha: Ficha }>(semAtendimento ? null : `/clientes/${cliente.id}/ficha`), navigate = useNavigate(), f = l.dados?.ficha, conversa = f?.atendimento.ok ? f.atendimento.dados?.conversaId : null, contrato = f?.contratos.ok ? f.contratos.dados.find(c => c.vivo && c.modalidade === 'LOAN') || f.contratos.dados.find(c => c.modalidade === 'LOAN') : null;
  const ir = (rota: string) => { onFechar(); navigate(rota); }, ficha = (s: Secao360) => { onFechar(); onFicha(s); };
  const linha = (icone: React.ReactNode, rotulo: string, ajuda: string, fazer: () => void) => <li key={rotulo}><button type="button" onClick={fazer} className="flex min-h-[52px] w-full items-center gap-3 rounded-lg px-2 text-left text-sm hover:bg-z-apoio"><span className="text-acento-ouro">{icone}</span><span><span className="block font-semibold">{rotulo}</span><span className={`block text-xs ${texto}`}>{ajuda}</span></span></button></li>;
  return (
    <Janela titulo={`Mais ações: ${cliente.nome}`} onFechar={onFechar}><ul>
      {linha(<MessageSquare size={18} />, 'WhatsApp', conversa ? 'Abre a conversa vinculada' : l.carregando ? 'Procurando a conversa vinculada…' : 'Sem conversa vinculada: na Central, confira a identidade antes de ver dados', () => ir(conversa ? `/admin/ai-hub?tab=conversations&conversa=${conversa}` : '/admin/ai-hub?tab=conversations'))}
      {linha(<FileText size={18} />, 'Contratos', contrato ? `Abre o contrato ${contrato.ref}` : 'Abre a lista de contratos', () => ir(contrato ? `/admin/contracts?loan=${contrato.id}` : '/admin/contracts'))}
      {linha(<Receipt size={18} />, 'Comprovantes', 'Abre a fila de comprovantes', () => ir('/admin/finance-hub?tab=receipts'))}
      {!semAtendimento && <>
      {linha(<AlertTriangle size={18} />, 'Pendências', 'Resumo do que falta e da próxima ação', () => ficha('resumo'))}
      {linha(<Ticket size={18} />, 'Protocolos', 'Pedidos feitos pelo aplicativo', () => ficha('protocolos'))}
      {linha(<CalendarPlus size={18} />, 'Retornos', 'Agendar ou concluir um retorno', () => ficha('retornos'))}
      </>}
    </ul>{extras.length > 0 && <ul className="border-t border-z-divisoria pt-2">{extras.map(x => <li key={x.rotulo}><button type="button" onClick={() => { onFechar(); x.fazer(); }} className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg px-2 text-left text-sm hover:bg-z-apoio ${x.perigo ? 'text-sinal-red-400' : ''}`}>{x.icone}{x.rotulo}</button></li>)}</ul>}</Janela>
  );
}
/** A ação que mais importa agora, à vista; o resto fica em "Mais ações". */
export function AcaoPrincipal({ ficha }: { ficha: Ficha & { cadastro?: { ok: true; dados: Indicadores } | { ok: false } } }) {
  const navigate = useNavigate(), pendente = ficha.comprovantes.ok && ficha.comprovantes.dados.length > 0, atraso = ficha.contratos.ok ? ficha.contratos.dados.find(c => c.vivo && c.modalidade === 'LOAN' && c.parcelas.vencidas > 0) : null, conversa = ficha.atendimento.ok ? ficha.atendimento.dados?.conversaId : null;
  const [rotulo, rota] = pendente ? ['Conferir comprovante', '/admin/finance-hub?tab=receipts'] : atraso ? ['Ver contrato em atraso', `/admin/contracts?loan=${atraso.id}`] : conversa ? ['Abrir conversa', `/admin/ai-hub?tab=conversations&conversa=${conversa}`] : ['Ver contratos', '/admin/contracts'];
  return <Botao tom="dourado" onClick={() => navigate(rota)}>{rotulo}</Botao>;
}
