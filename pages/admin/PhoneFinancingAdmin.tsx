import { recurrenceCount } from '../../utils/recurrence';
import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, AlertTriangle, ExternalLink, Search, X, Upload, Loader2 } from 'lucide-react';
import { Button } from '../../components/Button';
import { useToast } from '../../components/Toast';
import { Badge, ErrorBox, Field, Loading, Row, inputCls, cardCls } from '../../components/PhoneFinancingUi';
import {
    phoneFinancingService as svc, formatCents, formatBps, formatDate, formatDateTime, parseReaisToCents, statusLabel, STATUS_LABELS,
    type AdminApplication, type AdminSale, type ApplicationStatus, type CollectionPolicy, type ImportResult, type InventoryUnit,
    type PhoneDashboard, type PhoneFinancingSettings, type PhoneProduct,
} from '../../services/phoneFinancingService';
import { cartao, corpo, dataHora, reais, type DaTela, type Origem, type Registro } from '../../components/admin/investigacao/loja';
import { VerDetalhes } from '../../components/admin/investigacao/Investigacao';

// ---------- investigação ----------

const SITUACAO_VENDA: Record<string, string> = { pending_contract: 'Contrato pendente', active: 'Ativa', in_collection: 'Em cobrança', paid_off: 'Quitada', cancelled: 'Cancelada' };
const SITUACAO_RECORRENCIA: Record<string, string> = { open: 'Em aberto', partial: 'Paga em parte', paid: 'Paga', cancelled: 'Cancelada' };
const SITUACAO_PAGAMENTO: Record<string, string> = { paid: 'Confirmado', pending: 'Pendente', failed: 'Falhou', expired: 'Expirado', cancelled: 'Cancelado', awaiting_second_approval: 'Aguardando segunda aprovação' };
const SITUACAO_ETAPA: Record<string, string> = { pending: 'Pendente', done: 'Concluída', blocked: 'Bloqueada', failed: 'Falhou', not_applicable: 'Não se aplica' };
const nomear = (mapa: Record<string, string>, s?: string | null) => (s ? mapa[s.toLowerCase()] || s : 'Indisponível');
const FONTE_VENDA = 'Vendas de celular (GET /admin/phone-financing/sales)';

const registroCliente = (c?: { id: string; name: string } | null): Registro[] => (c?.id ? [{ id: `cliente-${c.id}`, titulo: c.name || 'Cliente', detalhe: 'Cadastro do cliente', evento: { familia: 'clientes', id: c.id, titulo: c.name } }] : []);
type Recorrencia = NonNullable<AdminSale['installments']>[number];
const nomeRecorrencia = (i: Recorrencia) => (i.kind === 'DOWN_PAYMENT' ? 'Entrada' : `${i.number}ª recorrência`);
const camposRecorrencia = (i: Recorrencia): DaTela['campos'] => [['Vencimento', formatDate(i.dueDate)], ['Valor', reais(i.amountCents)], ['Pago', reais(i.paidCents)], ['Falta pagar', reais(i.amountCents - i.paidCents)], ['Situação', nomear(SITUACAO_RECORRENCIA, i.status)], ['Cobrança', i.collectionPaused ? 'Pausada' : 'Normal']];

const origemDaProposta = (a: AdminApplication): DaTela => ({
    titulo: `Proposta ${a.protocol}`, valor: statusLabel(a.status), definicao: 'Pedido de financiamento de celular. Não é solicitação de empréstimo.', fonte: 'Propostas de celular (GET /admin/phone-financing/applications)', periodo: 'Posição de agora',
    campos: [['Cliente', a.customer.name], ['Aparelho', applicationSku(a)], ['Entrada pretendida', a.requestedDownPaymentCents == null ? 'Não informada' : reais(a.requestedDownPaymentCents)], ['Recorrências pretendidas', a.requestedInstallments || 'Não informadas'], ['Documentos enviados', a.documents?.length || 0], ['Enviada em', dataHora(a.createdAt)]],
    registros: registroCliente(a.customer),
});
const origemDaVenda = (s: AdminSale): DaTela => ({
    titulo: `Venda de celular${s.customer?.name ? ` para ${s.customer.name}` : ''}`, valor: reais(s.balanceCents), definicao: 'Saldo da venda: recorrências não canceladas, com a entrada, menos o que já foi pago.', fonte: FONTE_VENDA, periodo: 'Posição de agora', exclui: ['Multa e juros de atraso.'],
    aviso: s.installments ? undefined : 'A lista não traz as recorrências. Abra a venda para conferir uma a uma.',
    campos: [['Situação', nomear(SITUACAO_VENDA, s.status)], ['Aparelho', s.device?.model], ['Preço usado na venda', reais(s.cashPriceCents)], ['Entrada', reais(s.downPaymentCents)], ['Financiado', reais(s.financedCents)], ['Total', reais(s.totalCents)], ['Criada em', dataHora(s.createdAt)]],
    ...(s.installments && s.balanceCents != null ? { total: s.balanceCents, formatar: reais } : {}),
    registros: [
        ...registroCliente(s.customer),
        ...(s.installments ?? []).filter(i => i.status.toLowerCase() !== 'cancelled').map((i): Registro => ({ id: i.id, titulo: nomeRecorrencia(i), detalhe: `Vence em ${formatDate(i.dueDate)}. Pago ${reais(i.paidCents)} de ${reais(i.amountCents)}`, situacao: nomear(SITUACAO_RECORRENCIA, i.status), valor: reais(i.amountCents - i.paidCents), soma: i.amountCents - i.paidCents, campos: camposRecorrencia(i) })),
    ],
});
const origemDaRecorrencia = (i: Recorrencia, s?: AdminSale | null): DaTela => ({
    titulo: `${nomeRecorrencia(i)}${s?.customer?.name ? ` de ${s.customer.name}` : ''}`, valor: reais(i.amountCents - i.paidCents), definicao: 'Quanto falta pagar nesta recorrência, sem multa e juros.', fonte: 'Venda de celular (GET /admin/phone-financing/sales/:id)', periodo: 'Posição de agora',
    campos: camposRecorrencia(i), registros: registroCliente(s?.customer),
});
const origemDoPagamento = (p: NonNullable<AdminSale['payments']>[number], s: AdminSale): DaTela => {
    const doServidor = p as typeof p & { provider?: string; paidAt?: string | null; errorMessage?: string | null }, i = s.installments?.find(x => x.id === p.installmentId);
    return {
        titulo: 'Pagamento da venda de celular', valor: reais(p.amountCents), definicao: 'Pagamento registrado nesta venda. Só conta como recebido quando está confirmado.', fonte: 'Venda de celular (GET /admin/phone-financing/sales/:id)', periodo: 'Posição de agora',
        aviso: 'O servidor não envia o método nem a data de criação que a linha tenta mostrar. Aqui aparecem a origem e a data de pagamento que ele envia.',
        campos: [['Situação', nomear(SITUACAO_PAGAMENTO, p.status)], ['Origem', doServidor.provider || 'Indisponível'], ['Pago em', doServidor.paidAt ? dataHora(doServidor.paidAt) : 'Sem data'], ['Recorrência', i ? nomeRecorrencia(i) : 'Indisponível'], ['Comprovante', p.receiptUrl ? 'Anexado' : 'Não anexado'], ['Segunda aprovação', p.needsSecondApproval ? 'Pendente' : 'Não pendente'], ['Erro', doServidor.errorMessage]],
        registros: registroCliente(s.customer),
    };
};
const origemDaEtapa = (e: NonNullable<NonNullable<AdminSale['releaseCase']>['steps']>[number], s: AdminSale): DaTela => ({
    titulo: e.label || e.step, valor: nomear(SITUACAO_ETAPA, e.status), definicao: 'Etapa gravada na liberação do aparelho para o cliente. Alteração ainda não salva não entra aqui.', fonte: 'Venda de celular (GET /admin/phone-financing/sales/:id)', periodo: 'Posição de agora',
    campos: [['Evidência', e.evidence ? 'Registrada' : 'Não registrada'], ['Aparelho', s.device?.model]], registros: registroCliente(s.customer),
});
const origemDoProduto = (p: PhoneProduct): DaTela => ({
    titulo: `${p.brand} ${p.model}`, valor: `${p.skus.length} SKU(s)`, definicao: 'Versões cadastradas deste aparelho, com o preço à vista de cada uma.', fonte: 'Produtos (GET /admin/phone-financing/products)', periodo: 'Posição de agora',
    aviso: 'O servidor não envia aqui quantas unidades estão livres. Ele envia o total cadastrado, que inclui reservadas, vendidas e devolvidas.',
    campos: [['Situação', p.active === false ? 'Inativo' : 'Ativo'], ['Linha', p.line]],
    registros: p.skus.map((s): Registro => ({ id: s.id, titulo: s.sku, detalhe: `${[s.storage, s.color].filter(Boolean).join(', ') || 'Sem detalhes'}. Unidades cadastradas: ${(s as typeof s & { unitsCount?: number }).unitsCount ?? 'Indisponível'}`, valor: reais(s.cashPriceCents) })),
});
const origemDaUnidade = (u: InventoryUnit): DaTela => ({
    titulo: unitTitle(u) || 'Aparelho', valor: INVENTORY_LABELS[u.commercialStatus.toLowerCase()] || u.commercialStatus, definicao: 'Situação comercial desta unidade no estoque.', fonte: 'Estoque (GET /admin/phone-financing/inventory)', periodo: 'Posição de agora',
    campos: [['Gestão do aparelho (MDM)', u.mdmStatus || 'Sem informação'], ['Origem da informação', u.mdmStatusSource], ['Patrimônio', u.assetTag], ['Local de guarda', u.storageLocation]],
});

