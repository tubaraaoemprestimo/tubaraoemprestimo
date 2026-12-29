import { Prisma } from '@prisma/client';

/**
 * Definição única dos indicadores do painel. Card, série e detalhe leem a MESMA seleção daqui.
 * O navegador só escolhe a chave: nenhum nome de tabela, coluna ou filtro livre chega do cliente.
 *
 * Livro de recebimentos: `transactions`. É a única fonte que recebe uma linha por ingresso em todos os caminhos
 * (Pix confirmado, comprovante aprovado e baixas do painel). Comprovante e parcela são documento e obrigação,
 * nunca um segundo ingresso.
 */
const sql = Prisma.sql, UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const u = (padrao: string) => Prisma.raw(`substring(description from '${padrao}(${UUID})')`);
const cents = (coluna: string) => Prisma.raw(`ROUND(${coluna}::numeric * 100)::bigint`);
const parte = (nome: string) => Prisma.raw(`ROUND(substring(t.description from '${nome}:([0-9]+(?:\\.[0-9]+)?)')::numeric * 100)::bigint`);
/** Vencimento é data civil. Meia-noite UTC é data sem hora; os demais viram o dia de Brasília. */
export const VENCIMENTO = Prisma.raw(`(CASE WHEN i.due_date::time = '00:00' THEN i.due_date::date ELSE (i.due_date AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date END)`);

