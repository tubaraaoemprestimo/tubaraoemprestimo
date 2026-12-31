import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Award, Download, Eye, FileCheck, FileText, Receipt, Search, Upload } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { Abas, acaoTexto, Cabecalho, caixa, Estado, foco, Selo, Tom } from '../../components/conta/ui';
import { Aviso, Botao, Janela } from '../../components/admin/operacao/Janela';
import { useToast } from '../../components/Toast';
import { apiService } from '../../services/apiService';
import { dinheiro, Documento, quando, useConsulta, useEscondido } from '../../services/conta';
import { abrirPrivado, linkNovo } from '../../services/documentosConta';

/** Aba da tela e o que ela mostra. Os nomes antigos continuam para os guias e atalhos já existentes. */
const ABAS = [['all', 'Todos'], ['contracts', 'Contratos'], ['receipts', 'Recibos'], ['comprovantes', 'Comprovantes enviados'], ['enviados', 'Documentos enviados']] as const;
type Aba = typeof ABAS[number][0];
const DA_ABA: Record<Aba, Documento['categoria'][] | null> = { all: null, contracts: ['CONTRATO'], receipts: ['RECIBO', 'QUITACAO', 'TRANSFERENCIA'], comprovantes: ['COMPROVANTE'], enviados: ['ENVIADO'] };
const PEDIDA: Record<string, Aba> = { contratos: 'contracts', recibos: 'receipts', comprovantes: 'comprovantes', enviados: 'enviados' };
const CATEGORIA: Record<Documento['categoria'], { nome: string; icone: React.ComponentType<any> }> = { CONTRATO: { nome: 'Contrato', icone: FileText }, RECIBO: { nome: 'Recibo de pagamento confirmado', icone: Receipt }, QUITACAO: { nome: 'Declaração de quitação', icone: Award }, COMPROVANTE: { nome: 'Comprovante que você enviou', icone: Upload }, TRANSFERENCIA: { nome: 'Transferência feita pela empresa', icone: ArrowRightLeft }, ENVIADO: { nome: 'Documento que você enviou', icone: FileCheck } };
const tom = (s: string): Tom => (/Recusad/.test(s) ? 'erro' : /aguardando|análise/i.test(s) ? 'atencao' : /Aprovado|Confirmado/.test(s) ? 'ok' : 'neutro');
const campo = 'min-h-[44px] w-full rounded-lg border border-z-campo-700 bg-base-campo px-3 text-base text-tinta outline-none focus:border-acento-foco';
const limpo = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const MyDocuments: React.FC = () => {
  const [params, setParams] = useSearchParams(), item = params.get('item'), [aba, setAba] = useState<Aba>(PEDIDA[params.get('aba') || ''] || 'all'), [q, setQ] = useState(''), [contrato, setContrato] = useState(''), [situacao, setSituacao] = useState(''), [vendo, setVendo] = useState<Documento | null>(null);
  const c = useConsulta<{ itens: Documento[] }>('/documentos'), oculto = useEscondido(), { addToast } = useToast(), docs = c.dados?.itens || [], alvo = useRef<HTMLLIElement>(null);
  const contratos = useMemo(() => [...new Map(docs.filter(d => d.contratoId).map(d => [d.contratoId!, d.contratoFinal!])).entries()], [docs]), situacoes = useMemo(() => [...new Set(docs.map(d => d.situacao))].sort(), [docs]);
  const lista = docs.filter(d => (!DA_ABA[aba] || DA_ABA[aba]!.includes(d.categoria)) && (!contrato || d.contratoId === contrato) && (!situacao || d.situacao === situacao) && (!q || limpo(`${d.titulo} ${CATEGORIA[d.categoria].nome} ${d.contratoFinal || ''}`).includes(limpo(q))));
  // Chegou por um atalho: mostra o item certo, mesmo que o filtro atual o escondesse.
  useEffect(() => { if (!item || !c.dados) return; const d = docs.find(x => x.id === item); if (d && !lista.includes(d)) { setAba('all'); setQ(''); setContrato(''); setSituacao(''); } alvo.current?.scrollIntoView({ block: 'center' }); }, [item, c.dados, aba]);
  const conta = (k: Documento['categoria']) => docs.filter(d => d.categoria === k).length;
  const abrir = async (d: Documento) => { if (d.abrir?.tipo === 'ARQUIVO') { if (!(await abrirPrivado(d.abrir.url))) addToast('Não foi possível abrir agora. Tente novamente.', 'error'); } else setVendo(d); };
  const baixar = async (d: Documento) => { const url = d.abrir?.tipo === 'ARQUIVO' ? await linkNovo(d.abrir.url) : null; if (!url) { addToast('Não foi possível baixar agora. Tente novamente.', 'error'); return; } const a = document.createElement('a'); a.href = url; a.download = ''; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); };
  return (
    <div data-tb-ctx={`cliente.documentos.${aba}`} data-ui="documents" className="min-h-screen bg-base-fundo p-4 pb-32 text-tinta md:p-8">
      <Cabecalho titulo="Meus Documentos" />
      <div data-tb-tour="cliente.documentos.totais" data-ui="doc-stats" className="mb-6 grid grid-cols-3 gap-4">
        {([['CONTRATO', 'Contratos', 'text-acento-marca'], ['RECIBO', 'Recibos', 'text-sinal-blue-400'], ['QUITACAO', 'Quitações', 'text-sinal-green-400']] as const).map(([k, nome, cor]) => { const Icone = CATEGORIA[k].icone; return <div key={k} className="rounded-xl border border-z-divisoria bg-z-cartao p-4 text-center"><Icone className={`mx-auto mb-2 ${cor}`} size={24} aria-hidden="true" /><p className="text-2xl font-bold text-tinta">{c.dados ? conta(k) : '…'}</p><p className="text-xs text-z-secundario">{nome}</p></div>; })}
      </div>
      <div data-tb-tour="cliente.documentos.filtros"><Abas rotulo="Categoria" abas={ABAS} atual={aba} onTrocar={a => { setAba(a); if (item) setParams({}, { replace: true }); }} /></div>
      <div data-tb-tour="cliente.documentos.busca" className="mb-5 grid gap-3 sm:grid-cols-3">
        <label className="relative block"><span className="sr-only">Buscar documento</span><Search size={16} className="pointer-events-none absolute left-3 top-3.5 text-z-secundario" aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar" className={`${campo} pl-9`} /></label>
        <label><span className="sr-only">Contrato</span><select value={contrato} onChange={e => setContrato(e.target.value)} className={campo}><option value="">Todos os contratos</option>{contratos.map(([id, f]) => <option key={id} value={id}>Contrato final {f}</option>)}</select></label>
        <label><span className="sr-only">Situação</span><select value={situacao} onChange={e => setSituacao(e.target.value)} className={campo}><option value="">Todas as situações</option>{situacoes.map(s => <option key={s}>{s}</option>)}</select></label>
      </div>
      <Estado c={c} vazio={() => !lista.length} textoVazio={<div data-tb-tour="cliente.documentos.vazio"><FileCheck size={52} className="mx-auto mb-3 text-z-sutil" aria-hidden="true" /><p>{docs.length ? 'Nada com esses filtros.' : 'Seus contratos, recibos e comprovantes aparecerão aqui.'}</p></div>}>{() => (
        <ul data-tb-tour="cliente.documentos.lista" className="space-y-3">{lista.map(d => { const { nome, icone: Icone } = CATEGORIA[d.categoria]; return (
          <li key={d.id} ref={d.id === item ? alvo : undefined} className={`${caixa} p-4 ${d.id === item ? 'border-acento-ouro ring-1 ring-acento-ouro' : ''}`}>
            <div className="flex items-start gap-3"><span className="rounded-xl bg-z-apoio p-2.5 text-acento-ouro"><Icone size={20} aria-hidden="true" /></span>
              <div className="min-w-0 flex-1 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="min-w-0 break-words font-bold">{d.titulo}</h3><Selo tom={tom(d.situacao)}>{d.situacao}</Selo></div>
                <p className="mt-1 text-xs text-z-secundario">{nome}. {quando(d.em, false)}{d.contratoFinal && `, contrato final ${d.contratoFinal}`}{d.valorCentavos !== null && `, ${dinheiro(d.valorCentavos, oculto)}`}</p>
                {d.motivo && <p className="mt-2 whitespace-pre-wrap break-words"><strong>Motivo:</strong> {d.motivo}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  {d.abrir && <button type="button" onClick={() => abrir(d)} className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-z-apoio px-4 font-semibold hover:bg-z-trilho ${foco}`}><Eye size={16} aria-hidden="true" /> Ver</button>}
                  {d.abrir?.tipo === 'ARQUIVO' && <button type="button" onClick={() => baixar(d)} className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-z-apoio px-4 font-semibold hover:bg-z-trilho ${foco}`}><Download size={16} aria-hidden="true" /> Baixar</button>}
                  {d.reenviar && <Link to={d.reenviar} className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-acento px-4 font-bold text-base-sobre-destaque ${foco}`}><Upload size={16} aria-hidden="true" /> Corrigir e reenviar</Link>}
                </div>
              </div></div>
          </li>); })}</ul>)}</Estado>
      <p className="mt-6 text-xs text-z-secundario">Selfie, vídeo e assinatura enviados na análise não ficam nesta lista. <Link to="/client/help?novo=1" className={`${acaoTexto} text-xs`}>Falta algum documento?</Link></p>
      {vendo && <Previa doc={vendo} onFechar={() => setVendo(null)} />}
    </div>
  );
};

/** O documento é HTML gerado pelo sistema: abre isolado, sem executar nada. */
function Previa({ doc, onFechar }: { doc: Documento; onFechar: () => void }) {
  const [html, setHtml] = useState<string | null>(null), [erro, setErro] = useState(false), quadro = useRef<HTMLIFrameElement>(null), vivo = useRef(true);
  const ler = () => { setErro(false); apiService.getDocument(doc.id).then((d: any) => { if (vivo.current) setHtml(d.html_content); }, () => { if (vivo.current) setErro(true); }); };
  useEffect(() => { vivo.current = true; ler(); return () => { vivo.current = false; }; }, []);
  const baixar = () => { const url = URL.createObjectURL(new Blob([html!], { type: 'text/html;charset=utf-8' })), a = document.createElement('a'); a.href = url; a.download = `${doc.titulo.replace(/[^\p{L}\p{N}]+/gu, '_')}.html`; a.click(); URL.revokeObjectURL(url); };
  return (
    <Janela titulo={doc.titulo} onFechar={onFechar} rodape={html ? <><Botao onClick={baixar}><Download size={16} aria-hidden="true" /> Baixar</Botao><Botao tom="dourado" onClick={() => quadro.current?.contentWindow?.print()}>Imprimir ou salvar PDF</Botao></> : undefined}>
      {erro ? <Aviso tom="erro">Não foi possível abrir agora. <button type="button" onClick={ler} className="min-h-[44px] font-semibold underline">Tentar novamente</button></Aviso> : !html ? <p role="status" className="text-sm text-z-secundario">Carregando…</p>
        : <iframe ref={quadro} title={doc.titulo} sandbox="allow-same-origin allow-modals" srcDoc={html} className="h-[65dvh] w-full rounded-lg bg-white" />}
    </Janela>
  );
}
