import { Prisma } from '@prisma/client';
import { prisma } from '../prisma';
import { CATALOGO, existe, FAMILIAS, VENCIMENTO, type Direto, type Familia, type Razao } from './catalogo';
import { anterior, diaCivil, FUSO, periodo, sqlUtc, type Periodo } from './periodo';

/** Leitura dos indicadores. Nada aqui grava: toda consulta roda em transação só de leitura, com o mesmo retrato do banco e tempo limitado. */
const sql = Prisma.sql, PAGINA = 50;
const n = (v: unknown) => (v == null ? null : Number(v));
export const mascararCpf = (cpf?: string | null) => { const d = String(cpf || '').replace(/\D/g, ''); return d.length === 11 ? `***.${d.slice(3, 6)}.${d.slice(6, 9)}-**` : null; };

export const lendo = <T>(f: (tx: any) => Promise<T>): Promise<T> => prisma.$transaction(async (tx: any) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '8s'");
    return f(tx);
}, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 20000, maxWait: 10000 }) as Promise<T>;

/** Fim da leitura: o do período ou o instante do corte, com o próprio instante incluído. */
const limite = (p: Periodo, corte: Date) => new Date(Math.min(+p.ate, +corte + 1));
/** Linhas do indicador no período, com `parcela` = quanto cada uma soma ou tira. Movimento futuro não entra. */
function selecao(d: Direto, p: Periodo, corte: Date): Prisma.Sql {
    const ate = d.familia === 'parcelas' ? p.ate : limite(p, corte), hoje = diaCivil(corte);
    return sql`SELECT f.*, (${d.parcela})::bigint AS parcela FROM (${FAMILIAS[d.familia](hoje)}) f WHERE (${d.filtro})${d.temporal ? sql` AND quando < ${sqlUtc(ate)}::timestamp${p.de ? sql` AND quando >= ${sqlUtc(p.de)}::timestamp` : Prisma.empty}` : Prisma.empty}`;
}
const TOTAIS = Prisma.raw(`count(*)::int AS quantidade, count(DISTINCT cliente_id)::int AS clientes, COALESCE(SUM(parcela), 0)::bigint AS soma, count(parcela)::int AS com_valor, md5(COALESCE(string_agg(id || ':' || COALESCE(parcela::text, '') || ':' || situacao || ':' || COALESCE(quando::text, ''), ',' ORDER BY id), '')) AS versao`);

export interface Resumo { id: string; titulo: string; definicao: string; unidade: string; valor: number | null; quantidade: number; clientes: number; disponibilidade: 'completa' | 'parcial' | 'indisponivel'; aviso: string | null; versao: string; partes?: { numerador: Resumo; denominador: Resumo } }

async function resumir(tx: any, id: string, p: Periodo, corte: Date): Promise<Resumo> {
    const m = CATALOGO[id];
    const base = { id, titulo: m.titulo, definicao: m.definicao };
    if (m.tipo === 'razao') {
        const [a, b] = [await resumir(tx, m.numerador, p, corte), await resumir(tx, m.denominador, p, corte)];
        const semBase = !b.valor;
        return { ...base, unidade: m.unidade, valor: semBase ? null : m.unidade === 'percentual' ? Math.round((a.valor! / b.valor!) * 1000) / 10 : m.unidade === 'media' ? Math.round(a.valor! / b.valor!) : Math.round((a.valor! / b.valor!) * 10) / 10, quantidade: b.quantidade, clientes: b.clientes, disponibilidade: semBase ? 'indisponivel' : 'completa', aviso: semBase ? `Sem ${b.titulo.toLowerCase()} neste recorte. Não há o que dividir.` : null, versao: `${a.versao}.${b.versao}`, partes: { numerador: a, denominador: b } };
    }
    const [t] = await tx.$queryRaw(sql`SELECT ${TOTAIS} FROM (${selecao(m, p, corte)}) s`);
    const r: Resumo = { ...base, unidade: m.medida === 'soma' ? 'dinheiro' : 'quantidade', valor: m.medida === 'soma' ? Number(t.soma) : m.medida === 'clientes' ? t.clientes : t.quantidade, quantidade: t.quantidade, clientes: t.clientes, disponibilidade: 'completa', aviso: null, versao: t.versao };
    if (m.medida === 'soma' && t.com_valor < t.quantidade) { r.disponibilidade = 'parcial'; r.aviso = `${t.quantidade - t.com_valor} registro(s) sem valor informado.`; }
    if (id === 'resultado') {
        const falta = await resumir(tx, 'sem_composicao', p, corte);
        if (falta.quantidade) {
            const recebidos = t.quantidade - (await resumir(tx, 'despesas', p, corte)).quantidade;
            r.disponibilidade = recebidos ? 'parcial' : 'indisponivel'; if (!recebidos) r.valor = null;
            r.aviso = `Em ${falta.quantidade} movimento(s), ${reais(falta.valor!)}, o sistema não gravou quanto é juro e quanto é capital.`; r.versao += `.${falta.versao}`;
        }
    }
    return r;
}
export const reais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

