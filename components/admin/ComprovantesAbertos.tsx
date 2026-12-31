import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { api } from '../../services/apiClient';
import { lerErro, momento, novaChave, reais } from '../../services/operacao360';
import { useToast } from '../Toast';
import { corpo, evento, type DaTela } from './investigacao/loja';
import { VerDetalhes } from './investigacao/Investigacao';
import { Aviso, Botao, campo, Campo, Janela } from './operacao/Janela';

/** Comprovantes pendentes de parcela que ainda não foi paga. A baixa continua saindo só pela confirmação da InfinitePay, no valor exato. */
type Conferencia = { id: string; resultado: string; motivo: string; final: string | null; por: string; em: string };
type Item = {
  id: string; referencia: string; recebidoEm: string; recebidoDia: string; classe: string; motivo: string; cliente: string; clienteId: string; contratoId: string; contratoFinal: string; contratoStatus: string; modalidade: string; natureza: string;
  parcelaId: string; parcelaStatus: string; vencimento: string; valorParcelaCentavos: number; informadoCentavos: number | null; exigidoCentavos: number | null; avisos: string[]; conferencias: Conferencia[]; receiptUrl: string;
};
const CLASSE: Record<string, string> = { DIVERGENCIA_CONTRATO: 'Titular diferente', EM_CONFERENCIA: 'Pagamento em conferência', PROVEDOR_CONFIRMOU: 'Confirmado pela InfinitePay', POSSIVEL_DUPLICIDADE: 'Possível duplicidade', SEM_VALOR: 'Sem valor informado', DIVERGENCIA_VALOR: 'Valor divergente', SEM_REFERENCIA: 'Sem referência oficial', AGUARDA_CONFIRMACAO: 'Aguarda confirmação' };
const RESULTADO: Record<string, string> = { CREDITO_LOCALIZADO: 'Crédito localizado no extrato', CREDITO_NAO_LOCALIZADO: 'Crédito não localizado', AGUARDA_PROVA: 'Falta prova do pagamento', VALOR_DIVERGENTE: 'Valor diferente do exigido' };
const PARCELA: Record<string, string> = { OPEN: 'Em aberto', LATE: 'Em atraso', AWAITING_CONFIRMATION: 'Em conferência', CANCELLED: 'Cancelada' };
const CONTRATO: Record<string, string> = { ACTIVE: 'ativo', DEFAULT: 'inadimplente', APPROVED: 'aprovado', PAID: 'quitado', COMPLETED: 'quitado', CANCELLED: 'cancelado', PAUSED: 'pausado' };
const dia = (s: string) => new Date(s).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

