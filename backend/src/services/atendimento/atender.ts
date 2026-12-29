import { prisma } from '../prisma';
import { parseIncoming, type BotEvent, type Button, type Card } from '../waCard';
import { APP_TEXT, APP_URL, INFO_TEXT, inBusinessHours, requestAttendant } from '../waHelp';
import { envioSemResposta } from '../evoButtons';
import { publish } from '../inbox';
import { verifySessionOwner, type VerifiedOwner } from '../waClientPortal';
import { ChargeError, getInfinitePayService } from '../infinitepay/infinitepayService';
import { carregarSessao, gravarSessao, handleBotMessage, type Ctx, type Sessao } from '../waBot';
import { nextStep, PROFILES, PROFILE_LABEL } from '../waBotSteps';
import { ASSUNTO_DE, entender, NOME_DO_ASSUNTO, type Assunto, type Entendido, type Intencao } from './entender';
import { abrirDemanda, anotar, gravarEstado, lerEstado, registrar, VERSAO_DO_MENU, type Estado, type Motivo } from './estado';

/**
 * Atendimento do cliente com quatro assuntos.
 *
 * É uma camada sobre o bot que já existe: decide o assunto, cuida da fila e das respostas
 * curtas, e entrega ao fluxo antigo (waBot) o que ele já faz bem: identificação, formulário
 * da solicitação, assinatura, comprovante, extrato, ofertas, indicação e conta.
 *
 * Regras que valem aqui:
 *  - equipe primeiro: nada sai se o modo ou a versão da conversa mudou desde a leitura;
 *  - pedido de pessoa entra na fila antes de qualquer pergunta;
 *  - dado particular só com titular conferido no servidor a cada leitura;
 *  - pagamento só com o valor fechado pelo serviço da InfinitePay. O bot não dá baixa.
 */
export const SAUDACAO = 'Olá! Sou o assistente virtual da Tubarão 🦈 Como posso ajudar? Pode escrever sua dúvida ou escolher uma opção abaixo.';
const MENU: Button[] = [
    { id: 'v4:CREDITO', title: 'Solicitar crédito' }, { id: 'v4:PEDIDO', title: 'Consultar meu pedido' },
    { id: 'v4:PAGAMENTOS', title: 'Parcelas e pagamentos' }, { id: 'v4:OUTROS', title: 'Outros assuntos' },
];
const PESSOA: Button = { id: 'v2:PESSOA', title: 'Falar com atendente' };
const JA_PAGUEI: Button = { id: 'v2:JA_PAGUEI', title: 'Já paguei' };
const FALHOU = 'Não consegui consultar o sistema agora. Posso tentar de novo ou chamar uma pessoa.';
const NAO_PAGUE = 'Não pague novamente enquanto conferimos.';
const CONFERENCIA = 'Recebemos um valor diferente do cobrado. O pagamento está em conferência. Não pague novamente. Acompanhe o atendimento.';

/** Etapas em que a mensagem é resposta de formulário, código ou arquivo. */
const ETAPA = /^(ID_EMAIL|ID_NEW_EMAIL|ID_CODE|FLOW|CONFIRM|SUBMITTING|PORTAL_SUPP|RECEIPT|PWD_EMAIL)$/;
/** Ações que um número digitado nunca dispara. */
const SENSIVEL = /^(v2:emitir|confirm|req:accept|gold:confirm|pay:(?!receipt$))/;
/** Ações que só abrem um assunto: podem vir de um cartão anterior desta mesma conversa. */
const ABRE_ASSUNTO = /^(v4:|v2:(PESSOA|JA_PAGUEI|PAGAR|SALDO|PEDIDO|CREDITO|EXTRATO|OFERTAS|INDICACAO|CONTA|HORARIO|SENHA|MENU|OUTROS|FALTA)$|svc:(STATUS|DEBT|LOANS|STATEMENT|OFFERS|REFERRALS|ACCOUNT)$|req:new$|help:|hum:|pay:receipt$)/;
const DO_FLUXO_ANTIGO: Record<string, string> = {
    'svc:STATUS': 'v2:PEDIDO', 'svc:DEBT': 'v2:SALDO', 'svc:LOANS': 'v2:PAGAR', 'svc:STATEMENT': 'v2:EXTRATO', 'svc:OFFERS': 'v2:OFERTAS', 'svc:REFERRALS': 'v2:INDICACAO', 'svc:ACCOUNT': 'v2:CONTA',
    'req:new': 'v2:CREDITO', 'pay:receipt': 'v2:COMPROVANTE', 'help:human': 'v2:PESSOA', 'help:menu': 'v2:MENU', 'help:topics': 'v2:OUTROS', 'help:info': 'v2:HORARIO', 'help:app': 'v2:APP', 'help:payment': 'v4:PAGAMENTOS', 'help:debt': 'v2:SALDO', 'help:request': 'v2:PEDIDO', 'help:contract': 'v2:EXTRATO', 'help:dispute': 'v2:PESSOA', 'hum:send': 'v2:PESSOA', 'pwd:reset': 'v2:SENHA',
};
const ABERTAS = ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'], ATIVOS = ['ACTIVE', 'APPROVED', 'DEFAULT', 'PAUSED'];
const brl = (n: any) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
const dia = (d: any) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

/** O trabalho perdeu a vez: a equipe assumiu, devolveu ou encerrou enquanto ele corria. */
export class SemVez extends Error { constructor() { super('a conversa mudou'); } }

export interface Entrada {
    phone: string; messageId: string; mensagem: any; conv: { id: string; instance: string; mode: string; version: number };
    selecao: { id: string; quoted: string } | null;
    enviar: (card: Card & { registro?: string }) => Promise<any>;
    baixar?: () => Promise<{ mimetype: string; data: string } | undefined>;
    db?: any; now?: () => Date; cep?: Ctx['cep'];
}

