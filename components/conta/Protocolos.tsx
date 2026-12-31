import React, { useRef, useState } from 'react';
import { FileText, Loader2, Paperclip, Send, X } from 'lucide-react';
import { api } from '../../services/apiClient';
import { abrirPrivado } from '../../services/documentosConta';
import { Anexo, ContratoConta, enviarConta, novaChave, Protocolo, quando, useConsulta } from '../../services/conta';
import { Aviso, Botao, campo, Campo, Janela } from '../admin/operacao/Janela';
import { caixa, Estado, foco, Selo, Tom } from './ui';

const TOM: Record<string, Tom> = { ABERTO: 'atencao', EM_ATENDIMENTO: 'atencao', AGUARDANDO_CLIENTE: 'erro', RESOLVIDO: 'ok' };
const TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], LIMITE = 10 * 1024 * 1024;
type Arquivo = { arquivo: File; enviado?: Anexo };

/** Anexos: cada arquivo sobe uma vez. Se o envio da mensagem falhar, tentar de novo reaproveita o que já subiu. */
function useAnexos() {
  const [lista, setLista] = useState<Arquivo[]>([]), [erro, setErro] = useState('');
  const juntar = (fs: FileList | null) => { setErro(''); const ok: Arquivo[] = []; for (const f of Array.from(fs || [])) { if (!TIPOS.includes(f.type)) setErro('Use foto (JPG, PNG, WebP) ou PDF.'); else if (f.size > LIMITE) setErro('Cada arquivo pode ter até 10 MB.'); else ok.push({ arquivo: f }); } setLista(l => { if (l.length + ok.length > 5) setErro('Envie até 5 arquivos.'); return [...l, ...ok].slice(0, 5); }); };
  const subir = async (): Promise<Anexo[] | null> => { const prontos: Anexo[] = []; for (const a of lista) { if (!a.enviado) { const { data } = await api.upload(a.arquivo, a.arquivo.name); if (!data?.url) { setErro(`Não foi possível enviar ${a.arquivo.name}. Tente de novo.`); return null; } a.enviado = { url: data.url, nome: a.arquivo.name }; } prontos.push(a.enviado); } return prontos; };
  const campoAnexos = (
    <div><label className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg bg-z-apoio px-4 text-sm font-semibold hover:bg-z-trilho focus-within:ring-2 focus-within:ring-acento-foco`}><Paperclip size={16} aria-hidden="true" /> Anexar foto ou PDF<input type="file" multiple accept={TIPOS.join(',')} className="sr-only" onChange={e => { juntar(e.target.files); e.target.value = ''; }} /></label>
      {lista.length > 0 && <ul className="mt-2 space-y-1">{lista.map((a, i) => <li key={i} className="flex items-center justify-between gap-2 rounded-lg bg-z-apoio px-3 text-xs"><span className="truncate">{a.arquivo.name}</span><button type="button" aria-label={`Tirar ${a.arquivo.name}`} onClick={() => setLista(l => l.filter((_, k) => k !== i))} className="flex h-11 w-11 items-center justify-center"><X size={14} /></button></li>)}</ul>}
      {erro && <p role="alert" className="mt-2 text-xs text-sinal-red-300">{erro}</p>}</div>
  );
  return { subir, campoAnexos, limpar: () => setLista([]) };
}

export function AbrirChamado({ assuntoInicial = '', onFechar, onAberto }: { assuntoInicial?: string; onFechar: () => void; onAberto: (p: Protocolo) => void }) {
  const [assunto, setAssunto] = useState(assuntoInicial), [descricao, setDescricao] = useState(''), [contratoId, setContratoId] = useState(''), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), chave = useRef(novaChave()), trava = useRef(false), { subir, campoAnexos } = useAnexos(), contratos = useConsulta<{ itens: ContratoConta[] }>('/contratos');
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault(); if (trava.current) return; trava.current = true; setOcupado(true); setErro('');
    const anexos = await subir(), r = anexos && await enviarConta<{ protocolo: Protocolo }>('/protocolos', { assunto, descricao, contratoId: contratoId || undefined, anexos, chave: chave.current });
    trava.current = false; setOcupado(false); if (r?.dados) onAberto(r.dados.protocolo); else if (r) setErro(r.erro!.mensagem);
  };
  return (
    <Janela titulo="Abrir chamado" onFechar={onFechar}><form onSubmit={enviar} className="space-y-4">
      <Campo rotulo="Assunto"><input required autoFocus minLength={4} maxLength={120} value={assunto} onChange={e => setAssunto(e.target.value)} className={campo} /></Campo>
      <Campo rotulo="O que aconteceu?" ajuda="Não escreva senhas nem códigos de acesso."><textarea required minLength={10} maxLength={4000} rows={5} value={descricao} onChange={e => setDescricao(e.target.value)} className={`${campo} py-2`} /></Campo>
      {!!contratos.dados?.itens.length && <Campo rotulo="Contrato (opcional)"><select value={contratoId} onChange={e => setContratoId(e.target.value)} className={campo}><option value="">Nenhum em especial</option>{contratos.dados.itens.map(c => <option key={c.id} value={c.id}>{c.produto}, final {c.final}</option>)}</select></Campo>}
      {campoAnexos}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
      <div className="flex justify-end gap-2"><Botao onClick={onFechar}>Cancelar</Botao><Botao type="submit" tom="dourado" disabled={ocupado}>{ocupado ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> Enviando…</> : 'Enviar'}</Botao></div>
    </form></Janela>
  );
}

export function DetalheProtocolo({ id, onFechar, onMudou }: { id: string; onFechar: () => void; onMudou: () => void }) {
  const c = useConsulta<{ protocolo: Protocolo }>(`/protocolos/${id}`), [texto, setTexto] = useState(''), [erro, setErro] = useState(''), [ocupado, setOcupado] = useState(false), chave = useRef(novaChave()), trava = useRef(false), { subir, campoAnexos, limpar } = useAnexos();
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault(); if (trava.current) return; trava.current = true; setOcupado(true); setErro('');
    const anexos = await subir(), r = anexos && await enviarConta(`/protocolos/${id}/mensagens`, { texto, anexos, chave: chave.current }); trava.current = false; setOcupado(false);
    if (r?.dados) { setTexto(''); limpar(); chave.current = novaChave(); void c.recarregar(); onMudou(); } else if (r) setErro(r.erro!.mensagem);
  };
  const p = c.dados?.protocolo;
  return (
    <Janela titulo={p ? `Protocolo ${p.protocolo}` : 'Protocolo'} onFechar={onFechar}>
      <Estado c={c}>{({ protocolo: x }) => <>
        <div className="flex flex-wrap items-center gap-2"><strong className="min-w-0 break-words">{x.assunto}</strong><Selo tom={TOM[x.status]}>{x.desfecho === 'RECUSADO' ? 'Pedido recusado' : x.statusRotulo}</Selo></div>
        <p className="mt-1 text-xs text-z-secundario">{x.tipoRotulo}. Aberto em {quando(x.abertoEm)}.{x.resolvidoEm && ` Resolvido em ${quando(x.resolvidoEm)}.`}</p>
        <ol className="mt-4 space-y-3">{x.mensagens!.map(m => m.de === 'SISTEMA' ? <li key={m.id} className="text-center text-xs text-z-secundario">{m.texto} {quando(m.em)}</li>
          : <li key={m.id} className={`rounded-xl p-3 text-sm ${m.de === 'CLIENTE' ? 'ml-6 bg-z-apoio' : 'mr-6 border border-acento-ouro/40'}`}><p className="mb-1 text-xs font-semibold text-z-secundario">{m.de === 'CLIENTE' ? 'Você' : 'Equipe'}, {quando(m.em)}</p><p className="whitespace-pre-wrap break-words">{m.texto}</p>
            {m.anexos.map((a, i) => <button key={i} type="button" onClick={() => abrirPrivado(a.url)} className={`mt-2 flex min-h-[44px] items-center gap-2 text-xs font-semibold underline ${foco}`}><FileText size={14} aria-hidden="true" /> {a.nome}</button>)}</li>)}</ol>
        {x.status !== 'RESOLVIDO' ? <form onSubmit={enviar} className="mt-4 space-y-3 border-t border-z-divisoria pt-4"><Campo rotulo={x.status === 'AGUARDANDO_CLIENTE' ? 'Responder à equipe' : 'Complementar'}><textarea required minLength={2} maxLength={4000} rows={3} value={texto} onChange={e => setTexto(e.target.value)} className={`${campo} py-2`} /></Campo>{campoAnexos}{erro && <Aviso tom="erro">{erro}</Aviso>}<div className="flex justify-end"><Botao type="submit" tom="dourado" disabled={ocupado || texto.trim().length < 2}><Send size={16} aria-hidden="true" /> {ocupado ? 'Enviando…' : 'Enviar'}</Botao></div></form>
          : <p className="mt-4 border-t border-z-divisoria pt-4 text-sm text-z-secundario">Atendimento encerrado. Se precisar, abra outro chamado.</p>}
      </>}</Estado>
    </Janela>
  );
}

export function ListaProtocolos({ versao, onAbrir }: { versao: number; onAbrir: (id: string) => void }) {
  const c = useConsulta<{ itens: Protocolo[] }>(`/protocolos?v=${versao}`);
  return <Estado c={c} vazio={d => !d.itens.length} textoVazio="Nenhum chamado aberto por esta conta.">{d => (
    <ul className="space-y-3">{d.itens.map(p => <li key={p.id}><button type="button" onClick={() => onAbrir(p.id)} className={`${caixa} flex w-full items-center justify-between gap-3 p-4 text-left hover:border-acento-ouro/50 ${foco}`}>
      <span className="min-w-0"><span className="block truncate text-sm font-bold">{p.assunto}</span><span className="block text-xs text-z-secundario">{p.protocolo}, {p.tipoRotulo}. Atualizado em {quando(p.atualizadoEm)}</span></span><Selo tom={TOM[p.status]}>{p.desfecho === 'RECUSADO' ? 'Recusado' : p.statusRotulo}</Selo></button></li>)}</ul>)}</Estado>;
}