// ---------- util ----------

function useLoad<T>(fn: () => Promise<T>, deps: React.DependencyList) {
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const run = useCallback(() => {
        setLoading(true); setError(null);
        fn().then(setData).catch(e => setError(e.message)).finally(() => setLoading(false));
    }, deps);
    useEffect(run, [run]);
    return { data, error, loading, reload: run };
}

/** Executa ação com toast de sucesso/erro. Retorna true se deu certo. */
function useAction() {
    const { addToast } = useToast();
    const [busy, setBusy] = useState<string | null>(null);
    const exec = async (key: string, fn: () => Promise<unknown>, ok: string, errMap: Record<string, string> = {}) => {
        setBusy(key);
        try { await fn(); addToast(ok, 'success'); return true; }
        catch (e: any) { addToast(errMap[e.code] || e.message, 'error'); return false; }
        finally { setBusy(null); }
    };
    return { busy, exec };
}

const unitTitle = (u: InventoryUnit) => [u.sku?.model, u.sku?.storage, u.sku?.color, u.serialMasked].filter(Boolean).join(' · ');
const applicationSku = (a: AdminApplication) => (a.sku ? [a.sku.brand, a.sku.model, a.sku.storage, a.sku.color].filter(Boolean).join(' · ') || a.sku.sku : 'Cotação sem modelo');
const toInt = (v: string) => (v.trim() === '' ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);

const H2: React.FC<{ children: React.ReactNode }> = ({ children }) => <h2 className="text-lg font-bold text-tinta mb-3">{children}</h2>;

// ---------- Painel ----------

const Stat: React.FC<{ label: string; value: React.ReactNode; detalhe?: { chave: string; origem: Origem | (() => Origem) } }> = ({ label, value, detalhe }) => (
    <div {...(detalhe ? cartao(detalhe.chave, detalhe.origem) : {})} className="bg-z-cartao rounded-xl p-3"><p className="text-xs text-z-secundario">{label}</p><p className="text-xl font-bold text-tinta">{value}</p></div>
);

const DashboardTab: React.FC = () => {
    const { data, error, loading, reload } = useLoad<PhoneDashboard>(svc.admin.getDashboard, []);
    if (loading) return <Loading />;
    if (error || !data) return <ErrorBox message={error} onRetry={reload} />;
    /** O painel recebe só totais: o detalhe explica a conta e diz onde conferir os registros. */
    const detalhe = (nome: string, titulo: string, valor: number | string, definicao: string, resto: Partial<DaTela> = {}) => ({
        chave: `admin.celulares.${nome}`,
        origem: (): Origem => ({ titulo, valor: String(valor), definicao, fonte: 'Painel de celulares (GET /admin/phone-financing/dashboard)', periodo: 'Posição de agora', ...resto }),
    });
    const NAS_PROPOSTAS = 'O painel recebe só o total. Para conferir uma a uma, abra a aba Propostas e escolha a situação.';
    const NO_ESTOQUE = 'O painel recebe só o total. Para conferir uma a uma, abra a aba Estoque com o filtro em Todas: hoje o filtro por situação não encontra registros.';
    const NAS_VENDAS = 'O painel recebe só o total. Para conferir uma a uma, abra a aba Vendas e escolha a situação.';
    const SEM_LISTA = 'O painel recebe só o total. Os registros ficam dentro de cada venda, na aba Vendas.';
    const outras = ['Propostas em outras situações, como documentação pendente, contrato pendente e cancelada, não aparecem em nenhum card.'];
    const doMdm = ['Aparelhos da empresa inscritos sem passar pelo estoque.', 'Outras situações, como inscrição pendente, que não aparecem em nenhum card.'];
    return (
        <div className="space-y-4">
            <p className="text-xs text-z-apagado">Indicadores exclusivos do financiamento de celulares — não somados aos empréstimos.</p>
            <section data-tb-tour="admin.celulares.propostas" className={cardCls}><H2>Propostas</H2><div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <Stat label="Recebidas" value={data.applications.submitted} detalhe={detalhe('propostas_recebidas', 'Propostas recebidas', data.applications.submitted, 'Propostas enviadas que ninguém começou a analisar.', { aviso: NAS_PROPOSTAS, exclui: outras })} />
                <Stat label="Em análise" value={data.applications.under_review} detalhe={detalhe('propostas_em_analise', 'Propostas em análise', data.applications.under_review, 'Propostas com situação em análise agora.', { aviso: NAS_PROPOSTAS, exclui: outras })} />
                <Stat label="Aprovadas" value={data.applications.approved} detalhe={detalhe('propostas_aprovadas', 'Propostas aprovadas', data.applications.approved, 'Propostas aprovadas que ainda não viraram venda.', { aviso: NAS_PROPOSTAS, exclui: ['Proposta aprovada que já avançou para venda.', ...outras] })} />
                <Stat label="Recusadas" value={data.applications.rejected} detalhe={detalhe('propostas_recusadas', 'Propostas recusadas', data.applications.rejected, 'Propostas com situação recusada.', { aviso: NAS_PROPOSTAS, exclui: outras })} />
            </div></section>
            <section data-tb-tour="admin.celulares.estoque" className={cardCls}><H2>Estoque</H2><div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                <Stat label="Disponíveis" value={data.inventory.available} detalhe={detalhe('estoque_disponiveis', 'Unidades disponíveis', data.inventory.available, 'Aparelhos no estoque livres para reserva ou venda.', { aviso: NO_ESTOQUE })} />
                <Stat label="Reservadas" value={data.inventory.reserved} detalhe={detalhe('estoque_reservadas', 'Unidades reservadas', data.inventory.reserved, 'Aparelhos separados para uma proposta.', { aviso: `${NO_ESTOQUE} Reserva vencida só volta para disponível quando alguém tenta fazer outra reserva.` })} />
                <Stat label="Vendidas" value={data.inventory.sold} detalhe={detalhe('estoque_vendidas', 'Unidades vendidas', data.inventory.sold, 'Aparelhos vendidos e ainda não entregues.', { aviso: NO_ESTOQUE, exclui: ['Aparelhos já entregues, que têm card próprio.'] })} />
                <Stat label="Entregues" value={data.inventory.delivered} detalhe={detalhe('estoque_entregues', 'Unidades entregues', data.inventory.delivered, 'Aparelhos com entrega registrada.', { aviso: NO_ESTOQUE })} />
                <Stat label="Devolvidas" value={data.inventory.returned} detalhe={detalhe('estoque_devolvidas', 'Unidades devolvidas', data.inventory.returned, 'Aparelhos com situação devolvida.', { aviso: NO_ESTOQUE })} />
            </div></section>
            <section data-tb-tour="admin.celulares.carteira" className={cardCls}><H2>Vendas e carteira</H2><div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                <Stat label="Ativas" value={data.sales.active} detalhe={detalhe('vendas_ativas', 'Vendas ativas', data.sales.active, 'Vendas de celular com situação ativa.', { aviso: NAS_VENDAS, exclui: ['Vendas com contrato pendente, que não têm card e entram em A receber.', 'Vendas em cobrança, que têm card próprio.'] })} />
                <Stat label="Quitadas" value={data.sales.paid_off} detalhe={detalhe('vendas_quitadas', 'Vendas quitadas', data.sales.paid_off, 'Vendas de celular com situação quitada.', { aviso: NAS_VENDAS })} />
                <Stat label="Em cobrança" value={data.sales.in_collection} detalhe={detalhe('vendas_em_cobranca', 'Vendas em cobrança', data.sales.in_collection, 'Vendas de celular com situação em cobrança.', { aviso: NAS_VENDAS })} />
                <Stat label="A receber" value={formatCents(data.receivableCents)} detalhe={detalhe('a_receber', 'A receber', formatCents(data.receivableCents), 'Recorrências e entradas das vendas abertas, menos o que já foi pago nelas.', { aviso: SEM_LISTA, inclui: ['Vendas ativas, em cobrança e com contrato pendente.', 'Recorrências vencidas e a vencer.'], exclui: ['Recorrências canceladas.', 'Multa e juros de atraso.', 'Empréstimos.'] })} />
                <Stat label="Recebido" value={formatCents(data.receivedCents)} detalhe={detalhe('recebido', 'Recebido', formatCents(data.receivedCents), 'Soma dos pagamentos confirmados das vendas de celular.', { periodo: 'Todo o histórico', aviso: SEM_LISTA, inclui: ['Pagamentos com situação confirmada.'], exclui: ['Pagamento que espera segunda aprovação.', 'Recebimentos de empréstimos.'] })} />
                <Stat label="Em atraso" value={<span className="text-sinal-red-400">{formatCents(data.overdueCents)}</span>} detalhe={detalhe('em_atraso', 'Em atraso', formatCents(data.overdueCents), 'O que falta pagar nas recorrências vencidas antes de hoje.', { aviso: SEM_LISTA, inclui: ['Recorrências em aberto ou pagas em parte de vendas abertas.'], exclui: ['Multa e juros de atraso.'] })} />
            </div></section>
            <section className={cardCls}><H2>Apple MDM</H2><div className="grid grid-cols-3 gap-2">
                <Stat label="Gerenciados" value={data.mdm.managed} detalhe={detalhe('mdm_gerenciados', 'Aparelhos gerenciados', data.mdm.managed, 'Unidades do estoque com inscrição ativa na gestão da Apple.', { aviso: NO_ESTOQUE, inclui: ['Aparelhos supervisionados e não supervisionados.'], exclui: doMdm })} />
                <Stat label="Não gerenciados" value={data.mdm.unmanaged} detalhe={detalhe('mdm_nao_gerenciados', 'Aparelhos não gerenciados', data.mdm.unmanaged, 'Unidades do estoque sem inscrição ativa na gestão da Apple.', { aviso: NO_ESTOQUE, exclui: doMdm })} />
                <Stat label="Liberação pendente" value={data.mdm.releasePending} detalhe={detalhe('mdm_liberacao_pendente', 'Liberação pendente', data.mdm.releasePending, 'Aparelhos que já são do cliente e esperam a retirada da gestão.', { aviso: NO_ESTOQUE, exclui: doMdm })} />
            </div></section>
        </div>
    );
};