export async function atender(x: Entrada): Promise<void> {
    const db = x.db || prisma, agora = x.now || (() => new Date()), conv = x.conv;
    const est = await lerEstado(db, conv.id);
    let s = await carregarSessao(db, x.phone);
    const antes = { step: s.step, data: JSON.parse(JSON.stringify(s.data)), options: s.options };
    let versao = conv.version, naFila = false, perdeu = false;

    // ───────── Envio: relê a conversa no último instante ─────────
    const conferirVez = async () => {
        const c = await db.waConversation.findUnique({ where: { id: conv.id }, select: { mode: true, version: true } });
        if (!c || c.version !== versao || !(c.mode === 'AI_ACTIVE' || (naFila && c.mode === 'WAITING_HUMAN'))) {
            if (!perdeu) await db.auditLog.create({ data: { userId: 'atendimento', userName: 'Atendimento', action: 'WA_ENVIO_DESCARTADO', entity: 'WA_CONVERSATION', entityId: conv.id, details: JSON.stringify({ esperada: versao, atual: c?.version ?? null, modo: c?.mode ?? null }) } }).catch(() => {});
            perdeu = true;
            throw new SemVez();
        }
    };
    const enviar = async (card: Card, menu?: number) => {
        await conferirVez();
        const op: Button[] = card.sections ? card.sections.flatMap(z => z.rows) : card.buttons || [];
        let r: any;
        try { r = await x.enviar(op.length ? { ...card, registro: `${card.text}\n${op.map((o, i) => `${i + 1}. ${o.title.replace(/^\d+\. /, '')}`).join('\n')}` } : card); }
        catch (e: any) {
            // Sem confirmação não se manda de novo, nem em outro formato: a pessoa pode ter recebido.
            await db.auditLog.create({ data: { userId: 'atendimento', userName: 'Atendimento', action: envioSemResposta(e) ? 'WA_ENVIO_INCERTO' : 'WA_ENVIO_FALHOU', entity: 'WA_CONVERSATION', entityId: conv.id, details: JSON.stringify({ tipo: card.sections ? 'lista' : card.buttons ? 'botoes' : 'texto' }) } }).catch(() => {});
            throw e;
        }
        if (r?.messageId && op.length) est.cartoes.push({ m: String(r.messageId), ids: op.map(o => o.id), em: agora().toISOString(), ...(menu && { menu }) });
        return r;
    };
    const dizer = async (text: string) => { s.options = []; return enviar({ text }); };
    const comLista = process.env.WA_ATENDIMENTO_V2_LISTA !== 'false';
    /** Uma pergunta com opções, uma vez só: botões até três, lista acima disso, ou tudo em texto se o conector não aceitar lista. */
    const perguntar = async (text: string, op: Button[], menu?: number) => {
        s.options = op;
        if (!comLista) return enviarTexto(text, op, menu);
        if (op.length <= 3) return enviar({ text, buttons: op.map(o => ({ id: o.id, title: o.title.slice(0, 20) })) }, menu);
        return enviar({ text, buttonText: 'Ver opções', sections: [{ title: 'Opções', rows: op.slice(0, 10).map((o, i) => ({ id: o.id, title: `${i + 1}. ${o.title}`.slice(0, 24), ...((o as any).description && { description: (o as any).description }) })) }] }, menu);
    };
    const enviarTexto = async (text: string, op: Button[], menu?: number) => {
        const r = await enviar({ text: `${text}\n\n${op.map((o, i) => `${i + 1}. ${o.title}`).join('\n')}` });
        if (r?.messageId) est.cartoes.push({ m: String(r.messageId), ids: op.map(o => o.id), em: agora().toISOString(), ...(menu && { menu }) });
        return r;
    };

    const demanda = (a: Assunto) => abrirDemanda(db, conv.id, est, a, agora());
    const marcar = async (evento: Parameters<typeof registrar>[3], extra: Parameters<typeof registrar>[5] = {}) => { if (est.demanda) await registrar(db, conv.id, est.demanda, evento, agora(), extra); };
    const respondida = async (o: string) => { if (est.demanda && !est.demanda.respondida) { est.demanda.respondida = true; await marcar('CONSULTA_OK'); } anotar(est, o, agora()); };
    const resolver = async () => { if (est.demanda) { if (!est.demanda.equipe) await marcar('RESOLVIDA_BOT'); est.demanda = null; } };

    async function menu() {
        limpar(); s.step = 'MENU';
        est.pergunta = null;
        await perguntar(SAUDACAO, MENU, VERSAO_DO_MENU);
    }
    /** Esvazia a etapa sem perder um formulário começado. */
    function limpar() { const r = rascunho(); s.data = { phone: s.data.phone, ...(s.data.__verifiedAt && { __verifiedAt: s.data.__verifiedAt }), ...(r && { __rascunho: r }) }; }
    function rascunho(): any {
        if (['FLOW', 'CONFIRM'].includes(s.step) && s.data.profile) { const { __rascunho, ...data } = s.data; return { step: s.step, userId: s.userId, data }; }
        return s.data.__rascunho || null;
    }

    async function falhaTecnica(acao: string, pagamento = false) {
        await marcar('FALHA_TECNICA'); anotar(est, `Consulta falhou (${acao})`, agora());
        est.pergunta = 'TENTAR_DE_NOVO'; est.refazer = acao;
        await perguntar(pagamento ? `${FALHOU} ${NAO_PAGUE}` : FALHOU, [{ id: 'v2:TENTAR', title: 'Tentar de novo' }, PESSOA]);
    }

    // ───────── Pessoa: a fila vem antes de qualquer pergunta ─────────
    async function pessoa(motivo: Motivo, sobre?: Intencao) {
        const conhecido = (sobre && ASSUNTO_DE[sobre]) || est.demanda?.assunto || 'INDEFINIDO';
        await demanda(conhecido);
        await marcar('PEDIU_PESSOA', { motivo });
        await conferirVez();
        let nova = false;
        try {
            const r = await entrarNaFila(db, conv.id);
            versao = r.version; naFila = true; nova = r.nova;
        } catch (e: any) {
            console.error('[Atendimento] fila indisponível:', e?.message);
            await marcar('FALHA_FILA'); est.pergunta = 'TENTAR_DE_NOVO'; est.refazer = 'PESSOA';
            await perguntar(`Não consegui colocar você na fila agora. Posso tentar de novo.\n\nSe preferir, peça ajuda pelo aplicativo: ${APP_URL}/#/client/help`, [{ id: 'v2:PESSOA', title: 'Tentar de novo' }]);
            return;
        }
        est.fila = { em: agora().toISOString(), motivo }; est.pergunta = null; est.refazer = null; est.falhas = 0; s.options = [];
        if (nova) { await marcar('FILA', { motivo }); anotar(est, 'Entrou na fila', agora()); }
        const horario = inBusinessHours(agora()) ? '' : `\n\n${INFO_TEXT.split('\n\n')[0]}`;
        await enviar({ text: conhecido === 'INDEFINIDO'
            ? `Claro! Sobre qual assunto? Assim encaminho seu atendimento com o contexto.\n\nVocê já está na fila. Responder é opcional.${horario}`
            : `Você entrou na fila de atendimento. O contexto foi encaminhado: *${NOME_DO_ASSUNTO[conhecido]}*.${horario}` });
        // Avisos à equipe de sempre, sem o texto do cliente: ele está no histórico da Central.
        if (nova) await requestAttendant(x.phone, NOME_DO_ASSUNTO[conhecido], null, { userId: s.verified ? s.userId : null }, db, agora()).catch(() => {});
    }

    // ───────── Entrega ao fluxo que já existe ─────────
    const ganchos: Ctx['v2'] = {
        menu: async (_ctx, z, inicio) => { z.step = 'MENU'; z.options = []; if (inicio) { trocar(z); await menu(); } },
        continuar: async (acao, dono, z) => { trocar(z); return acoes(acao, dono); },
        pessoa: async z => { trocar(z); await pessoa('PEDIDO_DIRETO'); },
        pedidoEnviado: async id => { await demanda('CREDITO'); anotar(est, `Pedido registrado (final ${id.slice(-4)})`, agora()); est.contexto = 'PEDIDO'; await resolver(); },
    };
    function trocar(z: Sessao) { s = z; }
    async function fluxoAntigo(ev: BotEvent, midia?: { mimetype: string; data: string }) {
        const guardado = s.data.__rascunho;
        await gravarSessao(db, s);
        try {
            await handleBotMessage(ev, { phone: x.phone, messageId: x.messageId, media: midia, db, cep: x.cep, now: agora(), channel: 'evolution', v2: ganchos, send: (c: Card) => enviar(c) });
        } finally {
            const atual = await carregarSessao(db, x.phone);
            // O formulário interrompido não some porque a pessoa consultou outra coisa.
            if (guardado && !atual.data.__rascunho && !['FLOW', 'CONFIRM', 'SUBMITTING'].includes(atual.step)) atual.data.__rascunho = guardado;
            s = atual;
        }
    }

    /** Confere o titular no servidor. Sem ele, abre a identificação oficial e retoma `acao` depois. */
    async function comTitular(acao: string): Promise<VerifiedOwner | null> {
        const dono = s.verified ? await verifySessionOwner(x.phone, s, db, agora()) : null;
        if (dono) return dono;
        limpar();
        s.step = 'MENU'; s.data.pendingService = `v2:${acao}`; s.options = [];
        anotar(est, 'Pediu identificação', agora());
        await fluxoAntigo({ kind: 'action', id: `v2:${acao}` });
        return null;
    }

    /** Consulta ou ação com titular. Devolve o serviço do fluxo antigo que deve seguir, se for o caso. */
    async function acoes(acao: string, dono: VerifiedOwner): Promise<{ seguirCom: string } | void> {
        const antigo: Record<string, string> = { EXTRATO: 'STATEMENT', OFERTAS: 'OFFERS', INDICACAO: 'REFERRALS', CONTA: 'ACCOUNT', COMPROVANTE: 'pay:receipt' };
        if (antigo[acao]) { await respondida(`Abriu ${acao.toLowerCase()}`); return { seguirCom: antigo[acao] }; }
        if (acao.startsWith('INICIAR:')) return iniciarPedido(acao.slice(8), dono);
        try {
            if (acao === 'PEDIDO') return await pedidos(dono);
            if (acao === 'SALDO') return await saldo(dono);
            if (acao === 'FALTA') return await saldo(dono, true);
            if (acao === 'PAGAR') return await pagar(dono);
            if (acao === 'JA_PAGUEI') return await jaPaguei(dono);
            if (acao === 'QUAL_PAGAMENTO') return await jaPaguei(dono, undefined, true);
        } catch (e: any) {
            if (e instanceof SemVez || perdeu) throw e;
            console.error('[Atendimento] consulta:', e?.message);
            return falhaTecnica(acao, ['PAGAR', 'JA_PAGUEI', 'QUAL_PAGAMENTO', 'SALDO', 'FALTA'].includes(acao));
        }
    }
    async function executar(acao: string) {
        const dono = await comTitular(acao);
        if (!dono) return;
        const r = (await acoes(acao, dono)) as { seguirCom: string } | undefined;
        if (r?.seguirCom) await fluxoAntigo({ kind: 'action', id: r.seguirCom === 'pay:receipt' ? r.seguirCom : `svc:${r.seguirCom}` });
    }

    // ───────── Solicitação ─────────
    async function credito() {
        await demanda('CREDITO');
        const r = rascunho();
        if (r) { s.data.__rascunho = r; s.step = 'MENU'; est.pergunta = 'CONTINUAR_PEDIDO'; await perguntar(`Você começou uma solicitação de *${PROFILE_LABEL[r.data.profile as keyof typeof PROFILE_LABEL] || 'crédito'}*. Quer continuar de onde parou?`, [{ id: 'v2:CONTINUAR', title: 'Continuar' }, { id: 'v2:NOVO', title: 'Começar outra' }]); return; }
        return servicos();
    }
    async function servicos() {
        s.step = 'MENU'; limpar(); delete s.data.__rascunho; est.pergunta = null;
        await perguntar('Vamos começar. Qual destes serviços você procura?', PROFILES.map(p => ({ id: `svc:${p.id}`, title: p.title.replace(/^\P{L}+/u, ''), description: p.description }) as Button));
    }
    async function iniciarPedido(perfil: string, dono: VerifiedOwner): Promise<{ seguirCom: string } | void> {
        let aberto: any;
        try { aberto = await pedidoAberto(dono); } catch (e) { if (e instanceof SemVez) throw e; return falhaTecnica(`INICIAR:${perfil}`); }
        if (aberto) { est.contexto = 'PEDIDO'; s.step = 'MENU'; await perguntar(`Você já tem uma solicitação em andamento: ${nomeDoPedido(aberto)}. Enquanto ela estiver aberta, o sistema não recebe outra.`, [{ id: 'v2:PEDIDO', title: 'Ver andamento' }, PESSOA]); await respondida('Já havia pedido aberto'); return; }
        anotar(est, 'Iniciou o formulário', agora());
        return { seguirCom: perfil };
    }

    // ───────── Consulta do pedido ─────────
    const doTitular = (dono: VerifiedOwner) => ({ OR: [{ userId: dono.user.id }, ...(dono.customer?.id ? [{ customerId: dono.customer.id }] : [])] });
    const pedidoAberto = (dono: VerifiedOwner) => db.loanRequest.findFirst({ where: { ...doTitular(dono), status: { in: ['PENDING', 'RETURNING_PENDING', 'WAITING_DOCS', 'PENDING_ACCEPTANCE'] } }, orderBy: { createdAt: 'desc' } });
    const nomeDoPedido = (r: any) => `*${(PROFILE_LABEL[r.profileType as keyof typeof PROFILE_LABEL] || 'Solicitação').replace(/^\P{L}+/u, '')}*, de ${dia(r.createdAt)} (final ${String(r.id).slice(-4)})`;
    async function pedidos(dono: VerifiedOwner, escolhido?: string) {
        est.contexto = 'PEDIDO';
        const lista = await db.loanRequest.findMany({ where: doTitular(dono), orderBy: { createdAt: 'desc' }, take: 9, include: { loan: { select: { status: true, pixReceiptUrl: true, startDate: true } } } });
        if (!lista.length) { s.step = 'MENU'; await perguntar('Não encontrei solicitação neste cadastro. Quer fazer uma agora?', [{ id: 'v2:CREDITO', title: 'Solicitar crédito' }, PESSOA]); return respondida('Sem pedido no cadastro'); }
        const vivos = lista.filter((r: any) => !['REJECTED', 'CANCELLED', 'COMPLETED'].includes(r.status));
        const alvo = escolhido ? lista.find((r: any) => r.id === escolhido) : vivos.length === 1 ? vivos[0] : lista.length === 1 ? lista[0] : null;
        if (!alvo) {
            const ops = (vivos.length ? vivos : lista).slice(0, 9);
            limpar(); s.step = 'MENU'; s.data.pedidos = ops.map((r: any) => r.id);
            await perguntar('Encontrei mais de uma solicitação. Qual você quer consultar?', ops.map((r: any, i: number) => ({ id: `v2:pedido:${i}`, title: `${({ CLT: 'CLT', AUTONOMO: 'Comércio', GARANTIA: 'Garantia', GARANTIA_VEICULO: 'Veículo', MOTO: 'Moto', LIMPA_NOME: 'Limpa Nome', INVESTIDOR: 'Investidor' } as Record<string, string>)[r.profileType] || 'Pedido'}, ${dia(r.createdAt).slice(0, 5)}`, description: `De ${dia(r.createdAt)}, final ${String(r.id).slice(-4)}` }) as Button));
            return;
        }
        limpar(); s.step = 'MENU';
        const { texto, acao } = situacao(alvo);
        if (acao === 'DOCUMENTO') { s.step = 'PORTAL_REQ'; s.data.suppReqId = alvo.id; }
        await perguntar(`${nomeDoPedido(alvo)}\n\n${texto}`, [...(acao === 'DOCUMENTO' ? [{ id: 'req:supp', title: 'Enviar documento' }] : []), PESSOA]);
        await respondida('Consultou o pedido');
    }
    function situacao(r: any): { texto: string; acao?: 'DOCUMENTO' } {
        const app = `${APP_URL}/#/client/dashboard`, l = r.loan;
        switch (r.status) {
            case 'PENDING': case 'RETURNING_PENDING': return { texto: r.supplementalReviewStatus === 'PENDING' ? 'O documento que você enviou está em análise. Não há nada a fazer agora.' : 'Situação: *em análise*. Não há pendência sua neste momento.' };
            case 'WAITING_DOCS': {
                const pedido = String(r.supplementalPrompt || r.supplementalDescription || ''), motivo = r.supplementalReviewStatus === 'REJECTED' ? String(r.supplementalReviewReason || '') : '';
                const claro = /^\s*[[{]/.test(pedido) ? '' : pedido.slice(0, 300);
                if (r.supplementalReviewStatus === 'REJECTED') return { acao: 'DOCUMENTO', texto: `Situação: *documento recusado*.\n${motivo ? `Motivo registrado: ${motivo.slice(0, 300)}` : 'O sistema não traz o motivo. A equipe pode explicar.'}\nEnvie o documento corrigido por aqui.` };
                return { acao: 'DOCUMENTO', texto: `Situação: *aguardando documento seu*.${claro ? `\nPedido da análise: ${claro}` : ''}` };
            }
            case 'PENDING_ACCEPTANCE': return { texto: `Situação: *proposta à espera do seu aceite*${r.approvedAmount ? `, de ${brl(r.approvedAmount)}` : ''}. Isso ainda não é dinheiro liberado.\nPara ler as condições e aceitar, abra: ${app}` };
            case 'APPROVED': return { texto: !l || l.status === 'APPROVED' ? 'Situação: *aprovado*. A liberação do dinheiro ainda não foi registrada. Aprovação e liberação são etapas diferentes.' : liberacao(l) };
            case 'ACTIVE': return { texto: liberacao(l) };
            case 'REJECTED': return { texto: 'Situação: *não aprovado*. O sistema não traz o motivo por aqui. A equipe pode explicar.' };
            case 'CANCELLED': return { texto: 'Situação: *cancelado*.' };
            case 'PAUSED': return { texto: 'Situação: *pausado pela equipe*.' };
            case 'COMPLETED': return { texto: 'Situação: *contrato encerrado*.' };
            default: return { texto: 'A situação deste pedido precisa ser conferida pela equipe.' };
        }
    }
    const liberacao = (l: any) => l?.pixReceiptUrl ? `Situação: *contrato ativo*. A liberação do dinheiro está registrada, com início em ${dia(l.startDate)}. Se não encontrou o Pix na sua conta, chame a equipe.` : 'Situação: *contrato ativo*. Não encontrei o comprovante da liberação do dinheiro. A equipe pode conferir.';

    // ───────── Parcelas e pagamentos ─────────
    const contratos = (dono: VerifiedOwner) => dono.customer?.id ? db.loan.findMany({ where: { customerId: dono.customer.id, status: { in: ATIVOS } }, orderBy: { createdAt: 'desc' }, take: 9, include: { loanRequest: { select: { profileType: true } }, installments: { where: { status: { in: ABERTAS } }, orderBy: { dueDate: 'asc' } } } }) : [];
    const nomeDoContrato = (l: any) => `contrato de ${brl(l.amount)}, final ${String(l.id).slice(-4)}`;
    const vencida = (i: any) => new Date(i.dueDate).getTime() < agora().getTime();
    async function escolherContrato(lista: any[], para: string) {
        limpar(); s.step = 'MENU'; s.data.contratos = lista.map(l => l.id);
        await perguntar('Você tem mais de um contrato aberto. Qual deles?', lista.map((l, i) => ({ id: `v2:contrato:${para}:${i}`, title: `Contrato ${i + 1}, ${String(l.id).slice(-4)}`, description: `${brl(l.amount)}, saldo ${brl(l.remainingAmount)}` }) as Button));
    }
    async function saldo(dono: VerifiedOwner, falta = false, loanId?: string) {
        est.contexto = 'PAGAMENTO';
        const lista = await contratos(dono);
        if (!lista.length) { s.step = 'MENU'; await dizer('Não há parcela em aberto neste cadastro.'); return respondida('Sem obrigação aberta'); }
        const l = loanId ? lista.find((z: any) => z.id === loanId) : lista.length === 1 ? lista[0] : null;
        if (!l) return escolherContrato(lista, falta ? 'FALTA' : 'SALDO');
        limpar(); s.step = 'MENU'; s.data.loanId = l.id;
        const o = await getInfinitePayService().getOptions(dono.user.id, false, l.id), prox = o.options.find((z: any) => z.type === 'interest_only'), atrasadas = l.installments.filter(vencida);
        const linhas = [`*${nomeDoContrato(l)[0].toUpperCase()}${nomeDoContrato(l).slice(1)}*`, `Saldo em aberto: ${brl(l.remainingAmount)}`, `Parcelas em aberto: ${l.installments.length}`];
        if (falta) { await perguntar(linhas.join('\n'), [{ id: 'v2:PAGAR', title: 'Pagar' }, JA_PAGUEI]); return respondida('Consultou quanto falta'); }
        // Com preço em conferência, a soma das parcelas também não é confiável: mostra só a quantidade.
        if (atrasadas.length) linhas.push(prox?.reason === 'QUOTE_REVIEW' ? `Parcelas vencidas: ${atrasadas.length}` : `Valor vencido: ${brl(atrasadas.reduce((t: number, i: any) => t + Math.round(Number(i.amount) * 100), 0) / 100)} (${atrasadas.length} ${atrasadas.length === 1 ? 'parcela' : 'parcelas'})`);
        if (prox?.amount != null) linhas.push(`Próxima a pagar: ${brl(prox.amount)}, vencimento em ${dia(prox.dueDate)}`);
        else if (prox?.reason === 'QUOTE_REVIEW') linhas.push('O valor da próxima cobrança está em conferência com a equipe.');
        if (o.review) linhas.push('', o.review.divergent ? CONFERENCIA : `Há um pagamento em conferência. ${NAO_PAGUE}`);
        await perguntar(linhas.join('\n'), o.review ? [JA_PAGUEI, PESSOA] : [...(prox?.available ? [{ id: 'v2:PAGAR', title: 'Pagar agora' }] : []), JA_PAGUEI, { id: 'v2:EXTRATO', title: 'Extrato e contratos' }]);
        await respondida('Consultou parcelas');
    }

    async function pagar(dono: VerifiedOwner, loanId?: string) {
        est.contexto = 'PAGAMENTO';
        const lista = (await contratos(dono)).filter((l: any) => l.installments.length);
        if (!lista.length) { s.step = 'MENU'; await dizer('Não há parcela em aberto para pagar neste cadastro.'); return respondida('Sem obrigação aberta'); }
        const l = lista.find((z: any) => z.id === (loanId || (lista.length > 1 && est.contexto && s.data.loanId))) || (lista.length === 1 ? lista[0] : null);
        if (!l) return escolherContrato(lista, 'PAGAR');
        const o = await getInfinitePayService().getOptions(dono.user.id, false, l.id);
        limpar(); s.step = 'MENU'; s.data.loanId = l.id;
        if (o.review) { await perguntar(o.review.divergent ? CONFERENCIA : `Há um pagamento deste contrato em conferência. ${NAO_PAGUE}`, [JA_PAGUEI, PESSOA]); return respondida('Pagamento em conferência'); }
        if (!o.enabled) { await perguntar('O pagamento online está indisponível agora. A equipe pode ajudar.', [PESSOA]); return void (await marcar('FALHA_TECNICA')); }
        const ops = o.options.filter((z: any) => z.available && z.amount != null);
        if (!ops.length) { await perguntar('O valor desta cobrança precisa ser conferido pela equipe antes do pagamento.', [PESSOA]); return void (await marcar('CONSULTA_OK', { motivo: 'PRECO_EM_CONFERENCIA' })); }
        s.data.opcoes = ops.map((z: any) => ({ type: z.type, kind: z.kind, amount: z.amount, installmentId: z.installmentId, dueDate: z.dueDate }));
        if (ops.length === 1) return confirmarOpcao(0);
        const outras = l.installments.length - 1;
        await perguntar(`O que você quer pagar no ${nomeDoContrato(l)}?${outras > 0 ? `\nHá ${l.installments.length} parcelas em aberto. O sistema recebe primeiro a de vencimento mais antigo.` : ''}`,
            ops.map((z: any, i: number) => ({ id: `v2:opcao:${i}`, title: `${{ JUROS: 'Juros', PARCELA: 'Parcela', QUITACAO: 'Quitar' }[z.kind as 'JUROS']} ${brl(z.amount)}` })));
    }
    const descrever = (o: any) => ({ JUROS: `os *juros de ${brl(o.amount)}*, com vencimento em ${dia(o.dueDate)}. O valor emprestado continua em aberto`, PARCELA: `a *parcela de ${brl(o.amount)}*, com vencimento em ${dia(o.dueDate)}. As outras continuam como estão`, QUITACAO: `a *quitação de ${brl(o.amount)}*, que encerra o contrato` } as Record<string, string>)[o.kind];
    async function confirmarOpcao(i: number, aviso = '') {
        const o = s.data.opcoes?.[i];
        if (!o) return vencida_();
        s.data.pagar = o; est.pergunta = 'CONFIRMAR_PAGAMENTO';
        await perguntar(`${aviso}Você vai pagar ${descrever(o)}. O valor é fechado pelo sistema.\n\nPosso gerar o pagamento?`, [{ id: 'v2:emitir', title: 'Confirmar' }, { id: 'v2:PAGAR', title: 'Voltar' }]);
    }
    async function emitir() {
        const o = s.data.pagar, loanId = s.data.loanId, dono = s.verified ? await verifySessionOwner(x.phone, s, db, agora()) : null;
        if (!dono) return executar('PAGAR');
        if (!o || !loanId) return vencida_();
        await conferirVez();
        try {
            const c = await getInfinitePayService().createChargeForCustomer(dono.customer, loanId, o.type, { expectedAmount: o.amount, installmentId: o.installmentId });
            if (!c.checkoutUrl) throw new Error('sem link');
            delete s.data.pagar; delete s.data.opcoes; est.pergunta = null;
            if (est.demanda) { est.demanda.cobranca = c.id; await marcar('COBRANCA', { cobranca: c.id }); }
            anotar(est, 'Recebeu o link de pagamento', agora());
            await perguntar(`Abrir pagamento de ${brl(c.amount)}:\n${c.checkoutUrl}\n\nA baixa é automática quando a InfinitePay confirmar esse valor. O link sozinho não é pagamento.`, [JA_PAGUEI, PESSOA]);
        } catch (e: any) {
            if (e instanceof SemVez || perdeu) throw e;
            if (e instanceof ChargeError && e.code === 'PRICE_CHANGED') {
                const novas = (await getInfinitePayService().getOptions(dono.user.id, false, loanId)).options.filter((z: any) => z.available), i = novas.findIndex((z: any) => z.type === o.type);
                if (i >= 0) { s.data.opcoes = novas; return confirmarOpcao(i, 'O valor mudou desde a última mensagem. '); }
            }
            if (e instanceof ChargeError && e.code === 'IN_PROGRESS') return perguntar(`Há um pagamento em conferência. ${NAO_PAGUE}`, [JA_PAGUEI, PESSOA]);
            if (e instanceof ChargeError && ['QUOTE_REVIEW', 'NOTHING_DUE'].includes(e.code)) return perguntar(e.message, [PESSOA]);
            return falhaTecnica('PAGAR', true);
        }
    }

    /**
     * "Já paguei" responde sobre uma obrigação só: a cobrança desta conversa ou, sem ela, a última do contrato.
     * Pagamento confirmado de outra parcela ou de outro contrato não prova este.
     */
    async function jaPaguei(dono: VerifiedOwner, escolhido?: string, perguntarQual = false) {
        const citada = !perguntarQual && !escolhido ? est.demanda?.cobranca : undefined, emConversa = escolhido || s.data.loanId;
        est.contexto = 'PAGAMENTO';
        limpar(); s.step = 'MENU';
        if (!dono.customer?.id) { await perguntar('Não encontrei contrato neste cadastro.', [PESSOA]); return respondida('Sem contrato'); }
        const meu = { customerId: dono.customer.id }, servico = getInfinitePayService(), desde = new Date(agora().getTime() - 45 * 864e5);
        const daConversa = citada ? await db.paymentCharge.findFirst({ where: { ...meu, id: citada } }) : null;
        // Abertos e os que tiveram cobrança recente: um contrato encerrado ontem também conta.
        const recentes = await db.paymentCharge.findMany({ where: { ...meu, OR: [{ createdAt: { gte: desde } }, { status: { in: ['NEEDS_REVIEW', 'CONFIRMING'] } }] }, select: { loanId: true } });
        const lista = await db.loan.findMany({ where: { ...meu, OR: [{ status: { in: ATIVOS } }, { id: { in: recentes.map((c: any) => c.loanId) } }] }, orderBy: { createdAt: 'desc' }, take: 9, include: { installments: { where: { status: { in: ABERTAS } }, orderBy: { dueDate: 'asc' } } } });
        if (!lista.length) { await perguntar(`Não encontrei contrato aberto nem cobrança recente neste cadastro. ${NAO_PAGUE}`, [PESSOA]); return void (await marcar('CONSULTA_OK')); }
        const l = lista.find((z: any) => z.id === (daConversa?.loanId || (perguntarQual ? null : emConversa))) || (lista.length === 1 ? lista[0] : null);
        if (!l) return escolherContrato(lista, 'PAGO');
        s.data.loanId = l.id;
        const doContrato = { ...meu, loanId: l.id }, nome = lista.length > 1 ? `${nomeDoContrato(l)[0].toUpperCase()}${nomeDoContrato(l).slice(1)}.\n` : '';
        const opcoes = (...b: Button[]) => [...b, ...(lista.length > 1 && b.length < 2 ? [{ id: 'v2:OUTRO_CONTRATO', title: 'Outro contrato' }] : []), PESSOA];
        const ultima = () => db.paymentCharge.findFirst({ where: { ...doContrato, ...(daConversa ? { id: daConversa.id } : { checkoutUrl: { not: null }, createdAt: { gte: desde } }) }, orderBy: { createdAt: 'desc' } });
        let c = await ultima();
        // Consulta de novo no provedor o que ainda não foi confirmado. É a mesma conferência da tela de retorno.
        if (c && ['PAYMENT_LINK_CREATED', 'EXPIRED', 'CANCELLED'].includes(c.status)) { await servico.getChargeStatus(dono.user.id, false, c.id); c = await ultima(); }
        // Conferência de parcela já resolvida não responde por esta.
        const revisao = await db.paymentCharge.findFirst({ where: { ...doContrato, status: { in: ['NEEDS_REVIEW', 'CONFIRMING'] }, installmentId: { in: daConversa ? [c?.installmentId || ''] : [...l.installments.map((i: any) => i.id), ...(c?.installmentId ? [c.installmentId] : [])] } }, orderBy: { createdAt: 'desc' } });
        if (revisao) {
            await perguntar(nome + (revisao.paidAmountCents != null && revisao.paidAmountCents !== revisao.amountCents ? CONFERENCIA : `Seu pagamento foi localizado e está em conferência. ${NAO_PAGUE}`), opcoes());
            anotar(est, 'Pagamento em conferência', agora()); return void (await marcar('CONSULTA_OK', { motivo: 'PAGAMENTO_EM_CONFERENCIA' }));
        }
        if (c?.status === 'PAID') {
            const [i, atual] = await Promise.all([c.installmentId ? db.installment.findUnique({ where: { id: c.installmentId } }) : null, db.loan.findUnique({ where: { id: l.id }, include: { installments: { where: { status: { in: ABERTAS } }, orderBy: { dueDate: 'asc' } } } })]);
            const aberta = atual?.installments[0], saldoAtual = Number(atual?.remainingAmount);
            const situacao = atual?.status === 'COMPLETED' && !aberta && !(saldoAtual > 0) ? 'O contrato está quitado.'
                : atual && ATIVOS.includes(atual.status) && saldoAtual > 0 ? `Saldo atual do contrato: ${brl(saldoAtual)}.${aberta ? ` A parcela com vencimento em ${dia(aberta.dueDate)} continua em aberto.` : ''}`
                : 'A situação do contrato está sendo conferida pela equipe.';
            await perguntar(`${nome}Pagamento confirmado: ${brl(c.amountCents / 100)}, em ${dia(c.paidAt)}${i ? `, da parcela com vencimento em ${dia(i.dueDate)}` : ''}.\n${situacao}\n\nO recibo está em: ${APP_URL}/#/client/documents`, opcoes({ id: 'v2:OUTRO_PAGAMENTO', title: 'É outro pagamento' }));
            anotar(est, 'Pagamento confirmado', agora()); await respondida('Pagamento confirmado');
            // Sem a cobrança desta conversa, e com parcela em aberto, a pessoa pode estar falando de outro pagamento.
            return daConversa || !aberta ? resolver() : undefined;
        }
        const parcelas = (await db.installment.findMany({ where: { loanId: l.id }, select: { id: true } })).map((p: any) => p.id);
        const enviado = await db.paymentReceipt.findFirst({ where: { ...meu, status: 'PENDING', installmentId: { in: parcelas } }, orderBy: { createdAt: 'desc' } });
        await perguntar(nome + (enviado
            ? `Seu comprovante de ${dia(enviado.createdAt)} está em conferência. O pagamento ainda não foi confirmado. ${NAO_PAGUE}`
            : `Ainda não encontrei a confirmação desse pagamento. ${NAO_PAGUE}\n\nVocê pode enviar o comprovante para a equipe conferir. Ele não dá baixa sozinho.`), enviado ? opcoes() : opcoes({ id: 'v2:COMPROVANTE', title: 'Enviar comprovante' }));
        anotar(est, 'Pagamento não localizado', agora()); await marcar('CONSULTA_OK');
    }

    // ───────── Roteamento ─────────
    async function vencida_() { s.options = []; est.pergunta = null; await dizer('Essa opção é de uma mensagem anterior e não vale mais. Nada foi repetido. Me diga o que você precisa agora ou escreva *menu*.'); }

    async function acao(id: string): Promise<unknown> {
        const alvo = DO_FLUXO_ANTIGO[id] || (id.startsWith('hum:') ? 'v2:PESSOA' : id);
        const m = /^v2:(pedido|opcao):(\d)$|^v2:contrato:(\w+):(\d)$/.exec(alvo);
        if (m) {
            const dono = s.verified ? await verifySessionOwner(x.phone, s, db, agora()) : null;
            if (!dono) return executar(m[1] === 'pedido' ? 'PEDIDO' : 'PAGAR');
            try {
                if (m[1] === 'pedido') return s.data.pedidos?.[+m[2]] ? await pedidos(dono, s.data.pedidos[+m[2]]) : vencida_();
                if (m[1] === 'opcao') return await confirmarOpcao(+m[2]);
                const loanId = s.data.contratos?.[+m[4]];
                if (!loanId) return vencida_();
                return m[3] === 'PAGO' ? await jaPaguei(dono, loanId) : m[3] === 'PAGAR' ? await pagar(dono, loanId) : await saldo(dono, m[3] === 'FALTA', loanId);
            } catch (e) { if (e instanceof SemVez || perdeu) throw e; return falhaTecnica(m[1] === 'pedido' ? 'PEDIDO' : 'PAGAR', m[1] !== 'pedido'); }
        }
        const perfil = /^svc:(\w+)$/.exec(alvo)?.[1];
        if (perfil && PROFILES.some(p => p.id === perfil)) { await demanda('CREDITO'); return executar(`INICIAR:${perfil}`); }
        switch (alvo) {
            case 'v4:CREDITO': case 'v2:CREDITO': return credito();
            case 'v4:PEDIDO': case 'v2:PEDIDO': return intencao({ intencao: 'PEDIDO' });
            case 'v4:PAGAMENTOS': await demanda('PAGAMENTO'); est.contexto = 'PAGAMENTO'; s.step = 'MENU'; return perguntar('Sobre parcelas e pagamentos, o que você precisa?', [{ id: 'v2:SALDO', title: 'Quanto devo' }, { id: 'v2:PAGAR', title: 'Pagar com Pix' }, JA_PAGUEI, { id: 'v2:EXTRATO', title: 'Extrato e contratos' }]);
            case 'v4:OUTROS': case 'v2:OUTROS': s.step = 'MENU'; return perguntar('Pode escrever sua dúvida ou escolher:', [{ id: 'v2:OFERTAS', title: 'Ofertas e Nível Ouro' }, { id: 'v2:INDICACAO', title: 'Indique e ganhe' }, { id: 'v2:CONTA', title: 'Minha conta e avisos' }, { id: 'v2:APP', title: 'Aplicativo e senha' }, { id: 'v2:HORARIO', title: 'Horário e contato' }, PESSOA]);
            case 'v2:MENU': return menu();
            case 'v2:PESSOA': return pessoa(est.falhas >= 2 ? 'NAO_ENTENDEU' : est.pergunta === 'TENTAR_DE_NOVO' && est.refazer !== 'PESSOA' ? 'FALHA_TECNICA' : 'PEDIDO_DIRETO');
            case 'v2:emitir': return emitir();
            case 'v2:TENTAR': { const r = est.refazer; est.pergunta = null; est.refazer = null; return r === 'PESSOA' ? pessoa('PEDIDO_DIRETO') : r ? executar(r) : vencida_(); }
            case 'v2:CONTINUAR': return retomar();
            case 'v2:NOVO': return servicos();
            case 'v2:AQUI': est.pergunta = null; est.ofertaRecusada = true; est.falhas = 0; return dizer('Certo, seguimos por aqui. Me conte com outras palavras o que você precisa.');
            case 'v2:FALTA_SALDO': case 'v2:FALTA': return intencao({ intencao: 'QUANTO_FALTA' }, true);
            case 'v2:PIX_RECEBER': return intencao({ intencao: 'LIBERACAO' });
            case 'v2:PIX_CONFERIR': return intencao({ intencao: 'JA_PAGUEI' });
            case 'v2:OUTRO_CONTRATO': return executar('QUAL_PAGAMENTO');
            case 'v2:OUTRO_PAGAMENTO': await demanda('COMPROVANTE'); return executar('COMPROVANTE');
            case 'v2:APP': await demanda('OUTROS'); s.step = 'MENU'; await perguntar(APP_TEXT, [{ id: 'v2:SENHA', title: 'Esqueci a senha' }, PESSOA]); return respondida('Orientação do aplicativo');
            case 'v2:DOC_PEDIDO': return intencao({ intencao: 'DOCUMENTO' });
        }
        const i = alvo.slice(3) as Intencao;
        if (alvo.startsWith('v2:') && ASSUNTO_DE[i]) return intencao({ intencao: i });
        // Botões do próprio fluxo antigo (identificação, documento, plano, conta).
        return fluxoAntigo({ kind: 'action', id: alvo });
    }

    async function retomar() {
        const r = s.data.__rascunho; est.pergunta = null;
        if (!r) return servicos();
        const dono = s.verified ? await verifySessionOwner(x.phone, s, db, agora()) : null;
        // Mesmo caminho do fluxo antigo para sessão vencida: respostas guardadas, titular conferido de novo.
        s.data = { ...r.data, ...(dono && { __verifiedAt: s.data.__verifiedAt }) };
        if (dono && dono.user.id === r.userId) { s.step = 'FLOW'; s.options = []; return fluxoAntigo({ kind: 'ignored' }); }
        s.data.__resumeOwner = r.userId; s.data.pendingService = r.data.profile; s.step = 'MENU';
        return fluxoAntigo({ kind: 'action', id: `svc:${r.data.profile}` });
    }

    async function intencao(e: Entendido, contextoDado = false): Promise<unknown> {
        const i = e.intencao, a = ASSUNTO_DE[i];
        if (a) { est.falhas = 0; est.ofertaRecusada = false; est.pergunta = null; }
        if (i === 'QUANTO_FALTA' && !contextoDado && est.contexto !== 'PAGAMENTO') {
            await demanda('PAGAMENTO'); est.contexto = 'PAGAMENTO';
            return perguntar('Você quer saber o saldo em aberto ou quantas parcelas faltam?', [{ id: 'v2:FALTA_SALDO', title: 'Saldo em aberto' }, { id: 'v2:FALTA', title: 'Parcelas que faltam' }]);
        }
        if (a) await demanda(a);
        switch (i) {
            case 'CREDITO': return credito();
            case 'PEDIDO': case 'LIBERACAO': case 'DOCUMENTO': return executar('PEDIDO');
            case 'QUANTO_FALTA': return executar('FALTA');
            case 'PAGAR': case 'SALDO': case 'JA_PAGUEI': case 'EXTRATO': case 'OFERTAS': case 'INDICACAO': case 'CONTA': case 'COMPROVANTE': return executar(i);
            case 'SENHA': s.step = 'HELP'; return fluxoAntigo({ kind: 'action', id: 'pwd:reset' });
            case 'HORARIO': await dizer(INFO_TEXT); return respondida('Horário e contato');
        }
    }

    async function pixSemContexto() {
        est.falhas = 0;
        if (est.contexto === 'PEDIDO') return intencao({ intencao: 'LIBERACAO' });
        if (est.contexto === 'PAGAMENTO' && est.demanda) return intencao({ intencao: est.demanda.assunto === 'COMPROVANTE' || est.demanda.cobranca ? 'JA_PAGUEI' : 'PAGAR' });
        await demanda('INDEFINIDO');
        await perguntar('Você quer receber o empréstimo, pagar uma parcela ou conferir um Pix que já fez?', [{ id: 'v2:PIX_RECEBER', title: 'Receber empréstimo' }, { id: 'v2:PAGAR', title: 'Pagar parcela' }, { id: 'v2:PIX_CONFERIR', title: 'Conferir Pix feito' }]);
    }

    async function naoEntendi() {
        await demanda('INDEFINIDO');
        est.falhas++; await marcar('NAO_ENTENDEU');
        if (est.falhas >= (est.ofertaRecusada ? 3 : 2)) {
            est.pergunta = 'OFERTA_PESSOA';
            return perguntar('Posso chamar uma pessoa para ajudar. Quer que eu encaminhe agora?', [PESSOA, { id: 'v2:AQUI', title: 'Continuar aqui' }]);
        }
        const c = est.contexto;
        return dizer(c === 'PAGAMENTO' ? 'Não entendi. É sobre pagar, ver quanto falta ou um pagamento que você já fez?' : c === 'PEDIDO' ? 'Não entendi. É sobre o andamento, um documento ou a liberação do dinheiro?' : 'Não entendi. É sobre um novo crédito, um pedido em andamento ou um pagamento?');
    }

    async function numero(n: number): Promise<unknown> {
        const op = s.options[n - 1];
        if (n === 10 && !op) return pessoa('PEDIDO_DIRETO');
        if (op) {
            if (SENSIVEL.test(op.id)) return perguntar('Um número não confirma essa ação. Toque em *Confirmar* ou escreva *sim*.', s.options.filter(o => /^v2:/.test(o.id)).slice(0, 3));
            return acao(op.id);
        }
        if (s.options.length) return dizerComOpcoes(`Escolha de 1 a ${s.options.length}, ou escreva o que precisa.`);
        // Sem menu ativo: o 4 já foi Pix e hoje é Outros assuntos.
        if (n === 4) return perguntar('Você quer pagar com Pix ou falar de outro assunto?', [{ id: 'v2:PAGAR', title: 'Pagar com Pix' }, { id: 'v2:OUTROS', title: 'Outro assunto' }]);
        return dizer('Para eu não errar, me diga com palavras o que você precisa, ou escreva *menu* para ver as opções.');
    }
    const dizerComOpcoes = (t: string) => perguntar(t, s.options);

    async function midia(ev: Extract<BotEvent, { kind: 'media' }>): Promise<unknown> {
        if (ev.media === 'audio') return perguntar('Ainda não consigo ouvir áudio. Pode escrever o que você precisa?', [PESSOA]);
        const legenda = ev.caption ? entender(ev.caption).intencao : 'NADA';
        if (legenda === 'PESSOA') return pessoa('PEDIDO_DIRETO', entender(ev.caption!).sobre);
        if (['COMPROVANTE', 'JA_PAGUEI', 'PIX'].includes(legenda) || (legenda === 'NADA' && est.demanda?.assunto === 'COMPROVANTE')) { await demanda('COMPROVANTE'); est.falhas = 0; return executar('COMPROVANTE'); }
        if (legenda === 'DOCUMENTO') return intencao({ intencao: 'DOCUMENTO' });
        await demanda('INDEFINIDO');
        return perguntar('Recebi um arquivo, mas ainda não guardei. Ele é de quê?', [{ id: 'v2:COMPROVANTE', title: 'Pagamento feito' }, { id: 'v2:DOC_PEDIDO', title: 'Documento do pedido' }, PESSOA]);
    }

    async function texto(t: string): Promise<unknown> {
        const e = entender(t);
        if (ETAPA.test(s.step)) {
            const perguntaProfissao = s.step === 'FLOW' && nextStep(s.data.profile, s.data)?.key === 'occupation';
            if (e.intencao === 'PESSOA' && (t.trim().includes(' ') || !perguntaProfissao)) return pessoa('PEDIDO_DIRETO', e.sobre);
            if (e.intencao === 'MENU') return menu();
            // Resposta do formulário, código ou e-mail. Número só escolhe opção quando a etapa oferece opções.
            const op = e.intencao === 'NUMERO' ? s.options[e.numero! - 1] : undefined;
            if (op && !SENSIVEL.test(op.id)) return fluxoAntigo({ kind: 'action', id: op.id });
            return fluxoAntigo(op ? { kind: 'text', text: t } : parseIncoming({ conversation: t }, s.step === 'CONFIRM' ? [] : s.options));
        }
        switch (e.intencao) {
            case 'PESSOA': return pessoa('PEDIDO_DIRETO', e.sobre);
            case 'MENU': return menu();
            case 'NUMERO': return numero(e.numero!);
            case 'CANCELAR': if (s.step.startsWith('ID_')) { s.step = 'MENU'; limpar(); } est.pergunta = null; return dizer('Certo, parei por aqui. Nada foi enviado.');
            case 'SAUDACAO': return est.demanda || est.pergunta ? dizer('Oi! Continuo por aqui. O que mais você precisa?') : menu();
            case 'NEGA_PESSOA': est.falhas = 0; if (est.pergunta === 'OFERTA_PESSOA') est.ofertaRecusada = true; est.pergunta = null; return e.sobre ? intencao({ intencao: e.sobre }) : dizer('Tudo bem, seguimos por aqui. O que você precisa?');
            case 'SIM':
                if (est.pergunta === 'OFERTA_PESSOA') return pessoa('NAO_ENTENDEU');
                if (est.pergunta === 'CONTINUAR_PEDIDO') return retomar();
                if (est.pergunta === 'TENTAR_DE_NOVO') return acao('v2:TENTAR');
                if (est.pergunta === 'CONFIRMAR_PAGAMENTO') return s.data.pagar?.kind === 'QUITACAO' ? perguntar('Para quitar o contrato, toque em *Confirmar*.', [{ id: 'v2:emitir', title: 'Confirmar' }, { id: 'v2:PAGAR', title: 'Voltar' }]) : emitir();
                return s.options.length > 1 ? dizerComOpcoes('Qual das opções?') : dizer('Certo. Sobre o que você quer falar?');
            case 'NAO':
                if (est.pergunta === 'OFERTA_PESSOA') return acao('v2:AQUI');
                if (est.pergunta === 'CONTINUAR_PEDIDO') return servicos();
                est.pergunta = null; delete s.data.pagar; return dizer('Tudo bem. Se precisar de outra coisa, é só escrever.');
            case 'ORDINAL': {
                const lista = s.options.filter(o => !/^(v2:(PESSOA|PAGAR|AQUI|MENU)|help:menu)$/.test(o.id) || s.options.length <= 2), o = e.numero === -1 ? lista[lista.length - 1] : lista[e.numero! - 1];
                return o && !SENSIVEL.test(o.id) ? acao(o.id) : dizer('Não encontrei essa opção. Pode escrever o que você precisa?');
            }
            case 'AGRADECE': {
                const paga = est.demanda?.cobranca ? (await db.paymentCharge.findUnique({ where: { id: est.demanda.cobranca }, select: { status: true } }))?.status === 'PAID' : null;
                // Agradecer um link não é pagar. Só fecha com resposta verificável já dada.
                if (est.demanda?.respondida && paga !== false) await resolver();
                est.pergunta = null; est.falhas = 0; s.options = [];
                return dizer('Por nada! Se precisar, é só escrever.');
            }
            case 'PIX': return pixSemContexto();
            case 'NADA': return s.step.startsWith('ID_') ? fluxoAntigo({ kind: 'text', text: t }) : naoEntendi();
            default: return intencao(e);
        }
    }

    try {
        const m = x.mensagem;
        if (x.selecao) {
            const { id, quoted } = x.selecao, cartao = est.cartoes.find(c => c.m === quoted), oferecida = s.options.some(o => o.id === id);
            // A seleção só vale para esta conversa e para o cartão que a ofereceu.
            const daConversa = !quoted ? oferecida : cartao ? cartao.ids.includes(id) : !!(await db.waMessage.findFirst({ where: { conversationId: conv.id, instance: conv.instance, externalId: quoted, fromMe: true }, select: { id: true } }));
            if (!daConversa || !(oferecida || ABRE_ASSUNTO.test(id))) { anotar(est, daConversa ? 'Escolheu opção vencida' : 'Seleção sem correspondência', agora()); await vencida_(); }
            else if (ETAPA.test(s.step) && !oferecida) await dizer('Sua solicitação continua aberta. Para mudar de assunto, escreva *menu*. Para desistir dela, escreva *cancelar*.');
            else { est.falhas = 0; await acao(id); }
        } else {
            const ev = parseIncoming(m, []);
            if (ev.kind === 'text') await texto(ev.text);
            else if (ev.kind === 'media') {
                if (['FLOW', 'PORTAL_SUPP', 'RECEIPT'].includes(s.step)) await fluxoAntigo(ev, await x.baixar?.()); else await midia(ev);
            } else if (ev.kind === 'location' && s.step === 'FLOW') await fluxoAntigo(ev);
            else if (ev.kind === 'location') await naoEntendi();
        }
    } catch (e: any) {
        if (!(e instanceof SemVez) && !perdeu) throw e;
    } finally {
        if (perdeu) {
            // O que este trabalho mudou não vale mais. Volta a etapa como estava; o estado do painel já é o atual.
            await db.waBotSession.update({ where: { phone: x.phone }, data: { step: antes.step, data: antes.data, options: antes.options as any } }).catch(() => {});
        } else {
            if (s.step !== 'SUBMITTING') await gravarSessao(db, s).catch((e: any) => console.error('[Atendimento] sessão:', e?.message));
            await gravarEstado(db, conv.id, est).catch((e: any) => console.error('[Atendimento] estado:', e?.message));
        }
    }
}

/** Entrada única e atômica na fila da Central. Pedir de novo não muda a posição. */
export async function entrarNaFila(db: any, convId: string): Promise<{ version: number; nova: boolean }> {
    for (let t = 0; t < 4; t++) {
        const c = await db.waConversation.findUnique({ where: { id: convId } });
        if (!c) throw new Error('conversa inexistente');
        if (c.mode === 'WAITING_HUMAN') return { version: c.version, nova: false };
        if (c.mode === 'HUMAN_ACTIVE') throw new SemVez();
        const r = await db.waConversation.updateMany({ where: { id: convId, version: c.version }, data: { mode: 'WAITING_HUMAN', waitingSince: new Date(), assignedTo: null, assignedAt: null, archived: false, version: { increment: 1 } } });
        if (r.count === 1) {
            const u = await db.waConversation.findUnique({ where: { id: convId } });
            publish('conversation.updated', { conversation: u }); publish('notify.human_requested', { conversationId: convId, name: u?.name || null });
            return { version: u.version, nova: true };
        }
    }
    throw new Error('fila disputada');
}

/** Mensagem que chega com a pessoa na fila: não responde, só completa a ficha. */
export async function completarFicha(db: any, convId: string, textoRecebido: string, now = new Date()) {
    const est = await lerEstado(db, convId);
    if (!est.fila || !est.demanda) return;
    const e = entender(textoRecebido), a = ASSUNTO_DE[e.sobre || e.intencao];
    if (a && est.demanda.assunto === 'INDEFINIDO') { est.demanda.assunto = a; await registrar(db, convId, est.demanda, 'INTENCAO', now); anotar(est, `Informou o assunto: ${NOME_DO_ASSUNTO[a]}`, now); }
    else anotar(est, 'Mandou mensagem na espera', now);
    await gravarEstado(db, convId, est);
}
