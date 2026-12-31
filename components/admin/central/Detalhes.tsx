import { telaSobDemanda } from '../../../services/versao';
import React, { useEffect, useState } from 'react';
import { ChevronDown, ExternalLink, Link2, Search, X } from 'lucide-react';
import { api } from '../../../services/apiClient';
import { Contratos360, usaContratosOriginais, useCapacidades } from '../../../services/operacao360';
import type { JanelaPromessa } from '../operacao/Cliente360';
import { ParteIndisponivel, Protegido } from '../operacao/Protegido';
import { FichaAtendimento } from '../AtendimentoWhatsApp';
import { cartao, corpo, dataHora, evento, type DaTela } from '../investigacao/loja';
import { VerDetalhes } from '../investigacao/Investigacao';
import { Agir, EditorDeEtiquetas } from './Conversa';
import { ACAO, Avatar, Botao, Conv, Etiqueta, fone, Icone, lerErro } from './comum';

// Operação 360: carregada só quando o servidor libera. Desligada, nem o arquivo é baixado.
const parte = <K extends 'Cliente360' | 'IdentificarCliente'>(k: K) => telaSobDemanda(() => import('../operacao/Cliente360').then(m => ({ default: m[k] as React.ComponentType<any> })));
const Cliente360 = parte('Cliente360'), IdentificarCliente = parte('IdentificarCliente');
/** Muda quando o vínculo da conversa muda, para reler a identidade. */
export const vinculoDe = (c: Conv) => (c.customerId !== undefined ? c.customerId : c.customer?.confirmed ? c.customer.id : '') || '';

const Secao = ({ titulo, extra, aberta = false, children }: { titulo: string; extra?: React.ReactNode; aberta?: boolean; children: React.ReactNode }) => (
  <details open={aberta} className="ct-secao border-b border-z-divisoria"><summary className="flex min-h-[48px] cursor-pointer list-none items-center gap-2 text-sm font-semibold"><span className="flex-1">{titulo}</span>{extra && <span className="text-[13px] font-normal text-z-secundario">{extra}</span>}<ChevronDown size={17} className="ct-seta shrink-0 text-z-secundario" aria-hidden="true" /></summary><div className="pb-4">{children}</div></details>
);
const ligacao = 'ct-alvo inline-flex items-center gap-1.5 rounded-lg bg-z-apoio px-3 text-[13px] font-semibold hover:bg-z-trilho';
/** A ficha 360 não abriu: avisa a pessoa e devolve o bloco original de contratos. */
function FichaIndisponivel({ aoFalhar }: { aoFalhar: () => void }) { useEffect(aoFalhar, []); return <ParteIndisponivel />; }

