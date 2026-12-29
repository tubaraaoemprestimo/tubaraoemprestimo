// Dashboard Financeiro: movimento de caixa registrado, sem estimativa. Card, gráfico, tabela e detalhe usam a mesma seleção do servidor.
import React, { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart2, DollarSign, Loader2, TrendingDown, TrendingUp, Zap } from 'lucide-react';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { Button } from '../../components/Button';
import { Meses } from '../../components/AdvancedKPIs';
import { AtualizadoEm } from '../../components/admin/investigacao/AtualizadoEm';
import { cartao, dia, evento, mostrar, reais } from '../../components/admin/investigacao/loja';
import { useIndicadores, useVivo } from '../../components/admin/investigacao/useIndicadores';
import { autoNotificationService } from '../../services/autoNotificationService';
import { useToast } from '../../components/Toast';

const IDS = ['recebido_bruto', 'despesas', 'resultado', 'capital_liberado', 'capital_recuperado', 'juros_recebidos', 'encargos_recebidos', 'sem_composicao', 'devolucoes', 'repasses', 'a_classificar', 'saldo_movimento', 'sem_prova'];
const DICA = { contentStyle: { backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' } };
const eixo = (v: number) => (Math.abs(v) >= 100000 ? `${Math.round(v / 100000)}k` : String(Math.round(v / 100)));
const civil = (menos: number) => new Date(Date.now() - menos * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
interface Pagador { clienteId: string; cliente: string; pagamentos: number; emDia: number; valor: number; pontos: number }
interface Risco { clienteId: string; cliente: string; parcelas: number; contratos: number; vencido: number; dias: number }

export const FinancePage: React.FC = () => {
    const [period, setPeriod] = useState<'month' | 'year'>('month');
    const [viewMode, setViewMode] = useState<'overview' | 'cashflow' | 'ranking'>('overview');
    const [runningCollections, setRunningCollections] = useState(false);
    const { addToast } = useToast();
    const q = useIndicadores(IDS, { periodo: period === 'month' ? 'mes' : 'ano', comparar: '1' }), posicao = useIndicadores(['contratos_ativos', 'vencido']);
    const de = civil(6), ate = civil(0);
    const semana = useVivo<{ corte: string; pontos: any[] }>(viewMode === 'cashflow' ? `/indicadores/serie?ids=entradas,saidas,saldo_movimento&passo=dia&de=${de}&ate=${ate}` : null);
    const pagadores = useVivo<{ criterio: string; itens: Pagador[] }>(viewMode === 'ranking' ? '/indicadores/ranking?tipo=pagadores' : null), risco = useVivo<{ criterio: string; itens: Risco[] }>(viewMode === 'ranking' ? '/indicadores/ranking?tipo=risco' : null);
    const atualizar = () => { for (const x of [q, posicao, semana, pagadores, risco]) void x.atualizar(); };

    const handleRunCollections = async () => {
        if (!confirm('Disparar cobranças automáticas para todas as recorrências vencidas e a vencer (regras configuradas)?\nIsso enviará WhatsApp, Email e Push.')) return;

        setRunningCollections(true);
        try {
            const result = await autoNotificationService.triggerManualCollections();
            if (result.success) {
                addToast(`Cobranças disparadas! Sucesso: ${result.results?.collections?.sent || 0}`, 'success');
            } else {
                throw new Error(result.error);
            }
        } catch (error: any) {
            console.error(error);
            addToast(`Erro ao disparar cobranças: ${error.message}`, 'error');
        } finally {
            setRunningCollections(false);
        }
    };

    const v = (id: string) => { const i = q.i(id); return i ? mostrar(i.valor, i.unidade) : '...'; };
    const contra = (id: string) => { const c = q.i(id)?.comparacao; return !c ? '' : c.variacao == null ? 'Sem base para comparar' : `${c.variacao > 0 ? '+' : ''}${c.variacao.toLocaleString('pt-BR')}% contra ${c.periodo}`; };
    const Seta = ({ id }: { id: string }) => { const x = q.i(id)?.comparacao?.variacao; return x == null || x === 0 ? null : x > 0 ? <ArrowUpRight size={12} className="inline" aria-hidden="true" /> : <ArrowDownRight size={12} className="inline" aria-hidden="true" />; };
    const partes = [['capital_recuperado', 'Capital', 'rgb(var(--t-grafico-azul))'], ['juros_recebidos', 'Juros', 'rgb(var(--t-grafico-verde))'], ['encargos_recebidos', 'Multa e mora', 'rgb(var(--t-grafico-ouro))'], ['sem_composicao', 'Sem divisão', 'rgb(var(--t-grafico-roxo))']].map(([id, name, color]) => ({ id, name, color, value: q.i(id)?.valor || 0 }));
    const fluxo: [string, string, 1 | -1][] = [['recebido_bruto', 'Recebido de clientes', 1], ['devolucoes', 'Devolvido a clientes', -1], ['capital_liberado', 'Empréstimos liberados', -1], ['repasses', 'Repasses a investidores', -1], ['despesas', 'Despesas registradas', -1]];

    return (
        <div data-tb-ctx={`admin.fluxo.${viewMode}`} data-ui="module" className="p-4 md:p-8 bg-base-fundo min-h-screen text-tinta pb-32">
            <div data-ui="page-heading" className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 gap-4">
                <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-2">
                    <DollarSign size={32} /> Dashboard Financeiro
                </h1>
                <div data-tb-tour="admin.fluxo.visoes" data-ui="tabs" className="flex gap-2">
                    {(['overview', 'cashflow', 'ranking'] as const).map(mode => (
                        <button
                            key={mode}
                            onClick={() => setViewMode(mode)}
                            className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${viewMode === mode ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-secundario hover:bg-z-trilho'
                                }`}
                        >
                            {mode === 'overview' ? 'Visão Geral' : mode === 'cashflow' ? 'Fluxo de Caixa' : 'Ranking'}
                        </button>
                    ))}
                </div>
            </div>

            {/* Actions Bar */}
            <div className="flex flex-wrap justify-between items-center mb-8 gap-4 bg-z-cartao/50 p-4 rounded-xl border border-z-divisoria">
                <div data-tb-tour="admin.fluxo.periodo" className="flex gap-2">
                    <button
                        onClick={() => setPeriod('month')}
                        className={`px-4 py-2 rounded-lg text-sm ${period === 'month' ? 'bg-acento text-base-sobre-destaque font-bold' : 'bg-z-apoio text-z-secundario'}`}
                    >
                        Este Mês
                    </button>
                    <button
                        onClick={() => setPeriod('year')}
                        className={`px-4 py-2 rounded-lg text-sm ${period === 'year' ? 'bg-acento text-base-sobre-destaque font-bold' : 'bg-z-apoio text-z-secundario'}`}
                    >
                        Este Ano
                    </button>
                </div>
                <AtualizadoEm corte={q.dados?.corte} erro={q.erro} carregando={q.carregando} onAtualizar={atualizar} className="md:ml-auto" />
                <div data-tb-tour="admin.fluxo.cobrancas" className="flex gap-2">
                    <Button
                        onClick={handleRunCollections}
                        isLoading={runningCollections}
                        className="bg-sinal-red-600 hover:bg-sinal-red-700 text-white"
                    >
                        {runningCollections ? <Loader2 size={16} className="animate-spin mr-2" /> : <Zap size={16} className="mr-2" />}
                        Disparar Cobranças
                    </Button>
                </div>
            </div>

            {!q.dados && <p role={q.erro ? 'alert' : 'status'} className="py-10 text-center text-z-secundario">{q.erro || 'Carregando os números...'}</p>}

            {viewMode === 'overview' && q.dados && (
                <>
                    <div data-tb-tour="admin.fluxo.totais" data-ui="totals" className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                        <div {...cartao('admin.fluxo.recebido', q.origem('recebido_bruto'))} className="bg-gradient-to-br from-green-500/20 to-sinal-green-900/10 border border-green-500/30 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-2"><TrendingUp className="text-sinal-green-400" size={20} /><span className="text-z-secundario text-sm">Recebido de clientes</span></div>
                            <p className="text-2xl font-bold text-tinta break-words tabular-nums">{v('recebido_bruto')}</p>
                            <p className="text-xs text-z-secundario mt-1"><Seta id="recebido_bruto" /> {contra('recebido_bruto')}</p>
                        </div>
                        <div {...cartao('admin.fluxo.despesas', q.origem('despesas'))} className="bg-gradient-to-br from-red-500/20 to-sinal-red-900/10 border border-red-500/30 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-2"><TrendingDown className="text-sinal-red-400" size={20} /><span className="text-z-secundario text-sm">Despesas registradas</span></div>
                            <p className="text-2xl font-bold text-tinta break-words tabular-nums">{v('despesas')}</p>
                            <p className="text-xs text-z-secundario mt-1">{q.i('despesas')?.quantidade ? contra('despesas') : 'Nenhuma despesa lançada no período'}</p>
                        </div>
                        <div {...cartao('admin.fluxo.resultado', q.origem('resultado'))} className="bg-gradient-to-br from-acento-ouro/20 to-sinal-yellow-900/10 border border-acento-ouro/30 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-2"><DollarSign className="text-acento-marca" size={20} /><span className="text-z-secundario text-sm">Resultado</span></div>
                            <p className="text-2xl font-bold text-tinta break-words tabular-nums">{v('resultado')}</p>
                            <p className="text-xs text-z-secundario mt-1">{q.i('resultado')?.disponibilidade === 'completa' ? 'Juros e encargos menos despesas' : `Parcial: ${v('sem_composicao')} sem divisão de juros`}</p>
                        </div>
                        <div {...cartao('admin.fluxo.liberado', q.origem('capital_liberado'))} className="bg-gradient-to-br from-blue-500/20 to-sinal-blue-900/10 border border-blue-500/30 rounded-2xl p-6">
                            <div className="flex items-center gap-2 mb-2"><BarChart2 className="text-sinal-blue-400" size={20} /><span className="text-z-secundario text-sm">Empréstimos liberados</span></div>
                            <p className="text-2xl font-bold text-tinta break-words tabular-nums">{v('capital_liberado')}</p>
                            <p className="text-xs text-z-secundario mt-1">{q.i('capital_liberado')?.quantidade} liberação(ões) no período</p>
                        </div>
                    </div>

                    <div data-tb-tour="admin.fluxo.dre" className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
                        <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-lg font-bold text-tinta mb-1">Do que é feito o recebido</h3>
                            <p className="mb-4 text-sm text-z-secundario">Depois de devoluções. As partes somam {reais(partes.reduce((s, p) => s + p.value, 0))}.</p>
                            <div className="h-[200px]">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={partes} layout="vertical">
                                        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" />
                                        <XAxis type="number" stroke="rgb(var(--t-grafico-eixo))" tickFormatter={eixo} />
                                        <YAxis type="category" dataKey="name" width={92} stroke="rgb(var(--t-grafico-eixo))" />
                                        <Tooltip {...DICA} formatter={(value: number) => [reais(value), '']} />
                                        <Bar dataKey="value" radius={[0, 4, 4, 0]}>{partes.map(p => <Cell key={p.id} fill={p.color} />)}</Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                            <div className="mt-4 divide-y divide-z-linha text-sm">{partes.map(p => <div key={p.id} {...cartao(`admin.fluxo.parte.${p.id}`, q.origem(p.id))} className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg"><span className="flex items-center gap-2"><span aria-hidden="true" className="h-3 w-3 rounded-full" style={{ backgroundColor: p.color }} />{p.name}</span><b className="tabular-nums">{reais(p.value)}</b></div>)}</div>
                        </div>

                        <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                            <h3 className="text-lg font-bold text-tinta mb-1">Entradas e saídas do período</h3>
                            <p className="mb-4 text-sm text-z-secundario">Movimento de caixa registrado. Não é saldo do banco.</p>
                            <div className="divide-y divide-z-linha text-sm">
                                {fluxo.map(([id, nome, sinal]) => <div key={id} {...cartao(`admin.fluxo.movimento.${id}`, q.origem(id))} className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg"><span>{nome}</span><b className={`tabular-nums ${sinal < 0 && q.i(id)?.valor ? 'text-sinal-red-400' : 'text-tinta'}`}>{reais((q.i(id)?.valor || 0) * sinal || 0)}</b></div>)}
                                <div {...cartao('admin.fluxo.saldo', q.origem('saldo_movimento'))} className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg font-bold"><span>Entradas menos saídas</span><span className="tabular-nums">{v('saldo_movimento')}</span></div>
                                {!!q.i('a_classificar')?.quantidade && <div {...cartao('admin.fluxo.a_classificar', q.origem('a_classificar'))} className="flex min-h-[44px] items-center justify-between gap-3 rounded-lg text-sinal-yellow-400"><span>A classificar, fora do total</span><b className="tabular-nums">{q.i('a_classificar')!.quantidade} lançamento(s)</b></div>}
                            </div>
                            <h4 className="mt-6 font-semibold">Posição de agora</h4>
                            <div className="divide-y divide-z-linha text-sm">
                                <div {...cartao('admin.fluxo.contratos_ativos', posicao.origem('contratos_ativos'))} className="flex min-h-[44px] items-center justify-between rounded-lg"><span>Contratos ativos</span><b className="tabular-nums">{mostrar(posicao.i('contratos_ativos')?.valor, 'quantidade')}</b></div>
                                <div {...cartao('admin.fluxo.vencido', posicao.origem('vencido'))} className="flex min-h-[44px] items-center justify-between rounded-lg"><span>Vencido e não pago, sem multa</span><b className="tabular-nums">{reais(posicao.i('vencido')?.valor)}</b></div>
                            </div>
                        </div>
                    </div>
                </>
            )}

            {viewMode === 'cashflow' && (
                <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <h3 className="text-lg font-bold text-tinta mb-1">Fluxo de Caixa - Últimos 7 Dias</h3>
                    <p className="mb-6 text-sm text-z-secundario">{dia(de)} a {dia(ate)}, dia de Brasília. {semana.erro}</p>
                    <div data-tb-tour="admin.fluxo.grafico" className="h-[400px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={semana.dados?.pontos || []}>
                                <defs>
                                    <linearGradient id="colorInflow" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="rgb(var(--t-grafico-verde))" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="rgb(var(--t-grafico-verde))" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorOutflow" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="rgb(var(--t-grafico-vermelho))" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="rgb(var(--t-grafico-vermelho))" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" />
                                <XAxis dataKey="dia" stroke="rgb(var(--t-grafico-eixo))" tickFormatter={d => dia(d).slice(0, 5)} />
                                <YAxis stroke="rgb(var(--t-grafico-eixo))" tickFormatter={eixo} />
                                <Tooltip {...DICA} formatter={(value: number, n: string) => [reais(value), n]} labelFormatter={d => dia(String(d))} />
                                <Area type="monotone" dataKey="entradas" stroke="rgb(var(--t-grafico-verde))" strokeWidth={2} fillOpacity={1} fill="url(#colorInflow)" name="Entrada" />
                                <Area type="monotone" dataKey="saidas" stroke="rgb(var(--t-grafico-vermelho))" strokeWidth={2} fillOpacity={1} fill="url(#colorOutflow)" name="Saída" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                    <div data-tb-tour="admin.fluxo.tabela" data-ui="table" aria-label="Tabela com rolagem horizontal" className="mt-6 overflow-x-auto">
                        <Meses aberta pontos={semana.dados?.pontos || []} rotulo={dia} colunas={[['entradas', 'Entradas'], ['saidas', 'Saídas'], ['saldo_movimento', 'Entradas menos saídas']]} abrir={(c, d) => [`admin.fluxo.dia.${c}`, { indicador: c, filtro: { de: d, ate: d } }]} />
                    </div>
                </div>
            )}

            {viewMode === 'ranking' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div data-tb-tour="admin.fluxo.pagadores" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-lg font-bold text-tinta mb-1 flex items-center gap-2"><TrendingUp className="text-sinal-green-400" size={20} /> Top Pagadores</h3>
                        <p className="mb-6 text-sm text-z-secundario">{pagadores.dados?.criterio || pagadores.erro || 'Carregando...'}</p>
                        <div className="space-y-4">
                            {(pagadores.dados?.itens || []).slice(0, 5).map((c, index) => (
                                <div key={c.clienteId} {...cartao('admin.fluxo.pagador', evento('clientes', c.clienteId, c.cliente))} className="flex items-center gap-4 p-3 bg-base-poco rounded-xl">
                                    <div className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center font-bold ${index === 0 ? 'bg-acento text-base-sobre-destaque' : index === 1 ? 'bg-zinc-400 text-black' : index === 2 ? 'bg-amber-700 text-white' : 'bg-z-apoio text-z-secundario'}`}>{index + 1}</div>
                                    <div className="min-w-0 flex-1"><p className="font-bold text-tinta break-words">{c.cliente}</p><p className="text-sm text-z-secundario">{c.pagamentos} pagamento(s), {c.emDia} em dia, {reais(c.valor)}</p></div>
                                    <div className="text-right"><p className="font-bold text-sinal-green-400 tabular-nums">{c.pontos}</p><p className="text-xs text-z-secundario">pontos</p></div>
                                </div>
                            ))}
                            {pagadores.dados && !pagadores.dados.itens.length && <p className="py-6 text-center text-sm text-z-secundario">Nenhum comprovante aprovado ainda.</p>}
                        </div>
                    </div>

                    <div data-tb-tour="admin.fluxo.risco" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                        <h3 className="text-lg font-bold text-tinta mb-1 flex items-center gap-2"><TrendingDown className="text-sinal-red-400" size={20} /> Maiores valores vencidos</h3>
                        <p className="mb-6 text-sm text-z-secundario">{risco.dados?.criterio || risco.erro || 'Carregando...'}</p>
                        <div className="space-y-4">
                            {(risco.dados?.itens || []).slice(0, 5).map((c, index) => (
                                <div key={c.clienteId} {...cartao('admin.fluxo.vencido_cliente', evento('clientes', c.clienteId, c.cliente))} className="flex items-center gap-4 p-3 bg-base-poco rounded-xl border border-sinal-red-900/30">
                                    <div className="w-8 h-8 shrink-0 rounded-full bg-sinal-red-900/50 flex items-center justify-center font-bold text-sinal-red-400">{index + 1}</div>
                                    <div className="min-w-0 flex-1"><p className="font-bold text-tinta break-words">{c.cliente}</p><p className="text-sm text-z-secundario">{c.parcelas} parcela(s), até {c.dias} dia(s) de atraso</p></div>
                                    <p className="shrink-0 text-right font-bold text-sinal-red-400 tabular-nums">{reais(c.vencido)}</p>
                                </div>
                            ))}
                            {risco.dados && !risco.dados.itens.length && <p className="py-6 text-center text-sm text-z-secundario">Nenhuma parcela vencida.</p>}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