/** Vários indicadores no mesmo retrato e no mesmo corte. */
export async function resumos(ids: unknown, q: any, agora = new Date()) {
    const lista = String(ids || '').split(',').map(x => x.trim()).filter(Boolean);
    if (!lista.length || lista.length > 40 || !lista.every(existe)) throw new Pedido('Indicador desconhecido');
    const p = periodo(q, agora), antes = q.comparar === '1' ? anterior(p, agora) : null;
    return lendo(async tx => {
        const out: Record<string, any> = {};
        for (const id of lista) {
            const r = await resumir(tx, id, p, agora);
            const a = antes && r.valor != null ? await resumir(tx, id, antes, agora) : null;
            out[id] = { ...r, ...(antes && { comparacao: { periodo: antes.rotulo, valor: a?.valor ?? null, variacao: a?.valor ? Math.round(((r.valor! - a.valor) / Math.abs(a.valor)) * 1000) / 10 : null } }) };
        }
        return { corte: agora, fuso: FUSO, periodo: rotulo(p), indicadores: out };
    });
}
const rotulo = (p: Periodo) => ({ preset: p.preset, rotulo: p.rotulo, de: p.de, ate: p.ate });

export class Pedido extends Error { constructor(m: string, public status = 400) { super(m); } }
const curto = (v: unknown, max = 60) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const ORDENS: Record<string, { campo: Prisma.Sql; desc: boolean; numero: boolean }> = {
    recentes: { campo: sql`COALESCE(quando, 'epoch'::timestamp)`, desc: true, numero: false }, antigos: { campo: sql`COALESCE(quando, 'epoch'::timestamp)`, desc: false, numero: false },
    maior: { campo: sql`COALESCE(parcela, 0)`, desc: true, numero: true }, menor: { campo: sql`COALESCE(parcela, 0)`, desc: false, numero: true },
};

const linha = (r: any) => ({ id: r.id, familia: r.familia, quando: r.quando, valor: n(r.cents), parcela: n(r.parcela), classe: r.classe, origem: r.origem, situacao: r.situacao, clienteId: r.cliente_id, cliente: r.cliente, cpf: mascararCpf(r.cpf), contratoId: r.contrato_id, modalidade: r.modalidade, texto: r.texto, extra: r.extra || {} });