// ---------- Propostas ----------

const ApplicationsTab: React.FC = () => {
    const [status, setStatus] = useState('');
    const [q, setQ] = useState('');
    const [query, setQuery] = useState('');
    const { data, error, loading, reload } = useLoad(() => svc.admin.listApplications(status, query), [status, query]);
    const [sel, setSel] = useState<AdminApplication | null>(null);
    const [newStatus, setNewStatus] = useState<ApplicationStatus | ''>('');
    const [reason, setReason] = useState('');
    const [unitId, setUnitId] = useState('');
    const [units, setUnits] = useState<InventoryUnit[]>([]);
    const { busy, exec } = useAction();

    useEffect(() => {
        if (!sel) return;
        setNewStatus(''); setReason(''); setUnitId('');
        svc.admin.listInventory('available').then(setUnits).catch(() => setUnits([]));
    }, [sel]);

    const changeStatus = async () => {
        if (!sel || !newStatus) return;
        const ok = await exec('status', () => svc.admin.updateApplicationStatus(sel.id, newStatus, reason.trim() || undefined), 'Status atualizado.',
            { INVALID_TRANSITION: 'Transição de status não permitida a partir do status atual.' });
        if (ok) { setSel({ ...sel, status: newStatus }); reload(); }
    };

    const reserve = async () => {
        if (!sel || !unitId) return;
        const ok = await exec('reserve', () => svc.admin.reserveUnit(sel.id, unitId), 'Unidade reservada por 72h.',
            { UNIT_UNAVAILABLE: 'Unidade indisponível. Escolha outra.' });
        if (ok) setUnitId('');
    };

    const needsReason = newStatus === 'rejected' || newStatus === 'cancelled' || newStatus === 'awaiting_documents';

    return (
        <div className="grid lg:grid-cols-2 gap-4">
            <div className="space-y-3">
                <form data-tb-tour="admin.celulares.busca" className="flex flex-col sm:flex-row gap-2" onSubmit={e => { e.preventDefault(); setQuery(q.trim()); }}>
                    <label className="sr-only" htmlFor="app-status">Status</label>
                    <select id="app-status" className={inputCls} value={status} onChange={e => setStatus(e.target.value)}>
                        <option value="">Todos os status</option>
                        {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                    <label className="sr-only" htmlFor="app-q">Buscar</label>
                    <input id="app-q" className={inputCls} placeholder="Protocolo, nome ou CPF" value={q} onChange={e => setQ(e.target.value)} />
                    <Button type="submit" variant="secondary" aria-label="Buscar"><Search size={18} /></Button>
                </form>
                {loading ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data?.length ? <p className="text-sm text-z-apagado">Nenhuma proposta.</p> : (
                    <ul className="space-y-2">
                        {data.map(a => (
                            <li key={a.id}>
                                <button type="button" onClick={() => setSel(a)}
                                    className={`w-full text-left ${cardCls} focus-visible:ring-2 focus-visible:ring-acento-foco ${sel?.id === a.id ? 'border-acento-ouro' : 'hover:border-z-borda-forte'}`}>
                                    <div className="flex justify-between gap-2"><span className="font-mono text-sm text-acento-ouro">{a.protocol}</span><Badge status={a.status}>{statusLabel(a.status)}</Badge></div>
                                    <p className="text-sm text-tinta">{a.customer.name} <span className="text-z-apagado">· {a.customer.cpfMasked}</span></p>
                                    <p className="text-xs text-z-secundario">{applicationSku(a)} · {formatDate(a.createdAt)}</p>
                                </button>
                                <VerDetalhes chave="admin.celulares.proposta" origem={() => origemDaProposta(a)} rotulo={`proposta ${a.protocol}`} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {sel && (
                <section data-tb-tour="admin.celulares.detalhe" className={`${cardCls} space-y-4 lg:sticky lg:top-4 self-start`} aria-label="Detalhe da proposta">
                    <div {...corpo('admin.celulares.proposta_aberta', () => origemDaProposta(sel))} className="space-y-4">
                    <div className="flex justify-between items-start">
                        <div><p className="font-mono text-acento-ouro">{sel.protocol}</p><p className="font-bold text-tinta">{sel.customer.name}</p><VerDetalhes chave="admin.celulares.proposta_aberta" origem={() => origemDaProposta(sel)} rotulo={`proposta ${sel.protocol} e cadastro do cliente`} className="-ml-2" /></div>
                        <button type="button" onClick={() => setSel(null)} aria-label="Fechar detalhe" className="text-z-secundario hover:text-tinta"><X size={20} /></button>
                    </div>
                    <div>
                        <Row label="Status" value={<Badge status={sel.status}>{statusLabel(sel.status)}</Badge>} />
                        <Row label="CPF" value={sel.customer.cpfMasked} />
                        <Row label="Telefone" value={sel.customer.phone || '—'} />
                        <Row label="Aparelho" value={applicationSku(sel)} />
                        <Row label="Entrada pretendida" value={sel.requestedDownPaymentCents != null ? formatCents(sel.requestedDownPaymentCents) : '—'} />
                        <Row label="Recorrências pretendidas" value={sel.requestedInstallments ? `${recurrenceCount(sel.requestedInstallments)}` : '—'} />
                        {sel.monthlyIncomeCents != null && <Row label="Renda mensal" value={formatCents(sel.monthlyIncomeCents)} />}
                        {sel.occupation && <Row label="Ocupação" value={sel.occupation} />}
                        {sel.notes && <p className="text-sm text-z-tinta-300 mt-2 whitespace-pre-line">{sel.notes}</p>}
                    </div>
                    </div>
                    <div>
                        <h3 className="text-sm font-semibold text-z-tinta-300 mb-2">Documentos</h3>
                        {!sel.documents?.length ? <p className="text-sm text-z-apagado">Nenhum documento.</p> : (
                            <ul className="space-y-1">{sel.documents.map((d, i) => (
                                <li key={i}><a href={d.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-acento-ouro hover:underline">{d.kind} <ExternalLink size={14} aria-hidden="true" /></a></li>
                            ))}</ul>
                        )}
                    </div>
                    <div className="space-y-2 pt-3 border-t border-z-divisoria">
                        <h3 className="text-sm font-semibold text-z-tinta-300">Alterar status</h3>
                        <Field id="new-status" label="Novo status">
                            <select id="new-status" className={inputCls} value={newStatus} onChange={e => setNewStatus(e.target.value as ApplicationStatus)}>
                                <option value="">Selecione</option>
                                {Object.entries(STATUS_LABELS).filter(([k]) => k !== sel.status).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                            </select>
                        </Field>
                        <Field id="reason" label={needsReason ? 'Motivo (obrigatório)' : 'Motivo (opcional)'}>
                            <textarea id="reason" rows={2} className={inputCls} value={reason} onChange={e => setReason(e.target.value)} />
                        </Field>
                        <Button size="sm" variant="gold" isLoading={busy === 'status'} disabled={!newStatus || (needsReason && !reason.trim())} onClick={changeStatus}>Aplicar</Button>
                    </div>
                    <div className="space-y-2 pt-3 border-t border-z-divisoria">
                        <h3 className="text-sm font-semibold text-z-tinta-300">Reservar unidade (72h)</h3>
                        <Field id="reserve-unit" label="Unidade disponível">
                            <select id="reserve-unit" className={inputCls} value={unitId} onChange={e => setUnitId(e.target.value)}>
                                <option value="">Selecione</option>
                                {units.filter(u => !sel.sku?.id || u.skuId === sel.sku.id).map(u => <option key={u.id} value={u.id}>{unitTitle(u)}</option>)}
                            </select>
                        </Field>
                        <Button size="sm" variant="outline" isLoading={busy === 'reserve'} disabled={!unitId} onClick={reserve}>Reservar</Button>
                    </div>
                </section>
            )}
        </div>
    );
};

// ---------- Estoque ----------

const ProductForm: React.FC<{ onDone: () => void }> = ({ onDone }) => {
    const [f, setF] = useState({ brand: '', line: '', model: '', description: '', imageUrl: '' });
    const { busy, exec } = useAction();
    const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || undefined])) as { brand: string; model: string };
        if (await exec('p', () => svc.admin.createProduct(body), 'Produto criado.')) { setF({ brand: '', line: '', model: '', description: '', imageUrl: '' }); onDone(); }
    };
    return (
        <form onSubmit={save} className={`${cardCls} grid sm:grid-cols-2 gap-3`}>
            <h3 className="sm:col-span-2 font-semibold text-tinta">Novo produto</h3>
            <Field id="p-brand" label="Marca"><input id="p-brand" required className={inputCls} value={f.brand} onChange={set('brand')} /></Field>
            <Field id="p-model" label="Modelo"><input id="p-model" required className={inputCls} value={f.model} onChange={set('model')} /></Field>
            <Field id="p-line" label="Linha (opcional)"><input id="p-line" className={inputCls} value={f.line} onChange={set('line')} /></Field>
            <Field id="p-img" label="URL da imagem (opcional)"><input id="p-img" type="url" className={inputCls} value={f.imageUrl} onChange={set('imageUrl')} /></Field>
            <div className="sm:col-span-2"><Field id="p-desc" label="Descrição (opcional)"><input id="p-desc" className={inputCls} value={f.description} onChange={set('description')} /></Field></div>
            <Button type="submit" size="sm" variant="gold" isLoading={busy === 'p'} className="sm:col-span-2 sm:justify-self-start">Criar produto</Button>
        </form>
    );
};

const SkuForm: React.FC<{ products: PhoneProduct[]; onDone: () => void }> = ({ products, onDone }) => {
    const [f, setF] = useState({ productId: '', sku: '', storage: '', color: '', condition: 'new', cost: '', cash: '', financed: '' });
    const [err, setErr] = useState<string | null>(null);
    const { busy, exec } = useAction();
    const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const costCents = parseReaisToCents(f.cost), cashPriceCents = parseReaisToCents(f.cash);
        const financedPriceCents = f.financed ? parseReaisToCents(f.financed) : undefined;
        if (!f.productId || !f.sku.trim() || costCents == null || !cashPriceCents || financedPriceCents === null) { setErr('Preencha produto, SKU, custo e preço à vista com valores válidos.'); return; }
        setErr(null);
        const ok = await exec('s', () => svc.admin.createSku(f.productId, {
            sku: f.sku.trim(), storage: f.storage.trim() || undefined, color: f.color.trim() || undefined, condition: f.condition, costCents, cashPriceCents, financedPriceCents,
        }), 'SKU criado.');
        if (ok) { setF({ ...f, sku: '', storage: '', color: '', cost: '', cash: '', financed: '' }); onDone(); }
    };
    return (
        <form onSubmit={save} className={`${cardCls} grid sm:grid-cols-2 gap-3`}>
            <h3 className="sm:col-span-2 font-semibold text-tinta">Novo SKU</h3>
            <Field id="s-prod" label="Produto"><select id="s-prod" required className={inputCls} value={f.productId} onChange={set('productId')}>
                <option value="">Selecione</option>{products.map(p => <option key={p.id} value={p.id}>{p.brand} {p.model}</option>)}
            </select></Field>
            <Field id="s-sku" label="Código SKU"><input id="s-sku" required className={inputCls} value={f.sku} onChange={set('sku')} /></Field>
            <Field id="s-storage" label="Armazenamento"><input id="s-storage" className={inputCls} placeholder="128 GB" value={f.storage} onChange={set('storage')} /></Field>
            <Field id="s-color" label="Cor"><input id="s-color" className={inputCls} value={f.color} onChange={set('color')} /></Field>
            <Field id="s-cond" label="Condição"><select id="s-cond" className={inputCls} value={f.condition} onChange={set('condition')}>
                <option value="new">Novo</option><option value="refurbished">Recondicionado</option><option value="used">Usado</option>
            </select></Field>
            <Field id="s-cost" label="Custo (R$, interno)"><input id="s-cost" inputMode="decimal" required className={inputCls} value={f.cost} onChange={set('cost')} /></Field>
            <Field id="s-cash" label="Preço à vista (R$)"><input id="s-cash" inputMode="decimal" required className={inputCls} value={f.cash} onChange={set('cash')} /></Field>
            <Field id="s-fin" label="Preço financiado (R$, opcional)"><input id="s-fin" inputMode="decimal" className={inputCls} value={f.financed} onChange={set('financed')} /></Field>
            <div className="sm:col-span-2"><ErrorBox message={err} /></div>
            <Button type="submit" size="sm" variant="gold" isLoading={busy === 's'} className="sm:col-span-2 sm:justify-self-start">Criar SKU</Button>
        </form>
    );
};

const UNIT_FIELDS: { k: string; label: string; type?: string }[] = [
    { k: 'serialNumber', label: 'Nº de série' }, { k: 'imei', label: 'IMEI' }, { k: 'imei2', label: 'IMEI 2' }, { k: 'assetTag', label: 'Patrimônio' },
    { k: 'supplier', label: 'Fornecedor' }, { k: 'invoiceNumber', label: 'Nº nota fiscal' }, { k: 'invoiceUrl', label: 'URL da nota fiscal', type: 'url' },
    { k: 'purchasedAt', label: 'Data da compra', type: 'date' }, { k: 'storageLocation', label: 'Local de guarda' }, { k: 'physicalCondition', label: 'Estado físico' },
    { k: 'legalOwner', label: 'Proprietário legal' }, { k: 'custodian', label: 'Responsável pela guarda' },
];

const UnitForm: React.FC<{ products: PhoneProduct[]; onDone: () => void }> = ({ products, onDone }) => {
    const [skuId, setSkuId] = useState('');
    const [f, setF] = useState<Record<string, string>>({});
    const { busy, exec } = useAction();
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!skuId || !f.serialNumber?.trim()) return;
        const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || undefined]).filter(([, v]) => v));
        const ok = await exec('u', () => svc.admin.createUnit({ skuId, serialNumber: f.serialNumber.trim(), ...body }), 'Unidade cadastrada.',
            { DUPLICATE_SERIAL: 'Já existe uma unidade com este número de série.' });
        if (ok) { setF({}); onDone(); }
    };
    return (
        <form onSubmit={save} className={`${cardCls} grid sm:grid-cols-2 lg:grid-cols-3 gap-3`} autoComplete="off">
            <h3 className="sm:col-span-2 lg:col-span-3 font-semibold text-tinta">Nova unidade</h3>
            <Field id="u-sku" label="SKU"><select id="u-sku" required className={inputCls} value={skuId} onChange={e => setSkuId(e.target.value)}>
                <option value="">Selecione</option>
                {products.flatMap(p => p.skus.map(s => <option key={s.id} value={s.id}>{p.model} · {s.sku}</option>))}
            </select></Field>
            {UNIT_FIELDS.map(x => (
                <Field key={x.k} id={`u-${x.k}`} label={x.k === 'serialNumber' ? `${x.label} (obrigatório)` : x.label}>
                    <input id={`u-${x.k}`} type={x.type || 'text'} required={x.k === 'serialNumber'} className={inputCls} value={f[x.k] || ''} onChange={e => setF({ ...f, [x.k]: e.target.value })} />
                </Field>
            ))}
            <Button type="submit" size="sm" variant="gold" isLoading={busy === 'u'} className="sm:col-span-2 lg:col-span-3 sm:justify-self-start">Cadastrar unidade</Button>
        </form>
    );
};