/** Central 360: só monta com o painel aberto, então nada do cliente é consultado antes de alguém pedir. */
export function Detalhes({ conv, onFechar, onVinculada, onJanela, etiquetas, onEtiquetas, agir, avisar, onHistorico }: { conv: Conv; onFechar: () => void; onVinculada: (c: Conv) => void; onJanela?: (j: JanelaPromessa) => void; etiquetas: Etiqueta[]; onEtiquetas: () => void; agir: Agir; avisar: (t: string) => void; onHistorico: (h: { action: string; userName: string; timestamp: string }[]) => void }) {
  const [d, setD] = useState<any>(null), [falhou, setFalhou] = useState(false), [busca, setBusca] = useState(''), [achados, setAchados] = useState<any[] | null>(null), [erro, setErro] = useState(''), [aba, setAba] = useState<'cliente' | 'atendimento'>('cliente');
  // O bloco original só cede lugar quando a ficha 360 mostra os contratos deste mesmo cliente. A chave de promessas não o esconde.
  const caps = useCapacidades(), [contratos360, setContratos360] = useState<Contratos360>('carregando');
  const originais = usaContratosOriginais(!!onJanela, caps.cliente, contratos360, !!d?.customer && d.customer.id === vinculoDe(conv));
  const ficha = onJanela ? <Protegido espera={<p className="py-3 text-z-secundario">Carregando a ficha…</p>} falha={<FichaIndisponivel aoFalhar={() => setContratos360('fora')} />}><IdentificarCliente conversaId={conv.id} telefone={conv.phone} versao={vinculoDe(conv)} /><Cliente360 key={conv.id} alvo={{ conversaId: conv.id }} versao={vinculoDe(conv)} onJanela={onJanela} onContratos={setContratos360} contratosOriginais={originais} /></Protegido> : null;
  const [vez, setVez] = useState(0), ler = () => setVez(v => v + 1);
  useEffect(() => { const c = new AbortController(); setFalhou(false); setD((x: any) => (x?.customer && x.customer.id !== vinculoDe(conv) ? null : x)); // vínculo mudou: some o que era do cliente anterior
    api.get<any>(`/inbox/conversations/${conv.id}/contact`, { signal: c.signal }).then(({ data }) => { if (c.signal.aborted) return; if (data) { setD(data); onHistorico(data.history || []); } else setFalhou(true); }); return () => c.abort(); }, [conv.id, vinculoDe(conv), conv.customer?.id, conv.mode, vez]);
  const procurar = async () => { const n = busca.replace(/\D/g, ''), { data, error } = await api.get<any>(`/legacy-clients/lookup?${n.length === 11 && !busca.includes('(') ? `cpf=${n}` : `phone=${encodeURIComponent(busca || conv.phone || '')}`}`); setErro(error ? lerErro(error) : ''); setAchados(error ? null : data?.matches || []); };
  const vincular = async (customerId: string | null) => {
    if (customerId && !window.confirm('Confirma que este contato é o titular do cadastro? (Confira nome e CPF com o cliente antes.)')) return;
    const { data, error } = await api.post<any>(`/inbox/conversations/${conv.id}/link`, { customerId });
    if (error) { setErro(lerErro(error)); return; }
    onVinculada(data.conversation); setAchados(null); ler();
  };
  const c = d?.customer?.id === vinculoDe(conv) ? d?.customer : null, brl = (v: number) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), FICHA = 'Ficha do contato (GET /inbox/conversations/:id/contact)';
  const semVinculo = (): DaTela => ({
    titulo: 'Sem cliente vinculado', valor: 'Sem vínculo', definicao: 'Esta conversa ainda não foi ligada, por uma pessoa, a um cadastro de cliente.', fonte: FICHA, periodo: 'Posição de agora', aviso: d ? undefined : 'A ficha ainda não carregou ou a consulta falhou. O vínculo pode existir.',
    campos: [['Telefone', fone(conv.phone) || 'Oculto pelo WhatsApp'], ['Cadastro com o mesmo telefone', conv.customer && !conv.customer.confirmed ? conv.customer.name : 'Nenhum indicado'], ['Resultados da busca nesta tela', achados?.length || 0]],
  });
  const dosComprovantes = (): DaTela => ({ titulo: 'Comprovantes pendentes', valor: String(d.pendingReceipts), definicao: 'Comprovantes deste cliente que ainda esperam conferência.', fonte: FICHA, periodo: 'Posição de agora', aviso: 'Só a quantidade chega a esta tela. Para conferir cada um, abra Comprovantes e procure pelo cliente.', rota: { rotulo: 'Abrir comprovantes', para: '/admin/finance-hub?tab=receipts' } });
  const dasContestacoes = (): DaTela => ({
    titulo: 'Contestações abertas', valor: String(c.disputes.length), definicao: 'Contestações deste cliente em aberto, em análise ou aguardando documento.', fonte: FICHA, periodo: 'Posição de agora', aviso: 'O motivo escrito na contestação não é copiado para cá. Veja em Clientes antigos, na parte de contestações.', total: c.disputes.length,
    registros: c.disputes.map((x: any) => ({ id: x.id, titulo: `Contestação final ${String(x.id).slice(-4)}`, situacao: x.status === 'IN_REVIEW' ? 'Em análise' : x.status, soma: 1 })), rota: { rotulo: 'Abrir Clientes antigos', para: '/admin/legacy-clients' },
  });
  const confirmado = !!conv.customer?.confirmed, historico = (d?.history || []) as any[];

  return (
    <div className="flex min-h-0 flex-1 flex-col text-sm">
      <div className="flex min-h-[56px] shrink-0 items-center gap-2 border-b border-z-divisoria pl-4 pr-2"><h2 className="flex-1 text-[15px] font-semibold">Detalhes</h2><Icone label="Fechar detalhes" onClick={onFechar}><X size={20} /></Icone></div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom))' }}>
        <div className="flex flex-col items-center px-4 pb-3 pt-5 text-center"><Avatar c={conv} tamanho={72} /><p className="mt-2 max-w-full break-words text-base font-semibold">{(confirmado && conv.customer?.name) || conv.name || 'Contato'}</p><p className="text-z-secundario">{fone(conv.phone) || 'Número oculto pelo WhatsApp'}</p>
          <p className={`mt-1 text-[13px] ${confirmado ? 'text-sinal-green-400' : 'text-sinal-amber-300'}`}>{confirmado ? 'Cadastro confirmado' : 'Identificação pendente'}</p></div>
        <div role="tablist" aria-label="Detalhes da conversa" className="sticky top-0 z-[1] flex border-b border-z-divisoria bg-z-cartao px-4">{([['cliente', 'Cliente'], ['atendimento', 'Atendimento']] as const).map(([k, n]) => <button key={k} type="button" role="tab" id={`ct-aba-${k}`} aria-selected={aba === k} aria-controls="ct-painel" onClick={() => setAba(k)} className={`ct-alvo flex-1 border-b-2 text-sm ${aba === k ? 'border-acento-ouro font-semibold' : 'border-transparent text-z-secundario hover:text-tinta'}`}>{n}</button>)}</div>
        <div role="tabpanel" id="ct-painel" aria-labelledby={`ct-aba-${aba}`} className="px-4">
          {falhou && <div role="alert" className="py-4"><p className="mb-2">A ficha não carregou.</p><Botao onClick={ler}>Tentar de novo</Botao></div>}
          {aba === 'cliente' ? <>
            {ficha && <div className="space-y-3 py-4">{ficha}</div>}
            {!c ? (d || falhou) && <div {...corpo('admin.central.sem_vinculo', semVinculo)} className="space-y-3 py-4">
              <p className="flex flex-wrap items-center justify-between gap-x-2 font-semibold">Sem cliente vinculado <VerDetalhes chave="admin.central.sem_vinculo" origem={semVinculo} rotulo="Sem cliente vinculado" /></p>
              {conv.customer && !confirmado && <p className="text-sinal-amber-300">Há um cadastro com o mesmo telefone ({conv.customer.name}). O vínculo só vale depois de você conferir.</p>}
              <form onSubmit={e => { e.preventDefault(); void procurar(); }} className="flex gap-1.5"><input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Telefone ou CPF" aria-label="Buscar cadastro por telefone ou CPF" className="ct-campo min-w-0 flex-1" /><Botao type="submit" aria-label="Buscar cadastro"><Search size={16} /></Botao></form>
              {achados?.map(f => <div key={f.id} className="flex items-center justify-between gap-2 border-t border-z-divisoria pt-2"><span className="min-w-0 break-words">{f.name}{f.cpfMasked ? `, ${f.cpfMasked}` : ''}</span><Botao tom="ouro" onClick={() => vincular(f.id)}><Link2 size={14} /> Vincular</Botao></div>)}
              {achados && !achados.length && <p role="status" className="text-z-secundario">Nenhum cadastro encontrado.</p>}
              <a href="#/admin/legacy-clients" className={ligacao}>Cadastrar cliente antigo</a>
              {erro && <p role="alert" className="text-sinal-red-300">{erro}</p>}
            </div> : <>
              <div {...corpo('admin.central.cliente', evento('clientes', c.id, c.name))} className="space-y-2 border-b border-z-divisoria py-4">
                <p className="text-z-secundario">{c.isLegacy ? 'Cliente antigo' : 'Cliente'}, {c.userId ? 'com conta no app' : 'sem conta no app'}, cadastro {c.status === 'ACTIVE' ? 'ativo' : c.status}.</p>
                <div className="flex flex-wrap gap-1.5"><a href={`#/admin/customers?open=${c.id}`} className={ligacao}>Ficha completa <ExternalLink size={13} aria-hidden="true" /></a>{c.isLegacy && <a href="#/admin/legacy-clients" className={ligacao}>Clientes antigos</a>}<Botao tom="limpo" onClick={() => vincular(null)}>Desvincular</Botao><VerDetalhes chave="admin.central.cliente" origem={evento('clientes', c.id, c.name)} rotulo={c.name} /></div>
              </div>
              {originais && <Secao titulo="Contratos" extra={String(c.loans.length)} aberta>{c.loans.length ? c.loans.map((l: any) => <div key={l.id} className="border-t border-z-divisoria py-2 first:border-0 first:pt-0"><a href={`#/admin/contracts?loan=${l.id}`} className="block hover:underline">{l.loanRequest?.profileType || 'Contrato'}{l.isLegacy ? ' (antigo)' : ''}: {l.status === 'ACTIVE' ? `saldo ${brl(l.remainingAmount)}` : l.status === 'COMPLETED' ? 'quitado' : l.status}</a>{l.installments[0] && <span className="block text-[13px] text-z-secundario">Próximo: {new Date(l.installments[0].dueDate).toLocaleDateString('pt-BR')}, {brl(l.installments[0].amount)}{l.installments[0].status === 'AWAITING_CONFIRMATION' ? ', em conferência' : ''}</span>}<VerDetalhes chave="admin.central.contrato" origem={evento('contratos', l.id, `Contrato final ${l.id.slice(-4)}`)} rotulo={`contrato final ${l.id.slice(-4)}`} className="-ml-2" /></div>) : <p className="text-z-secundario">Nenhum contrato.</p>}</Secao>}
              <Secao titulo="Pagamentos e comprovantes" extra={d.pendingReceipts ? `${d.pendingReceipts} a conferir` : undefined}>
                <div className="flex items-center justify-between gap-2"><a href="#/admin/finance-hub?tab=receipts" className="hover:underline">Comprovantes pendentes: <b>{d.pendingReceipts}</b></a><VerDetalhes chave="admin.central.comprovantes" origem={dosComprovantes} rotulo="comprovantes pendentes" /></div>
                <div className="flex items-center justify-between gap-2"><a href="#/admin/legacy-clients" className="hover:underline">Contestações abertas: <b>{c.disputes.length}</b></a><VerDetalhes chave="admin.central.contestacoes" origem={dasContestacoes} rotulo="contestações abertas" /></div>
                <p className="mt-2 text-[13px] text-z-secundario">Pagamentos, quitações e ajustes são feitos só em Contratos e Financeiro, com as confirmações de sempre.</p>
              </Secao>
              <Secao titulo="Preferências de comunicação" extra={c.whatsappOptOut ? 'Não quer receber' : undefined}>
                <div {...cartao('admin.central.comunicacao', () => ({
                  titulo: 'Comunicação', valor: c.whatsappOptOut ? 'Não quer receber' : 'Permitida', definicao: 'Preferências do cliente para receber mensagens da empresa.', fonte: FICHA, periodo: 'Posição de agora', rota: { rotulo: 'Abrir ficha do cliente', para: `/admin/customers?open=${c.id}` },
                  campos: [['WhatsApp', c.whatsappOptOut ? 'Não quer receber' : 'Permitido'], ['Promoções', c.promoOptOut ? 'Não' : 'Sim'], ['Convites', c.inviteOptOut ? 'Não' : 'Sim'], ['Telefone', c.phoneConfirmed ? 'Confirmado' : 'Não confirmado'], ['Suspensa até', c.commSuspendedUntil ? dataHora(c.commSuspendedUntil) : null], ['Motivo da suspensão', c.commSuspendedReason]],
                }))}><p>WhatsApp: {c.whatsappOptOut ? <b className="text-sinal-red-300">não quer receber</b> : 'permitido'}. Promoções: {c.promoOptOut ? 'não' : 'sim'}. Telefone {c.phoneConfirmed ? 'confirmado' : 'não confirmado'}.</p>{c.commSuspendedReason && <p className="text-sinal-amber-300">Suspensa: {c.commSuspendedReason}</p>}<p className="mt-1 text-[13px] text-z-secundario">Para alterar, abra a ficha completa.</p></div>
              </Secao>
            </>}
          </> : <>
            <Secao titulo="Etiquetas" extra={conv.tags?.length ? String(conv.tags.length) : undefined} aberta><EditorDeEtiquetas conv={conv} etiquetas={etiquetas} agir={agir} onMudou={onEtiquetas} avisar={avisar} /></Secao>
            <div className="py-4 empty:hidden"><FichaAtendimento conversaId={conv.id} versao={conv.version} marca={conv.lastMessageAt} /></div>
            {!!historico.length && <Secao titulo="Histórico do atendimento" aberta><div {...cartao('admin.central.historico_atendimento', () => ({
              titulo: 'Histórico do atendimento', valor: `${historico.length} registro(s)`, definicao: 'Ações feitas nesta conversa: assumir, transferir, finalizar e enviar.', fonte: FICHA, periodo: 'Os 15 registros mais recentes', aviso: 'A consulta traz no máximo 15 registros. Ações mais antigas não aparecem aqui.',
              registros: historico.map((h, i) => ({ id: String(i), titulo: ACAO[h.action] || h.action, detalhe: h.userName, quando: h.timestamp })),
            }))}><ol className="space-y-2">{historico.map((h, i) => <li key={i} className="text-[13px]"><span className="block">{h.userName} {ACAO[h.action] || h.action}</span><span className="text-z-secundario">{dataHora(h.timestamp)}</span></li>)}</ol></div></Secao>}
          </>}
        </div>
      </div>
    </div>
  );
}
