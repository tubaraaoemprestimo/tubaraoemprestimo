import { createHmac } from 'crypto';
import { prisma } from './prisma';
import { commSuspended, whatsappAllowed } from './collectionRules';
import { getCommunicationSettings } from './communication';
import { emailConfigurado, emailService } from './email';
import { evoButtonsEnabled, evoButtonsStatus } from './evoButtons';
import { ErroOperacao } from './operacao360/erro';
import { lerChave } from './operacao360/notas';
import { classificarEnvio } from './resultadoEnvio';
import { vinculoDaConta } from './vinculo';
import { enviarWebPush, inscricoesDe, pushLigado } from './webPush';
import { normalizePhoneBR, sendWhatsAppMessage } from './whatsapp';

/**
 * Disparo manual de campanha ou cupom. Um lote por confirmação; cada destino recebe no máximo uma tentativa por item.
 * ACEITO quer dizer "o provedor aceitou", nunca "a pessoa recebeu ou leu". Na dúvida é INDETERMINADO e não se tenta de novo.
 * Não cria cobrança, não muda contrato e não mexe na fila nem nas regras da cobrança.
 */
export type Canal = 'WHATSAPP' | 'EMAIL' | 'PUSH';
export type Tipo = 'campaign' | 'coupon';
export type Publico = 'AUTORIZADOS' | 'CLIENTES' | 'DIRECIONADO';
export const CANAIS: Canal[] = ['WHATSAPP', 'EMAIL', 'PUSH'];
export const MOTIVO: Record<string, string> = {
    SEM_ESCOLHA: 'Sem autorização registrada para ofertas neste canal', RECUSOU: 'Não quer receber ofertas neste canal', SUSPENSO: 'Contato suspenso pela equipe', INATIVO: 'Cadastro não está ativo',
    SEM_CONTATO: 'Sem contato válido neste canal', SEM_CONTA: 'Sem conta no aplicativo', SEM_APARELHO: 'Sem aparelho com notificações', VINCULO_A_CONFERIR: 'Vínculo da conta aguarda conferência', REPETIDO: 'O mesmo destino já está neste envio',
    JA_ENVIADO: 'Este destino já teve um envio deste item', CANAL_INDISPONIVEL: 'Canal indisponível no momento', CANAL_PAUSADO: 'Envios por este canal estão pausados no painel', MODO_DE_TESTE: 'O WhatsApp está em modo de teste',
    CONTATO_MUDOU: 'O contato mudou durante o envio', PREFERENCIA_NAO_CONFERIDA: 'Não foi possível conferir a preferência', ENVIO_PARADO: 'O envio foi parado antes', ITEM_INVALIDO: 'O item deixou de valer durante o envio',
    SEM_RESPOSTA: 'O provedor não respondeu: pode ter saído', INDISPONIVEL: 'O canal estava fora do ar', RECUSADA: 'O provedor recusou',
};
const recusar = (s: number, c: string, m: string, extra?: any) => new ErroOperacao(s, c, m, extra);
const SITE = 'https://www.tubaraoemprestimo.com.br/';
const URL_PUBLICA = /^https:\/\/[^\s<>"']+$/i;
/** Resumo do destino com chave do servidor: serve para não repetir, não para descobrir o contato. */
const resumo = (canal: Canal, destino: string) => createHmac('sha256', process.env.JWT_SECRET || 'sem-segredo').update(`campanha:${canal}:${destino}`).digest('hex');

// ───────── Item ─────────
type Conteudo = { mensagem: string; assunto: string; imagem: string | null; push: { title: string; body: string } };
type Item = { tipo: Tipo; id: string; titulo: string; direcionado: { clienteId?: string | null; email?: string | null } | null; conteudo: Conteudo; impedimento: { codigo: string; texto: string } | null };

export async function lerItem(tipo: unknown, id: unknown, agora = new Date()): Promise<Item> {
    if (tipo !== 'campaign' && tipo !== 'coupon') throw recusar(400, 'TIPO_INVALIDO', 'O tipo precisa ser campanha ou cupom.');
    if (typeof id !== 'string' || !id || id.length > 80) throw recusar(400, 'ITEM_INVALIDO', 'Escolha a campanha ou o cupom.');
    if (tipo === 'campaign') {
        const c = await prisma.campaign.findUnique({ where: { id } });
        if (!c) throw recusar(404, 'ITEM_NAO_ENCONTRADO', 'Campanha não encontrada.');
        const impedimento = !c.active ? { codigo: 'INATIVO', texto: 'A campanha está desativada.' } : +c.startDate > +agora ? { codigo: 'NAO_COMECOU', texto: 'A campanha ainda não começou.' } : +c.endDate < +agora ? { codigo: 'VENCIDO', texto: 'O prazo da campanha terminou.' } : null;
        const link = c.link ? (URL_PUBLICA.test(c.link) ? c.link : /^\//.test(c.link) ? `${SITE}#${c.link.replace(/^\/#/, '')}` : null) : null;
        return { tipo, id, titulo: c.title, direcionado: null, impedimento, conteudo: {
            mensagem: [`*${c.title}*`, c.description || '', link ? `Acesse: ${link}` : `Acesse o aplicativo: ${SITE}`, 'Tubarão Empréstimos'].filter(Boolean).join('\n\n'),
            assunto: `${c.title} | Tubarão Empréstimos`, imagem: URL_PUBLICA.test(c.imageUrl || '') ? c.imageUrl : null, push: { title: c.title.slice(0, 80), body: (c.description || 'Confira no aplicativo.').slice(0, 140) },
        } };
    }
    const c = await prisma.coupon.findUnique({ where: { id } });
    if (!c) throw recusar(404, 'ITEM_NAO_ENCONTRADO', 'Cupom não encontrado.');
    const impedimento = !c.active ? { codigo: 'INATIVO', texto: 'O cupom está desativado.' } : +c.expiresAt < +agora ? { codigo: 'VENCIDO', texto: 'O cupom está vencido.' } : c.usedAt || c.usageCount >= c.usageLimit ? { codigo: 'ESGOTADO', texto: 'O cupom já atingiu o limite de uso.' } : null;
    const validade = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo' }).format(c.expiresAt), desconto = `${String(c.discount).replace('.', ',')}% de desconto`;
    return { tipo, id, titulo: c.code, direcionado: c.customerId || c.customerEmail ? { clienteId: c.customerId, email: c.customerEmail } : null, impedimento, conteudo: {
        mensagem: [`*Cupom ${c.partnerName || 'Tubarão'}*`, `Código *${c.code}*: ${desconto}.${c.description ? `\n${c.description}` : ''}`, `Válido até ${validade}.`, `Acesse o aplicativo: ${SITE}`, 'Tubarão Empréstimos'].join('\n\n'),
        assunto: `Cupom ${c.partnerName || c.code} | Tubarão Empréstimos`, imagem: URL_PUBLICA.test(c.imageUrl || '') ? c.imageUrl : null, push: { title: c.partnerName ? `Cupom ${c.partnerName}` : 'Novo cupom', body: `${desconto}. Código ${c.code}` },
    } };
}

// ───────── Canais ─────────
type Pronto = { pronto: boolean; motivo: string | null };
export async function lerCanais(): Promise<Record<Canal, Pronto>> {
    const nao = (motivo: string): Pronto => ({ pronto: false, motivo }), sim: Pronto = { pronto: true, motivo: null };
    const whatsapp = async () => {
        const s = await getCommunicationSettings();
        if (!s.automationEnabled) return nao('CANAL_PAUSADO');
        if (s.testPhone) return nao('MODO_DE_TESTE');
        // Estar configurado não é estar conectado: pergunta à Evolution.
        if (!evoButtonsEnabled()) return nao('CANAL_INDISPONIVEL');
        return (await evoButtonsStatus()).state === 'open' ? sim : nao('CANAL_INDISPONIVEL');
    };
    return { WHATSAPP: await whatsapp().catch(() => nao('CANAL_INDISPONIVEL')), EMAIL: emailConfigurado() ? sim : nao('CANAL_INDISPONIVEL'), PUSH: pushLigado() ? sim : nao('CANAL_INDISPONIVEL') };
}

// ───────── Quem pode receber ─────────
const CAMPOS = { id: true, userId: true, email: true, phone: true, status: true, promoOptOut: true, whatsappOptOut: true, commSuspendedUntil: true, commSuspendedReason: true, activationStatus: true, commPrefsUpdatedAt: true };
const emailValido = (e: unknown) => { const s = String(e || '').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(s) && !/\.(local|invalid|test|example|localhost)$/.test(s) ? s : null; };
/** Motivo para não enviar, ou os destinos. Preferência e contato são os de agora. */
type Avaliacao = { motivo?: string; destinos?: { resumo: string; envio: any }[] };
type Contexto = { publico: Publico; escolhas: Map<string, boolean>; inscricoes: Map<string, any[]>; semVinculo: Set<string>; recusados: Set<string> };

function avaliar(c: any, canal: Canal, x: Contexto): Avaliacao {
    if (c.status !== 'ACTIVE') return { motivo: 'INATIVO' };
    if (commSuspended(c)) return { motivo: 'SUSPENSO' };
    // Preferência e aparelho são da conta: só valem quando a conta é comprovadamente deste cadastro.
    const daConta = !!c.userId && !x.semVinculo.has(c.id), escolha = daConta ? x.escolhas.get(`${c.userId}:${canal}`) : undefined;
    // Recusa de ofertas marcada pela equipe vale para todos os canais. Só o próprio titular, escolhendo o canal, abre exceção.
    if (escolha === false || (c.promoOptOut && escolha !== true) || (canal === 'WHATSAPP' && (c.promoOptOut || c.whatsappOptOut))) return { motivo: 'RECUSOU' };
    if (canal === 'PUSH' && !c.userId) return { motivo: 'SEM_CONTA' };
    if (canal === 'PUSH' && !daConta) return { motivo: 'VINCULO_A_CONFERIR' };
    // Autorizou: a escolha é da própria pessoa, neste canal. Data de outra alteração no cadastro não é autorização.
    if (x.publico === 'AUTORIZADOS' && escolha !== true) return { motivo: 'SEM_ESCOLHA' };
    if (canal === 'WHATSAPP') {
        if (!whatsappAllowed(c)) return { motivo: 'SEM_CONTATO' };
        const n = normalizePhoneBR(c.phone); return x.recusados.has(`${canal}:${n}`) ? { motivo: 'RECUSOU' } : { destinos: [{ resumo: resumo(canal, n), envio: n }] };
    }
    if (canal === 'EMAIL') { const e = emailValido(c.email); return !e ? { motivo: 'SEM_CONTATO' } : x.recusados.has(`${canal}:${e}`) ? { motivo: 'RECUSOU' } : { destinos: [{ resumo: resumo(canal, e), envio: e }] }; }
    const subs = x.inscricoes.get(c.userId) || [];
    return subs.length ? { destinos: subs.map(s => ({ resumo: resumo(canal, s.endpoint), envio: s })) } : { motivo: 'SEM_APARELHO' };
}

/** Telefone e e-mail de quem recusou ou está suspenso, em qualquer cadastro: o mesmo contato em outro cadastro também não recebe. */
async function contatosRecusados(): Promise<Set<string>> {
    const [fichas, naoQuer] = await Promise.all([
        prisma.customer.findMany({ where: { OR: [{ promoOptOut: true }, { whatsappOptOut: true }, { commSuspendedUntil: { not: null } }, { commSuspendedReason: { not: null } }] }, select: CAMPOS }),
        prisma.communicationChoice.findMany({ where: { category: 'OFERTAS', enabled: false, channel: { in: ['WHATSAPP', 'EMAIL'] } }, select: { channel: true, user: { select: { email: true, customers: { select: { phone: true, email: true } } } } } }),
    ]);
    const fora = new Set<string>(), por = (canal: string, v: unknown) => { const d = canal === 'WHATSAPP' ? normalizePhoneBR(String(v || '')) : emailValido(v); if (d) fora.add(`${canal}:${d}`); };
    const quis = new Set((await prisma.communicationChoice.findMany({ where: { category: 'OFERTAS', channel: 'EMAIL', enabled: true, userId: { in: fichas.map((f: any) => f.userId).filter(Boolean) } }, select: { userId: true } })).map((e: any) => e.userId));
    for (const f of fichas) { const suspenso = commSuspended(f); if (suspenso || f.promoOptOut || f.whatsappOptOut) por('WHATSAPP', f.phone); if (suspenso || (f.promoOptOut && !quis.has(f.userId))) por('EMAIL', f.email); }
    for (const e of naoQuer) for (const f of [e.user, ...e.user.customers] as any[]) por(e.channel, e.channel === 'WHATSAPP' ? f.phone : f.email);
    return fora;
}

async function contexto(clientes: any[], publico: Publico): Promise<Contexto> {
    const contas = [...new Set(clientes.map(c => c.userId).filter(Boolean))] as string[];
    const [escolhas, inscricoes, repetidas]: any[][] = contas.length ? await Promise.all([
        prisma.communicationChoice.findMany({ where: { userId: { in: contas }, category: 'OFERTAS' }, select: { userId: true, channel: true, enabled: true } }),
        inscricoesDe({ userId: { in: contas } }),
        prisma.customer.groupBy({ by: ['userId'], where: { userId: { in: contas } }, _count: { _all: true }, having: { id: { _count: { gt: 1 } } } }),
    ]) : [[], [], []];
    const semVinculo = new Set<string>(), porConta = new Map<string, any[]>(), recusados = await contatosRecusados();
    // Conta com dois cadastros: só o comprovado usa a conta. O aviso sai uma vez, pelo cadastro comprovado.
    for (const r of repetidas) { const v = await vinculoDaConta(r.userId); for (const c of clientes) if (c.userId === r.userId && !v.ids.includes(c.id)) semVinculo.add(c.id); }
    for (const s of inscricoes) porConta.set(s.userId, [...(porConta.get(s.userId) || []), s]);
    return { publico, escolhas: new Map(escolhas.map(e => [`${e.userId}:${e.channel}`, e.enabled])), inscricoes: porConta, semVinculo, recusados };
}

async function clientesDoPublico(item: Item) {
    if (!item.direcionado) return prisma.customer.findMany({ where: { status: 'ACTIVE' }, select: CAMPOS, orderBy: { id: 'asc' } });
    const { clienteId, email } = item.direcionado, mesmo = (a: unknown, b: unknown) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    const achados = clienteId ? await prisma.customer.findMany({ where: { id: clienteId }, select: CAMPOS }) : (await prisma.customer.findMany({ where: { email: { equals: String(email).trim(), mode: 'insensitive' } }, select: CAMPOS })).filter((x: any) => mesmo(x.email, email)); // o banco trata _ e % como curinga: vale só o e-mail idêntico
    if (!achados.length) throw recusar(409, 'ALVO_NAO_ENCONTRADO', 'O cliente deste cupom não foi encontrado. O cupom continua individual e nada foi enviado.');
    if (achados.length > 1) throw recusar(409, 'ALVO_AMBIGUO', 'Mais de um cadastro usa este e-mail. Escolha o cliente certo no cupom. Nada foi enviado.');
    if (clienteId && email && !mesmo(achados[0].email, email)) throw recusar(409, 'ALVO_AMBIGUO', 'O cliente e o e-mail deste cupom não combinam. Corrija o cupom. Nada foi enviado.');
    return achados;
}

const jaEnviados = async (item: Item, db: any = prisma) => new Set<string>((await db.campaignDelivery.findMany({ where: { run: { kind: item.tipo, targetId: item.id }, status: { in: ['ACEITO', 'INDETERMINADO', 'ENVIANDO'] } }, select: { channel: true, destination: true } })).map((d: any) => `${d.channel}:${d.destination}`));

type Linha = { customerId: string; channel: Canal; destination: string; status: 'PENDENTE' | 'IGNORADO'; reason: string | null };
async function montar(item: Item, publico: Publico) {
    const clientes = await clientesDoPublico(item), [x, canais, ja] = await Promise.all([contexto(clientes, publico), lerCanais(), jaEnviados(item)]);
    const usados = new Set<string>(), linhas: Linha[] = [];
    for (const c of clientes) for (const canal of CANAIS) {
        const a: Avaliacao = canais[canal].pronto ? avaliar(c, canal, x) : { motivo: canais[canal].motivo! }, fora = (motivo: string, n = 0) => { linhas.push({ customerId: c.id, channel: canal, destination: `fora:${c.id}:${n}`, status: 'IGNORADO', reason: motivo }); };
        if (!a.destinos) { fora(a.motivo!); continue; }
        a.destinos.forEach((d, n) => {
            const k = `${canal}:${d.resumo}`;
            if (ja.has(k)) return fora('JA_ENVIADO', n);
            if (usados.has(k)) return fora('REPETIDO', n);
            usados.add(k); linhas.push({ customerId: c.id, channel: canal, destination: d.resumo, status: 'PENDENTE', reason: null });
        });
    }
    return { canais, linhas, pessoas: new Set(linhas.filter(l => l.status === 'PENDENTE').map(l => l.customerId)).size, base: clientes.length };
}

const lerPublico = (item: Item, v: unknown): Publico => {
    if (item.direcionado) return 'DIRECIONADO';
    if (v !== 'AUTORIZADOS' && v !== 'CLIENTES') throw recusar(422, 'PUBLICO_OBRIGATORIO', 'Escolha o público deste envio.');
    return v;
};
type ParaContar = { channel: string; status: string; reason: string | null; customerId: string };
const contar = (ls: ParaContar[]) => Object.fromEntries(CANAIS.map(canal => {
    const meus = ls.filter(l => l.channel === canal), n = (s: string) => meus.filter(l => l.status === s).length, tentados = meus.filter(l => l.status !== 'IGNORADO'), motivos: Record<string, number> = {};
    for (const l of meus) if (l.status !== 'ACEITO' && l.reason) motivos[l.reason] = (motivos[l.reason] || 0) + 1;
    return [canal, {
        pessoas: new Set(tentados.map(l => l.customerId)).size, destinos: tentados.length, aceitos: n('ACEITO'), falhas: n('FALHOU'), indeterminados: n('INDETERMINADO'), pendentes: n('PENDENTE') + n('ENVIANDO'), ignorados: n('IGNORADO'),
        motivos: Object.entries(motivos).map(([codigo, q]) => ({ codigo, texto: MOTIVO[codigo] || 'O provedor recusou', n: q })).sort((a, b) => b.n - a.n || (a.codigo < b.codigo ? -1 : 1)),
    }];
}));

/** Só consulta: diz quem receberia agora. */
export async function previa(b: any) {
    const item = await lerItem(b?.type, b?.id), publico = lerPublico(item, b?.publico), m = await montar(item, publico);
    const ultimo = await prisma.campaignRun.findFirst({ where: { kind: item.tipo, targetId: item.id }, orderBy: { createdAt: 'desc' }, select: { id: true, status: true, createdAt: true } });
    return { titulo: item.titulo, publico, direcionado: !!item.direcionado, impedimento: item.impedimento, mensagem: item.conteudo.mensagem, pessoas: m.pessoas, base: m.base, canais: contar(m.linhas), prontos: m.canais, ultimo };
}

// ───────── Lote ─────────
async function comContagem(r: any) {
    const ds = await prisma.campaignDelivery.findMany({ where: { runId: r.id }, select: { channel: true, status: true, reason: true, customerId: true } });
    return { id: r.id, tipo: r.kind, itemId: r.targetId, titulo: r.title, publico: r.audience, status: r.status, codigo: r.errorCode, pessoas: r.people, criadoEm: r.createdAt, comecouEm: r.startedAt, terminouEm: r.finishedAt, canais: contar(ds) };
}
export async function detalhar(id: string) {
    const r = await prisma.campaignRun.findUnique({ where: { id } });
    if (!r) throw recusar(404, 'ENVIO_NAO_ENCONTRADO', 'Envio não encontrado.');
    return comContagem(r);
}
export async function listarEnvios() {
    const saida = []; for (const r of await prisma.campaignRun.findMany({ orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 10 })) saida.push(await comContagem(r));
    return saida;
}

export async function disparar(ator: { id: string; name?: string | null }, b: any) {
    // O aplicativo antigo não manda a confirmação: não inicia nada por ele.
    if (!b?.chave) throw recusar(409, 'APP_ANTIGO', 'O envio mudou. Atualize esta tela para conferir o público antes de enviar.');
    const chave = lerChave(b.chave), repetido = await prisma.campaignRun.findUnique({ where: { createdBy_clientRequestId: { createdBy: ator.id, clientRequestId: chave } }, select: { id: true } });
    if (repetido) return { envio: await detalhar(repetido.id), repetido: true };
    const item = await lerItem(b.type, b.id), publico = lerPublico(item, b.publico);
    if (b.confirmo !== true) throw recusar(422, 'CONFIRMACAO_OBRIGATORIA', 'Confira a prévia e confirme o envio.');
    if (publico === 'CLIENTES' && b.declaro !== true) throw recusar(422, 'DECLARACAO_OBRIGATORIA', 'Declare que a empresa pode enviar ofertas a estes clientes.');
    if (item.impedimento) throw recusar(409, item.impedimento.codigo, item.impedimento.texto);
    const m = await montar(item, publico), agora = new Date();
    let id = '', vazio = false;
    try {
        id = await prisma.$transaction(async (tx: any) => {
            // Outro envio do mesmo item pode ter terminado depois da montagem: com a trava, relê quem já recebeu.
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`campanha:${item.tipo}:${item.id}`}))`;
            const ja = await jaEnviados(item, tx);
            for (const l of m.linhas) if (l.status === 'PENDENTE' && ja.has(`${l.channel}:${l.destination}`)) { l.status = 'IGNORADO'; l.reason = 'JA_ENVIADO'; l.destination = `fora:${l.customerId}:${l.destination.slice(0, 12)}`; }
            m.pessoas = new Set(m.linhas.filter(l => l.status === 'PENDENTE').map(l => l.customerId)).size; vazio = !m.pessoas;
            const r = await tx.campaignRun.create({ data: { kind: item.tipo, targetId: item.id, title: item.titulo.slice(0, 200), audience: publico, content: item.conteudo, people: m.pessoas, createdBy: ator.id, clientRequestId: chave, createdAt: agora, updatedAt: agora, status: vazio ? 'SEM_PUBLICO' : 'ACEITO', finishedAt: vazio ? agora : null } });
            for (let i = 0; i < m.linhas.length; i += 1000) await tx.campaignDelivery.createMany({ data: m.linhas.slice(i, i + 1000).map(l => ({ ...l, runId: r.id })) });
            await tx.auditLog.create({ data: { userId: ator.id, userName: ator.name || 'Painel', action: 'CAMPANHA_DISPARADA', entity: item.tipo === 'campaign' ? 'CAMPAIGN' : 'COUPON', entityId: item.id, details: JSON.stringify({ envio: r.id, publico, pessoas: m.pessoas, declaro: publico === 'CLIENTES' }) } });
            return r.id;
        }, { timeout: 60_000 });
    } catch (e: any) {
        if (e?.code !== 'P2002') throw e;
        const meu = await prisma.campaignRun.findUnique({ where: { createdBy_clientRequestId: { createdBy: ator.id, clientRequestId: chave } }, select: { id: true } });
        if (meu) return { envio: await detalhar(meu.id), repetido: true };
        const outro = await prisma.campaignRun.findFirst({ where: { kind: item.tipo, targetId: item.id, status: { in: ['ACEITO', 'PROCESSANDO'] } }, select: { id: true } });
        throw recusar(409, 'JA_EM_ANDAMENTO', 'Este item já tem um envio em andamento.', outro ? { envioId: outro.id } : {});
    }
    if (!vazio) void processar(id);
    return { envio: await detalhar(id), repetido: false };
}

export async function parar(ator: { id: string; name?: string | null }, id: string) {
    const agora = new Date(), r = await prisma.campaignRun.updateMany({ where: { id, status: { in: ['ACEITO', 'PROCESSANDO'] } }, data: { status: 'PARADO', updatedAt: agora, finishedAt: agora } });
    if (r.count) {
        await prisma.campaignDelivery.updateMany({ where: { runId: id, status: 'PENDENTE' }, data: { status: 'IGNORADO', reason: 'ENVIO_PARADO' } });
        await prisma.auditLog.create({ data: { userId: ator.id, userName: ator.name || 'Painel', action: 'CAMPANHA_PARADA', entity: 'CAMPAIGN_RUN', entityId: id } }).catch(() => {});
    }
    return detalhar(id);
}

// ───────── Processamento ─────────
const html = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const corpoEmail = (c: Conteudo) => `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#000;color:#fff;padding:30px;border-radius:12px"><h1 style="color:#D4AF37;font-size:24px;text-align:center">Tubarão Empréstimos</h1>${c.imagem ? `<img src="${html(c.imagem)}" alt="" style="width:100%;border-radius:8px;margin-bottom:20px">` : ''}<div style="color:#ccc;font-size:15px;line-height:1.6">${html(c.mensagem).replace(/\*([^*\n]+)\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>')}</div><hr style="border-color:#333;margin:25px 0"><p style="color:#999;font-size:12px;text-align:center">Para não receber ofertas, abra o aplicativo em Meus Dados, Preferências. Este é um e-mail automático.</p></div>`;
type Resultado = { status: 'ACEITO' | 'FALHOU' | 'INDETERMINADO'; reason: string | null };

async function enviar(canal: Canal, destino: any, c: Conteudo, entregaId: string): Promise<Resultado> {
    if (canal === 'WHATSAPP') {
        let erro: any = { message: 'número inválido' };
        if (await sendWhatsAppMessage(destino, c.imagem ? `${c.mensagem}\n\nImagem: ${c.imagem}` : c.mensagem, { aoFalhar: e => { erro = e; } })) return { status: 'ACEITO', reason: null };
        const r = classificarEnvio(erro); return r === 'INCERTO' ? { status: 'INDETERMINADO', reason: 'SEM_RESPOSTA' } : { status: 'FALHOU', reason: r };
    }
    if (canal === 'EMAIL') { const r = await emailService.enviarComResultado(destino, c.assunto, corpoEmail(c), entregaId); return { status: r.resultado, reason: r.codigo }; }
    const r = await enviarWebPush(destino, { ...c.push, data: { link: '/#/client/dashboard' } });
    if (r.resultado === 'EXPIRADA') await prisma.pushSubscription.deleteMany({ where: { id: destino.id } }).catch(() => {});
    return { status: r.resultado === 'EXPIRADA' ? 'FALHOU' : r.resultado, reason: r.codigo };
}

/** Confere de novo tudo o que pode ter mudado desde a prévia. Falha de leitura não vira autorização. */
async function reconferir(d: any, publico: Publico): Promise<{ motivo?: string; envio?: any }> {
    try {
        const c = await prisma.customer.findUnique({ where: { id: d.customerId }, select: CAMPOS });
        if (!c) return { motivo: 'INATIVO' };
        const a = avaliar(c, d.channel, await contexto([c], publico));
        if (!a.destinos) return { motivo: a.motivo };
        const atual = a.destinos.find(x => x.resumo === d.destination);
        return atual ? { envio: atual.envio } : { motivo: 'CONTATO_MUDOU' };
    } catch { return { motivo: 'PREFERENCIA_NAO_CONFERIDA' }; }
}

const emCurso = new Set<string>(), PARADA_MS = 5 * 60_000;
async function gravar(id: string, r: Resultado) {
    for (let n = 0; n < 4; n++) { try { await prisma.campaignDelivery.updateMany({ where: { id, status: 'ENVIANDO' }, data: r }); return; } catch { await new Promise(f => setTimeout(f, 250 * (n + 1))); } }
    // Continua ENVIANDO no banco: a varredura transforma em INDETERMINADO. Nunca volta para a fila.
    throw Object.assign(new Error('RESULTADO_NAO_GRAVADO'), { code: 'RESULTADO_NAO_GRAVADO' });
}

/** Um processador por lote, uma entrega por vez. Só PENDENTE é enviado, e a marca ENVIANDO é gravada antes do envio. */
export async function processar(runId: string): Promise<void> {
    if (emCurso.has(runId)) return; emCurso.add(runId);
    try {
        const run = await prisma.campaignRun.findUnique({ where: { id: runId } });
        if (!run || !['ACEITO', 'PROCESSANDO'].includes(run.status)) return;
        await prisma.campaignRun.updateMany({ where: { id: runId, status: 'ACEITO' }, data: { status: 'PROCESSANDO', startedAt: new Date(), updatedAt: new Date() } });
        await prisma.campaignDelivery.updateMany({ where: { runId, status: 'ENVIANDO', attemptedAt: { lt: new Date(Date.now() - PARADA_MS) } }, data: { status: 'INDETERMINADO', reason: 'SEM_RESPOSTA' } });
        const conteudo = run.content as unknown as Conteudo;
        let canais = await lerCanais(), lidosEm = Date.now();
        for (;;) {
            const d = await prisma.campaignDelivery.findFirst({ where: { runId, status: 'PENDENTE' }, orderBy: [{ channel: 'asc' }, { id: 'asc' }] });
            if (!d) break;
            if ((await prisma.campaignRun.findUnique({ where: { id: runId }, select: { status: true } }))?.status !== 'PROCESSANDO') return;
            const item = await lerItem(run.kind, run.targetId).catch((e: any) => { if (e instanceof ErroOperacao) return null; throw e; });
            if (!item || item.impedimento) {
                await prisma.campaignDelivery.updateMany({ where: { runId, status: 'PENDENTE' }, data: { status: 'IGNORADO', reason: 'ITEM_INVALIDO' } });
                await prisma.campaignRun.updateMany({ where: { id: runId }, data: { errorCode: 'ITEM_INVALIDO' } }); break;
            }
            if (Date.now() - lidosEm > 60_000) { canais = await lerCanais(); lidosEm = Date.now(); }
            const canal = d.channel as Canal, quem = canais[canal].pronto ? await reconferir(d, run.audience as Publico) : { motivo: canais[canal].motivo!, envio: undefined };
            if (quem.motivo) { await prisma.campaignDelivery.updateMany({ where: { id: d.id, status: 'PENDENTE' }, data: { status: 'IGNORADO', reason: quem.motivo } }); continue; }
            const minha = await prisma.campaignDelivery.updateMany({ where: { id: d.id, status: 'PENDENTE' }, data: { status: 'ENVIANDO', attemptedAt: new Date() } });
            if (minha.count !== 1) continue;
            const r = await enviar(canal, quem.envio, conteudo, d.id).catch((): Resultado => ({ status: 'INDETERMINADO', reason: 'SEM_RESPOSTA' }));
            await gravar(d.id, r);
            if (r.reason === 'INDISPONIVEL') lidosEm = 0; // canal caiu: confere antes do próximo
        }
        await concluir(runId);
    } catch (e: any) {
        // O lote fica em PROCESSANDO e a varredura retoma só o que ainda não foi tentado.
        console.error('[Campanhas] processamento interrompido:', e?.code || e?.name);
        await prisma.campaignRun.updateMany({ where: { id: runId, status: { in: ['ACEITO', 'PROCESSANDO'] } }, data: { errorCode: 'INTERROMPIDO', updatedAt: new Date() } }).catch(() => {});
    } finally { emCurso.delete(runId); }
}

async function concluir(runId: string) {
    const g = await prisma.campaignDelivery.groupBy({ by: ['status'], where: { runId }, _count: { _all: true } }), n = (s: string) => g.find((x: any) => x.status === s)?._count._all || 0;
    if (n('PENDENTE') || n('ENVIANDO')) return;
    // Estava confirmado e não saiu por falha do canal, do item ou da leitura: não é envio completo.
    const naoSaiu = await prisma.campaignDelivery.count({ where: { runId, status: 'IGNORADO', NOT: { destination: { startsWith: 'fora:' } }, reason: { in: ['CANAL_INDISPONIVEL', 'CANAL_PAUSADO', 'MODO_DE_TESTE', 'ITEM_INVALIDO', 'PREFERENCIA_NAO_CONFERIDA'] } } });
    const ok = n('ACEITO'), incerto = n('INDETERMINADO'), ruim = n('FALHOU') + incerto + naoSaiu, status = !ok && !ruim ? 'SEM_PUBLICO' : !ruim ? 'CONCLUIDO' : ok || incerto ? 'PARCIAL' : 'FALHOU', agora = new Date();
    if ((await prisma.campaignRun.updateMany({ where: { id: runId, status: 'PROCESSANDO' }, data: { status, finishedAt: agora, updatedAt: agora } })).count !== 1) return;
    await prisma.campaignRun.updateMany({ where: { id: runId, errorCode: 'INTERROMPIDO' }, data: { errorCode: null } });
    const d = await detalhar(runId);
    await prisma.notificationLog.create({ data: { type: d.tipo === 'campaign' ? 'CAMPAIGN' : 'COUPON', recipient: `broadcast-${d.pessoas}`, subject: d.titulo, status: { CONCLUIDO: 'SENT', PARCIAL: 'PARTIAL', SEM_PUBLICO: 'SKIPPED', FALHOU: 'FAILED' }[status]!, metadata: { envio: runId, canais: JSON.parse(JSON.stringify(d.canais)) } } }).catch(() => {});
}

/** Na subida do servidor e a cada poucos minutos. Só lotes desta versão: disparo antigo não deixou registro e não é retomado. */
export async function retomarEnvios() {
    // Lote parado com uma entrega saindo na hora em que o servidor caiu.
    await prisma.campaignDelivery.updateMany({ where: { status: 'ENVIANDO', attemptedAt: { lt: new Date(Date.now() - PARADA_MS) }, run: { status: 'PARADO' } }, data: { status: 'INDETERMINADO', reason: 'SEM_RESPOSTA' } });
    for (const r of await prisma.campaignRun.findMany({ where: { status: { in: ['ACEITO', 'PROCESSANDO'] } }, orderBy: { createdAt: 'asc' }, select: { id: true } })) await processar(r.id);
}