export type Familia = 'movimentos' | 'parcelas' | 'contratos' | 'pedidos' | 'clientes' | 'comprovantes' | 'cobrancas';
/** Todas devolvem as mesmas colunas: id, quando (UTC), cents, classe, origem, situacao, cliente_id, cliente, cpf, contrato_id, modalidade, texto, extra. */
export const FAMILIAS: Record<Familia, (hoje: string) => Prisma.Sql> = {
    movimentos: () => sql`
        SELECT t.id, t.date AS quando, ${cents('t.amount')} AS cents,
            CASE WHEN t.type = 'IN' AND t.category = 'PAYMENT' THEN 'RECEBIMENTO' WHEN t.type = 'OUT' AND t.category = 'PAYMENT' THEN 'DEVOLUCAO'
                 WHEN t.type = 'OUT' AND t.category = 'LOAN' THEN 'CAPITAL_LIBERADO' WHEN t.type = 'OUT' AND t.category = 'INVESTMENT_PAYOUT' THEN 'REPASSE'
                 WHEN t.type = 'OUT' AND t.category IN ('EXPENSE', 'DESPESA') THEN 'DESPESA' WHEN t.type = 'IN' AND t.category IN ('INVESTMENT', 'APORTE') THEN 'APORTE'
                 WHEN t.type = 'OUT' THEN 'SAIDA_A_CLASSIFICAR' ELSE 'ENTRADA_A_CLASSIFICAR' END AS classe,
            CASE WHEN t.description LIKE 'Pagamento confirmado%' THEN 'Pix ou comprovante confirmado' WHEN t.description LIKE 'Pagamento parcial contrato:%' THEN 'Painel: parcial ou avulso'
                 WHEN t.description LIKE 'Pagamento manual%' THEN 'Painel: baixa manual' WHEN t.description LIKE 'Quitação total%' THEN 'Painel: quitar tudo'
                 WHEN t.description LIKE 'Pagamento da recorrência%' THEN 'Painel: comprovante anexado' WHEN t.description LIKE 'Empréstimo%' THEN 'Liberação de contrato'
                 WHEN t.description LIKE 'Repasse ao investidor%' THEN 'Repasse a investidor' WHEN t.description LIKE 'Estorno%' THEN 'Estorno' ELSE 'Lançamento avulso' END AS origem,
            CASE WHEN t.conflito THEN 'Vínculo em conflito' WHEN l.id IS NOT NULL THEN 'Vínculo comprovado' ELSE 'Vínculo não comprovado' END AS situacao,
            c.id AS cliente_id, c.name AS cliente, c.cpf, l.id AS contrato_id, lr.profile_type AS modalidade, t.description AS texto,
            jsonb_build_object('encargos', ${parte('fees')}, 'juros', ${parte('interest')}, 'capital', ${parte('principal')}, 'comprovante', t.rid, 'gravado', t.created_at) AS extra
        FROM (SELECT m.*, r.id AS rid, r.customer_id AS dono, ri.loan_id AS rcid, (m.cid IS NOT NULL AND ri.loan_id IS NOT NULL AND m.cid <> ri.loan_id) AS conflito
              FROM (SELECT *, ${u('contrato:')} AS cid, ${u('comprovante:')} AS rref FROM transactions) m
              LEFT JOIN payment_receipts r ON r.id = m.rref LEFT JOIN installments ri ON ri.id = r.installment_id) t
        LEFT JOIN loans l ON l.id = COALESCE(t.cid, t.rcid) AND NOT t.conflito LEFT JOIN customers c ON c.id = CASE WHEN t.conflito THEN NULL ELSE COALESCE(l.customer_id, t.dono) END LEFT JOIN loan_requests lr ON lr.id = l.request_id`,
    parcelas: hoje => sql`
        SELECT i.id, (${VENCIMENTO}::timestamp + interval '3 hours') AS quando, ${cents('i.amount')} AS cents,
            CASE WHEN i.status = 'PAID' THEN 'PAGA' WHEN l.status IN ('COMPLETED', 'CANCELLED', 'PAID') OR i.status NOT IN ('OPEN', 'LATE', 'AWAITING_CONFIRMATION') THEN 'ENCERRADA'
                 WHEN i.status = 'LATE' OR ${VENCIMENTO} < ${hoje}::date THEN 'VENCIDA' ELSE 'A_VENCER' END AS classe,
            CASE WHEN i.is_interest_payment THEN 'Juros' ELSE 'Recorrência' END AS origem, i.status AS situacao,
            c.id AS cliente_id, c.name AS cliente, c.cpf, l.id AS contrato_id, lr.profile_type AS modalidade, NULL::text AS texto,
            jsonb_build_object('vencimento', ${VENCIMENTO}, 'pago_em', i.paid_at, 'multa', ${cents('i.late_fee_amount')}, 'dias', GREATEST(0, ${hoje}::date - ${VENCIMENTO})) AS extra
        FROM installments i JOIN loans l ON l.id = i.loan_id JOIN customers c ON c.id = l.customer_id LEFT JOIN loan_requests lr ON lr.id = l.request_id`,
    contratos: hoje => sql`
        SELECT l.id, l.start_date AS quando, ${cents('l.amount')} AS cents, l.status AS classe, CASE WHEN l.is_legacy THEN 'Contrato antigo' ELSE 'Contrato do sistema' END AS origem, l.status AS situacao,
            c.id AS cliente_id, c.name AS cliente, c.cpf, l.id AS contrato_id, lr.profile_type AS modalidade, NULL::text AS texto,
            jsonb_build_object('saldo', ${cents('l.remaining_amount')}, 'parcelas', (SELECT count(*) FROM installments i WHERE i.loan_id = l.id), 'vencido', (SELECT COALESCE(SUM(${cents('i.amount')}), 0) FROM installments i WHERE i.loan_id = l.id AND l.status NOT IN ('COMPLETED', 'CANCELLED', 'PAID') AND (i.status = 'LATE' OR (i.status IN ('OPEN', 'AWAITING_CONFIRMATION') AND ${VENCIMENTO} < ${hoje}::date)))) AS extra
        FROM loans l JOIN customers c ON c.id = l.customer_id LEFT JOIN loan_requests lr ON lr.id = l.request_id`,
    pedidos: () => sql`
        SELECT r.id, r.created_at AS quando, ${cents('COALESCE(r.approved_amount, r.amount)')} AS cents,
            CASE WHEN r.status IN ('APPROVED', 'ACTIVE', 'COMPLETED', 'PAUSED', 'PAID', 'DEFAULTED') THEN 'APROVADO' WHEN r.status = 'REJECTED' THEN 'RECUSADO' WHEN r.status IN ('CANCELLED', 'EXPIRED') THEN 'DESISTENCIA' ELSE 'EM_ANDAMENTO' END AS classe,
            CASE WHEN r.is_partner_referral THEN 'Indicação de parceiro' ELSE 'Cadastro direto' END AS origem, r.status AS situacao,
            r.customer_id AS cliente_id, r.client_name AS cliente, r.cpf, (SELECT l.id FROM loans l WHERE l.request_id = r.id LIMIT 1) AS contrato_id, r.profile_type AS modalidade, NULL::text AS texto,
            jsonb_build_object('solicitado', ${cents('COALESCE(r.requested_amount, r.amount)')}, 'aprovado', ${cents('r.approved_amount')}, 'aprovado_em', r.approved_at, 'aceito', r.counter_offer_accepted, 'aceito_em', r.counter_offer_accepted_at, 'motivo', r.supplemental_review_reason, 'minutos', ROUND(EXTRACT(EPOCH FROM r.counter_offer_accepted_at - r.approved_at) / 60)) AS extra
        FROM loan_requests r`,
    clientes: () => sql`
        SELECT c.id, c.joined_at AS quando, NULL::bigint AS cents,
            CASE WHEN EXISTS (SELECT 1 FROM loans l WHERE l.customer_id = c.id AND l.status = 'ACTIVE') THEN 'COM_CONTRATO' WHEN EXISTS (SELECT 1 FROM loan_requests r WHERE r.customer_id = c.id AND r.status IN ('PENDING', 'WAITING_DOCS', 'PENDING_ACCEPTANCE', 'APPROVED', 'ACTIVE')) THEN 'COM_PEDIDO' ELSE 'SEM_MOVIMENTO' END AS classe,
            CASE WHEN c.is_legacy THEN 'Cliente antigo' WHEN c.partner_id IS NOT NULL THEN 'Parceiro' ELSE COALESCE(c.source, 'Não informado') END AS origem, c.status AS situacao,
            c.id AS cliente_id, c.name AS cliente, c.cpf, NULL::text AS contrato_id, NULL::text AS modalidade, NULL::text AS texto,
            jsonb_build_object('contratos', (SELECT count(*) FROM loans l WHERE l.customer_id = c.id), 'pedidos', (SELECT count(*) FROM loan_requests r WHERE r.customer_id = c.id)) AS extra
        FROM customers c`,
    comprovantes: () => sql`
        SELECT p.id, CASE WHEN p.status = 'APPROVED' THEN COALESCE(p.reviewed_at, p.created_at) ELSE p.created_at END AS quando, ${cents('p.amount')} AS cents, p.status AS classe,
            CASE WHEN p.reviewed_by = 'INFINITEPAY' THEN 'Confirmado pela InfinitePay' ELSE 'Enviado pelo cliente' END AS origem, p.status AS situacao,
            c.id AS cliente_id, c.name AS cliente, c.cpf, i.loan_id AS contrato_id, lr.profile_type AS modalidade, NULL::text AS texto,
            jsonb_build_object('enviado_em', p.created_at, 'revisado_em', p.reviewed_at, 'vencimento', ${VENCIMENTO}, 'sem_valor', p.amount IS NULL, 'parcela', i.id, 'em_dia', (COALESCE(p.reviewed_at, p.created_at) AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo')::date <= ${VENCIMENTO}) AS extra
        FROM payment_receipts p LEFT JOIN installments i ON i.id = p.installment_id LEFT JOIN loans l ON l.id = i.loan_id LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN loan_requests lr ON lr.id = l.request_id`,
    cobrancas: () => sql`
        SELECT p.id, COALESCE(p.paid_at, p.created_at) AS quando, (CASE WHEN p.status = 'PAID' THEN p.paid_amount_cents ELSE COALESCE(p.paid_amount_cents, p.amount_cents) END)::bigint AS cents, p.status AS classe, COALESCE(CASE p.payment_method WHEN 'pix' THEN 'Pix' WHEN 'credit_card' THEN 'Cartão' ELSE p.payment_method END, 'Sem pagamento') AS origem, p.status AS situacao,
            c.id AS cliente_id, c.name AS cliente, c.cpf, p.loan_id AS contrato_id, lr.profile_type AS modalidade, p.error_message AS texto,
            jsonb_build_object('cobrado', p.amount_cents, 'criada_em', p.created_at, 'paga_em', p.paid_at, 'tipo', p.charge_type, 'parcela', p.installment_id) AS extra
        FROM payment_charges p LEFT JOIN customers c ON c.id = p.customer_id LEFT JOIN loans l ON l.id = p.loan_id LEFT JOIN loan_requests lr ON lr.id = l.request_id`,
};