export const ComprovantesAbertos: React.FC = () => {
  const { addToast } = useToast();
  const [itens, setItens] = useState<Item[] | null>(null), [erro, setErro] = useState(''), [filtro, setFiltro] = useState('ALL'), [de, setDe] = useState(''), [ate, setAte] = useState(''), [ocupado, setOcupado] = useState('');
  const [janela, setJanela] = useState<{ tipo: 'conferir' | 'anotar' | 'rejeitar'; item: Item } | null>(null), [resultado, setResultado] = useState(''), [motivo, setMotivo] = useState(''), [final, setFinal] = useState(''), [falha, setFalha] = useState(''), chave = useRef('');
  const ler = useCallback(async () => { setErro(''); const { data, error } = await api.get<{ items: Item[] }>('/payment-receipts/abertos'); if (data) setItens(data.items || []); else setErro(lerErro(error).mensagem); }, []);
  useEffect(() => { ler(); }, [ler]);
  const noPeriodo = useMemo(() => (itens || []).filter(i => (!de || i.recebidoDia >= de) && (!ate || i.recebidoDia <= ate)), [itens, de, ate]), visiveis = noPeriodo.filter(i => filtro === 'ALL' || i.classe === filtro);
  const abrir = (tipo: 'conferir' | 'anotar' | 'rejeitar', item: Item) => { chave.current = novaChave(); setResultado(''); setMotivo(''); setFinal(''); setFalha(''); setJanela({ tipo, item }); };
  const confirmar = async (e: React.FormEvent) => {
    e.preventDefault(); if (!janela || ocupado) return; const { tipo, item } = janela; setOcupado(item.id); setFalha('');
    const { data, error } = tipo === 'conferir' ? await api.put<any>(`/payment-receipts/${item.id}/approve`, {}) : tipo === 'rejeitar' ? await api.put<any>(`/payment-receipts/${item.id}/reject`, { notes: motivo.trim() }) : await api.post<any>(`/payment-receipts/${item.id}/conferencia`, { resultado, motivo, final, chave: chave.current });
    setOcupado(''); if (!data) { setFalha(lerErro(error).mensagem); if (tipo === 'conferir') ler(); return; }
    setJanela(null); addToast(tipo === 'conferir' ? 'Pagamento confirmado pela InfinitePay e baixado.' : tipo === 'rejeitar' ? 'Comprovante rejeitado. O cliente foi avisado.' : 'Conferência registrada. Nada foi baixado.', 'success'); ler();
  };
  if (erro && !itens) return <Aviso tom="erro">{erro} <button type="button" onClick={ler} className="min-h-[36px] font-semibold underline">Tentar de novo</button></Aviso>;
  if (!itens) return <p role="status" className="p-6 text-z-secundario">Carregando comprovantes em aberto</p>;
  const classes = Object.keys(CLASSE).filter(k => noPeriodo.some(i => i.classe === k));
  const lista = (): DaTela => ({
    titulo: filtro === 'ALL' ? 'Comprovantes em aberto' : CLASSE[filtro], valor: String(visiveis.length), definicao: 'Comprovantes ainda pendentes de parcelas que não estão pagas.', fonte: 'Conferência de comprovantes (GET /payment-receipts/abertos)', periodo: de || ate ? 'Recebidos no período escolhido' : 'Todos os recebidos', total: visiveis.length,
    registros: visiveis.map(i => ({ id: i.id, titulo: i.cliente || 'Sem nome', detalhe: `${CLASSE[i.classe]}. ${i.motivo}`, quando: i.recebidoEm, valor: reais(i.informadoCentavos) || 'Sem valor', soma: 1, evento: { familia: 'comprovantes' as const, id: i.id } })),
  });
  return (
    <section className="space-y-4" aria-label="Comprovantes em aberto">
      <Aviso>Comprovantes de parcelas que ainda não constam como pagas. O arquivo não prova o recebimento: a baixa só sai quando a InfinitePay confirma o valor exato. Nenhum item é resolvido pela idade.</Aviso>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-z-secundario">Recebido de<input type="date" value={de} onChange={e => setDe(e.target.value)} className={`${campo} mt-1`} /></label>
        <label className="text-xs text-z-secundario">até<input type="date" value={ate} onChange={e => setAte(e.target.value)} className={`${campo} mt-1`} /></label>
        <label className="text-xs text-z-secundario">Situação<select value={filtro} onChange={e => setFiltro(e.target.value)} className={`${campo} mt-1`}><option value="ALL">Todos ({noPeriodo.length})</option>{classes.map(k => <option key={k} value={k}>{CLASSE[k]} ({noPeriodo.filter(i => i.classe === k).length})</option>)}</select></label>
        <button type="button" onClick={ler} aria-label="Atualizar" className="flex h-11 w-11 items-center justify-center rounded-lg border border-z-divisoria bg-z-cartao text-z-tinta-300"><RefreshCw size={16} /></button>
        <VerDetalhes chave="admin.conciliacao.filtro" origem={lista} rotulo="comprovantes em aberto" />
      </div>
      {erro && <Aviso tom="erro">{erro} A lista abaixo é a da última leitura.</Aviso>}
      {!visiveis.length ? <p className="p-6 text-center text-z-secundario">Nenhum comprovante em aberto neste filtro.</p> : <ul data-tb-tour="admin.conciliacao.abertos.lista" className="space-y-2">{visiveis.map(i => (
        <li key={i.id} {...corpo('admin.conciliacao.comprovante', evento('comprovantes', i.id, i.cliente))} className="rounded-xl border border-z-divisoria bg-z-poco-suave p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2"><p className="break-words font-bold text-tinta">{i.cliente || 'Sem nome'}</p><span className="rounded-full bg-z-apoio px-2 py-0.5 text-xs text-acento-ouro">{CLASSE[i.classe] || i.classe}</span></div>
          <p className="mt-1 text-z-secundario">{i.motivo}</p>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">{[['Referência', i.referencia], ['Recebido em', momento(i.recebidoEm)], ['Parcela', `${dia(i.vencimento)}, ${(PARCELA[i.parcelaStatus] || i.parcelaStatus).toLowerCase()}`], ['Contrato', `Final ${i.contratoFinal}, ${CONTRATO[i.contratoStatus] || i.contratoStatus.toLowerCase()}`], ['Valor informado', reais(i.informadoCentavos) || 'Não informado'], ['Exigido no dia do envio', reais(i.exigidoCentavos) || 'Não reconstruído'], ['Valor da parcela', reais(i.valorParcelaCentavos) || ''], ['Tipo', i.natureza === 'JUROS' ? 'Juros' : 'Parcela']].map(([t, v]) => <div key={t}><dt className="text-xs text-z-secundario">{t}</dt><dd className="font-semibold text-tinta">{v}</dd></div>)}</dl>
          {i.avisos.map(a => <p key={a} className="mt-1 text-sinal-amber-200">{a}</p>)}
          {i.conferencias.length > 0 && <details className="mt-2"><summary className="min-h-[40px] cursor-pointer py-2 text-z-secundario">Conferências da equipe ({i.conferencias.length})</summary><ul className="space-y-1">{i.conferencias.map(c => <li key={c.id} className="rounded-lg bg-base-poco p-2"><p className="font-semibold">{RESULTADO[c.resultado] || c.resultado}{c.final ? `, final ${c.final}` : ''}</p><p className="break-words">{c.motivo}</p><p className="text-xs text-z-secundario">{c.por}, {momento(c.em)}</p></li>)}</ul></details>}
          <div className="mt-3 flex flex-wrap gap-2">
            {i.receiptUrl && <a href={i.receiptUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-z-apoio px-3 text-sm text-z-tinta-100"><ExternalLink size={14} /> Ver comprovante</a>}
            <a href={`#/admin/contracts?loan=${i.contratoId}`} className="inline-flex min-h-[44px] items-center rounded-lg bg-z-apoio px-3 text-sm text-z-tinta-100">Abrir contrato</a>
            <Botao tom="dourado" disabled={!!ocupado} onClick={() => abrir('conferir', i)}>Conferir na InfinitePay</Botao><Botao disabled={!!ocupado} onClick={() => abrir('anotar', i)}>Registrar conferência</Botao><Botao disabled={!!ocupado} onClick={() => abrir('rejeitar', i)}>Rejeitar</Botao>
            <VerDetalhes chave="admin.conciliacao.comprovante" origem={evento('comprovantes', i.id, i.cliente)} rotulo={`comprovante de ${i.cliente || 'cliente sem nome'}`} />
          </div>
        </li>))}</ul>}
      {janela && <Janela titulo={janela.tipo === 'conferir' ? 'Conferir na InfinitePay' : janela.tipo === 'anotar' ? 'Registrar conferência' : 'Rejeitar comprovante'} onFechar={() => setJanela(null)}>
        <form onSubmit={confirmar} className="space-y-4">
          <p className="text-sm text-z-tinta-200">{janela.item.cliente}, comprovante {janela.item.referencia}, {reais(janela.item.informadoCentavos) || 'sem valor informado'}.</p>
          {janela.tipo === 'conferir' && <p className="text-sm">O sistema consulta as cobranças online deste contrato. Se houver pagamento confirmado no valor exato, a baixa oficial é feita. Sem confirmação, nada muda.</p>}
          {janela.tipo === 'anotar' && <><p className="text-sm">Fica registrado para a equipe. Não dá baixa e não avisa o cliente.</p>
            <Campo rotulo="Resultado"><select required value={resultado} onChange={e => setResultado(e.target.value)} className={campo}><option value="">Escolha</option>{Object.entries(RESULTADO).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></Campo>
            {resultado === 'CREDITO_LOCALIZADO' && <Campo rotulo="Final da referência no extrato" ajuda="Só os últimos 4 a 8 caracteres."><input required minLength={4} maxLength={8} value={final} onChange={e => setFinal(e.target.value)} className={campo} autoComplete="off" /></Campo>}</>}
          {janela.tipo === 'rejeitar' && <p className="text-sm text-sinal-amber-200">O cliente será avisado por WhatsApp, e-mail e aplicativo, com o motivo abaixo.</p>}
          {janela.tipo !== 'conferir' && <Campo rotulo={janela.tipo === 'rejeitar' ? 'Motivo enviado ao cliente' : 'O que foi conferido'}><textarea required minLength={10} maxLength={500} value={motivo} onChange={e => setMotivo(e.target.value)} className={`${campo} min-h-[96px] py-2`} /></Campo>}
          {falha && <Aviso tom="erro">{falha}</Aviso>}
          <div className="flex flex-wrap justify-end gap-2"><Botao onClick={() => setJanela(null)}>Voltar</Botao><button type="submit" disabled={!!ocupado || (janela.tipo !== 'conferir' && motivo.trim().length < 10)} className={`min-h-[44px] rounded-lg px-4 text-sm font-semibold disabled:opacity-50 ${janela.tipo === 'rejeitar' ? 'bg-sinal-red-800 text-tinta' : 'bg-acento text-base-sobre-destaque'}`}>{ocupado ? 'Aguarde' : janela.tipo === 'conferir' ? 'Consultar agora' : janela.tipo === 'anotar' ? 'Registrar' : 'Rejeitar e avisar'}</button></div>
        </form></Janela>}
    </section>
  );
};