export async function detalhar(id: string, q: any, agora = new Date()) {
    if (!existe(id)) throw new Pedido('Indicador desconhecido', 404);
    const m = CATALOGO[id];
    const corte = q.corte && !Number.isNaN(Date.parse(q.corte)) ? new Date(Math.min(Date.parse(q.corte), +agora)) : agora, p = periodo(q, corte);
    return lendo(async tx => {
        const r = await resumir(tx, id, p, corte), mudou = !!q.versao && q.versao !== r.versao;
        const comum = { ...r, criterios: { inclui: m.inclui, exclui: m.exclui, data: m.data }, periodo: rotulo(p), temporal: m.tipo === 'direto' ? m.temporal : true, corte, fuso: FUSO, mudou };
        if (m.tipo === 'razao') return { ...comum, itens: [], proximo: null, filtros: null, filtrado: null, composicao: [], conferencia: null };
        const s = selecao(m, p, corte), busca = curto(q.busca, 80).replace(/[\\%_]/g, c => `\\${c}`), o = ORDENS[curto(q.ordem)] || ORDENS.recentes;
        const filtros = [sql`TRUE`];
        if (busca) { const b = `%${busca}%`; filtros.push(sql`(cliente ILIKE ${b} OR id ILIKE ${b} OR contrato_id ILIKE ${b} OR texto ILIKE ${b})`); }
        for (const [k, col] of [['origem', sql`origem`], ['situacao', sql`situacao`], ['modalidade', sql`COALESCE(modalidade, 'Não informada')`]] as const) if (curto(q[k])) filtros.push(sql`${col} = ${curto(q[k])}`);
        const onde = Prisma.join(filtros, ' AND ');
        let depois: Prisma.Sql = sql`TRUE`;
        if (q.cursor) {
            let c: any; try { c = JSON.parse(Buffer.from(String(q.cursor), 'base64url').toString()); } catch { throw new Pedido('Cursor inválido'); }
            if (!Array.isArray(c) || typeof c[0] !== 'string' || typeof c[1] !== 'string' || !(o.numero ? /^-?\d{1,18}$/ : /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(\.\d{1,6})?$/).test(c[0])) throw new Pedido('Cursor inválido');
            const v = o.numero ? sql`${c[0]}::bigint` : sql`${c[0]}::timestamp`;
            depois = o.desc ? sql`(${o.campo}, id) < (${v}, ${c[1]})` : sql`(${o.campo}, id) > (${v}, ${c[1]})`;
        }
        const dir = Prisma.raw(o.desc ? 'DESC' : 'ASC');
        const itens = await tx.$queryRaw(sql`SELECT s.*, ${m.familia} AS familia, (${o.campo})::text AS chave FROM (${s}) s WHERE ${onde} AND ${depois} ORDER BY ${o.campo} ${dir}, id ${dir} LIMIT ${PAGINA + 1}`);
        const mais = itens.length > PAGINA, pagina = itens.slice(0, PAGINA), ult = pagina[pagina.length - 1];
        const [f] = await tx.$queryRaw(sql`SELECT ${TOTAIS} FROM (${s}) s WHERE ${onde}`);
        const grupos = await tx.$queryRaw(sql`SELECT origem, situacao, COALESCE(modalidade, 'Não informada') AS modalidade, count(*)::int AS q, COALESCE(SUM(parcela), 0)::bigint AS soma FROM (${s}) s GROUP BY 1, 2, 3`);
        const por = (k: string) => { const g = new Map<string, { nome: string; quantidade: number; valor: number }>(); for (const x of grupos) { const a = g.get(x[k]) || { nome: x[k], quantidade: 0, valor: 0 }; a.quantidade += x.q; a.valor += Number(x.soma); g.set(x[k], a); } return [...g.values()].sort((a, b) => Math.abs(b.valor) - Math.abs(a.valor) || b.quantidade - a.quantidade); };
        return {
            ...comum, familia: m.familia, itens: pagina.map(linha), proximo: mais ? Buffer.from(JSON.stringify([ult.chave, ult.id])).toString('base64url') : null,
            filtrado: { valor: m.medida === 'soma' ? Number(f.soma) : m.medida === 'clientes' ? f.clientes : f.quantidade, quantidade: f.quantidade }, filtros: { origens: por('origem'), situacoes: por('situacao'), modalidades: por('modalidade') },
            composicao: por('origem'), conferencia: await conferir(tx, id, m, p, corte, r),
        };
    });
}