export type Unidade = 'dinheiro' | 'quantidade' | 'percentual' | 'media';
interface Comum { titulo: string; definicao: string; inclui: string[]; exclui: string[]; data: string }
export interface Direto extends Comum { tipo: 'direto'; familia: Familia; filtro: Prisma.Sql; medida: 'soma' | 'contagem' | 'clientes'; /** Quanto cada linha soma ou tira, em centavos. */ parcela: Prisma.Sql; /** Falso: posição de agora, sem período. */ temporal: boolean; coluna?: string }
export interface Razao extends Comum { tipo: 'razao'; numerador: string; denominador: string; unidade: 'percentual' | 'media' | 'media_quantidade' }
export type Indicador = Direto | Razao;

const C = Prisma.raw('cents'), classe = (...v: string[]) => sql`classe IN (${Prisma.join(v)})`;
const dir = (familia: Familia, filtro: Prisma.Sql, medida: Direto['medida'], temporal: boolean, c: Comum, parcela: Prisma.Sql = C): Direto => ({ tipo: 'direto', familia, filtro, medida, parcela, temporal, ...c });
const COMPOSTO = Prisma.raw(`(extra->>'juros') IS NOT NULL`);
const PAGO_PELO_CLIENTE = 'Entradas do caixa com a categoria pagamento: Pix confirmado, comprovante aprovado e baixas do painel, uma linha por ingresso.';

