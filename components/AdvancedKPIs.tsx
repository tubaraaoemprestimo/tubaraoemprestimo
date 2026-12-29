// Indicadores avançados da Visão Geral. Todo número vem do servidor, da mesma seleção que o detalhe abre.
import React, { useEffect, useState } from 'react';
import { AreaChart, Area, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { AlertTriangle, Calendar, CheckCircle, DollarSign, Percent, Target, TrendingUp, Users, Zap } from 'lucide-react';
import { api } from '../services/apiClient';
import type { GoalsSettings } from '../types';
import { cartao, mostrar, reais, type Origem } from './admin/investigacao/loja';
import { useIndicadores, useVivo } from './admin/investigacao/useIndicadores';
import { AtualizadoEm } from './admin/investigacao/AtualizadoEm';

const IDS = ['capital_contratado', 'recebido_bruto', 'clientes_cadastrados', 'clientes_ativos', 'taxa_vencido', 'taxa_aprovacao', 'ticket_medio', 'parcelas_medias', 'pedidos_total', 'pedidos_decididos', 'pedidos_aprovados', 'contratos_total', 'taxa_conversao', 'sem_prova'];
const MES = ['capital_liberado', 'clientes_cadastrados', 'recebido_bruto', 'taxa_aprovacao'];
interface Serie { corte: string; pontos: ({ dia: string } & Record<string, number>)[] }
const mesCurto = (d: string) => { const [a, m] = d.split('-'); return `${['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'][+m - 1]}/${a.slice(2)}`; };
const eixo = (v: number) => (Math.abs(v) >= 100000 ? `${Math.round(v / 100000)}k` : String(Math.round(v / 100)));
const fimDoMes = (d: string) => { const [a, m] = d.split('-').map(Number); return `${d.slice(0, 8)}${new Date(Date.UTC(a, m, 0)).getUTCDate()}`; };
const DICA = { contentStyle: { backgroundColor: 'rgb(var(--t-grafico-painel))', border: '1px solid rgb(var(--t-grafico-grade))', borderRadius: '8px' } };
const SITUACOES: Record<string, string> = { ACTIVE: 'Ativos', COMPLETED: 'Quitados', PAID: 'Pagos', CANCELLED: 'Cancelados', APPROVED: 'Aprovados', PAUSED: 'Pausados', DEFAULT: 'Em atraso' };

export const AdvancedKPIs: React.FC = () => {
    const q = useIndicadores(IDS), mes = useIndicadores(MES, { periodo: 'mes', comparar: '1' });
    const serie = useVivo<Serie>('/indicadores/serie?ids=capital_liberado,recebido_bruto,clientes_cadastrados&passo=mes&periodo=ano');
    const situacoes = useVivo<any>('/indicadores/contratos_total');
    const [metas, setMetas] = useState<GoalsSettings | null>(null), [semMetas, setSemMetas] = useState('');
    useEffect(() => { let vivo = true; api.get<any>('/settings/goals').then(({ data, error }) => { if (!vivo) return; if (error) setSemMetas('Não foi possível ler as metas.'); else setMetas(data); }); return () => { vivo = false; }; }, []);

    if (!q.dados) return q.erro
        ? <div role="alert" className="space-y-3 text-sinal-red-400"><p>{q.erro}</p><button type="button" onClick={q.atualizar} className="min-h-[44px] underline">Tentar novamente</button></div>
        : <p role="status" className="text-z-secundario">Carregando indicadores...</p>;

    const v = (id: string) => { const i = q.i(id); return i ? mostrar(i.valor, i.unidade) : 'Indisponível'; };
    const pontos = (serie.dados?.pontos || []).map(p => ({ ...p, name: mesCurto(p.dia) }));
    const projecoes = Array.isArray(metas?.projections) ? metas!.projections : [];
    // Metas e projeções: só as cadastradas pela pessoa. Sem cadastro, não há percentual.
    const meta = (n?: number | null) => (Number(n) > 0 ? Number(n) : null);
    const contratos: { nome: string; quantidade: number }[] = situacoes.dados?.filtros?.situacoes || [], total = contratos.reduce((s, c) => s + c.quantidade, 0);
    const passos: [string, string][] = [['Solicitações', 'pedidos_total'], ['Decididas', 'pedidos_decididos'], ['Aprovadas', 'pedidos_aprovados'], ['Contratos', 'contratos_total']];
    const base = q.i('pedidos_total')?.valor || 0, novos = mes.i('clientes_cadastrados');
    const doMes = (indicador: string, dia: string): Origem => ({ indicador, filtro: { de: dia, ate: fimDoMes(dia) } });

    return (
        <div data-ui="advanced" className="space-y-6">
            <AtualizadoEm corte={q.dados.corte} erro={q.erro || mes.erro || serie.erro} carregando={q.carregando} onAtualizar={() => { void q.atualizar(); void mes.atualizar(); void serie.atualizar(); void situacoes.atualizar(); }} />
            <div data-tb-tour="admin.painel.indicadores" data-ui="metric-strip" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <KPICard titulo="Capital contratado" valor={v('capital_contratado')} nota={`${v('contratos_total')} contratos, todos os tempos`} icon={DollarSign} color="gold" detalhe={['admin.painel.capital_contratado', q.origem('capital_contratado')]} />
                <KPICard titulo="Recebido de clientes" valor={v('recebido_bruto')} nota={q.i('sem_prova')?.quantidade ? `${v('sem_prova')} sem comprovante` : 'desde o primeiro registro'} icon={CheckCircle} color="green" detalhe={['admin.painel.recebido_total', q.origem('recebido_bruto')]} />
                <KPICard titulo="Clientes cadastrados" valor={v('clientes_cadastrados')} nota={novos ? `${mostrar(novos.valor, 'quantidade')} este mês` : ''} icon={Users} color="blue" detalhe={['admin.painel.clientes_cadastrados', q.origem('clientes_cadastrados')]} />
                <KPICard titulo="Clientes ativos" valor={v('clientes_ativos')} nota="com contrato ou pedido aberto" icon={Zap} color="gold" detalhe={['admin.painel.clientes_ativos', q.origem('clientes_ativos')]} />
                <KPICard titulo="Vencido sobre contratado" valor={v('taxa_vencido')} nota={`${reais(q.i('taxa_vencido')?.partes?.numerador.valor)} vencidos, sem multa`} icon={AlertTriangle} color="red" detalhe={['admin.painel.taxa_vencido', q.origem('taxa_vencido')]} />
            </div>

            <div data-ui="totals" className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <MiniKPI label="Taxa de aprovação" value={v('taxa_aprovacao')} icon={Percent} color="text-sinal-green-400" detalhe={['admin.painel.taxa_aprovacao', q.origem('taxa_aprovacao')]} />
                <MiniKPI label="Valor médio por contrato" value={v('ticket_medio')} icon={Target} color="text-acento-ouro" detalhe={['admin.painel.ticket_medio', q.origem('ticket_medio')]} />
                <MiniKPI label="Recorrências por contrato" value={v('parcelas_medias')} icon={Calendar} color="text-sinal-blue-400" detalhe={['admin.painel.parcelas_medias', q.origem('parcelas_medias')]} />
                <MiniKPI label="Projeção mensal" value={projecoes.length ? reais(Math.round(projecoes.reduce((s, p) => s + Number(p?.target || 0), 0) / projecoes.length * 100)) : 'Indisponível'} icon={TrendingUp} color="text-sinal-purple-400" detalhe={['admin.painel.projecao', () => ({ titulo: 'Projeção mensal', valor: projecoes.length ? reais(Math.round(projecoes.reduce((s, p) => s + Number(p?.target || 0), 0) / projecoes.length * 100)) : 'Indisponível', definicao: 'Média das metas mensais cadastradas em Configurações. É uma meta digitada, não uma previsão calculada.', fonte: 'Configurações, Metas (GET /settings/goals)', aviso: projecoes.length ? undefined : semMetas || 'Nenhuma meta mensal foi cadastrada.', registros: projecoes.map(p => ({ id: p.month, titulo: p.month, valor: reais(Math.round(Number(p.target || 0) * 100)) })), rota: { rotulo: 'Abrir Configurações', para: '/admin/settings' } })]} />
            </div>

            <div data-tb-tour="admin.painel.tendencias" data-ui="charts" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Grafico titulo="Volume mensal" nota="Empréstimos liberados e recebido de clientes, este ano" erro={serie.erro} vazio={!pontos.length}
                    tabela={<Meses pontos={pontos} colunas={[['capital_liberado', 'Liberado'], ['recebido_bruto', 'Recebido']]} abrir={(c, d) => [`admin.painel.volume.${c}`, doMes(c, d)]} />}>
                    <AreaChart data={pontos}>
                        <defs>
                            <linearGradient id="colorEmprestado" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="rgb(var(--t-grafico-ouro))" stopOpacity={0.3} /><stop offset="95%" stopColor="rgb(var(--t-grafico-ouro))" stopOpacity={0} /></linearGradient>
                            <linearGradient id="colorRecebido" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="rgb(var(--t-grafico-verde))" stopOpacity={0.3} /><stop offset="95%" stopColor="rgb(var(--t-grafico-verde))" stopOpacity={0} /></linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" vertical={false} />
                        <XAxis dataKey="name" stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                        <YAxis stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} tickFormatter={eixo} />
                        <Tooltip {...DICA} formatter={(x: number, n: string) => [reais(x), n]} />
                        <Area type="monotone" dataKey="capital_liberado" stroke="rgb(var(--t-grafico-ouro))" strokeWidth={2} fillOpacity={1} fill="url(#colorEmprestado)" name="Liberado" />
                        <Area type="monotone" dataKey="recebido_bruto" stroke="rgb(var(--t-grafico-verde))" strokeWidth={2} fillOpacity={1} fill="url(#colorRecebido)" name="Recebido" />
                    </AreaChart>
                </Grafico>
                <Grafico titulo="Metas mensais" nota="Cadastradas em Configurações, Metas" erro={semMetas} vazio={!projecoes.length} semDados="Nenhuma meta mensal cadastrada."
                    tabela={<ul className="mt-3 divide-y divide-z-linha text-sm">{projecoes.map(p => <li key={p.month} className="flex justify-between py-2"><span>{p.month}</span><b className="tabular-nums">{reais(Math.round(Number(p.target || 0) * 100))}</b></li>)}</ul>}>
                    <LineChart data={projecoes.map(p => ({ name: p.month, meta: Number(p.target || 0) * 100 }))}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" vertical={false} />
                        <XAxis dataKey="name" stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                        <YAxis stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} tickFormatter={eixo} />
                        <Tooltip {...DICA} formatter={(x: number) => [reais(x), 'Meta']} />
                        <Line type="monotone" dataKey="meta" stroke="rgb(var(--t-grafico-roxo))" strokeWidth={2} strokeDasharray="5 5" dot={{ fill: 'rgb(var(--t-grafico-roxo))', r: 4 }} name="Meta" />
                    </LineChart>
                </Grafico>
            </div>

            <div data-tb-tour="admin.painel.funil" data-ui="insights" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <h3 className="text-lg font-bold text-tinta mb-1">Da solicitação ao contrato</h3>
                    <p className="mb-4 text-sm text-z-secundario">Visitas e simulações não são medidas.</p>
                    <div className="space-y-3">
                        {passos.map(([nome, id]) => { const n = q.i(id)?.valor || 0; return (
                            <div key={id} {...cartao(`admin.painel.funil.${id}`, q.origem(id))} className="rounded-lg">
                                <div className="mb-1 flex items-center justify-between text-sm"><span className="text-z-secundario">{nome}</span><span><b className="text-tinta tabular-nums">{n.toLocaleString('pt-BR')}</b>{base > 0 && id !== 'pedidos_total' && <span className="ml-1 text-xs text-z-secundario">({Math.round((n / base) * 1000) / 10}%)</span>}</span></div>
                                <div className="h-3 overflow-hidden rounded-lg bg-z-apoio"><div className="h-full rounded-lg" style={{ width: `${base ? Math.min(100, (n / base) * 100) : 0}%`, backgroundColor: 'rgb(var(--t-grafico-ouro))' }} /></div>
                            </div>); })}
                    </div>
                    <div {...cartao('admin.painel.taxa_conversao', q.origem('taxa_conversao'))} className="mt-4 flex justify-between border-t border-z-divisoria pt-4 text-sm"><span className="text-z-secundario">Viraram contrato</span><span className="font-bold text-acento-ouro">{v('taxa_conversao')}</span></div>
                </div>

                <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <h3 className="text-lg font-bold text-tinta mb-4">Situação dos contratos</h3>
                    {!situacoes.dados ? <p className="text-sm text-z-secundario">{situacoes.erro || 'Carregando...'}</p> : !contratos.length ? <p className="text-sm text-z-secundario">Nenhum contrato criado.</p> : <div className="space-y-3">
                        {contratos.map(c => (
                            <div key={c.nome} {...cartao('admin.painel.situacao_contratos', { indicador: 'contratos_total', selecao: { situacao: c.nome } })} className="rounded-lg">
                                <div className="mb-1 flex justify-between text-sm"><span className="text-z-secundario">{SITUACOES[c.nome] || c.nome}</span><span><b className="text-tinta tabular-nums">{c.quantidade}</b><span className="ml-1 text-xs text-z-secundario">({Math.round((c.quantidade / total) * 1000) / 10}%)</span></span></div>
                                <div className="h-3 overflow-hidden rounded-lg bg-z-apoio"><div className="h-full rounded-lg" style={{ width: `${(c.quantidade / total) * 100}%`, backgroundColor: c.nome === 'ACTIVE' ? 'rgb(var(--t-grafico-verde))' : c.nome === 'CANCELLED' ? 'rgb(var(--t-grafico-vermelho))' : 'rgb(var(--t-grafico-azul))' }} /></div>
                            </div>))}
                    </div>}
                </div>

                <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                    <h3 className="text-lg font-bold text-tinta mb-4">Novos cadastros</h3>
                    {pontos.length ? <div className="h-[200px]"><ResponsiveContainer width="100%" height="100%"><BarChart data={pontos}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--t-grafico-grade))" vertical={false} />
                        <XAxis dataKey="name" stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} />
                        <YAxis stroke="rgb(var(--t-grafico-eixo))" axisLine={false} tickLine={false} allowDecimals={false} />
                        <Tooltip {...DICA} formatter={(x: number) => [x.toLocaleString('pt-BR'), 'Cadastros']} />
                        <Bar dataKey="clientes_cadastrados" fill="rgb(var(--t-grafico-azul))" radius={[4, 4, 0, 0]} name="Cadastros" />
                    </BarChart></ResponsiveContainer></div> : <p className="text-sm text-z-secundario">{serie.erro || 'Sem cadastros este ano.'}</p>}
                    <Meses pontos={pontos} colunas={[['clientes_cadastrados', 'Cadastros']]} dinheiro={false} abrir={(c, d) => [`admin.painel.novos.${c}`, doMes(c, d)]} />
                    {novos && <div {...cartao('admin.painel.novos_mes', mes.origem('clientes_cadastrados'))} className="mt-4 flex justify-between gap-3 border-t border-z-divisoria pt-4 text-sm"><span className="text-z-secundario">Este mês</span><span className="text-right font-bold text-tinta">{mostrar(novos.valor, 'quantidade')}<span className="block text-xs font-normal text-z-secundario">{novos.comparacao?.variacao == null ? 'sem base para comparar' : `${novos.comparacao.variacao > 0 ? '+' : ''}${novos.comparacao.variacao.toLocaleString('pt-BR')}% contra ${novos.comparacao.periodo}`}</span></span></div>}
                </div>
            </div>

            <div data-tb-tour="admin.painel.metas" className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
                <h3 className="text-lg font-bold text-tinta mb-1 flex items-center gap-2"><Target className="text-acento-marca" size={20} /> Meta e realizado deste mês</h3>
                <p className="mb-6 text-sm text-z-secundario">{semMetas || (meta(metas?.monthlyLoanGoal) || meta(metas?.monthlyClientGoal) || meta(metas?.monthlyApprovalRateGoal) ? metas?.goalPeriod || 'Metas cadastradas em Configurações' : 'Nenhuma meta cadastrada. O realizado aparece sem percentual.')}</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <Meta label="Empréstimos liberados" atual={mes.i('capital_liberado')?.valor} meta={meta(metas?.monthlyLoanGoal) && meta(metas?.monthlyLoanGoal)! * 100} unidade="dinheiro" color="rgb(var(--t-grafico-ouro))" detalhe={['admin.painel.meta_volume', mes.origem('capital_liberado')]} />
                    <Meta label="Novos cadastros" atual={novos?.valor} meta={meta(metas?.monthlyClientGoal)} unidade="quantidade" color="rgb(var(--t-grafico-azul))" detalhe={['admin.painel.meta_clientes', mes.origem('clientes_cadastrados')]} />
                    <Meta label="Taxa de aprovação" atual={mes.i('taxa_aprovacao')?.valor} meta={meta(metas?.monthlyApprovalRateGoal)} unidade="percentual" color="rgb(var(--t-grafico-verde))" detalhe={['admin.painel.meta_aprovacao', mes.origem('taxa_aprovacao')]} />
                </div>
            </div>
        </div>
    );
};