const origemDaPrevia = (r: ImportResult): DaTela => ({
    titulo: 'Simulação da importação', valor: `${r.valid} linha(s) válida(s)`, definicao: 'Linhas do arquivo que passaram na conferência do servidor. Nada foi gravado.', fonte: 'Simulação (POST /admin/phone-financing/inventory/import)', periodo: 'Arquivo carregado agora',
    aviso: r.errors.length ? 'A lista abaixo traz as linhas com erro. O servidor não devolve quais são as linhas válidas.' : 'O servidor não devolve quais são as linhas válidas.',
    campos: [['Linhas válidas', r.valid], ['Linhas com erro', r.errors.length]],
    registros: r.errors.map((e, i): Registro => ({ id: `${e.line}-${i}`, titulo: `Linha ${e.line}`, detalhe: e.message })),
});

const CsvImport: React.FC<{ onDone: () => void }> = ({ onDone }) => {
    const [csv, setCsv] = useState('');
    const [preview, setPreview] = useState<ImportResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<'dry' | 'real' | null>(null);
    const { addToast } = useToast();
    const run = async (dryRun: boolean) => {
        setBusy(dryRun ? 'dry' : 'real'); setError(null);
        try {
            const r = await svc.admin.importInventory(csv, dryRun);
            if (dryRun) setPreview(r);
            else { addToast(`${r.created} unidade(s) importada(s).`, 'success'); setCsv(''); setPreview(null); onDone(); }
        } catch (e: any) { setError(e.message); } finally { setBusy(null); }
    };
    return (
        <div className={`${cardCls} space-y-3`}>
            <h3 className="font-semibold text-tinta">Importar CSV</h3>
            <p className="text-xs text-z-secundario">Colunas: <code>sku,serial,imei,imei2,invoice,supplier,location</code>. Primeiro valide; depois confirme.</p>
            <label className="inline-flex items-center gap-2 text-sm text-acento-ouro cursor-pointer focus-within:ring-2 focus-within:ring-acento-foco rounded">
                <Upload size={16} aria-hidden="true" /> Carregar arquivo
                <input type="file" accept=".csv,text/csv" className="sr-only" onChange={async e => { const file = e.target.files?.[0]; if (file) { setCsv(await file.text()); setPreview(null); } }} />
            </label>
            <Field id="csv" label="Conteúdo CSV">
                <textarea id="csv" rows={5} className={`${inputCls} font-mono text-xs`} value={csv} onChange={e => { setCsv(e.target.value); setPreview(null); }} />
            </Field>
            <ErrorBox message={error} />
            {preview && (
                <div {...corpo('admin.celulares.importacao', () => origemDaPrevia(preview))} className="text-sm space-y-1" aria-live="polite">
                    <p className="text-sinal-green-400">{preview.valid} linha(s) válida(s). <VerDetalhes chave="admin.celulares.importacao" origem={() => origemDaPrevia(preview)} rotulo="simulação da importação" /></p>
                    {preview.errors.length > 0 && (
                        <ul role="alert" className="text-sinal-red-300 text-xs max-h-40 overflow-auto space-y-0.5">
                            {preview.errors.map((er, i) => <li key={i}>Linha {er.line}: {er.message}</li>)}
                        </ul>
                    )}
                </div>
            )}
            <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" disabled={!csv.trim()} isLoading={busy === 'dry'} onClick={() => run(true)}>Validar (simulação)</Button>
                <Button size="sm" variant="gold" disabled={!preview || preview.errors.length > 0 || preview.valid === 0} isLoading={busy === 'real'} onClick={() => run(false)}>Confirmar importação</Button>
            </div>
        </div>
    );
};