/** Confronto com as outras fontes do sistema. São retratos de documentos e obrigações: comparar, nunca somar. */
async function conferir(tx: any, id: string, m: Direto, p: Periodo, corte: Date, r: Resumo) {
    if (m.familia !== 'movimentos') return null;
    const ler = (x: string) => resumir(tx, x, p, corte), pontos: any[] = [];
    const de = p.de ? sql`AND quando >= ${sqlUtc(p.de)}::timestamp` : Prisma.empty, ate = sqlUtc(limite(p, corte));
    const recebe = ['recebido_bruto', 'recebido_liquido', 'fluxo_apos_despesas'].includes(id);
    if (!recebe) return { pontos, fontes: [], externa: null };
    const [caixa, comprovantes, online, prova, vinculo, revisao] = [await ler('recebido_bruto'), await ler('comprovantes_aprovados'), await ler('online_confirmado'), await ler('sem_prova'), await ler('sem_vinculo'), await ler('online_revisao')];
    const [face] = await tx.$queryRaw(sql`SELECT count(*)::int AS q, COALESCE(SUM(ROUND(amount::numeric * 100)), 0)::bigint AS s FROM (SELECT amount, paid_at AS quando FROM installments WHERE status = 'PAID') x WHERE quando < ${ate}::timestamp ${de}`);
    const iguais = await tx.$queryRaw(sql`SELECT date_trunc('second', quando) AS q, cents, count(*)::int AS vezes FROM (${selecao(CATALOGO.recebido_bruto as Direto, p, corte)}) s GROUP BY 1, 2 HAVING count(*) > 1 ORDER BY 1 DESC LIMIT 20`);
    const [orfas] = await tx.$queryRaw(sql`SELECT count(*)::int AS q, COALESCE(SUM(p.paid_amount_cents), 0)::bigint AS s FROM (SELECT *, paid_at AS quando FROM payment_charges WHERE status = 'PAID') p WHERE quando < ${ate}::timestamp ${de} AND NOT EXISTS (SELECT 1 FROM payment_receipts c WHERE c.status = 'APPROVED' AND c.notes LIKE '%order_nsu ' || p.id || '%')`);
    if (prova.quantidade) pontos.push({ peso: Math.abs(prova.valor!), texto: `${prova.quantidade} baixa(s) feitas à mão no painel, ${reais(prova.valor!)}, sem comprovante ligado. O sistema não tem prova de que esse dinheiro chegou.`, abrir: 'sem_prova' });
    if (orfas.q) pontos.push({ peso: Number(orfas.s), texto: `${orfas.q} pagamento(s) confirmados pela InfinitePay, ${reais(Number(orfas.s))}, sem comprovante interno correspondente.`, abrir: 'online_confirmado' });
    if (revisao.quantidade) pontos.push({ peso: Math.abs(revisao.valor!), texto: `${revisao.quantidade} pagamento(s) online em conferência, ${reais(revisao.valor!)}, fora deste total.`, abrir: 'online_revisao' });
    if (vinculo.quantidade) pontos.push({ peso: 0, texto: `${vinculo.quantidade} entrada(s), ${reais(vinculo.valor!)}, sem o contrato gravado. O dinheiro está no total; falta o vínculo.`, abrir: 'sem_vinculo' });
    if (iguais.length) pontos.push({ peso: 0, texto: `${iguais.length} grupo(s) de entradas com o mesmo valor no mesmo segundo. São registros distintos e contam separados.` });
    return {
        pontos: pontos.sort((a, b) => b.peso - a.peso),
        fontes: [
            { nome: 'Caixa (usado neste total)', quantidade: caixa.quantidade, valor: caixa.valor, abrir: 'recebido_bruto' },
            { nome: 'Comprovantes aprovados', quantidade: comprovantes.quantidade, valor: comprovantes.valor, abrir: 'comprovantes_aprovados', nota: 'Documento. Baixa do painel não gera comprovante.' },
            { nome: 'Confirmado pela InfinitePay', quantidade: online.quantidade, valor: online.valor, abrir: 'online_confirmado', nota: 'Só o que foi pago online.' },
            { nome: 'Parcelas marcadas como pagas', quantidade: face.q, valor: Number(face.s), nota: 'Valor escrito na parcela, não o recebido. O painel zera esse valor ao dar baixa e uma quitação marca várias parcelas.' },
        ],
        externa: 'Conciliação com a InfinitePay e com o banco: pendente. O sistema não recebe extrato, taxa nem repasse.', resumo: r.valor,
    };
}