type Detalhe = [string, Origem | (() => Origem)];
const Grafico = ({ titulo, nota, erro, vazio, semDados = 'Sem movimento neste ano.', tabela, children }: { titulo: string; nota: string; erro?: string; vazio: boolean; semDados?: string; tabela?: React.ReactNode; children: React.ReactElement }) => (
    <div className="bg-z-cartao border border-z-divisoria rounded-2xl p-6">
        <h3 className="text-lg font-bold text-tinta mb-1">{titulo}</h3>
        <p className="text-z-secundario text-sm mb-6">{nota}</p>
        {vazio ? <p className="py-10 text-center text-sm text-z-secundario">{erro || semDados}</p> : <><div className="h-[280px]"><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>{tabela}</>}
    </div>
);
/** Os pontos do gráfico em texto, cada um com o detalhe do mês. */
export const Meses = ({ pontos, colunas, abrir, dinheiro = true, rotulo = mesCurto, aberta }: { aberta?: boolean; pontos: any[]; colunas: [string, string][]; abrir: (coluna: string, dia: string) => Detalhe; dinheiro?: boolean; rotulo?: (d: string) => string }) => (pontos.length ? (
    <details open={aberta} className="mt-3 text-sm"><summary className="flex min-h-[44px] cursor-pointer items-center text-z-secundario hover:text-tinta">Ver os valores e abrir cada um</summary>
        <table className="w-full tabular-nums"><thead><tr className="text-xs text-z-secundario"><th scope="col" className="py-1 text-left font-semibold">Período</th>{colunas.map(c => <th key={c[0]} scope="col" className="py-1 text-right font-semibold">{c[1]}</th>)}</tr></thead>
            <tbody>{pontos.map(p => <tr key={p.dia} className="border-t border-z-linha"><th scope="row" className="py-1 text-left font-normal">{rotulo(p.dia)}</th>{colunas.map(c => <td key={c[0]} className="text-right"><button type="button" aria-haspopup="dialog" data-ver-detalhes={abrir(c[0], p.dia)[0]} aria-label={`${c[1]} em ${rotulo(p.dia)}: ${dinheiro ? reais(p[c[0]]) : p[c[0]]}. Ver detalhes`} onClick={cartao(...abrir(c[0], p.dia)).onClick as any} className="min-h-[44px] font-semibold underline-offset-4 hover:underline">{dinheiro ? reais(p[c[0]] || 0) : (p[c[0]] || 0).toLocaleString('pt-BR')}</button></td>)}</tr>)}</tbody></table>
    </details>) : null);

