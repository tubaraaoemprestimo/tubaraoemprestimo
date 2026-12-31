import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, ExternalLink, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { AlvoFicha, buscarCandidatos, Candidato, conferirIdentidade, Contrato, Contratos360, diaBR, lerErro, lerPromessa, lerPromessasDoCliente, momento, Promessa, reais, Secao, situacaoDa, useCapacidades, useFicha } from '../../../services/operacao360';
import { Aviso, Botao, campo, Janela } from './Janela';
import { AcaoPrincipal, AtendimentoDoCliente, JanelaAtalhos, Secao360, SituacaoDoCadastro } from './Atendimento';
import { Origem, PromessaDetalhe, PromessaForm } from './PromessaForm';
import { cartao, corpo, dataHora, evento, type DaTela } from '../investigacao/loja';
import { VerDetalhes } from '../investigacao/Investigacao';
import { VinculoDaConta } from './VinculoDaConta';
import { Avatar } from '../../foto/Avatar';
import { fotoDaFicha } from '../../../services/foto';

/** Promessa não é pagamento: o detalhe mostra o combinado e a conferência que o servidor já fez. */
export const origemPromessa = (p: Promessa): DaTela => ({
  titulo: `Promessa de ${p.cliente || 'cliente sem nome'}`, valor: reais(p.valorCentavos) ?? 'Indisponível', definicao: 'Valor que o cliente combinou de pagar na data prometida. Não é recebimento.',
  fonte: 'Acompanhamento de promessas (ficha e Central do dia)', periodo: `Prometido para ${diaBR(p.data)}${p.hora ? ` às ${p.hora}` : ''}`,
  campos: [['Situação', situacaoDa(p)], ['Produto', p.produto], ['Contrato', p.contratoRef], ['Obrigação', p.obrigacao?.rotulo], ['Vencimento da obrigação', p.obrigacao?.vencimento ? diaBR(p.obrigacao.vencimento) : null], ['Em aberto na obrigação', reais(p.obrigacao?.abertoCentavos)], ['Responsável', p.responsavel?.nome || 'Sem responsável'], ['Registrada por', p.autor?.nome], ['Registrada em', dataHora(p.criadaEm)], ['Conferência', p.conferencia?.motivo], ['Comprovantes a conferir', p.conferencia?.comprovantesPendentes]],
  ...(p.modalidade === 'LOAN' ? { registros: [{ id: p.contratoId, titulo: `Contrato ${p.contratoRef}`, detalhe: p.produto, evento: { familia: 'contratos' as const, id: p.contratoId } }] } : {}),
});

/** O que está aberto por cima da ficha: registrar uma promessa ou consultar uma existente. */
export type JanelaPromessa = null | { nova: { mensagem?: Origem['mensagem']; sugestao?: { contratoId?: string; parcelaId?: string } } } | { ver: Promessa };
const detalhar = async (id: string) => (await lerPromessa(id)).data?.promessa || null;

export function JanelasPromessa({ alvo, versao, janela, setJanela, origem, atalhos }: { alvo: AlvoFicha; versao?: unknown; janela: JanelaPromessa; setJanela: (j: JanelaPromessa) => void; origem: Origem['origem']; atalhos?: (p: Promessa) => React.ReactNode }) {
  const { ficha, carregando, identidade, recarregar } = useFicha(janela ? alvo : null, versao);
  const vivo = useRef(true); useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  if (!janela) return null;
  if ('ver' in janela) return <PromessaDetalhe key={janela.ver.id} inicial={janela.ver} detalhar={detalhar} situacao={situacaoDa} onFechar={() => setJanela(null)} atalhos={atalhos?.(janela.ver)} />;
  if (!ficha || !ficha.contratos.ok) return (
    <Janela titulo="Registrar promessa" onFechar={() => setJanela(null)} rodape={<Botao onClick={() => setJanela(null)}>Fechar</Botao>}>
      {!ficha && carregando ? <p role="status" className="text-sm text-z-tinta-300">Carregando os contratos…</p>
        : identidade === 'PENDENTE' ? <Aviso>Identifique o cliente na ficha ao lado antes de registrar uma promessa.</Aviso>
        : <Aviso tom="erro">Os contratos estão indisponíveis agora. Sem eles não dá para registrar a promessa. <button type="button" onClick={recarregar} className="min-h-[36px] font-semibold underline">Tentar de novo</button></Aviso>}
    </Janela>
  );
  return <PromessaForm cliente={ficha.cliente} contratos={ficha.contratos.dados} origem={{ origem, ...('conversaId' in alvo ? { conversaId: alvo.conversaId } : {}), mensagem: janela.nova.mensagem }} sugestao={janela.nova.sugestao}
    onFechar={() => setJanela(null)} onSalva={p => setJanela({ ver: p })} onAbrirExistente={async id => { const p = await detalhar(id); if (p && vivo.current) setJanela({ ver: p }); }} />;
}