const INVENTORY_STATUS = ['available', 'reserved', 'sold', 'delivered', 'returned'];
const INVENTORY_LABELS: Record<string, string> = { available: 'Disponível', reserved: 'Reservada', sold: 'Vendida', delivered: 'Entregue', returned: 'Devolvida' };

const InventoryTab: React.FC = () => {
    const products = useLoad(svc.admin.listProducts, []);
    const [status, setStatus] = useState('');
    const inventory = useLoad(() => svc.admin.listInventory(status), [status]);
    const list = products.data ?? [];
    return (
        <div className="space-y-4">
            <section data-tb-tour="admin.celulares.produtos" className={cardCls}>
                <H2>Produtos e SKUs</H2>
                {products.loading ? <Loading /> : products.error ? <ErrorBox message={products.error} onRetry={products.reload} /> : !list.length ? <p className="text-sm text-z-apagado">Nenhum produto.</p> : (
                    <ul className="space-y-3">{list.map(p => (
                        <li key={p.id} {...corpo('admin.celulares.produto', () => origemDoProduto(p))}>
                            <p className="font-semibold text-tinta">{p.brand} {p.model} {p.active === false && <Badge status="cancelled">Inativo</Badge>} <VerDetalhes chave="admin.celulares.produto" origem={() => origemDoProduto(p)} rotulo={`${p.brand} ${p.model}`} /></p>
                            <ul className="text-sm text-z-secundario pl-3">{p.skus.map(s => (
                                <li key={s.id}>{s.sku} · {[s.storage, s.color, s.condition].filter(Boolean).join(' · ')} · {formatCents(s.cashPriceCents)} · {s.availableUnits == null ? 'Unidades livres: Indisponível' : `${s.availableUnits} disp.`}</li>
                            ))}</ul>
                        </li>
                    ))}</ul>
                )}
            </section>
            <div data-tb-tour="admin.celulares.cadastros" className="grid lg:grid-cols-2 gap-4">
                <ProductForm onDone={products.reload} />
                <SkuForm products={list} onDone={products.reload} />
            </div>
            <UnitForm products={list} onDone={() => { inventory.reload(); products.reload(); }} />
            <CsvImport onDone={() => { inventory.reload(); products.reload(); }} />
            <section data-tb-tour="admin.celulares.unidades" className={cardCls}>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <H2>Unidades</H2>
                    <label className="sr-only" htmlFor="inv-status">Filtrar status</label>
                    <select id="inv-status" className={`${inputCls} w-auto`} value={status} onChange={e => setStatus(e.target.value)}>
                        <option value="">Todas</option>{INVENTORY_STATUS.map(s => <option key={s} value={s}>{INVENTORY_LABELS[s]}</option>)}
                    </select>
                </div>
                {inventory.loading ? <Loading /> : inventory.error ? <ErrorBox message={inventory.error} onRetry={inventory.reload} /> : (
                    <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead className="text-left text-z-secundario"><tr><th className="py-2 pr-3">Aparelho</th><th className="pr-3">Série</th><th className="pr-3">IMEI</th><th className="pr-3">Comercial</th><th>MDM</th></tr></thead>
                            <tbody>{(inventory.data ?? []).map(u => (
                                <tr key={u.id} {...corpo('admin.celulares.unidade', () => origemDaUnidade(u))} className="border-t border-z-divisoria">
                                    <td className="py-2 pr-3 text-tinta">{u.sku?.model || u.skuId} <VerDetalhes chave="admin.celulares.unidade" origem={() => origemDaUnidade(u)} rotulo={unitTitle(u) || 'aparelho'} className="whitespace-nowrap" /></td>
                                    <td className="pr-3 font-mono">{u.serialMasked}</td>
                                    <td className="pr-3 font-mono">{u.imeiMasked || '—'}</td>
                                    <td className="pr-3"><Badge status={u.commercialStatus}>{INVENTORY_LABELS[u.commercialStatus] || u.commercialStatus}</Badge></td>
                                    <td className="text-z-tinta-300">{u.mdmStatus || '—'}{u.mdmStatusSource && <span className="text-z-apagado text-xs"> ({u.mdmStatusSource})</span>}</td>
                                </tr>
                            ))}</tbody>
                        </table>
                        {!inventory.data?.length && <p className="text-sm text-z-apagado py-2">Nenhuma unidade.</p>}
                    </div>
                )}
            </section>
        </div>
    );
};

// ---------- Vendas ----------

const SaleCreateForm: React.FC<{ onDone: () => void }> = ({ onDone }) => {
    const apps = useLoad(() => svc.admin.listApplications('approved'), []);
    const [units, setUnits] = useState<InventoryUnit[]>([]);
    const [f, setF] = useState({ applicationId: '', unitId: '', down: '', installments: '', firstDueDate: '' });
    const [err, setErr] = useState<string | null>(null);
    const { busy, exec } = useAction();

    useEffect(() => {
        Promise.all([svc.admin.listInventory('available'), svc.admin.listInventory('reserved')])
            .then(([a, r]) => setUnits([...r, ...a])).catch(() => setUnits([]));
    }, []);

    const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const downPaymentCents = parseReaisToCents(f.down), installments = toInt(f.installments);
        if (!f.applicationId || !f.unitId || downPaymentCents == null || !installments || installments < 1 || !f.firstDueDate) { setErr('Preencha todos os campos com valores válidos.'); return; }
        setErr(null);
        const ok = await exec('sale', () => svc.admin.createSale({ applicationId: f.applicationId, unitId: f.unitId, downPaymentCents, installments, firstDueDate: f.firstDueDate }),
            'Venda criada com cronograma.', { UNIT_UNAVAILABLE: 'Unidade indisponível.', INVALID_TRANSITION: 'A proposta não está apta para venda.' });
        if (ok) { setF({ applicationId: '', unitId: '', down: '', installments: '', firstDueDate: '' }); apps.reload(); onDone(); }
    };
    return (
        <form data-tb-tour="admin.celulares.nova-venda" onSubmit={save} className={`${cardCls} grid sm:grid-cols-2 lg:grid-cols-5 gap-3`}>
            <h3 className="sm:col-span-2 lg:col-span-5 font-semibold text-tinta">Nova venda (proposta aprovada)</h3>
            <Field id="v-app" label="Proposta"><select id="v-app" className={inputCls} value={f.applicationId} onChange={set('applicationId')}>
                <option value="">Selecione</option>{(apps.data ?? []).map(a => <option key={a.id} value={a.id}>{a.protocol} · {a.customer.name}</option>)}
            </select></Field>
            <Field id="v-unit" label="Unidade"><select id="v-unit" className={inputCls} value={f.unitId} onChange={set('unitId')}>
                <option value="">Selecione</option>{units.map(u => <option key={u.id} value={u.id}>{unitTitle(u)} ({INVENTORY_LABELS[u.commercialStatus] || u.commercialStatus})</option>)}
            </select></Field>
            <Field id="v-down" label="Entrada (R$)"><input id="v-down" inputMode="decimal" className={inputCls} value={f.down} onChange={set('down')} /></Field>
            <Field id="v-inst" label="Recorrências"><input id="v-inst" type="number" min={1} className={inputCls} value={f.installments} onChange={set('installments')} /></Field>
            <Field id="v-due" label="1º vencimento"><input id="v-due" type="date" className={inputCls} value={f.firstDueDate} onChange={set('firstDueDate')} /></Field>
            <div className="sm:col-span-2 lg:col-span-5"><ErrorBox message={err || apps.error} /></div>
            <Button type="submit" size="sm" variant="gold" isLoading={busy === 'sale'} className="sm:col-span-2 lg:col-span-5 sm:justify-self-start">Criar venda</Button>
        </form>
    );
};

const RELEASE_STEP_STATUS = [['pending', 'Pendente'], ['done', 'Concluído'], ['blocked', 'Bloqueado']];

