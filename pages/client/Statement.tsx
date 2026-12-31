import React, { useState } from 'react';
import { ArrowDownLeft, Download, FileText, Loader2 } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Abas, acaoTexto, Cabecalho, caixa, Estado, foco, Selo } from '../../components/conta/ui';
import { useToast } from '../../components/Toast';
import { apiService } from '../../services/apiService';
import { baixarExtrato } from '../../services/extratoPdf';
import { dataBR, dinheiro, Extrato, Historico, hoje, useConsulta, useEscondido } from '../../services/conta';

const ABAS = [['pagamentos', 'Pagamentos'], ['historico', 'Meu histórico']] as const;
const TIPOS = [['TODOS', 'Tudo'], ['PAGAMENTO', 'Pagamentos'], ['QUITACAO', 'Contratos concluídos'], ['CONTRATO', 'Contratos iniciados'], ['CADASTRO', 'Cadastro']] as const;
const campo = `min-h-[44px] w-full rounded-lg border border-z-campo-700 bg-base-campo px-3 text-base text-tinta outline-none focus:border-acento-foco`;

/** Pagamentos confirmados da própria conta. O caixa da empresa não passa por aqui. */
export const Statement: React.FC = () => {
  const [params, setParams] = useSearchParams(), aba = params.get('aba') === 'historico' ? 'historico' : 'pagamentos';
  return (
    <div data-tb-ctx={`cliente.extrato.${aba}`} data-ui="statement" className="min-h-screen bg-base-fundo p-6 pb-24 font-sans text-tinta"><div className="mx-auto max-w-xl">
      <div data-tb-tour="cliente.extrato.topo"><Cabecalho titulo={aba === 'historico' ? 'Meu histórico' : 'Pagamentos confirmados'} /></div>
      <div data-tb-tour="cliente.extrato.abas"><Abas rotulo="Extrato e histórico" abas={ABAS} atual={aba} onTrocar={a => setParams(a === 'historico' ? { aba: a } : {}, { replace: true })} /></div>
      {aba === 'historico' ? <MeuHistorico /> : <Pagamentos />}
    </div></div>
  );
};