/** Faixa da conversa: a promessa em aberto fica à vista de quem responde. */
export function FaixaPromessas({ conversaId, versao, onVer }: { conversaId: string; versao?: unknown; onVer: (p: Promessa) => void }) {
  const { ficha } = useFicha({ conversaId }, versao);
  const abertas = ficha?.promessas?.ok ? ficha.promessas.dados.itens.filter(p => p.estado === 'OPEN') : [];
  if (!abertas.length) return null;
  return (
    <div className="flex gap-2 overflow-x-auto border-b border-z-divisoria bg-faixa-ouro px-3 py-1.5" aria-label="Promessas em aberto">
      {abertas.map(p => <React.Fragment key={p.id}><button type="button" onClick={() => onVer(p)} className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg px-2 text-left text-sm text-z-tinta-100 hover:bg-base-rebaixo/30"><CalendarClock size={15} className="text-acento-marca" aria-hidden="true" /> Prometeu <strong>{reais(p.valorCentavos)}</strong> para {diaBR(p.data)}{p.hora ? ` às ${p.hora}` : ''} <span className={p.prazo === 'PRAZO_PASSADO' ? 'text-sinal-red-300' : 'text-z-secundario'}>· {situacaoDa(p)}</span></button><VerDetalhes chave="admin.cliente360.promessa" origem={() => origemPromessa(p)} rotulo={`promessa para ${diaBR(p.data)}`} className="shrink-0 whitespace-nowrap" /></React.Fragment>)}
    </div>
  );
}

function Bloco<T>({ titulo, secao, children, acao }: { titulo: string; secao: Secao<T>; children: (d: T) => React.ReactNode; acao?: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-z-divisoria p-3 text-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h4 className="font-semibold text-tinta">{titulo}</h4>{acao}</div>
      {'dados' in secao ? children(secao.dados) : <p className="text-sinal-amber-200">Indisponível agora. As outras partes continuam valendo.</p>}
      <p className="mt-2 text-[11px] text-z-apagado">Origem: {secao.origem}</p>
    </section>
  );
}
const SITUACAO: Record<string, string> = { ACTIVE: 'Ativo', DEFAULT: 'Inadimplente', DEFAULTED: 'Inadimplente', LATE: 'Em atraso', OVERDUE: 'Em atraso', APPROVED: 'Aprovado', COMPLETED: 'Quitado', PAID: 'Quitado', PAUSED: 'Pausado', CANCELLED: 'Cancelado', active: 'Ativo', in_collection: 'Em cobrança', paid_off: 'Quitado', cancelled: 'Cancelado', pending_contract: 'Contrato pendente' };
const valor = (c: number | null) => reais(c) ?? <span className="text-z-secundario">não conferido</span>;

/** Contrato de empréstimo tem ficha no servidor. Venda de celular fica em outro módulo: mostra o que a ficha já trouxe. */
const origemContrato = (c: Contrato) => (c.modalidade === 'LOAN' ? evento('contratos', c.id, `Contrato ${c.ref}`) : {
  titulo: `${c.produto} ${c.ref}`, valor: reais(c.cobrancasCentavos) ?? 'Indisponível', definicao: 'Soma das recorrências em aberto desta venda de celular.', fonte: 'Ficha do cliente (contratos e recorrências)', periodo: 'Posição da última leitura da ficha',
  aviso: c.haMais ? 'A ficha traz só as primeiras 60 recorrências em aberto.' : undefined, total: c.vivo && !c.haMais ? (c.cobrancasCentavos ?? 0) / 100 : undefined, formatar: (n: number) => reais(Math.round(n * 100)) || '',
  campos: [['Situação', SITUACAO[c.situacao] || c.situacao], ['Pagas', c.parcelas.pagas], ['Em aberto', c.parcelas.abertas], ['Vencidas', c.parcelas.vencidas], ['Valor vencido', reais(c.vencidoCentavos)], ['Dias de atraso', c.diasAtraso]] as DaTela['campos'],
  registros: c.vivo ? c.elegiveis.map(o => ({ id: o.id, titulo: `Recorrência de ${diaBR(o.vencimento)}`, detalhe: o.emConferencia ? 'Em conferência' : undefined, valor: reais(o.abertoCentavos) || undefined, soma: o.abertoCentavos / 100 })) : undefined,
  rota: { rotulo: 'Abrir financiamento de celulares', para: '/admin/phone-financing' },
});

function CartaoContrato({ c }: { c: Contrato }) {
  return (
    <li><div {...cartao('admin.cliente360.contrato', () => origemContrato(c))} className={`rounded-lg p-2.5 ${c.vivo ? 'bg-base-poco' : 'bg-base-rebaixo/40 text-z-secundario'}`}>
      <p className="font-semibold">{c.produto} <span className="font-normal text-z-apagado">{c.ref}</span> · {SITUACAO[c.situacao] || c.situacao}{c.antigo ? ' · contrato antigo' : ''}</p>
      {c.vivo && <dl className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-[13px]">
        {c.modalidade === 'LOAN' ? <>
          <dt className="text-z-secundario">Principal em aberto</dt><dd className="text-right font-semibold text-acento-ouro">{valor(c.principalCentavos)}</dd>
          <dt className="text-z-secundario">Juros e encargos do ciclo</dt><dd className="text-right">{valor(c.cobrancasCentavos)}</dd>
          <dt className="text-z-secundario">Para quitar hoje</dt><dd className="text-right">{valor(c.quitacaoCentavos)}</dd>
        </> : <><dt className="text-z-secundario">Recorrências em aberto</dt><dd className="text-right font-semibold text-acento-ouro">{valor(c.cobrancasCentavos)}</dd></>}
        <dt className="text-z-secundario">Próximo vencimento</dt><dd className="text-right">{c.proxima ? `${diaBR(c.proxima.vencimento)} · ${reais(c.proxima.abertoCentavos)}` : 'nenhum'}</dd>
        {c.parcelas.vencidas > 0 && <><dt className="text-sinal-red-300">Vencido, {c.diasAtraso} dia(s)</dt><dd className="text-right text-sinal-red-300">{reais(c.vencidoCentavos)}</dd></>}
      </dl>}
      <p className="mt-1 text-xs text-z-apagado">{c.parcelas.pagas} paga(s) · {c.parcelas.abertas} em aberto · {c.parcelas.vencidas} vencida(s)</p>
    </div></li>
  );
}

export function ListaPromessas({ clienteId, dados, onVer }: { clienteId: string; dados: { itens: Promessa[]; haMais: boolean }; onVer: (p: Promessa) => void }) {
  const [antigas, setAntigas] = useState<{ itens: Promessa[]; haMais: boolean; pagina: number } | null>(null);
  useEffect(() => setAntigas(null), [dados]); // a ficha foi relida: volta à primeira página
  const itens = [...dados.itens, ...(antigas?.itens || [])], haMais = antigas ? antigas.haMais : dados.haMais;
  const mais = async () => { const pagina = (antigas?.pagina || 1) + 1, { data } = await lerPromessasDoCliente(clienteId, pagina); if (data) setAntigas(a => ({ itens: [...(a?.itens || []), ...data.itens], haMais: data.haMais, pagina })); };
  if (!itens.length) return <p className="text-z-secundario">Nenhuma promessa registrada.</p>;
  return <><ul className="divide-y divide-z-linha">{itens.map(p => (
    <li key={p.id}><button type="button" onClick={() => onVer(p)} className="flex min-h-[48px] w-full items-center justify-between gap-3 py-2 text-left hover:bg-z-cartao">
      <span className="min-w-0"><span className="block font-semibold">{reais(p.valorCentavos)} para {diaBR(p.data)}{p.hora ? ` às ${p.hora}` : ''}</span><span className="block truncate text-xs text-z-secundario">{p.produto} {p.contratoRef} · {p.responsavel.nome || 'sem responsável'}</span></span>
      <span className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${p.prazo === 'PRAZO_PASSADO' ? 'bg-sinal-red-900/60 text-sinal-red-200' : p.estado === 'OPEN' ? 'bg-sinal-amber-900/50 text-sinal-amber-200' : 'bg-z-apoio text-z-tinta-300'}`}>{situacaoDa(p)}</span>
    </button><VerDetalhes chave="admin.cliente360.promessa" origem={() => origemPromessa(p)} rotulo={`promessa para ${diaBR(p.data)}`} className="-ml-2" /></li>))}</ul>{haMais && <Botao className="mt-2 w-full" onClick={mais}>Ver anteriores</Botao>}</>;
}

/** Resumo do cliente, só de consulta. A única escrita possível daqui é o acompanhamento de promessas. */
export function Cliente360({ alvo, versao, onJanela, semAtalho, onContratos, contratosOriginais, secao }: { /** Parte do atendimento que o atalho pediu. */ secao?: Secao360 | null; alvo: AlvoFicha; versao?: unknown; onJanela: (j: JanelaPromessa) => void; semAtalho?: boolean;
  /** Avisa quem hospeda se os contratos estão aqui, para o bloco original aparecer quando não estiverem. */ onContratos?: (e: Contratos360) => void; /** O bloco original já está na tela. */ contratosOriginais?: boolean }) {
  const caps = useCapacidades();
  const { ficha, carregando, erro, identidade, recarregar } = useFicha(alvo, versao);
  const [atalhos, setAtalhos] = useState(false), [pedida, setPedida] = useState<Secao360 | null>(secao || null);
  useEffect(() => { if (secao) setPedida(secao); }, [secao]);
  const contratos360: Contratos360 = ficha ? (ficha.contratos.ok ? 'mostrando' : 'fora') : carregando ? 'carregando' : 'fora';
  useEffect(() => { onContratos?.(contratos360); }, [contratos360]);
  // Voltou para a tela: relê a ficha, com a foto e a permissão de agora.
  const reler = useRef(recarregar); reler.current = recarregar;
  useEffect(() => { let ultima = Date.now(); const voltou = () => { if (document.visibilityState === 'visible' && Date.now() - ultima > 10000) { ultima = Date.now(); reler.current(); } }; document.addEventListener('visibilitychange', voltou); return () => document.removeEventListener('visibilitychange', voltou); }, []);
  if (erro && !ficha) return <Aviso tom="erro">{erro} <button type="button" onClick={recarregar} className="ml-1 min-h-[36px] font-semibold underline">Tentar de novo</button></Aviso>;
  if (!ficha) return carregando ? <p role="status" className="p-3 text-sm text-z-secundario">Carregando a ficha…</p> : null;
  const { cliente: c } = ficha, contratos = ficha.contratos.ok ? ficha.contratos.dados : [];
  const podePrometer = caps.promessas && ficha.promessas?.ok && contratos.some(x => x.vivo && (x.elegiveis.length || x.permiteSemParcela));
  const vivos = contratos.filter(x => x.vivo), encerrados = contratos.filter(x => !x.vivo);
  return (
    <div className="space-y-3" aria-busy={carregando} data-tb-tour="admin.cliente360">
      {identidade === 'CONFERENCIA' && <Aviso><ShieldCheck size={14} className="mr-1 inline" aria-hidden="true" />Identidade conferida só para este atendimento, por 30 minutos. Nenhum vínculo foi gravado.</Aviso>}
      {caps.cliente && <section {...corpo('admin.cliente360.cliente', evento('clientes', c.id, c.nome))} className="rounded-xl border border-z-divisoria p-3 text-sm">
        <div className="mb-2 flex items-center gap-3"><Avatar key={c.id} ampliar nome={c.nome} versao={c.foto} fonte={fotoDaFicha(alvo, c.id)} onSumiu={recarregar} className="h-[60px] w-[60px] bg-z-apoio text-xl font-bold text-acento-ouro" /><p className="min-w-0 flex-1 break-words text-base font-semibold text-acento-ouro">{c.nome}</p>
          <button type="button" onClick={recarregar} disabled={carregando} aria-label="Atualizar ficha" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-z-secundario hover:bg-z-apoio"><RefreshCw size={15} className={carregando ? 'animate-spin motion-reduce:animate-none' : ''} /></button></div>
        <p className="text-z-secundario">{c.contato || 'Sem telefone válido'} · cadastro {c.situacao === 'ACTIVE' ? 'ativo' : c.situacao === 'BLOCKED' ? 'bloqueado' : c.situacao} · score {c.score || 'indisponível'}</p>
        <p className="text-z-secundario">{!ficha.atendimento.ok ? 'Último atendimento indisponível' : ficha.atendimento.dados ? `Último atendimento em ${momento(ficha.atendimento.dados.em)}${ficha.atendimento.dados.responsavel ? `, com ${ficha.atendimento.dados.responsavel}` : ''}` : 'Sem atendimento vinculado'}</p>
        {ficha.cadastro && ('dados' in ficha.cadastro ? <div className="mt-2"><SituacaoDoCadastro d={ficha.cadastro.dados} /></div> : <p className="mt-2 text-sinal-amber-200">Situação do cadastro indisponível agora.</p>)}
        <div className="mt-3 flex flex-wrap gap-2"><AcaoPrincipal ficha={ficha} /><Botao onClick={() => setAtalhos(true)}>Mais ações</Botao></div>
        {!semAtalho && <Link to={`/admin/customers?open=${c.id}`} className="mt-2 inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-z-apoio px-3 font-semibold hover:bg-z-trilho">Abrir ficha completa <ExternalLink size={13} aria-hidden="true" /></Link>}
        <VerDetalhes chave="admin.cliente360.cliente" origem={evento('clientes', c.id, c.nome)} rotulo={c.nome} className="mt-2" />
      </section>}
      {caps.cliente && <VinculoDaConta key={`v-${c.id}`} clienteId={c.id} onMudou={recarregar} />}
      {caps.cliente && <AtendimentoDoCliente key={c.id} clienteId={c.id} abrirSecao={pedida} />}
      {atalhos && <JanelaAtalhos cliente={{ id: c.id, nome: c.nome }} onFicha={s => { setPedida(null); requestAnimationFrame(() => setPedida(s)); }} onFechar={() => setAtalhos(false)} />}
      {ficha.promessas && <Bloco titulo="Promessas de pagamento" secao={ficha.promessas} acao={podePrometer ? <Botao tom="dourado" className="px-3" onClick={() => onJanela({ nova: {} })}>Registrar promessa</Botao> : undefined}>{d => <ListaPromessas clienteId={c.id} dados={d} onVer={p => onJanela({ ver: p })} />}</Bloco>}
      {caps.cliente && <>
        {!(contratosOriginais && !ficha.contratos.ok) && <Bloco titulo="Contratos" secao={ficha.contratos}>{() => !contratos.length ? <p className="text-z-secundario">Nenhum contrato.</p> : <>
          <ul className="space-y-2">{vivos.map(x => <CartaoContrato key={x.modalidade + x.id} c={x} />)}</ul>
          {encerrados.length > 0 && <details className="mt-2"><summary className="min-h-[40px] cursor-pointer py-2 text-z-secundario">Encerrados ({encerrados.length})</summary><ul className="space-y-2">{encerrados.map(x => <CartaoContrato key={x.modalidade + x.id} c={x} />)}</ul></details>}</>}</Bloco>}
        <Bloco titulo="Comprovantes aguardando conferência" secao={ficha.comprovantes}>{d => d.length ? <ul className="space-y-1">{d.map(r => <li key={r.id}><div {...cartao('admin.cliente360.comprovante', evento('comprovantes', r.id))} className="flex justify-between gap-2"><span className="text-z-secundario">{momento(r.em)}</span><span>{reais(r.valorCentavos) ?? 'valor não informado'}</span></div></li>)}</ul> : <p className="text-z-secundario">Nenhum pendente.</p>}</Bloco>
        <Bloco titulo="Últimos pagamentos confirmados" secao={ficha.pagamentos}>{d => d.length ? <ul className="space-y-1">{d.map(r => <li key={r.id}><div {...cartao('admin.cliente360.pagamento', () => (r.tipo === 'Celular' ? { titulo: `Pagamento de celular ${r.contratoRef}`, valor: reais(r.valorCentavos) ?? 'Indisponível', definicao: 'Pagamento confirmado de uma venda de celular.', fonte: 'Ficha do cliente (baixas do financeiro)', periodo: 'Só os 5 pagamentos mais recentes', campos: [['Contrato', r.contratoRef], ['Confirmado em', momento(r.em)]] } : evento('parcelas', r.id, `${r.tipo} ${r.contratoRef}`)))} className="flex justify-between gap-2"><span className="min-w-0 truncate text-z-secundario">{momento(r.em)} · {r.tipo} {r.contratoRef}</span><span className="shrink-0">{reais(r.valorCentavos) ?? 'valor não registrado'}</span></div></li>)}</ul> : <p className="text-z-secundario">Nenhum pagamento confirmado.</p>}</Bloco>
      </>}
      {erro && <Aviso tom="erro">Não foi possível atualizar. Os dados abaixo do horário continuam os da última leitura.</Aviso>}
      <p className="text-xs text-z-apagado">Atualizado em {momento(ficha.geradaEm)}. Consulta: pagamentos e ajustes continuam em Contratos e Financeiro.</p>
    </div>
  );
}

/** Conversa sem vínculo: escolher o cadastro e conferir o CPF com o cliente antes de ver qualquer dado. */
export function IdentificarCliente({ conversaId, telefone, versao }: { conversaId: string; telefone: string | null; versao?: unknown }) {
  const { identidade } = useFicha({ conversaId }, versao);
  const [q, setQ] = useState(''); const [itens, setItens] = useState<Candidato[] | null>(null); const [sel, setSel] = useState<Candidato | null>(null);
  const [final, setFinal] = useState(''); const [erro, setErro] = useState(''); const [ocupado, setOcupado] = useState(false);
  useEffect(() => { setItens(null); setSel(null); setFinal(''); setErro(''); setQ(''); }, [conversaId]);
  if (identidade !== 'PENDENTE') return null;
  const buscar = async (e: React.FormEvent) => {
    e.preventDefault(); setErro(''); setSel(null); setOcupado(true);
    const { data, error } = await buscarCandidatos(q.trim() || telefone || '');
    setOcupado(false); if (data) setItens(data.itens); else setErro(lerErro(error).mensagem);
  };
  const conferir = async (e: React.FormEvent) => {
    e.preventDefault(); if (!sel || ocupado) return; setErro(''); setOcupado(true);
    const x = await conferirIdentidade(conversaId, sel.id, final); setOcupado(false); setFinal('');
    if (x) setErro(x.mensagem);
  };
  return (
    <section className="space-y-3 rounded-xl border border-acento-ouro/40 p-3 text-sm" aria-label="Identifique o cliente">
      <div><p className="font-semibold text-acento-ouro">Identifique o cliente</p><p className="text-xs text-z-secundario">O telefone sozinho não confirma quem é. Saldo, contrato e promessa só aparecem depois da conferência.</p></div>
      <form onSubmit={buscar} className="flex gap-2"><input value={q} onChange={e => setQ(e.target.value)} aria-label="Nome, telefone ou CPF" placeholder={telefone ? 'Nome, CPF ou este telefone' : 'Nome, telefone ou CPF'} className={campo} /><Botao type="submit" disabled={ocupado || (!q.trim() && !telefone)} aria-label="Buscar cliente" className="px-3"><Search size={16} /></Botao></form>
      {itens && (itens.length ? <ul className="space-y-1">{itens.map(c => <li key={c.id}><button type="button" aria-pressed={sel?.id === c.id} onClick={() => { setSel(c); setErro(''); setFinal(''); }} className={`w-full rounded-lg border p-2 text-left ${sel?.id === c.id ? 'border-acento-ouro' : 'border-z-divisoria hover:bg-z-cartao'}`}><span className="block font-semibold">{c.nome}</span><span className="block text-xs text-z-secundario">CPF {c.cpf || 'não informado'} · {c.telefone || 'sem telefone'} · {c.contratos} contrato(s)</span></button>
        {/* Antes da conferência do CPF, o detalhe repete só o que a busca já mostra: nada de ficha, saldo ou contrato. */}
        <VerDetalhes chave="admin.cliente360.candidato" origem={() => ({ titulo: c.nome, valor: `${c.contratos} contrato(s)`, definicao: 'Cadastro encontrado na busca. A ficha só abre depois de conferir o CPF com o cliente.', fonte: 'Busca de clientes (POST /operacao/clientes/busca)', aviso: 'Identidade ainda não conferida. Escolha o cadastro e confira os 4 últimos números do CPF.', campos: [['Telefone', c.telefone || 'Sem telefone'], ['Dá para conferir pelo CPF', c.podeConferir ? 'Sim' : 'Não, o cadastro não tem CPF']] })} rotulo={c.nome} /></li>)}</ul>
        : <p className="text-z-secundario">Nenhum cadastro encontrado. O atendimento continua normalmente.</p>)}
      {sel && (sel.podeConferir ? <form onSubmit={conferir} className="space-y-2"><label className="block"><span className="mb-1 block">Peça ao cliente os 4 últimos números do CPF</span><input value={final} onChange={e => setFinal(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="off" className={`${campo} tracking-[0.4em]`} /></label><Botao type="submit" tom="dourado" disabled={final.length !== 4 || ocupado}>{ocupado ? 'Conferindo…' : 'Conferir identidade'}</Botao></form>
        : <Aviso>Este cadastro não tem CPF para conferir. Confira pela ficha original e use Vincular, abaixo.</Aviso>)}
      {erro && <Aviso tom="erro">{erro}</Aviso>}
    </section>
  );
}

/** Mesma ficha na Gestão de Clientes. */
export function Cliente360NoCadastro({ clienteId, secao }: { clienteId: string; secao?: Secao360 | null }) {
  const [janela, setJanela] = useState<JanelaPromessa>(null);
  return <div className="rounded-xl border border-z-divisoria bg-z-poco-suave p-3 text-tinta"><h4 className="mb-3 text-sm font-bold">Cliente 360</h4><Cliente360 alvo={{ clienteId }} onJanela={setJanela} semAtalho secao={secao} /><JanelasPromessa alvo={{ clienteId }} janela={janela} setJanela={setJanela} origem="FICHA" /></div>;
}