const SaleDetail: React.FC<{ id: string; onClose: () => void }> = ({ id, onClose }) => {
    const { data: sale, error, loading, reload } = useLoad<AdminSale>(() => svc.admin.getSale(id), [id]);
    const { busy, exec } = useAction();
    const { addToast } = useToast();
    const [delivery, setDelivery] = useState({ deliveredAt: '', receivedBy: '', receiptUrl: '', notes: '' });
    const [manual, setManual] = useState({ installmentId: '', amount: '', receiptUrl: '', note: '' });
    const [uploadingReceipt, setUploadingReceipt] = useState(false);
    const [transferDate, setTransferDate] = useState('');
    const [stepEdits, setStepEdits] = useState<Record<string, { status: string; evidence: string }>>({});

    if (loading) return <section className={cardCls}><Loading /></section>;
    if (error || !sale) return <section className={cardCls}><ErrorBox message={error} onRetry={reload} /></section>;

    const act = async (key: string, fn: () => Promise<unknown>, ok: string, map?: Record<string, string>) => { if (await exec(key, fn, ok, map)) reload(); };

    const uploadReceipt = async (file?: File) => {
        if (!file) return;
        setUploadingReceipt(true);
        try { const url = await svc.uploadDocument(file); setManual(m => ({ ...m, receiptUrl: url })); }
        catch (e: any) { addToast(e.message, 'error'); } finally { setUploadingReceipt(false); }
    };

    const manualCents = parseReaisToCents(manual.amount);

    return (
        <section className={`${cardCls} space-y-5`} aria-label="Detalhe da venda">
            <div {...corpo('admin.celulares.venda_aberta', () => origemDaVenda(sale))} className="space-y-5">
            <div className="flex justify-between items-start">
                <div><p className="font-bold text-tinta">{sale.customer?.name || 'Venda'} · {sale.device?.model}</p><p className="text-xs text-z-apagado">{sale.device?.serialMasked} · {sale.device?.imeiMasked}</p><VerDetalhes chave="admin.celulares.venda_aberta" origem={() => origemDaVenda(sale)} rotulo={`venda para ${sale.customer?.name || 'cliente'}`} className="-ml-2" /></div>
                <button type="button" onClick={onClose} aria-label="Fechar detalhe" className="text-z-secundario hover:text-tinta"><X size={20} /></button>
            </div>
            <div className="grid sm:grid-cols-2 gap-x-6">
                <Row label="Status" value={<Badge status={sale.status}>{sale.status}</Badge>} />
                <Row label="Preço à vista" value={formatCents(sale.cashPriceCents)} />
                <Row label="Entrada" value={formatCents(sale.downPaymentCents)} />
                <Row label="Financiado" value={formatCents(sale.financedCents)} />
                <Row label="Total" value={formatCents(sale.totalCents)} />
                <Row label="Saldo" value={formatCents(sale.balanceCents)} strong />
            </div>
            </div>

            <div>
                <h3 className="text-sm font-semibold text-z-tinta-300 mb-2">Recorrências</h3>
                <div data-ui="table" aria-label="Tabela com rolagem horizontal" className="overflow-x-auto"><table className="w-full text-sm">
                    <thead className="text-left text-z-secundario"><tr><th className="py-1 pr-3">Nº</th><th className="pr-3">Vencimento</th><th className="pr-3">Valor</th><th className="pr-3">Pago</th><th>Status</th></tr></thead>
                    <tbody>{(sale.installments ?? []).map(i => (
                        <tr key={i.id} {...corpo('admin.celulares.recorrencia', () => origemDaRecorrencia(i, sale))} className="border-t border-z-divisoria">
                            <td className="py-1.5 pr-3 whitespace-nowrap">{i.number} <VerDetalhes chave="admin.celulares.recorrencia" origem={() => origemDaRecorrencia(i, sale)} rotulo={nomeRecorrencia(i)} /></td><td className="pr-3">{formatDate(i.dueDate)}</td><td className="pr-3">{formatCents(i.amountCents)}</td>
                            <td className="pr-3">{formatCents(i.paidCents)}</td><td><Badge status={i.status.toLowerCase()}>{i.status}</Badge></td>
                        </tr>
                    ))}</tbody>
                </table></div>
            </div>

            <div>
                <h3 className="text-sm font-semibold text-z-tinta-300 mb-2">Pagamentos</h3>
                {!sale.payments?.length ? <p className="text-sm text-z-apagado">Nenhum pagamento.</p> : (
                    <ul className="space-y-2">{sale.payments.map(p => (
                        <li key={p.id} {...corpo('admin.celulares.pagamento', () => origemDoPagamento(p, sale))} className="flex flex-wrap items-center gap-2 text-sm bg-z-cartao rounded-xl p-2.5">
                            <span className="text-tinta">{formatCents(p.amountCents)}</span>
                            <span className="text-z-apagado">{p.method || 'Método: Indisponível'} · {p.createdAt ? formatDateTime(p.createdAt) : 'Data: Indisponível'}</span>
                            <VerDetalhes chave="admin.celulares.pagamento" origem={() => origemDoPagamento(p, sale)} rotulo={`pagamento de ${formatCents(p.amountCents)}`} />
                            <Badge status={p.status}>{p.status}</Badge>
                            {p.receiptUrl && <a href={p.receiptUrl} target="_blank" rel="noopener noreferrer" className="text-acento-ouro hover:underline">Comprovante</a>}
                            {(p.needsSecondApproval || /second|awaiting/i.test(p.status)) && (
                                <Button size="sm" variant="outline" className="ml-auto" isLoading={busy === `pa-${p.id}`}
                                    onClick={() => act(`pa-${p.id}`, () => svc.admin.secondApprovePayment(p.id), 'Baixa efetivada.')}>2ª aprovação</Button>
                            )}
                        </li>
                    ))}</ul>
                )}
            </div>

            <form className="space-y-2 pt-3 border-t border-z-divisoria" onSubmit={e => {
                e.preventDefault();
                if (!manual.installmentId || !manualCents || !manual.receiptUrl || !manual.note.trim()) return;
                act('manual', () => svc.admin.manualPayment(sale.id, { installmentId: manual.installmentId, amountCents: manualCents, receiptUrl: manual.receiptUrl, note: manual.note.trim() }),
                    'Baixa manual registrada. Acima do limite, exige 2ª aprovação por outro admin.').then(() => setManual({ installmentId: '', amount: '', receiptUrl: '', note: '' }));
            }}>
                <h3 className="text-sm font-semibold text-z-tinta-300">Baixa manual</h3>
                <div className="grid sm:grid-cols-2 gap-2">
                    <Field id="m-inst" label="Recorrência"><select id="m-inst" className={inputCls} value={manual.installmentId} onChange={e => setManual({ ...manual, installmentId: e.target.value })}>
                        <option value="">Selecione</option>{(sale.installments ?? []).filter(i => i.status.toLowerCase() !== 'paid').map(i => <option key={i.id} value={i.id}>{i.number}ª · {formatDate(i.dueDate)} · {formatCents(i.amountCents - i.paidCents)}</option>)}
                    </select></Field>
                    <Field id="m-amount" label="Valor (R$)"><input id="m-amount" inputMode="decimal" className={inputCls} value={manual.amount} onChange={e => setManual({ ...manual, amount: e.target.value })} /></Field>
                    <Field id="m-note" label="Observação (obrigatória)"><input id="m-note" className={inputCls} value={manual.note} onChange={e => setManual({ ...manual, note: e.target.value })} /></Field>
                    <div className="space-y-1">
                        <span className="block text-sm font-medium text-z-tinta-300">Comprovante (obrigatório)</span>
                        <label className="flex items-center gap-2 text-sm text-acento-ouro cursor-pointer py-2.5 focus-within:ring-2 focus-within:ring-acento-foco rounded">
                            {uploadingReceipt ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />}
                            {manual.receiptUrl ? 'Comprovante enviado — trocar' : 'Enviar comprovante'}
                            <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={e => { uploadReceipt(e.target.files?.[0]); e.target.value = ''; }} />
                        </label>
                    </div>
                </div>
                <Button type="submit" size="sm" variant="gold" isLoading={busy === 'manual'} disabled={uploadingReceipt || !manual.installmentId || !manualCents || !manual.receiptUrl || !manual.note.trim()}>Registrar baixa</Button>
            </form>

            <div className="space-y-2 pt-3 border-t border-z-divisoria">
                <h3 className="text-sm font-semibold text-z-tinta-300">Contrato</h3>
                {sale.contract ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                        <Badge status={sale.contract.status}>{sale.contract.status === 'legal_template_pending' ? 'Modelo jurídico pendente' : sale.contract.status}</Badge>
                        {sale.contract.templateVersion && <span className="text-z-apagado">v{sale.contract.templateVersion}</span>}
                        {sale.contract.pdfUrl && <a href={sale.contract.pdfUrl} target="_blank" rel="noopener noreferrer" className="text-acento-ouro hover:underline">PDF</a>}
                    </div>
                ) : <p className="text-sm text-z-apagado">Não gerado.</p>}
                <Button size="sm" variant="outline" isLoading={busy === 'contract'} onClick={() => act('contract', async () => {
                    const c = await svc.admin.generateContract(sale.id);
                    if (c.status === 'legal_template_pending') throw new Error('Modelo jurídico ainda não aprovado. Contrato não gerado.');
                }, 'Contrato gerado.')}>Gerar contrato</Button>
            </div>

            <form className="space-y-2 pt-3 border-t border-z-divisoria" onSubmit={e => {
                e.preventDefault();
                if (!delivery.deliveredAt || !delivery.receivedBy.trim()) return;
                act('delivery', () => svc.admin.registerDelivery(sale.id, {
                    deliveredAt: new Date(delivery.deliveredAt).toISOString(), receivedBy: delivery.receivedBy.trim(),
                    receiptUrl: delivery.receiptUrl.trim() || undefined, notes: delivery.notes.trim() || undefined,
                }), 'Entrega registrada.');
            }}>
                <h3 className="text-sm font-semibold text-z-tinta-300">Entrega {sale.deliveries?.length ? `(${sale.deliveries.length} registrada)` : ''}</h3>
                {sale.deliveries?.map(d => <p key={d.id} className="text-sm text-z-secundario">{formatDateTime(d.deliveredAt)} — recebido por {d.receivedBy}</p>)}
                <div className="grid sm:grid-cols-2 gap-2">
                    <Field id="d-at" label="Data/hora da entrega"><input id="d-at" type="datetime-local" className={inputCls} value={delivery.deliveredAt} onChange={e => setDelivery({ ...delivery, deliveredAt: e.target.value })} /></Field>
                    <Field id="d-by" label="Recebido por"><input id="d-by" className={inputCls} value={delivery.receivedBy} onChange={e => setDelivery({ ...delivery, receivedBy: e.target.value })} /></Field>
                    <Field id="d-rec" label="URL do termo de recebimento (opcional)"><input id="d-rec" type="url" className={inputCls} value={delivery.receiptUrl} onChange={e => setDelivery({ ...delivery, receiptUrl: e.target.value })} /></Field>
                    <Field id="d-notes" label="Observações (opcional)"><input id="d-notes" className={inputCls} value={delivery.notes} onChange={e => setDelivery({ ...delivery, notes: e.target.value })} /></Field>
                </div>
                <Button type="submit" size="sm" variant="outline" isLoading={busy === 'delivery'} disabled={!delivery.deliveredAt || !delivery.receivedBy.trim()}>Registrar entrega</Button>
            </form>

            <div className="space-y-2 pt-3 border-t border-z-divisoria">
                <h3 className="text-sm font-semibold text-z-tinta-300">Transferência de titularidade</h3>
                <div className="flex flex-wrap items-end gap-2">
                    <Field id="t-date" label="Data da transferência"><input id="t-date" type="date" className={inputCls} value={transferDate} onChange={e => setTransferDate(e.target.value)} /></Field>
                    <Button size="sm" variant="outline" isLoading={busy === 'title'} disabled={!transferDate}
                        onClick={() => act('title', () => svc.admin.titleTransfer(sale.id, transferDate), 'Caso de liberação aberto.')}>Registrar</Button>
                </div>
                {sale.releaseCase && (
                    <div className="space-y-2">
                        <h4 className="text-xs font-semibold text-z-secundario">Checklist de liberação</h4>
                        {(sale.releaseCase.steps ?? []).map(s => {
                            const ed = stepEdits[s.step] ?? { status: s.status, evidence: s.evidence || '' };
                            return (
                                <div key={s.step} {...corpo('admin.celulares.etapa_liberacao', () => origemDaEtapa(s, sale))} className="bg-z-cartao rounded-xl p-2.5 grid sm:grid-cols-[1fr_auto_2fr_auto] gap-2 items-end">
                                    <div><span className="block text-sm text-tinta">{s.label || s.step}</span><VerDetalhes chave="admin.celulares.etapa_liberacao" origem={() => origemDaEtapa(s, sale)} rotulo={s.label || s.step} className="-ml-2" /></div>
                                    <label className="sr-only" htmlFor={`rs-${s.step}`}>Status de {s.label || s.step}</label>
                                    <select id={`rs-${s.step}`} className={inputCls} value={ed.status} onChange={e => setStepEdits({ ...stepEdits, [s.step]: { ...ed, status: e.target.value } })}>
                                        {RELEASE_STEP_STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                                        {!RELEASE_STEP_STATUS.some(([v]) => v === ed.status) && <option value={ed.status}>{ed.status}</option>}
                                    </select>
                                    <label className="sr-only" htmlFor={`re-${s.step}`}>Evidência</label>
                                    <input id={`re-${s.step}`} className={inputCls} placeholder="Evidência (link ou descrição)" value={ed.evidence} onChange={e => setStepEdits({ ...stepEdits, [s.step]: { ...ed, evidence: e.target.value } })} />
                                    <Button size="sm" variant="secondary" isLoading={busy === `rs-${s.step}`} disabled={!ed.evidence.trim()}
                                        onClick={() => act(`rs-${s.step}`, () => svc.admin.updateReleaseStep(sale.releaseCase!.id, s.step, { status: ed.status, evidence: ed.evidence.trim() }), 'Etapa atualizada.')}>Salvar</Button>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </section>
    );
};

const SalesTab: React.FC = () => {
    const [status, setStatus] = useState('');
    const sales = useLoad(() => svc.admin.listSales(status), [status]);
    const [sel, setSel] = useState<string | null>(null);
    return (
        <div className="space-y-4">
            <SaleCreateForm onDone={sales.reload} />
            <div className="grid lg:grid-cols-[2fr_3fr] gap-4">
                <section data-tb-tour="admin.celulares.vendas" className={cardCls}>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <H2>Vendas</H2>
                        <label className="sr-only" htmlFor="sale-status">Filtrar status</label>
                        <select id="sale-status" className={`${inputCls} w-auto`} value={status} onChange={e => setStatus(e.target.value)}>
                            <option value="">Todas</option><option value="active">Ativas</option><option value="paid_off">Quitadas</option><option value="in_collection">Em cobrança</option>
                        </select>
                    </div>
                    {sales.loading ? <Loading /> : sales.error ? <ErrorBox message={sales.error} onRetry={sales.reload} /> : !sales.data?.length ? <p className="text-sm text-z-apagado">Nenhuma venda.</p> : (
                        <ul className="space-y-2">{sales.data.map(s => (
                            <li key={s.id}>
                                <button type="button" onClick={() => setSel(s.id)} className={`w-full text-left p-3 rounded-xl border focus-visible:ring-2 focus-visible:ring-acento-foco ${sel === s.id ? 'border-acento-ouro' : 'border-z-divisoria hover:border-z-borda-forte'}`}>
                                    <div className="flex justify-between gap-2"><span className="text-sm text-tinta">{s.customer?.name || s.id}</span><Badge status={s.status}>{s.status}</Badge></div>
                                    <p className="text-xs text-z-secundario">{s.device?.model} · saldo {formatCents(s.balanceCents)}</p>
                                </button>
                                <VerDetalhes chave="admin.celulares.venda" origem={() => origemDaVenda(s)} rotulo={`venda para ${s.customer?.name || 'cliente'}`} />
                            </li>
                        ))}</ul>
                    )}
                </section>
                {sel && <SaleDetail key={sel} id={sel} onClose={() => setSel(null)} />}
            </div>
        </div>
    );
};

// ---------- Cobrança ----------

const CollectionTab: React.FC = () => {
    const policy = useLoad(svc.admin.getCollectionPolicy, []);
    const [f, setF] = useState({ reminderDaysBefore: '', graceDaysAfterDue: '', contactHour: '' });
    const [err, setErr] = useState<string | null>(null);
    const { busy, exec } = useAction();
    const sales = useLoad(() => svc.admin.listSales(), []);
    const [saleId, setSaleId] = useState('');
    const sale = useLoad(() => (saleId ? svc.admin.getSale(saleId) : Promise.resolve(null)), [saleId]);

    useEffect(() => {
        if (policy.data) setF({
            reminderDaysBefore: String(policy.data.reminderDaysBefore ?? ''), graceDaysAfterDue: String(policy.data.graceDaysAfterDue ?? ''), contactHour: String(policy.data.contactHour ?? ''),
        });
    }, [policy.data]);

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const body: CollectionPolicy = { reminderDaysBefore: toInt(f.reminderDaysBefore), graceDaysAfterDue: toInt(f.graceDaysAfterDue), contactHour: toInt(f.contactHour) };
        if (Object.values(body).some(v => v != null && (Number.isNaN(v) || v < 0)) || (body.contactHour != null && body.contactHour > 23)) {
            setErr('Use números inteiros. Horário de contato entre 0 e 23.'); return;
        }
        setErr(null);
        if (await exec('policy', () => svc.admin.updateCollectionPolicy(body), 'Política salva.')) policy.reload();
    };

    return (
        <div className="space-y-4">
            <form data-tb-tour="admin.celulares.politica" onSubmit={save} className={`${cardCls} space-y-3`}>
                <H2>Política de cobrança</H2>
                <p className="text-xs text-z-secundario">Lembretes respeitosos, dentro do horário configurado. Nenhuma ação sobre o aparelho é usada como cobrança.</p>
                {policy.loading ? <Loading /> : policy.error ? <ErrorBox message={policy.error} onRetry={policy.reload} /> : (
                    <div className="grid sm:grid-cols-3 gap-3">
                        <Field id="c-rem" label="Lembrete (dias antes)"><input id="c-rem" type="number" min={0} className={inputCls} value={f.reminderDaysBefore} onChange={e => setF({ ...f, reminderDaysBefore: e.target.value })} /></Field>
                        <Field id="c-grace" label="Carência (dias após vencimento)"><input id="c-grace" type="number" min={0} className={inputCls} value={f.graceDaysAfterDue} onChange={e => setF({ ...f, graceDaysAfterDue: e.target.value })} /></Field>
                        <Field id="c-hour" label="Horário de contato (0–23)"><input id="c-hour" type="number" min={0} max={23} className={inputCls} value={f.contactHour} onChange={e => setF({ ...f, contactHour: e.target.value })} /></Field>
                    </div>
                )}
                <ErrorBox message={err} />
                <Button type="submit" size="sm" variant="gold" isLoading={busy === 'policy'} disabled={policy.loading || !!policy.error}>Salvar política</Button>
            </form>

            <section data-tb-tour="admin.celulares.pausa" className={`${cardCls} space-y-3`}>
                <H2>Pausar cobrança de recorrência</H2>
                <Field id="c-sale" label="Venda">
                    <select id="c-sale" className={inputCls} value={saleId} onChange={e => setSaleId(e.target.value)}>
                        <option value="">Selecione</option>{(sales.data ?? []).map(s => <option key={s.id} value={s.id}>{s.customer?.name || s.id} · {s.device?.model}</option>)}
                    </select>
                </Field>
                {saleId && (sale.loading ? <Loading /> : sale.error ? <ErrorBox message={sale.error} onRetry={sale.reload} /> : (
                    <ul className="space-y-2">{(sale.data?.installments ?? []).filter(i => i.status.toLowerCase() !== 'paid').map(i => (
                        <li key={i.id} {...corpo('admin.celulares.recorrencia_cobranca', () => origemDaRecorrencia(i, sale.data))} className="flex flex-wrap items-center gap-3 bg-z-cartao rounded-xl p-2.5 text-sm">
                            <span className="flex-1 text-tinta">{i.number}ª · {formatDate(i.dueDate)} · {formatCents(i.amountCents - i.paidCents)}</span>
                            <VerDetalhes chave="admin.celulares.recorrencia_cobranca" origem={() => origemDaRecorrencia(i, sale.data)} rotulo={nomeRecorrencia(i)} />
                            {i.collectionPaused && <Badge status="pending">Pausada</Badge>}
                            <Button size="sm" variant="secondary" isLoading={busy === `cp-${i.id}`}
                                onClick={async () => { if (await exec(`cp-${i.id}`, () => svc.admin.pauseInstallmentCollection(i.id, !i.collectionPaused), i.collectionPaused ? 'Cobrança retomada.' : 'Cobrança pausada.')) sale.reload(); }}>
                                {i.collectionPaused ? 'Retomar' : 'Pausar'}
                            </Button>
                        </li>
                    ))}</ul>
                ))}
            </section>
        </div>
    );
};

// ---------- Configurações ----------

const SettingsTab: React.FC = () => {
    const { data, error, loading, reload } = useLoad<PhoneFinancingSettings>(svc.admin.getSettings, []);
    const [f, setF] = useState({ offerEnabled: false, commercialTerms: '', monthlyInterestPct: '', maxInstallments: '', minDownPct: '' });
    const [err, setErr] = useState<string | null>(null);
    const { busy, exec } = useAction();

    useEffect(() => {
        if (!data) return;
        const pct = (bps: number | null | undefined) => (bps == null ? '' : String(bps / 100).replace('.', ','));
        setF({ offerEnabled: !!data.offerEnabled, commercialTerms: data.commercialTerms || '', monthlyInterestPct: pct(data.monthlyInterestBps), maxInstallments: data.maxInstallments == null ? '' : String(data.maxInstallments), minDownPct: pct(data.minDownPaymentBps) });
    }, [data]);

    if (loading) return <Loading />;
    if (error || !data) return <ErrorBox message={error} onRetry={reload} />;

    const legalPending = data.legalTemplateStatus !== 'approved';
    const origemDoJuridico = (): Origem => ({
        titulo: 'Modelo jurídico', valor: legalPending ? 'Pendente' : 'Aprovado', definicao: 'Situação do contrato de venda de celular. Sem aprovação, a oferta fica desligada e nenhum contrato é gerado.', fonte: 'Configurações de celulares (GET /admin/phone-financing/settings)', periodo: 'Posição de agora',
        aviso: 'Esta tela não tem botão para aprovar o modelo jurídico.',
        campos: [['Oferta para clientes', data.offerEnabled ? 'Ligada' : 'Desligada'], ['Juros ao mês', formatBps(data.monthlyInterestBps)], ['Recorrências máximas', data.maxInstallments ?? 'Não definidas'], ['Entrada mínima', formatBps(data.minDownPaymentBps)]],
    });
    const toBps = (v: string) => { const c = parseReaisToCents(v); return v.trim() === '' ? null : c; }; // "2,5" → 250 (mesma escala de centavos)

    const save = async (e: React.FormEvent) => {
        e.preventDefault();
        const monthlyInterestBps = toBps(f.monthlyInterestPct), minDownPaymentBps = toBps(f.minDownPct), maxInstallments = toInt(f.maxInstallments);
        if (Number.isNaN(maxInstallments) || (maxInstallments != null && maxInstallments < 1) || (minDownPaymentBps != null && minDownPaymentBps > 10000)) {
            setErr('Valores inválidos. Recorrências: inteiro ≥ 1. Entrada mínima: até 100%.'); return;
        }
        setErr(null);
        const ok = await exec('settings', () => svc.admin.updateSettings({
            offerEnabled: f.offerEnabled, commercialTerms: f.commercialTerms.trim() || null, monthlyInterestBps, maxInstallments, minDownPaymentBps,
        }), 'Configurações salvas.', {
            OFFER_NOT_READY: 'Oferta não pode ser ligada: preencha juros, recorrências máximas e entrada mínima, e aguarde a aprovação do modelo jurídico.',
        });
        if (ok) reload(); else setF(x => ({ ...x, offerEnabled: !!data.offerEnabled }));
    };

    return (
        <form onSubmit={save} className="space-y-4">
            {legalPending && (
                <div {...corpo('admin.celulares.juridico', origemDoJuridico)} data-tb-tour="admin.celulares.juridico" role="alert" className="flex gap-3 p-4 rounded-2xl border-2 border-yellow-500/60 bg-yellow-500/10">
                    <AlertTriangle className="text-sinal-yellow-400 shrink-0" aria-hidden="true" />
                    <div className="text-sm">
                        <p className="font-bold text-sinal-yellow-200">Modelo jurídico pendente ({data.legalTemplateStatus || 'legal_template_pending'})</p>
                        <p className="text-sinal-yellow-100/80">Enquanto o contrato não for aprovado pelo jurídico, a oferta não pode ser ligada para clientes e nenhum contrato é gerado.</p>
                        <VerDetalhes chave="admin.celulares.juridico" origem={origemDoJuridico} rotulo="modelo jurídico pendente" className="-ml-2" />
                    </div>
                </div>
            )}
            <div data-tb-tour="admin.celulares.condicoes" className={`${cardCls} space-y-3`}>
                <H2>Condições comerciais</H2>
                <div className="grid sm:grid-cols-3 gap-3">
                    <Field id="st-int" label="Juros ao mês (%)" hint={`Atual: ${formatBps(data.monthlyInterestBps)}`}><input id="st-int" inputMode="decimal" className={inputCls} value={f.monthlyInterestPct} onChange={e => setF({ ...f, monthlyInterestPct: e.target.value })} /></Field>
                    <Field id="st-max" label="Recorrências máximas"><input id="st-max" type="number" min={1} className={inputCls} value={f.maxInstallments} onChange={e => setF({ ...f, maxInstallments: e.target.value })} /></Field>
                    <Field id="st-down" label="Entrada mínima (%)" hint={`Atual: ${formatBps(data.minDownPaymentBps)}`}><input id="st-down" inputMode="decimal" className={inputCls} value={f.minDownPct} onChange={e => setF({ ...f, minDownPct: e.target.value })} /></Field>
                </div>
                <Field id="st-terms" label="Texto de condições exibido ao cliente">
                    <textarea id="st-terms" rows={4} className={inputCls} value={f.commercialTerms} onChange={e => setF({ ...f, commercialTerms: e.target.value })} />
                </Field>
                <label className="flex items-center gap-3 text-sm text-tinta">
                    <input type="checkbox" className="accent-acento w-4 h-4" checked={f.offerEnabled} onChange={e => setF({ ...f, offerEnabled: e.target.checked })} />
                    Oferta ligada para clientes
                </label>
                {f.offerEnabled && legalPending && <p className="text-xs text-sinal-yellow-300" role="alert">Será recusado pelo servidor (OFFER_NOT_READY) enquanto o modelo jurídico estiver pendente.</p>}
                <ErrorBox message={err} />
                <Button type="submit" size="sm" variant="gold" isLoading={busy === 'settings'}>Salvar</Button>
            </div>
        </form>
    );
};

// ---------- Página ----------

const TABS = [
    { id: 'dashboard', label: 'Painel', C: DashboardTab },
    { id: 'applications', label: 'Propostas', C: ApplicationsTab },
    { id: 'inventory', label: 'Estoque', C: InventoryTab },
    { id: 'sales', label: 'Vendas', C: SalesTab },
    { id: 'collection', label: 'Cobrança', C: CollectionTab },
    { id: 'settings', label: 'Configurações', C: SettingsTab },
] as const;

export const PhoneFinancingAdmin: React.FC = () => {
    const [tab, setTab] = useState<(typeof TABS)[number]['id']>('dashboard');
    const [nonce, setNonce] = useState(0);
    const Active = TABS.find(t => t.id === tab)!.C;
    return (
        <div data-tb-ctx={`admin.celulares.${tab}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta">
            <div data-ui="page-heading" className="flex flex-wrap items-center justify-between gap-3 mb-6">
                <h1 className="text-2xl md:text-3xl font-bold text-acento-ouro">Financiamento de Celulares</h1>
                <Button size="sm" variant="secondary" onClick={() => setNonce(n => n + 1)} aria-label="Recarregar aba"><RefreshCw size={16} /> Recarregar</Button>
            </div>
            <div data-tb-tour="admin.celulares.abas" data-ui="tabs" role="tablist" aria-label="Seções" className="flex gap-2 overflow-x-auto pb-2 mb-4">
                {TABS.map(t => (
                    <button key={t.id} type="button" role="tab" id={`tab-${t.id}`} aria-selected={tab === t.id} aria-controls="pf-panel" onClick={() => setTab(t.id)}
                        className={`shrink-0 px-4 py-2 rounded-lg text-sm font-semibold border focus-visible:ring-2 focus-visible:ring-acento-foco ${tab === t.id ? 'bg-acento text-base-sobre-destaque border-acento' : 'bg-z-cartao text-z-tinta-300 border-z-divisoria hover:border-z-borda-forte'}`}>
                        {t.label}
                    </button>
                ))}
                <Link to="/admin/phone-financing/mdm" className="shrink-0 px-4 py-2 rounded-lg text-sm font-semibold border bg-z-cartao text-z-tinta-300 border-z-divisoria hover:border-z-borda-forte focus-visible:ring-2 focus-visible:ring-acento-foco inline-flex items-center gap-1">
                    Apple / MDM <ExternalLink size={14} aria-hidden="true" />
                </Link>
            </div>
            <div id="pf-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
                <Active key={`${tab}-${nonce}`} />
            </div>
        </div>
    );
};

export default PhoneFinancingAdmin;