function Pagamentos() {
  const oculto = useEscondido(), navigate = useNavigate(), { addToast } = useToast(), [de, setDe] = useState(''), [ate, setAte] = useState(''), [gerando, setGerando] = useState(false);
  const invalido = !!de && !!ate && ate < de, c = useConsulta<Extrato>(invalido ? null : `/extrato${de || ate ? `?${new URLSearchParams({ ...(de && { de }), ...(ate && { ate }) })}` : ''}`), d = c.dados;
  const semVinculo = c.erro?.codigo === 'SEM_VINCULO', periodo = d && (d.de || d.ate ? `${d.de ? `de ${dataBR(d.de)}` : 'do início'} ${d.ate ? `até ${dataBR(d.ate)}` : 'até hoje'}` : d.primeiroRegistro ? `de ${dataBR(d.primeiroRegistro)} até hoje` : '');
  const baixar = async () => {
    if (!d || gerando) return; setGerando(true);
    try { await baixarExtrato(d, apiService.auth.getUser()?.name || '', periodo || ''); addToast('Extrato em PDF baixado.', 'success'); }
    catch { addToast('Não foi possível gerar o PDF. Tente novamente.', 'error'); } finally { setGerando(false); }
  };
  return (
    <>
      <fieldset data-tb-tour="cliente.extrato.periodo" className="mb-4 grid grid-cols-2 gap-3"><legend className="mb-2 text-sm font-semibold text-z-tinta-200">Período</legend>
        <label className="text-xs text-z-secundario">De<input type="date" value={de} max={ate || hoje()} onChange={e => setDe(e.target.value)} className={`${campo} mt-1`} /></label>
        <label className="text-xs text-z-secundario">Até<input type="date" value={ate} max={hoje()} onChange={e => setAte(e.target.value)} className={`${campo} mt-1`} /></label>
        {(de || ate) && <button type="button" onClick={() => { setDe(''); setAte(''); }} className={`${acaoTexto} col-span-2 justify-self-start`}>Limpar período</button>}
      </fieldset>
      {invalido && <p role="alert" className="text-sm text-sinal-red-300">A data final vem antes da inicial.</p>}
      {semVinculo ? <div className={`${caixa} p-5 text-sm`}><p className="font-semibold">Sua conta ainda não está ligada a um cadastro.</p><p className="mt-1 text-z-secundario">Sem essa ligação não há pagamentos para mostrar. Se você já era cliente, peça o link de ativação para a equipe.</p><Link to="/client/help?novo=1&assunto=ativacao" className={acaoTexto}>Falar com a equipe</Link></div>
        : !invalido && <Estado c={c} vazio={x => !x.itens.length} textoVazio={<div data-tb-tour="cliente.extrato.vazio"><FileText size={44} className="mx-auto mb-3 opacity-50" aria-hidden="true" /><p>{d?.existeForaDoPeriodo ? 'Nenhum pagamento confirmado neste período.' : 'Nenhum pagamento confirmado até agora.'}</p></div>}>{x => <>
          <div className={`${caixa} mb-4 flex flex-wrap items-center justify-between gap-3 p-4`}>
            <div><p className="text-xs text-z-secundario">Total confirmado {periodo}</p><p className="text-xl font-bold tabular-nums">{dinheiro(x.totalCentavos, oculto)}</p>{x.semValor > 0 && <p className="mt-1 text-xs text-z-secundario">{x.semValor} {x.semValor === 1 ? 'pagamento não tem' : 'pagamentos não têm'} valor registrado e não {x.semValor === 1 ? 'entra' : 'entram'} na soma.</p>}</div>
            <button type="button" onClick={baixar} disabled={gerando} aria-busy={gerando} className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-z-apoio px-4 text-sm font-semibold hover:bg-z-trilho disabled:opacity-60 ${foco}`}>{gerando ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />} Baixar PDF</button>
          </div>
          <ul data-tb-tour="cliente.extrato.itens" className="space-y-3">{x.itens.map(p => (
            <li key={p.id} className={`${caixa} flex items-center justify-between gap-3 p-4`}>
              <div className="flex min-w-0 items-center gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-sinal-green-800 bg-sinal-green-900/20 text-sinal-green-400"><ArrowDownLeft size={18} aria-hidden="true" /></span>
                <div className="min-w-0"><p className="text-sm font-bold">{p.descricao}</p><p className="text-xs text-z-secundario">{dataBR(p.dia)}, {p.produto}, contrato final {p.contratoFinal}</p>{p.reciboId && <button type="button" onClick={() => navigate(`/client/documents?item=${p.reciboId}`)} className={`${acaoTexto} text-xs`}>Ver recibo</button>}</div></div>
              <div className="shrink-0 text-right"><p className="text-sm font-bold tabular-nums">{dinheiro(p.valorCentavos, oculto)}</p><Selo tom="ok">Confirmado</Selo></div>
            </li>))}</ul>
          <p className="mt-4 text-xs text-z-secundario">Mostra os pagamentos com baixa registrada no sistema{x.primeiroRegistro ? `, desde ${dataBR(x.primeiroRegistro)}` : ''}. Comprovante enviado e promessa não contam como pagamento.</p>
        </>}</Estado>}
    </>
  );
}

function MeuHistorico() {
  const oculto = useEscondido(), c = useConsulta<Historico>('/historico'), [tipo, setTipo] = useState<typeof TIPOS[number][0]>('TODOS'), [ano, setAno] = useState('');
  if (c.erro?.codigo === 'SEM_VINCULO') return <p className="text-sm text-z-secundario">Sua conta ainda não está ligada a um cadastro. Sem essa ligação não há histórico para mostrar.</p>;
  return <Estado c={c}>{h => {
    const anos = [...new Set(h.eventos.map(e => e.dia.slice(0, 4)))], itens = h.eventos.filter(e => (tipo === 'TODOS' || e.tipo === tipo) && (!ano || e.dia.startsWith(ano)));
    return <>
      <dl data-tb-tour="cliente.extrato.historico" className={`${caixa} mb-4 grid grid-cols-2 gap-4 p-4 text-sm`}>
        <div><dt className="text-xs text-z-secundario">Cliente desde</dt><dd className="font-bold">{dataBR(h.clienteDesde)}</dd></div><div><dt className="text-xs text-z-secundario">Conta no aplicativo desde</dt><dd className="font-bold">{dataBR(h.contaDesde)}</dd></div>
        <div><dt className="text-xs text-z-secundario">Contratos concluídos</dt><dd className="font-bold">{h.concluidos}</dd></div><div><dt className="text-xs text-z-secundario">Pagamentos confirmados</dt><dd className="font-bold">{h.pagamentos}</dd></div>
      </dl>
      {(h.periodoIncompleto || h.relacionamentoAnterior) && <p className="mb-4 text-xs text-z-secundario">{h.periodoIncompleto ? `Parte do seu histórico é de antes do sistema. Os pagamentos item a item aparecem ${h.primeiroPagamento ? `a partir de ${dataBR(h.primeiroPagamento)}` : 'só a partir do registro no sistema'}.` : 'Você já era cliente antes de criar a conta no aplicativo.'}</p>}
      <div className="mb-4 grid grid-cols-2 gap-3"><label className="text-xs text-z-secundario">Mostrar<select value={tipo} onChange={e => setTipo(e.target.value as any)} className={`${campo} mt-1`}>{TIPOS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label><label className="text-xs text-z-secundario">Ano<select value={ano} onChange={e => setAno(e.target.value)} className={`${campo} mt-1`}><option value="">Todos</option>{anos.map(a => <option key={a}>{a}</option>)}</select></label></div>
      {itens.length ? <ol className="space-y-2">{itens.map(e => <li key={e.id} className={`${caixa} flex items-center justify-between gap-3 p-4 text-sm`}><div className="min-w-0"><p className="font-bold">{e.titulo}</p><p className="text-xs text-z-secundario">{dataBR(e.dia)}{e.detalhe ? `, ${e.detalhe}` : ''}</p>{e.destino && <Link to={e.destino} className={`${acaoTexto} text-xs`}>{e.destino.includes('item=') ? 'Ver recibo' : 'Ver contrato'}</Link>}</div>{e.tipo === 'PAGAMENTO' && <span className="shrink-0 font-semibold tabular-nums">{dinheiro(e.valorCentavos, oculto)}</span>}</li>)}</ol> : <p className="py-8 text-center text-sm text-z-secundario">Nada com esses filtros.</p>}
    </>;
  }}</Estado>;
}