export const CATALOGO: Record<string, Indicador> = {
    recebido_bruto: dir('movimentos', classe('RECEBIMENTO'), 'soma', true, { titulo: 'Recebido de clientes', definicao: 'Entradas de clientes registradas no caixa no período, antes de devoluções. Inclui capital, juros e encargos. Não é extrato do banco: baixa antiga do painel pode não ter prova.', inclui: [PAGO_PELO_CLIENTE, 'Contratos já encerrados.'], exclui: ['Comprovante ou parcela contados de novo.', 'Pix em conferência e cobrança só gerada.', 'Aportes, correções e lançamentos sem classificação.'], data: 'Data e hora em que a entrada foi registrada no caixa' }),
    devolucoes: dir('movimentos', classe('DEVOLUCAO'), 'soma', true, { titulo: 'Devolvido a clientes', definicao: 'Estornos registrados no período em que saíram, mesmo que o pagamento seja de outro mês.', inclui: ['Saídas do caixa com a categoria pagamento.'], exclui: ['Aviso de estorno ainda sem lançamento.'], data: 'Data da saída' }),
    recebido_liquido: dir('movimentos', classe('RECEBIMENTO', 'DEVOLUCAO'), 'soma', true, { titulo: 'Recebido após devoluções', definicao: 'Recebido de clientes menos o que foi devolvido no mesmo período.', inclui: ['Recebimentos com sinal positivo e devoluções com sinal negativo.'], exclui: ['Taxa da operadora: o sistema não a registra.'], data: 'Data de cada movimento' }, Prisma.raw(`CASE classe WHEN 'DEVOLUCAO' THEN -cents ELSE cents END`)),
    despesas: dir('movimentos', classe('DESPESA'), 'soma', true, { titulo: 'Despesas registradas', definicao: 'Saídas lançadas como despesa. O sistema não estima despesa.', inclui: ['Lançamentos de saída com a categoria despesa.'], exclui: ['Empréstimos liberados, devoluções e repasses.'], data: 'Data do lançamento' }),
    fluxo_apos_despesas: dir('movimentos', classe('RECEBIMENTO', 'DEVOLUCAO', 'DESPESA'), 'soma', true, { titulo: 'Recebido após devoluções e despesas', definicao: 'Movimento de caixa da operação. Não é lucro: inclui capital que voltou.', inclui: ['Recebimentos, devoluções e despesas, com sinal.'], exclui: ['Empréstimos liberados e repasses.'], data: 'Data de cada movimento' }, Prisma.raw(`CASE classe WHEN 'RECEBIMENTO' THEN cents ELSE -cents END`)),
    resultado: dir('movimentos', sql`(${classe('RECEBIMENTO', 'DEVOLUCAO')} AND ${COMPOSTO}) OR ${classe('DESPESA')}`, 'soma', true, { titulo: 'Resultado', definicao: 'Juros e encargos recebidos menos despesas registradas. O capital que voltou fica de fora.', inclui: ['Recebimentos em que o sistema gravou quanto é juro, encargo e capital.'], exclui: ['Capital recuperado.', 'Recebimentos sem essa divisão gravada: aparecem no aviso, sem estimativa.'], data: 'Data de cada movimento' }, Prisma.raw(`CASE classe WHEN 'DESPESA' THEN -cents WHEN 'DEVOLUCAO' THEN -((extra->>'juros')::bigint + (extra->>'encargos')::bigint) ELSE (extra->>'juros')::bigint + (extra->>'encargos')::bigint END`)),
    sem_composicao: dir('movimentos', sql`${classe('RECEBIMENTO', 'DEVOLUCAO')} AND NOT (${COMPOSTO})`, 'soma', true, { titulo: 'Sem divisão de juros e capital', definicao: 'Recebimentos em que o sistema não gravou quanto é juro, encargo e capital.', inclui: ['Entradas e devoluções sem essa divisão.'], exclui: [], data: 'Data de cada movimento' }, Prisma.raw(`CASE classe WHEN 'DEVOLUCAO' THEN -cents ELSE cents END`)),
    ...Object.fromEntries(([['capital_recuperado', 'Capital recuperado', 'capital', 'Parte dos recebimentos que devolve o valor emprestado. Não é ganho.'], ['juros_recebidos', 'Juros recebidos', 'juros', 'Parte dos recebimentos registrada como juros.'], ['encargos_recebidos', 'Multa e mora recebidas', 'encargos', 'Parte dos recebimentos registrada como multa e mora.']] as const).map(([k, titulo, p, definicao]) => [k,
        dir('movimentos', sql`${classe('RECEBIMENTO', 'DEVOLUCAO')} AND ${COMPOSTO} AND ${Prisma.raw(`(extra->>'${p}')::bigint <> 0`)}`, 'soma', true, { titulo, definicao, inclui: ['Recebimentos em que o sistema gravou essa divisão, menos as devoluções.'], exclui: ['Recebimentos sem a divisão gravada.'], data: 'Data de cada movimento' }, Prisma.raw(`CASE classe WHEN 'DEVOLUCAO' THEN -(extra->>'${p}')::bigint ELSE (extra->>'${p}')::bigint END`))])),
    entradas: dir('movimentos', classe('RECEBIMENTO', 'APORTE'), 'soma', true, { titulo: 'Entradas de caixa', definicao: 'Recebimentos de clientes e aportes registrados.', inclui: ['Pagamentos de clientes.', 'Aportes.'], exclui: ['Lançamentos a classificar.'], data: 'Data do lançamento' }),
    saidas: dir('movimentos', classe('CAPITAL_LIBERADO', 'DEVOLUCAO', 'REPASSE', 'DESPESA'), 'soma', true, { titulo: 'Saídas de caixa', definicao: 'Empréstimos liberados, devoluções, repasses a investidores e despesas registradas.', inclui: ['Todas as saídas com categoria conhecida.'], exclui: ['Lançamentos a classificar.'], data: 'Data do lançamento' }),
    saldo_movimento: dir('movimentos', classe('RECEBIMENTO', 'APORTE', 'CAPITAL_LIBERADO', 'DEVOLUCAO', 'REPASSE', 'DESPESA'), 'soma', true, { titulo: 'Entradas menos saídas', definicao: 'Movimento de caixa do período. Não é saldo bancário nem lucro.', inclui: ['Entradas com sinal positivo e saídas com sinal negativo.'], exclui: ['Lançamentos a classificar.', 'Saldo anterior ao período.'], data: 'Data do lançamento' }, Prisma.raw(`CASE WHEN classe IN ('RECEBIMENTO', 'APORTE') THEN cents ELSE -cents END`)),
    repasses: dir('movimentos', classe('REPASSE'), 'soma', true, { titulo: 'Repasses a investidores', definicao: 'Pagamentos registrados a investidores.', inclui: ['Saídas com a categoria repasse.'], exclui: [], data: 'Data do lançamento' }),
    capital_liberado: dir('movimentos', classe('CAPITAL_LIBERADO'), 'soma', true, { titulo: 'Empréstimos liberados', definicao: 'Saídas de caixa registradas na ativação de contratos.', inclui: ['Lançamentos de saída de empréstimo.'], exclui: ['Pedido aprovado e ainda não ativado.'], data: 'Data do lançamento' }),
    a_classificar: dir('movimentos', classe('ENTRADA_A_CLASSIFICAR', 'SAIDA_A_CLASSIFICAR'), 'soma', true, { titulo: 'Lançamentos a classificar', definicao: 'Lançamentos com categoria que o relatório não reconhece. Não entram em nenhum outro total.', inclui: ['Entradas e saídas fora das categorias conhecidas.'], exclui: [], data: 'Data do lançamento' }, Prisma.raw(`CASE classe WHEN 'SAIDA_A_CLASSIFICAR' THEN -cents ELSE cents END`)),
    sem_vinculo: dir('movimentos', sql`${classe('RECEBIMENTO')} AND contrato_id IS NULL`, 'soma', true, { titulo: 'Recebido sem vínculo comprovado', definicao: 'Entradas em que o sistema não gravou a qual contrato pertencem.', inclui: ['Recebimentos sem identificador de contrato.'], exclui: ['Suposição por nome, valor ou horário.'], data: 'Data da entrada' }),
    sem_prova: dir('movimentos', sql`${classe('RECEBIMENTO')} AND origem LIKE 'Painel:%' AND extra->>'comprovante' IS NULL`, 'soma', true, { titulo: 'Baixas do painel sem comprovante ligado', definicao: 'Entradas registradas à mão no painel. O sistema não guarda prova de que o dinheiro chegou.', inclui: ['Parcial, baixa manual, quitar tudo e comprovante anexado pela equipe.'], exclui: ['Pix confirmado e comprovante aprovado.'], data: 'Data da entrada' }),

    capital_contratado: dir('contratos', sql`TRUE`, 'soma', true, { titulo: 'Capital contratado', definicao: 'Soma do valor de todos os contratos já criados, abertos ou encerrados.', inclui: ['Contratos ativos, quitados, cancelados e antigos.'], exclui: ['Pedidos sem contrato.'], data: 'Início do contrato' }),
    contratos_total: dir('contratos', sql`TRUE`, 'contagem', true, { titulo: 'Contratos criados', definicao: 'Quantidade de contratos já criados.', inclui: ['Todas as situações.'], exclui: [], data: 'Início do contrato' }),
    contratos_ativos: dir('contratos', classe('ACTIVE'), 'contagem', false, { titulo: 'Contratos ativos', definicao: 'Contratos com situação ativa agora.', inclui: ['Situação ativa.'], exclui: ['Quitados, pagos e cancelados.'], data: 'Posição de agora' }),
    contratos_atrasados: dir('contratos', sql`(extra->>'vencido')::bigint > 0`, 'contagem', false, { titulo: 'Contratos com parcela vencida', definicao: 'Contratos abertos com ao menos uma parcela vencida e não paga.', inclui: ['Vencimento anterior a hoje.'], exclui: ['Contratos encerrados.'], data: 'Posição de agora' }),
    parcelas_total: dir('parcelas', sql`TRUE`, 'contagem', false, { titulo: 'Recorrências criadas', definicao: 'Todas as recorrências de todos os contratos.', inclui: ['Pagas, abertas e vencidas.'], exclui: [], data: 'Posição de agora' }),
    vencido: dir('parcelas', classe('VENCIDA'), 'soma', false, { titulo: 'Valor vencido', definicao: 'Valor nominal das parcelas vencidas e não pagas, sem multa.', inclui: ['Contratos abertos.', 'Vencimento anterior a hoje.'], exclui: ['Multa e mora: a cobrança calcula na hora.', 'Saldo ainda não vencido.'], data: 'Posição de agora, pela data de vencimento' }),
    a_receber: dir('parcelas', classe('A_VENCER', 'VENCIDA'), 'soma', true, { titulo: 'A receber no período', definicao: 'Parcelas em aberto com vencimento no período. É obrigação, não é dinheiro recebido.', inclui: ['Parcelas em aberto de contratos abertos.'], exclui: ['Multa e mora.'], data: 'Data de vencimento' }),
    taxa_vencido: { tipo: 'razao', numerador: 'vencido', denominador: 'capital_contratado', unidade: 'percentual', titulo: 'Vencido sobre contratado', definicao: 'Valor vencido e não pago dividido por todo o capital já contratado.', inclui: ['Numerador e denominador abrem separados.'], exclui: ['Multa e mora.'], data: 'Posição de agora' },
    ticket_medio: { tipo: 'razao', numerador: 'capital_contratado', denominador: 'contratos_total', unidade: 'media', titulo: 'Valor médio por contrato', definicao: 'Capital contratado dividido pela quantidade de contratos.', inclui: [], exclui: [], data: 'Início do contrato' },
    parcelas_medias: { tipo: 'razao', numerador: 'parcelas_total', denominador: 'contratos_total', unidade: 'media_quantidade', titulo: 'Recorrências por contrato', definicao: 'Recorrências criadas divididas pela quantidade de contratos.', inclui: [], exclui: [], data: 'Posição de agora' },

    clientes_cadastrados: dir('clientes', sql`TRUE`, 'contagem', true, { titulo: 'Clientes cadastrados', definicao: 'Pessoas com cadastro de cliente. Cada pessoa conta uma vez.', inclui: ['Cadastros importados e antigos.'], exclui: ['Contas sem cadastro de cliente.'], data: 'Data do cadastro' }),
    clientes_ativos: dir('clientes', classe('COM_CONTRATO', 'COM_PEDIDO'), 'contagem', false, { titulo: 'Clientes ativos', definicao: 'Pessoas com contrato ativo ou pedido em andamento. Três contratos da mesma pessoa contam uma vez.', inclui: ['Contrato ativo.', 'Pedido pendente, com documento pedido, com proposta, aprovado ou ativo.'], exclui: ['Quem só tem cadastro.'], data: 'Posição de agora' }),
    pedidos_total: dir('pedidos', sql`TRUE`, 'contagem', true, { titulo: 'Solicitações recebidas', definicao: 'Pedidos enviados, em qualquer situação.', inclui: ['Todas as situações.'], exclui: [], data: 'Data do pedido' }),
    pedidos_pendentes: dir('pedidos', sql`situacao = 'PENDING'`, 'contagem', false, { titulo: 'Solicitações pendentes', definicao: 'Pedidos à espera da primeira análise.', inclui: ['Situação pendente.'], exclui: ['Aguardando documento ou aceite.'], data: 'Posição de agora' }),
    pedidos_aprovados: dir('pedidos', classe('APROVADO'), 'contagem', true, { titulo: 'Solicitações aprovadas', definicao: 'Pedidos que chegaram a ser aprovados, inclusive os que já viraram contrato ou foram quitados.', inclui: ['Aprovado, ativo, pausado e concluído.'], exclui: ['Recusado, cancelado, expirado e em análise.'], data: 'Data do pedido' }),
    pedidos_decididos: dir('pedidos', classe('APROVADO', 'RECUSADO'), 'contagem', true, { titulo: 'Solicitações decididas', definicao: 'Pedidos aprovados ou recusados.', inclui: ['Aprovados e recusados.'], exclui: ['Cancelados, expirados e em análise.'], data: 'Data do pedido' }),
    credito_aprovado: dir('pedidos', sql`situacao = 'APPROVED'`, 'soma', false, { titulo: 'Aprovado e ainda não ativado', definicao: 'Crédito aprovado que ainda não virou contrato. Não é dinheiro liberado.', inclui: ['Situação aprovada.'], exclui: ['Pedidos que já viraram contrato.'], data: 'Posição de agora' }),
    taxa_aprovacao: { tipo: 'razao', numerador: 'pedidos_aprovados', denominador: 'pedidos_decididos', unidade: 'percentual', titulo: 'Taxa de aprovação', definicao: 'Aprovados divididos pelos pedidos já decididos.', inclui: [], exclui: ['Pedidos em análise, cancelados e expirados.'], data: 'Data do pedido' },
    taxa_conversao: { tipo: 'razao', numerador: 'contratos_total', denominador: 'pedidos_total', unidade: 'percentual', titulo: 'Solicitações que viraram contrato', definicao: 'Contratos criados divididos por todas as solicitações. Visitas e simulações não são medidas pelo sistema.', inclui: [], exclui: [], data: 'Contrato pelo início; solicitação pelo envio' },

    contrapropostas: dir('pedidos', sql`extra->>'aprovado' IS NOT NULL`, 'contagem', true, { titulo: 'Propostas enviadas', definicao: 'Pedidos com valor aprovado registrado.', inclui: ['Aceitas ou não.'], exclui: [], data: 'Data do pedido' }),
    contrapropostas_aceitas: dir('pedidos', sql`extra->>'aprovado' IS NOT NULL AND (extra->>'aceito')::boolean`, 'contagem', true, { titulo: 'Propostas aceitas', definicao: 'Propostas com aceite do cliente registrado.', inclui: ['Aceite registrado.'], exclui: [], data: 'Data do pedido' }),
    contrapropostas_aguardando: dir('pedidos', sql`situacao = 'PENDING_ACCEPTANCE'`, 'contagem', false, { titulo: 'Propostas aguardando aceite', definicao: 'Propostas à espera da resposta do cliente.', inclui: ['Situação aguardando aceite.'], exclui: [], data: 'Posição de agora' }),
    contrapropostas_valor: dir('pedidos', sql`extra->>'aprovado' IS NOT NULL`, 'soma', true, { titulo: 'Valor aprovado nas propostas', definicao: 'Soma dos valores aprovados.', inclui: ['Aceitas ou não.'], exclui: [], data: 'Data do pedido' }, Prisma.raw(`(extra->>'aprovado')::bigint`)),
    contrapropostas_pedido: dir('pedidos', sql`extra->>'aprovado' IS NOT NULL`, 'soma', true, { titulo: 'Valor pedido nas propostas', definicao: 'Soma dos valores que os clientes pediram.', inclui: ['Os mesmos pedidos do valor aprovado.'], exclui: [], data: 'Data do pedido' }, Prisma.raw(`(extra->>'solicitado')::bigint`)),
    contrapropostas_taxa: { tipo: 'razao', numerador: 'contrapropostas_aceitas', denominador: 'contrapropostas', unidade: 'percentual', titulo: 'Taxa de aceite', definicao: 'Propostas aceitas divididas pelas enviadas.', inclui: [], exclui: [], data: 'Data do pedido' },

    comprovantes_aprovados: dir('comprovantes', classe('APPROVED'), 'soma', true, { titulo: 'Comprovantes aprovados', definicao: 'Soma dos documentos aprovados. É documento, não é um segundo recebimento: não some com o caixa.', inclui: ['Aprovados pela equipe e confirmados pela InfinitePay.'], exclui: ['Baixas do painel, que não geram comprovante.'], data: 'Data da aprovação' }),
    comprovantes_pendentes: dir('comprovantes', classe('PENDING'), 'soma', false, { titulo: 'Em comprovantes a conferir', definicao: 'Valor informado em comprovantes que a equipe ainda não conferiu. Não é dinheiro confirmado.', inclui: ['Situação pendente, com o valor informado.'], exclui: ['Comprovante sem valor informado: conta na quantidade.'], data: 'Posição de agora' }),
    comprovantes_a_conferir: dir('comprovantes', classe('PENDING'), 'contagem', false, { titulo: 'Comprovantes a conferir', definicao: 'Quantidade de comprovantes que esperam a equipe.', inclui: ['Situação pendente.'], exclui: [], data: 'Posição de agora' }),
    comprovantes_recusados: dir('comprovantes', classe('REJECTED'), 'contagem', true, { titulo: 'Comprovantes recusados', definicao: 'Comprovantes recusados na conferência.', inclui: ['Situação recusada.'], exclui: [], data: 'Data do envio' }),
    comprovantes_total: dir('comprovantes', sql`TRUE`, 'contagem', true, { titulo: 'Comprovantes recebidos', definicao: 'Todos os comprovantes, em qualquer situação.', inclui: [], exclui: [], data: 'Data do envio ou da aprovação' }),
    online_confirmado: dir('cobrancas', classe('PAID'), 'soma', true, { titulo: 'Confirmado pela InfinitePay', definicao: 'Cobranças online confirmadas e aplicadas. Valor informado pela InfinitePay, antes da taxa da operadora.', inclui: ['Pix e cartão.'], exclui: ['Repasse ao banco: o sistema não recebe esse dado.'], data: 'Data da confirmação' }),
    online_revisao: dir('cobrancas', classe('NEEDS_REVIEW', 'CONFIRMING'), 'soma', false, { titulo: 'Pagamentos online em conferência', definicao: 'Pagamento avisado pela InfinitePay que o sistema não aplicou.', inclui: ['Valor divergente, repetido ou com erro.'], exclui: ['Não entra no recebido até ser resolvido.'], data: 'Posição de agora' }),
};
export type Chave = keyof typeof CATALOGO & string;
export const existe = (k: unknown): k is Chave => typeof k === 'string' && Object.prototype.hasOwnProperty.call(CATALOGO, k);