export async function serie(ids: unknown, q: any, agora = new Date()) {
    const lista = String(ids || '').split(',').filter(Boolean), passo = q.passo === 'dia' ? 'day' : 'month';
    if (!lista.length || lista.length > 8 || !lista.every(k => existe(k) && CATALOGO[k].tipo === 'direto' && (CATALOGO[k] as Direto).temporal)) throw new Pedido('Indicador sem série');
    const p = periodo(q, agora), local = sql`date_trunc(${passo}, quando AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')`;
    return lendo(async tx => {
        const pontos = new Map<string, any>();
        for (const id of lista) {
            const m = CATALOGO[id] as Direto;
            for (const r of await tx.$queryRaw(sql`SELECT to_char(d, 'YYYY-MM-DD') AS dia, count(*)::int AS q, COALESCE(SUM(parcela), 0)::bigint AS s FROM (SELECT ${local} AS d, parcela FROM (${selecao(m, p, agora)}) x) y GROUP BY 1 ORDER BY 1`)) pontos.set(r.dia, { ...(pontos.get(r.dia) || { dia: r.dia }), [id]: m.medida === 'soma' ? Number(r.s) : r.q });
        }
        // Dia ou mês sem movimento aparece com zero: a consulta foi feita e não achou nada.
        const dias = [...pontos.keys()].sort(), fim = diaCivil(new Date(Math.min(+p.ate - 1, +agora))), inicio = p.de ? diaCivil(p.de) : dias[0];
        const out: any[] = [];
        if (inicio) for (let [a, mes, d] = inicio.split('-').map(Number), i = 0; i < 800; i++) {
            const dt = new Date(Date.UTC(a, mes - 1 + (passo === 'month' ? i : 0), passo === 'month' ? 1 : d + i)), k = dt.toISOString().slice(0, 10);
            if (k > fim) break;
            out.push({ dia: k, ...Object.fromEntries(lista.map(x => [x, 0])), ...(pontos.get(k) || {}) });
        }
        return { corte: agora, fuso: FUSO, passo: q.passo === 'dia' ? 'dia' : 'mes', periodo: rotulo(p), pontos: out };
    });
}

/** Ranking só com comprovante aprovado de cliente identificado e vencimento conhecido. Empate: maior valor, depois nome. */
export async function ranking(tipo: unknown, agora = new Date()) {
    const hoje = diaCivil(agora);
    return lendo(async tx => {
        if (tipo === 'risco') {
            const rs = await tx.$queryRaw(sql`SELECT cliente_id, cliente, cpf, count(*)::int AS parcelas, count(DISTINCT contrato_id)::int AS contratos, SUM(cents)::bigint AS vencido, MAX((extra->>'dias')::int) AS dias FROM (${FAMILIAS.parcelas(hoje)}) f WHERE classe = 'VENCIDA' GROUP BY 1, 2, 3 ORDER BY vencido DESC, dias DESC, cliente LIMIT 10`);
            return { corte: agora, criterio: 'Maior valor vencido e não pago, sem multa. Empate: mais dias de atraso.', itens: rs.map((r: any) => ({ clienteId: r.cliente_id, cliente: r.cliente, cpf: mascararCpf(r.cpf), parcelas: r.parcelas, contratos: r.contratos, vencido: Number(r.vencido), dias: r.dias })) };
        }
        if (tipo !== 'pagadores') throw new Pedido('Ranking desconhecido');
        const rs = await tx.$queryRaw(sql`SELECT cliente_id, cliente, cpf, quando, cents, (extra->>'em_dia')::boolean AS em_dia FROM (${FAMILIAS.comprovantes(hoje)}) f WHERE classe = 'APPROVED' AND cliente_id IS NOT NULL ORDER BY cliente_id, quando`);
        const g = new Map<string, any>();
        for (const r of rs) { const c = g.get(r.cliente_id) || { clienteId: r.cliente_id, cliente: r.cliente, cpf: mascararCpf(r.cpf), pagamentos: 0, emDia: 0, semVencimento: 0, sequencia: 0, valor: 0 }; c.pagamentos++; c.valor += Number(r.cents || 0); if (r.em_dia == null) c.semVencimento++; else if (r.em_dia) { c.emDia++; c.sequencia++; } else c.sequencia = 0; g.set(r.cliente_id, c); }
        const itens = [...g.values()].map(c => ({ ...c, pontos: c.pagamentos * 100 + c.emDia * 50 })).sort((a, b) => b.pontos - a.pontos || b.valor - a.valor || a.cliente.localeCompare(b.cliente));
        return { corte: agora, criterio: '100 pontos por comprovante aprovado, mais 50 quando a aprovação saiu até o vencimento. Empate: maior valor, depois nome. Baixas do painel não entram: não gravam o cliente.', total: itens.length, itens: itens.slice(0, 10) };
    });
}

