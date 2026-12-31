import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../services/apiClient';
import { lerErro, momento, novaChave } from '../../../services/operacao360';
import { Aviso, Botao, campo, Campo, Janela } from './Janela';

type Item = { id: string; nome: string; cpf: string | null; telefone: string | null; email: string | null; desde: string; atual: boolean; principal: boolean; prova: string | null; provaRotulo: string; contratos: { vigentes: number; cancelados: number; concluidos: number }; fatos: string[] };
type Decisao = { id: string; cadastroId: string; decisao: 'CONFIRMADO' | 'RECUSADO'; principal: boolean; motivo: string; por: string; em: string; desfeita: { em: string; por: string } | null };
type Dados = { aplica: false } | { aplica: true; marca: string; aConferir: number; itens: Item[]; historico: Decisao[] };
type Pedido = { cadastro: Item; decisao: 'CONFIRMADO' | 'RECUSADO' } | { desfazer: Decisao };

/** Só aparece quando a mesma conta tem mais de um cadastro. A decisão diz o que a conta pode ver; não une, apaga nem transfere nada. */
export function VinculoDaConta({ clienteId, onMudou }: { clienteId: string; onMudou?: () => void }) {
  const [d, setD] = useState<Dados | null>(null), [erro, setErro] = useState(''), [pedido, setPedido] = useState<Pedido | null>(null);
  const [motivo, setMotivo] = useState(''), [principal, setPrincipal] = useState(false), [ocupado, setOcupado] = useState(false), [falha, setFalha] = useState(''), chave = useRef(''), vivo = useRef(true);
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  const ler = useCallback(async () => { const { data, error } = await api.post<Dados>(`/operacao/clientes/${clienteId}/vinculo`, {}); if (!vivo.current) return; if (data) { setD(data); setErro(''); } else setErro(lerErro(error).mensagem); }, [clienteId]);
  useEffect(() => { ler(); }, [ler]);
  const abrir = (p: Pedido) => { chave.current = novaChave(); setMotivo(''); setPrincipal(false); setFalha(''); setPedido(p); };
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault(); if (!pedido || !d || !d.aplica || ocupado) return; setOcupado(true); setFalha('');
    const { data, error } = 'desfazer' in pedido ? await api.post<Dados>(`/operacao/clientes/${clienteId}/vinculo/desfazer`, { decisaoId: pedido.desfazer.id, motivo })
      : await api.post<Dados>(`/operacao/clientes/${clienteId}/vinculo/decidir`, { cadastroId: pedido.cadastro.id, decisao: pedido.decisao, principal, motivo, marca: d.marca, chave: chave.current });
    if (!vivo.current) return; setOcupado(false);
    if (data) { setD(data); setPedido(null); onMudou?.(); return; }
    const x = lerErro(error); setFalha(x.mensagem); if (x.codigo === 'DADOS_MUDARAM' || x.codigo === 'JA_DESFEITA') ler();
  };
  if (erro && !d) return <Aviso tom="erro">Vínculo da conta: {erro} <button type="button" onClick={ler} className="min-h-[36px] font-semibold underline">Tentar de novo</button></Aviso>;
  if (!d || !d.aplica) return null;
  const nome = (id: string) => d.itens.find(i => i.id === id)?.nome || 'Cadastro';
  return (
    <section data-tb-tour="admin.cliente360.vinculo" aria-label="Vínculo da conta" className="rounded-xl border border-sinal-amber-700/50 p-3 text-sm">
      <h4 className="font-semibold text-tinta">Vínculo da conta</h4>
      <p className="mt-1 text-z-secundario">Esta conta do aplicativo está ligada a {d.itens.length} cadastros. {d.aConferir ? `${d.aConferir} sem prova de titularidade: a pessoa não vê o que é dele até a equipe decidir.` : 'Todos já foram conferidos.'}</p>
      <ul className="mt-3 space-y-2">{d.itens.map(i => (
        <li key={i.id} className="rounded-lg bg-base-poco p-3">
          <p className="break-words font-semibold text-tinta">{i.nome}{i.atual && <span className="font-normal text-z-secundario"> · esta ficha</span>}</p>
          <p className={i.prova && i.prova !== 'RECUSADO' ? 'text-sinal-green-300' : 'text-sinal-amber-200'}>{i.provaRotulo}{i.principal ? ' · principal' : ''}</p>
          <p className="text-z-secundario">{[i.cpf && `CPF ${i.cpf}`, i.telefone, i.email].filter(Boolean).join(' · ') || 'Sem contato registrado'}</p>
          <p className="text-z-secundario">{i.contratos.vigentes} contrato(s) vigente(s), {i.contratos.cancelados} cancelado(s), {i.contratos.concluidos} concluído(s)</p>
          <ul className="mt-1 list-disc pl-5 text-z-tinta-300">{i.fatos.map(f => <li key={f}>{f}</li>)}</ul>
          <div className="mt-2 flex flex-wrap gap-2"><Botao onClick={() => abrir({ cadastro: i, decisao: 'CONFIRMADO' })}>É desta pessoa</Botao><Botao onClick={() => abrir({ cadastro: i, decisao: 'RECUSADO' })}>Não é desta pessoa</Botao></div>
        </li>))}</ul>
      {d.historico.length > 0 && <details className="mt-2"><summary className="min-h-[40px] cursor-pointer py-2 text-z-secundario">Decisões registradas ({d.historico.length})</summary><ul className="space-y-2">{d.historico.map(h => (
        <li key={h.id} className="rounded-lg bg-base-poco p-2.5"><p className="font-semibold">{nome(h.cadastroId)}: {h.decisao === 'CONFIRMADO' ? 'confirmado' : 'recusado'}{h.principal ? ', principal' : ''}</p><p className="break-words text-z-tinta-300">{h.motivo}</p><p className="text-xs text-z-secundario">{h.por}, {momento(h.em)}{h.desfeita ? `. Deixou de valer em ${momento(h.desfeita.em)}, por ${h.desfeita.por}` : ''}</p>
          {!h.desfeita && <Botao className="mt-1" onClick={() => abrir({ desfazer: h })}>Desfazer</Botao>}</li>))}</ul></details>}
      {pedido && <Janela titulo={'desfazer' in pedido ? 'Desfazer decisão' : pedido.decisao === 'CONFIRMADO' ? 'Confirmar cadastro' : 'Recusar cadastro'} onFechar={() => setPedido(null)}>
        <form onSubmit={salvar} className="space-y-4">
          <p className="text-sm text-z-tinta-200">{'desfazer' in pedido ? 'A conta volta a ver só o que tinha prova antes desta decisão.' : pedido.decisao === 'CONFIRMADO' ? `A pessoa passa a ver no aplicativo os contratos e documentos de ${pedido.cadastro.nome}.` : `A pessoa deixa de ver no aplicativo o que é de ${pedido.cadastro.nome}.`} Nenhum cadastro, contrato ou dívida é unido, apagado ou transferido.</p>
          {!('desfazer' in pedido) && pedido.decisao === 'CONFIRMADO' && <label className="flex min-h-[44px] items-center gap-3 text-sm"><input type="checkbox" checked={principal} onChange={e => setPrincipal(e.target.checked)} className="h-5 w-5 accent-acento" />Usar como cadastro principal da conta</label>}
          <Campo rotulo="Motivo e documento conferido" ajuda="Não escreva número de documento, senha ou dado bancário."><textarea required minLength={10} maxLength={500} value={motivo} onChange={e => setMotivo(e.target.value)} className={`${campo} min-h-[96px] py-2`} /></Campo>
          {falha && <Aviso tom="erro">{falha}</Aviso>}
          <div className="flex flex-wrap justify-end gap-2"><Botao onClick={() => setPedido(null)}>Voltar</Botao><button type="submit" disabled={ocupado || motivo.trim().length < 10} className="min-h-[44px] rounded-lg bg-acento px-4 text-sm font-semibold text-base-sobre-destaque disabled:opacity-50">{ocupado ? 'Registrando' : 'Registrar decisão'}</button></div>
        </form></Janela>}
    </section>
  );
}