const KPICard: React.FC<{ titulo: string; valor: string; nota: string; icon: React.ElementType; color: 'gold' | 'green' | 'blue' | 'red'; detalhe: Detalhe }> = ({ titulo, valor, nota, icon: Icon, color, detalhe }) => {
    const fundo = { gold: 'from-acento-ouro/20 to-sinal-yellow-900/10 border-acento-ouro/30', green: 'from-green-500/20 to-sinal-green-900/10 border-green-500/30', blue: 'from-blue-500/20 to-sinal-blue-900/10 border-blue-500/30', red: 'from-red-500/20 to-sinal-red-900/10 border-red-500/30' };
    const tom = { gold: 'text-acento-ouro', green: 'text-sinal-green-400', blue: 'text-sinal-blue-400', red: 'text-sinal-red-400' };
    return (
        <div {...cartao(...detalhe)} className={`bg-gradient-to-br ${fundo[color]} border rounded-2xl p-5`}>
            <div className={`p-2 bg-z-cartao/50 rounded-lg ${tom[color]} w-fit mb-3`}><Icon size={20} /></div>
            <p className="text-z-secundario text-sm mb-1">{titulo}</p>
            <p className="text-2xl font-bold text-tinta mb-2 break-words tabular-nums">{valor}</p>
            {nota && <span className="text-xs text-z-secundario">{nota}</span>}
        </div>
    );
};
const MiniKPI: React.FC<{ label: string; value: string; icon: React.ElementType; color: string; detalhe: Detalhe }> = ({ label, value, icon: Icon, color, detalhe }) => (
    <div {...cartao(...detalhe)} className="bg-z-cartao border border-z-divisoria rounded-xl p-4 flex items-center gap-3">
        <div className={`p-2 bg-z-apoio rounded-lg ${color}`}><Icon size={16} /></div>
        <div className="min-w-0"><p className="text-z-secundario text-xs">{label}</p><p className="text-tinta font-bold break-words tabular-nums">{value}</p></div>
    </div>
);
const Meta: React.FC<{ label: string; atual?: number | null; meta: number | null; unidade: string; color: string; detalhe: Detalhe }> = ({ label, atual, meta, unidade, color, detalhe }) => {
    const pct = meta && atual != null ? Math.round((atual / meta) * 1000) / 10 : null;
    return (
        <div {...cartao(...detalhe)} className="rounded-lg">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2"><span className="text-z-secundario text-sm">{label}</span><span className="text-tinta font-bold tabular-nums">{mostrar(atual, unidade)}{meta && <span className="text-z-secundario font-normal"> de {mostrar(meta, unidade)}</span>}</span></div>
            {pct != null ? <><div className="h-3 bg-z-apoio rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.min(100, Math.max(0, pct))}%`, backgroundColor: color }} /></div><p className="mt-1 text-xs text-z-secundario">{pct.toLocaleString('pt-BR')}% da meta</p></> : <p className="text-xs text-z-secundario">Sem meta cadastrada</p>}
        </div>
    );
};