// ───────── Evento: uma linha, seus vínculos e sua história ─────────
/** Data que veio dentro do JSON do banco chega sem fuso; o banco guarda UTC. */
const comFuso = (v: unknown) => (typeof v === 'string' && /T\d\d:\d\d/.test(v) && !/(Z|[+-]\d\d:?\d\d)$/.test(v) ? `${v}Z` : v);
const campo = (nome: string, valor: unknown, tipo: 'texto' | 'dinheiro' | 'data' | 'dia' = 'texto') => (valor == null || valor === '' ? [] : [{ nome, valor: tipo === 'dinheiro' ? Number(valor) : valor instanceof Date ? valor.toISOString() : tipo === 'data' ? comFuso(valor) : valor, tipo }]);
const vinc = (familia: Familia, id: string | null | undefined, titulo: string, detalhe?: string, valor?: number | null) => (id ? [{ familia, id, titulo, detalhe, valor }] : []);
const doContrato = (l: string) => sql`contrato_id = ${l}`;

export async function evento(familia: unknown, id: string, agora = new Date()) {
    if (typeof familia !== 'string' || !Object.prototype.hasOwnProperty.call(FAMILIAS, familia)) throw new Pedido('Registro desconhecido', 404);
    const fam = familia as Familia, hoje = diaCivil(agora), chave = curto(id, 80);
    return lendo(async tx => {
        const cortados: string[] = [], NOMES: Record<Familia, string> = { movimentos: 'movimentos', parcelas: 'parcelas', contratos: 'contratos', pedidos: 'solicitações', clientes: 'clientes', comprovantes: 'comprovantes', cobrancas: 'cobranças' };
        const buscar = async (f: Familia, onde: Prisma.Sql, limite = 60, ordem = 'DESC') => {
            const linhas = await tx.$queryRaw(sql`SELECT f.*, ${f} AS familia, cents AS parcela, count(*) OVER () AS total FROM (${FAMILIAS[f](hoje)}) f WHERE ${onde} ORDER BY quando ${Prisma.raw(ordem)} NULLS LAST, id LIMIT ${limite}`);
            if (limite > 1 && Number(linhas[0]?.total || 0) > limite) cortados.push(`Mostrando ${limite} de ${linhas[0].total} ${NOMES[f]}.`);
            return linhas;
        };
        const [r] = await buscar(fam, sql`id = ${chave}`, 1);
        if (!r) throw new Pedido('Registro não encontrado', 404);
        const x = r.extra || {}, campos: any[] = [], vinculos: any[] = [], indicios: any[] = [], avisos: string[] = [], historico: any[] = [];
        const contrato = async (l?: string | null) => { if (!l) return; const [c] = await buscar('contratos', sql`id = ${l}`, 1); if (c) vinculos.push(...vinc('contratos', c.id, `Contrato final ${c.id.slice(-4)}`, `${c.modalidade || 'Contrato'}, ${c.situacao}`, n(c.cents))); };
        const cliente = () => vinculos.push(...vinc('clientes', r.cliente_id, r.cliente, mascararCpf(r.cpf) || undefined));
        if (fam === 'movimentos') {
            campos.push(...campo('Data e hora no caixa', r.quando, 'data'), ...campo('Origem', r.origem), ...campo('Descrição gravada', r.texto), ...campo('Capital', x.capital, 'dinheiro'), ...campo('Juros', x.juros, 'dinheiro'), ...campo('Encargos', x.encargos, 'dinheiro'));
            cliente(); await contrato(r.contrato_id);
            if (x.comprovante) vinculos.push(...vinc('comprovantes', x.comprovante, `Comprovante final ${x.comprovante.slice(-4)}`));
            if (r.situacao === 'Vínculo em conflito') avisos.push('O contrato escrito no lançamento é diferente do contrato do comprovante. Nenhum contrato é aberto daqui até a conferência.');
            else if (!r.contrato_id && r.classe !== 'DESPESA') {
                avisos.push('Vínculo não comprovado: o sistema não gravou a qual contrato este lançamento pertence.');
                // Só indício, fora de qualquer total. Quem decide é a pessoa que confere.
                if (r.classe === 'RECEBIMENTO') for (const c of await buscar('comprovantes', sql`classe = 'APPROVED' AND cents = ${r.cents}::bigint AND quando BETWEEN ${sqlUtc(new Date(+r.quando - 60000))}::timestamp AND ${sqlUtc(new Date(+r.quando + 60000))}::timestamp`, 5)) indicios.push(...vinc('comprovantes', c.id, `${c.cliente}, contrato final ${String(c.contrato_id || '').slice(-4)}`, 'Mesmo valor e mesmo minuto. É indício, não prova.', n(c.cents)));
            }
            if (/^Painel:/.test(r.origem) && !x.comprovante) avisos.push('Registro feito à mão no painel. Não há comprovante ligado nem confirmação da InfinitePay para este lançamento.');
            if (r.classe === 'RECEBIMENTO' && x.juros == null) avisos.push('O sistema não gravou quanto deste valor é juro, encargo ou capital.');
        } else if (fam === 'contratos') {
            campos.push(...campo('Início', r.quando, 'data'), ...campo('Situação', r.situacao), ...campo('Modalidade', r.modalidade), ...campo('Saldo do contrato', x.saldo, 'dinheiro'), ...campo('Vencido, sem multa', x.vencido, 'dinheiro'), ...campo('Origem', r.origem));
            cliente();
            for (const i of await buscar('parcelas', doContrato(r.id), 60, 'ASC')) vinculos.push(...vinc('parcelas', i.id, `Parcela de ${String(i.extra.vencimento).split('-').reverse().join('/')}`, i.situacao, n(i.cents)));
            for (const i of await buscar('movimentos', doContrato(r.id))) vinculos.push(...vinc('movimentos', i.id, i.origem, 'Movimento de caixa', n(i.cents)));
            for (const i of await buscar('cobrancas', sql`${doContrato(r.id)} AND classe <> 'CANCELLED'`, 20)) vinculos.push(...vinc('cobrancas', i.id, `Cobrança online final ${i.id.slice(-4)}`, i.situacao, n(i.cents)));
            for (const i of await buscar('comprovantes', doContrato(r.id), 30)) vinculos.push(...vinc('comprovantes', i.id, `Comprovante final ${i.id.slice(-4)}`, i.situacao, n(i.cents)));
        } else if (fam === 'clientes') {
            campos.push(...campo('Cadastro', r.quando, 'data'), ...campo('Situação do cadastro', r.situacao), ...campo('Origem', r.origem), ...campo('Contratos', String(x.contratos)), ...campo('Solicitações', String(x.pedidos)));
            for (const i of await buscar('contratos', sql`cliente_id = ${r.id}`)) vinculos.push(...vinc('contratos', i.id, `Contrato final ${i.id.slice(-4)}`, `${i.modalidade || 'Contrato'}, ${i.situacao}`, n(i.cents)));
            for (const i of await buscar('pedidos', sql`cliente_id = ${r.id}`, 20)) vinculos.push(...vinc('pedidos', i.id, `Solicitação final ${i.id.slice(-4)}`, `${i.modalidade || 'Pedido'}, ${i.situacao}`, n(i.cents)));
        } else if (fam === 'pedidos') {
            campos.push(...campo('Enviado em', r.quando, 'data'), ...campo('Situação', r.situacao), ...campo('Modalidade', r.modalidade), ...campo('Valor pedido', x.solicitado, 'dinheiro'), ...campo('Valor aprovado', x.aprovado, 'dinheiro'), ...campo('Aprovado em', x.aprovado_em, 'data'), ...campo('Aceito em', x.aceito_em, 'data'), ...campo('Motivo registrado', x.motivo));
            cliente(); await contrato(r.contrato_id);
        } else {
            cliente(); await contrato(r.contrato_id);
            if (fam === 'parcelas') {
                campos.push(...campo('Vencimento', x.vencimento, 'dia'), ...campo('Situação', r.situacao), ...campo('Tipo', r.origem), ...campo('Paga em', x.pago_em, 'data'), ...campo('Multa gravada', x.multa, 'dinheiro'), ...campo('Dias de atraso', r.classe === 'VENCIDA' ? String(x.dias) : null));
                if (r.classe === 'PAGA' && !Number(r.cents)) avisos.push('O valor desta parcela foi zerado pela baixa do painel. O que entrou está no movimento de caixa.');
                for (const i of await buscar('comprovantes', sql`extra->>'parcela' = ${r.id}`, 20)) vinculos.push(...vinc('comprovantes', i.id, `Comprovante final ${i.id.slice(-4)}`, i.situacao, n(i.cents)));
                for (const i of await buscar('cobrancas', sql`extra->>'parcela' = ${r.id} AND classe <> 'CANCELLED'`, 20)) vinculos.push(...vinc('cobrancas', i.id, `Cobrança online final ${i.id.slice(-4)}`, i.situacao, n(i.cents)));
            } else {
                vinculos.push(...vinc('parcelas', x.parcela, x.vencimento ? `Parcela de ${String(x.vencimento).split('-').reverse().join('/')}` : 'Parcela'));
                if (fam === 'comprovantes') {
                    campos.push(...campo('Enviado em', x.enviado_em, 'data'), ...campo('Conferido em', x.revisado_em, 'data'), ...campo('Situação', r.situacao), ...campo('Origem', r.origem), ...campo('Vencimento da parcela', x.vencimento, 'dia'));
                    const [p] = await tx.$queryRaw(sql`SELECT substring(notes from 'order_nsu ([0-9A-Za-z-]{8,80})') AS nsu FROM payment_receipts WHERE id = ${r.id}`);
                    if (p?.nsu) vinculos.push(...vinc('cobrancas', p.nsu, `Cobrança online final ${p.nsu.slice(-4)}`));
                } else {
                    campos.push(...campo('Cobrado', x.cobrado, 'dinheiro'), ...campo('Informado pela InfinitePay', x.paga_em ? r.cents : null, 'dinheiro'), ...campo('Criada em', x.criada_em, 'data'), ...campo('Confirmada em', x.paga_em, 'data'), ...campo('Situação', r.situacao), ...campo('Forma', r.origem), ...campo('Observação', r.texto));
                    for (const t of await tx.$queryRaw(sql`SELECT timestamp, action, user_name FROM audit_logs WHERE entity = 'PaymentCharge' AND entity_id = ${r.id} ORDER BY timestamp LIMIT 40`)) historico.push({ quando: t.timestamp, texto: t.action, quem: t.user_name });
                }
            }
        }
        if (fam === 'contratos' || (fam === 'movimentos' && r.contrato_id)) {
            const l = r.contrato_id;
            for (const t of await tx.$queryRaw(sql`SELECT timestamp, action, user_name, entity_id FROM audit_logs WHERE (entity_id = ${l} OR entity_id LIKE ${`%/loans/${l}/%`}) ORDER BY timestamp DESC LIMIT 40`)) historico.push({ quando: t.timestamp, texto: t.action === 'ACAO_ADMINISTRATIVA' ? String(t.entity_id).replace(/\/api\/loans\/[^/]+\//, 'Contrato: ') : t.action, quem: t.user_name });
        }
        avisos.push(...cortados);
        return { ...linha({ ...r, parcela: null }), campos, vinculos, indicios, avisos, historico, corte: agora, fuso: FUSO };
    });
}
export type { Razao };
