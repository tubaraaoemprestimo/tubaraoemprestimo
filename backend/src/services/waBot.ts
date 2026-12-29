import axios from 'axios';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { prisma } from './prisma';
import { emailService } from './email';
import { saveBufferToStorage } from './storageService';
import { submitLoanRequest } from '../routes/loanRequests';
import { ChargeError, getInfinitePayService } from './infinitepay/infinitepayService';
import { adminFor, handleAdmin } from './waAdmin';
import { TOPICS, HUMAN_TOPICS, INFO_TEXT, APP_TEXT, pixKey, requestAttendant } from './waHelp';
import { requestPasswordReset } from './passwordReset';
import { BotEvent, Button, Card, numbered } from './waCard';
import { evoButtonsSend } from './evoButtons';
import { Answers, Profile, PROFILES, PROFILE_LABEL, Step, buildPayload, guaranteeOk, isErr, nextStep, summary, CepLookup } from './waBotSteps';
import {
    acceptCounterofferFromBot,
    activateGoldFromBot,
    checkEmailPhoneEligibility,
    phonesMatch,
    portalAccount,
    portalOffersAndGold,
    portalReferrals,
    portalRequests,
    portalStatementAndDocs,
    revokeSession,
    uploadSupplementalFromBot,
    verifySessionOwner,
    type VerifiedOwner,
} from './waClientPortal';

/**
 * Autoatendimento por botões (Whaileys). Sem IA: só máquina de estados.
 * Identidade: o pedido sempre pertence a um usuário do app. O telefone sozinho não prova nada:
 * na primeira vez, o cliente prova o e-mail (código de 6 dígitos) ou cria a conta.
 * Nada é gravado em loan_requests antes da confirmação final; o envio usa a mesma função do app.
 */
const MAX_FILES = 10;
const SIGN_HOURS = 24;
const APP_URL = (process.env.APP_PUBLIC_URL || 'https://www.tubaraoemprestimo.com.br').replace(/\/+$/, '');
export const signTokenHash = (t: string) => createHash('sha256').update(`sign:${t}`).digest('hex');
const OTP_MIN = 10;
const MAX_MEDIA = 30 * 1024 * 1024; // igual ao limite de vídeo do motor
const MIME: Record<string, RegExp> = { image: /^image\/(jpeg|png|webp|heic|heif)$/, video: /^video\/(mp4|3gpp|quicktime|webm)$/, document: /^application\/pdf$|^image\/(jpeg|png)$/ };

export type Session = { phone: string; userId: string | null; step: string; data: Answers; options: Button[]; verified: boolean; otpHash: string | null; otpTries: number; otpExpires: Date | null; signHash?: string | null; signExpires?: Date | null };
export type Send = (card: Card) => Promise<unknown>;
/** Atendimento com quatro assuntos: pontos em que ele troca o comportamento do fluxo antigo. Sem isso, nada muda aqui. */
export type GanchosV2 = {
    menu: (ctx: Ctx, s: Session, inicio: boolean) => Promise<unknown>;
    continuar: (acao: string, dono: VerifiedOwner, s: Session) => Promise<{ seguirCom: string } | void>;
    pessoa: (s: Session) => Promise<unknown>;
    pedidoEnviado: (id: string) => Promise<unknown>;
};
export type Sessao = Session;
export type Ctx = { v2?: GanchosV2; phone: string; messageId: string; media?: { mimetype: string; data: string }; send: Send; db?: any; cep?: CepLookup; now?: Date; channel?: 'evolution' };

const MENU_WORDS = /^(menu|inicio|início|oi|ola|olá|bom dia|boa tarde|boa noite|0|voltar)$/i;
const CANCEL_WORDS = /^(cancelar|sair|parar)$/i;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const maskEmail = (e: string) => e.replace(/^(.{2}).*(@.*)$/, '$1***$2');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PWD_BTN: Button = { id: 'pwd:reset', title: '🔑 Esqueci a senha' };

export const viaCep: CepLookup = async (cep) => {
    const r = (await axios.get(`https://viacep.com.br/ws/${cep}/json/`, { timeout: 6000 })).data;
    return r && !r.erro ? { street: r.logradouro, neighborhood: r.bairro, city: r.localidade, state: r.uf } : null;
};

async function load(db: any, phone: string): Promise<Session> {
    const s = await db.waBotSession.upsert({ where: { phone }, update: {}, create: { phone } });
    return { ...s, data: s.data || {}, options: Array.isArray(s.options) ? s.options : [] };
}
const save = (db: any, s: Session) => db.waBotSession.update({ where: { phone: s.phone }, data: { userId: s.userId, step: s.step, data: s.data, options: s.options, verified: s.verified, otpHash: s.otpHash, otpTries: s.otpTries, otpExpires: s.otpExpires, signHash: s.signHash ?? null, signExpires: s.signExpires ?? null } });

/** Envia o card e lembra as opções (para aceitar "1", "2" ou a palavra). Até 3 botões; mais que isso vira lista. */
async function ask(ctx: Ctx, s: Session, text: string, opts: Button[] = [], listTitle = 'Opções') {
    s.options = opts;
    if (!opts.length) return ctx.send({ text });
    const body = numbered(text, opts);
    if (opts.length <= 3) return ctx.send({ text: body, buttons: opts.map(o => ({ id: o.id, title: o.title.slice(0, 20) })) });
    return ctx.send({ text: body, buttonText: 'Ver opções', sections: [{ title: listTitle, rows: opts.slice(0, 10).map(o => ({ id: o.id, title: o.title.slice(0, 24), description: (o as any).description })) }] });
}

export { load as carregarSessao, save as gravarSessao };

async function menu(ctx: Ctx, s: Session, greet = true) {
    if (ctx.v2) { const r = s.data.__rascunho; s.data = { phone: s.data.phone, ...(s.data.__verifiedAt && { __verifiedAt: s.data.__verifiedAt }), ...(r && { __rascunho: r }) }; return ctx.v2.menu(ctx, s, greet); }
    s.step = 'MENU'; s.data = { phone: s.data.phone };
    const opts: Button[] = [
        { id: 'req:new', title: '📝 Nova solicitação', description: 'Empréstimo, moto, limpa nome, investir' } as Button,
        { id: 'svc:STATUS', title: '📋 Minhas solicitações', description: 'Andamento, aceitar proposta, enviar doc' } as Button,
        { id: 'svc:DEBT', title: '🧮 Quanto devo?', description: 'Juros, atraso, quitação' } as Button,
        { id: 'svc:LOANS', title: '💳 Pagar com Pix', description: 'Link Pix/cartão com baixa automática' } as Button,
        { id: 'pay:receipt', title: '📎 Já paguei', description: 'Enviar comprovante de recorrência' } as Button,
        { id: 'svc:STATEMENT', title: '📊 Extrato e contratos', description: 'Recorrências pagas, recibos e PDFs' } as Button,
        { id: 'svc:OFFERS', title: '🎁 Ofertas e Nível Ouro', description: 'Pré-aprovado, cupons e parcelar 5x' } as Button,
        { id: 'svc:REFERRALS', title: '🤝 Indique e Ganhe', description: 'Seu código, pontos e bônus' } as Button,
        { id: 'svc:ACCOUNT', title: '👤 Minha conta e avisos', description: 'Cadastro, notificações, senha e sair' } as Button,
        { id: 'help:human', title: '👤 Falar com atendente', description: 'Pessoa da equipe' } as Button,
    ];
    await ask(ctx, s, `${greet ? '🦈 Olá! Aqui é a *Tubarão Empréstimos*.\n' : ''}O que você deseja fazer? Toque em uma opção ou responda com o número.`, opts, 'Menu');
}

// ───────── Identificação (número do WhatsApp + e-mail + token de 6 dígitos por e-mail) ─────────
async function sendOtp(ctx: Ctx, s: Session, _db: any, email: string) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    s.otpHash = hash(`${s.phone}:${email}:${code}`); s.otpTries = 0; s.otpExpires = new Date((ctx.now || new Date()).getTime() + OTP_MIN * 60000);
    await emailService.send(email, '🔐 Código de acesso pelo WhatsApp — Tubarão Empréstimos',
        `<div style="font-family:Arial,sans-serif;background:#000;color:#fff;padding:24px;border-radius:12px"><h2 style="color:#D4AF37">Seu código: ${code}</h2><p>Use este código no WhatsApp (final ${s.phone.slice(-4)}) para acessar sua conta. Vale por ${OTP_MIN} minutos.</p><p style="color:#888">Se não foi você, ignore este e-mail.</p></div>`);
}

async function identify(ev: BotEvent, ctx: Ctx, s: Session, db: any): Promise<boolean> {
    const now = ctx.now || new Date();
    if (await verifySessionOwner(ctx.phone, s, db, now)) return true;
    const text = ev.kind === 'text' ? ev.text.trim() : '';
    const id = ev.kind === 'action' ? ev.id : '';
    if (s.step === 'ID_ASK') {
        if (id === 'id:new') { s.step = 'ID_NEW_EMAIL'; await ask(ctx, s, 'Vamos criar sua conta. Qual é o seu *e-mail*?'); return false; }
        if (id === 'id:have') { s.step = 'ID_EMAIL'; await ask(ctx, s, 'Qual é o *e-mail* da sua conta no app?'); return false; }
    }
    if (s.step === 'ID_EMAIL' || s.step === 'ID_NEW_EMAIL') {
        const email = text.toLowerCase();
        if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(email)) { await ask(ctx, s, 'E-mail inválido. Digite novamente.'); return false; }
        const elig = await checkEmailPhoneEligibility(ctx.phone, email, db);
        if (elig.ok === false) {
            if (elig.reason === 'role') {
                await ask(ctx, s, 'Este e-mail não pode ser usado aqui. Use o app ou fale com a equipe.');
                return false;
            }
            await db.auditLog?.create?.({
                data: { userId: 'system', userName: 'WhatsApp', action: 'WA_BOT_PHONE_MISMATCH', entity: 'WA_BOT', entityId: ctx.phone.slice(-4), details: `${elig.reason} ${maskEmail(email)}` },
            }).catch(() => {});
            s.step = 'ID_ASK';
            if (elig.reason === 'phone_bound_other') {
                await ask(ctx, s, `🔒 Este número de WhatsApp já está vinculado ao cadastro *${elig.maskedHint}*.\nConfirme esse e-mail para receber o token de segurança.`, [{ id: 'id:have', title: '✅ Usar meu e-mail' }, { id: 'help:human', title: '👤 Atendente' }]);
                return false;
            }
            await ask(ctx, s, '🔒 Por segurança, este número de WhatsApp não corresponde ao telefone cadastrado nesse e-mail.\nAcesse pelo WhatsApp do titular da conta ou fale com um atendente.', [{ id: 'id:have', title: '✉️ Outro e-mail' }, { id: 'help:human', title: '👤 Atendente' }]);
            return false;
        }
        const { user, customer } = elig;
        if (s.step === 'ID_NEW_EMAIL' && (user || customer)) { s.step = 'ID_EMAIL'; }
        if (s.step === 'ID_EMAIL' && !user && !customer) {
            await ask(ctx, s, 'Não encontrei conta com este e-mail. Quer criar uma agora?', [{ id: 'id:new', title: '🆕 Criar conta' }, { id: 'id:have', title: '✉️ Outro e-mail' }]);
            s.step = 'ID_ASK'; return false;
        }
        s.data.pendingEmail = email;
        await sendOtp(ctx, s, db, email);
        s.step = 'ID_CODE';
        await ask(ctx, s, `Enviei um *código de 6 dígitos* (token) para ${maskEmail(email)}. Digite o código aqui para validar seu número e e-mail.\n_Confira também a caixa de spam._`, [{ id: 'id:resend', title: '🔁 Reenviar código' }]);
        return false;
    }
    if (s.step === 'ID_CODE') {
        const email = String(s.data.pendingEmail || '').toLowerCase();
        if (id === 'id:resend' && email) { await sendOtp(ctx, s, db, email); await ask(ctx, s, 'Código reenviado. Digite os 6 dígitos.'); return false; }
        if (!email || !s.otpHash || !s.otpExpires || s.otpExpires < now || s.otpTries >= 5) {
            s.step = 'ID_ASK'; s.otpHash = null;
            await ask(ctx, s, 'O código expirou ou teve tentativas demais. Vamos de novo:', [{ id: 'id:have', title: '✅ Já tenho conta' }, { id: 'id:new', title: '🆕 Criar conta' }]);
            return false;
        }
        if (!/^\d{6}$/.test(text) || hash(`${s.phone}:${email}:${text}`) !== s.otpHash) { s.otpTries++; await ask(ctx, s, `Código incorreto. Tentativas restantes: ${5 - s.otpTries}.`); return false; }
        const elig = await checkEmailPhoneEligibility(ctx.phone, email, db);
        if (elig.ok === false) {
            s.step = 'ID_ASK'; s.otpHash = null;
            await ask(ctx, s, '🔒 Não foi possível validar a titularidade deste número com o e-mail informado.', [{ id: 'id:have', title: '✉️ Tentar novamente' }, { id: 'help:human', title: '👤 Atendente' }]);
            return false;
        }
        let user = elig.user;
        if (!user) {
            const pwd = await bcrypt.hash(createHash('sha256').update(`${email}:${Date.now()}:${randomInt(1e9)}`).digest('hex'), 12);
            user = await db.user.create({ data: { email, name: elig.customer?.name || 'Cliente WhatsApp', password: pwd, role: 'CLIENT', phone: s.phone }, select: { id: true, role: true, phone: true } });
            await db.auditLog.create({ data: { userId: user.id, userName: 'WhatsApp', action: 'WA_BOT_ACCOUNT_CREATED', entity: 'USER', entityId: user.id, details: `telefone ***${s.phone.slice(-4)}` } }).catch(() => {});
        } else if (!user.phone || !phonesMatch(s.phone, user.phone)) {
            await db.user.update?.({ where: { id: user.id }, data: { phone: s.phone } })?.catch?.(() => {});
        }
        if (user.role !== 'CLIENT') { s.step = 'ID_ASK'; await ask(ctx, s, 'Este e-mail não pode ser usado aqui.'); return false; }
        if (elig.customer && !elig.customer.userId && typeof db.customer?.update === 'function') {
            await db.customer.update({ where: { id: elig.customer.id }, data: { userId: user.id } }).catch(() => {});
        }
        s.userId = user.id; s.verified = true; s.otpHash = null; s.otpTries = 0; s.otpExpires = null;
        s.data.__verifiedAt = now.toISOString();
        delete s.data.pendingEmail;
        await db.auditLog.create({ data: { userId: user.id, userName: 'WhatsApp', action: 'WA_BOT_VERIFIED', entity: 'USER', entityId: user.id, details: `telefone ***${s.phone.slice(-4)}` } }).catch(() => {});
        return true;
    }
    s.step = 'ID_ASK';
    await ask(ctx, s, '🔐 Para sua segurança, preciso confirmar quem é você (número e e-mail com token).', [{ id: 'id:have', title: '✅ Já tenho conta' }, { id: 'id:new', title: '🆕 Criar conta' }]);
    return false;
}

// ───────── Etapas ─────────
async function prompt(ctx: Ctx, s: Session, st: Step) {
    if (st.kind === 'choice') return ask(ctx, s, st.text, st.options);
    if (st.kind === 'info') return ask(ctx, s, st.text, [{ id: 'next', title: '➡️ Continuar' }]);
    if (st.kind === 'file') {
        const n = Array.isArray(s.data[`${st.key}Buf`]) ? s.data[`${st.key}Buf`].length : 0;
        const opts: Button[] = [];
        if (st.multi && n) opts.push({ id: 'done', title: '✅ Pronto' });
        if (st.optional) opts.push({ id: 'skip', title: '⏭️ Pular' });
        return ask(ctx, s, n ? `${st.text}\n_Recebido(s): ${n}._` : st.text, opts);
    }
    if (st.kind === 'sign') {
        const token = randomBytes(24).toString('base64url');
        s.signHash = signTokenHash(token); s.signExpires = new Date((ctx.now || new Date()).getTime() + SIGN_HOURS * 3600000);
        return ask(ctx, s, `${st.text}

${APP_URL}/#/assinar/${token}`, [{ id: 'newlink', title: '🔁 Novo link' }]);
    }
    if (st.kind === 'text' && st.optional) return ask(ctx, s, st.text, [{ id: 'skip', title: '⏭️ Pular' }]);
    return ask(ctx, s, st.text);
}

/** Salva no R2 (mesma pasta do app). Várias fotos acumulam em `<key>Buf` até o "Pronto". */
async function storeMedia(ctx: Ctx, s: Session, st: Extract<Step, { kind: 'file' }>, ev: Extract<BotEvent, { kind: 'media' }>): Promise<string | null> {
    if (!st.accept.includes(ev.media as any)) return `Aqui preciso de ${st.accept.map(a => ({ image: 'foto', video: 'vídeo', document: 'PDF' }[a])).join(' ou ')}.`;
    if (!ctx.media?.data) return ev.media === 'video'
        ? 'Não consegui receber o vídeo. Grave um vídeo mais curto (até 30 segundos) e envie de novo.'
        : 'Não consegui baixar o arquivo. Envie de novo, por favor.';
    const mime = String(ctx.media.mimetype || ev.mimetype || '').split(';')[0].toLowerCase();
    const buf = Buffer.from(ctx.media.data, 'base64');
    if (!st.accept.some(a => MIME[a].test(mime)) || !buf.length || buf.length > MAX_MEDIA) return 'Arquivo inválido ou muito grande.';
    const target = st.multi ? `${st.key}Buf` : st.key;
    const list = Array.isArray(s.data[target]) ? s.data[target] : [];
    if (list.length >= MAX_FILES) return `Limite de ${MAX_FILES} arquivos aqui. Toque em *Pronto*.`;
    if (!s.verified || !s.userId) return 'Confirme sua identidade antes de enviar arquivos.';
    try {
        const url = await saveBufferToStorage(buf, mime, `solicitacoes/${s.userId}`, `whatsapp-${st.key}`);
        if (!url) throw new Error('URL ausente');
        s.data[target] = [...list, url];
    } catch {
        console.error('[WaBot] falha ao salvar anexo no armazenamento');
        return 'Não consegui salvar o arquivo. A etapa continua aberta. Tente novamente ou fale com um atendente.';
    }
    return null;
}

async function advance(ctx: Ctx, s: Session) {
    const p = s.data.profile as Profile;
    const st = nextStep(p, s.data);
    if (st) return prompt(ctx, s, st);
    if (p === 'GARANTIA' && !guaranteeOk(s.data)) { s.data.gCount = Number(s.data.gCount || 1) + 1; return advance(ctx, s); }
    s.step = 'CONFIRM';
    await ask(ctx, s, `📋 *Confira sua solicitação*\n\n${summary(p, s.data)}\n\nPosso enviar para análise?`, [{ id: 'confirm', title: '✅ Enviar' }, { id: 'cancel', title: '❌ Cancelar' }]);
}

async function answer(ev: BotEvent, ctx: Ctx, s: Session): Promise<unknown> {
    const p = s.data.profile as Profile;
    const st = nextStep(p, s.data);
    if (!st) return advance(ctx, s);
    const id = ev.kind === 'action' ? ev.id : '';
    if (st.kind === 'choice') {
        const opt = st.options.find(o => o.id === id);
        if (!opt) return prompt(ctx, s, st);
        if (st.stop && opt.id in st.stop && st.stop[opt.id]) { s.step = 'MENU'; s.data = { phone: s.data.phone }; return void (await ctx.send({ text: st.stop[opt.id] })); }
        s.data[st.key] = opt.id;
        if (st.key.startsWith('gMore')) s.data.gCount = Number(s.data.gCount || 1) + 1;
        return advance(ctx, s);
    }
    if (st.kind === 'info') { if (id !== 'next' && !(ev.kind === 'text')) return prompt(ctx, s, st); s.data[st.key] = true; return advance(ctx, s); }
    if (st.kind === 'sign') {
        // A assinatura chega pela página do link (signSubmit). Aqui só reenvia o link.
        if (id === 'newlink') return prompt(ctx, s, st);
        return void (await ask(ctx, s, 'Estou aguardando a assinatura pelo link enviado acima. Se ele não abrir, toque em *Novo link*.', [{ id: 'newlink', title: '🔁 Novo link' }]));
    }
    if (st.kind === 'location') {
        if (ev.kind !== 'location') return void (await ctx.send({ text: 'Preciso da *localização*: toque no 📎 › *Localização* › *Enviar localização atual*.' }));
        s.data.location = { lat: ev.lat, lng: ev.lng }; return advance(ctx, s);
    }
    if (st.kind === 'file') {
        const buf = `${st.key}Buf`;
        if (id === 'skip' && st.optional) { s.data[st.key] = []; return advance(ctx, s); }
        if (id === 'done' && st.multi && s.data[buf]?.length) { s.data[st.key] = s.data[buf]; delete s.data[buf]; return advance(ctx, s); }
        if (ev.kind !== 'media') return prompt(ctx, s, st);
        const problem = await storeMedia(ctx, s, st, ev);
        if (problem) return void (await ctx.send({ text: problem }));
        if (!st.multi) return advance(ctx, s);
        return void (await ask(ctx, s, `✅ Recebido(s): ${s.data[buf].length}. Envie mais ou toque em *Pronto*.`, [{ id: 'done', title: '✅ Pronto' }]));
    }
    if (id === 'skip' && st.optional) { s.data[st.key] = ''; return advance(ctx, s); }
    if (ev.kind !== 'text') return prompt(ctx, s, st);
    const r = await st.parse(ev.text, s.data, ctx.cep);
    if (isErr(r)) return void (await ctx.send({ text: `⚠️ ${r.error}` }));
    s.data[st.key] = r.value;
    if (r.extra) Object.assign(s.data, Object.fromEntries(Object.entries(r.extra).filter(([, v]) => v)));
    return advance(ctx, s);
}

// ───────── Meus empréstimos e pagamento (InfinitePay, mesma regra do app) ─────────
const brl = (n: any) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const OPEN_LOAN = ['ACTIVE', 'APPROVED', 'DEFAULT', 'PAUSED'];

async function myLoans(ctx: Ctx, s: Session, db: any) {
    const customer = await db.customer.findFirst({ where: { userId: s.userId }, select: { id: true } });
    const loans = customer ? await db.loan.findMany({
        where: { customerId: customer.id, status: { in: OPEN_LOAN } }, orderBy: { createdAt: 'desc' }, take: 9,
        select: { id: true, amount: true, remainingAmount: true, status: true, installments: { where: { status: { in: ['OPEN', 'LATE', 'PARTIAL'] } }, orderBy: { dueDate: 'asc' }, take: 1, select: { dueDate: true, amount: true } } },
    }) : [];
    if (!loans.length) { await ctx.send({ text: 'Você não tem empréstimos em aberto. 🎉' }); return menu(ctx, s, false); }
    s.step = 'LOANS'; s.data = { phone: s.data.phone, loanIds: loans.map((l: any) => l.id) };
    // Um contrato só: já mostra o cálculo e os botões de pagamento.
    if (loans.length === 1) { s.data.loanId = loans[0].id; return loansStep({ kind: 'action', id: 'loan:0' }, ctx, s, db); }
    const lines = loans.map((l: any, i: number) => {
        const n = l.installments[0];
        const due = n ? `\n   Próximo vencimento: ${new Date(n.dueDate).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (${brl(n.amount)})` : '';
        return `*${i + 1}.* Contrato de ${brl(l.amount)} — saldo ${brl(l.remainingAmount)}${due}${l.status === 'DEFAULT' ? '\n   ⚠️ Em atraso' : ''}`;
    });
    await ask(ctx, s, `💳 *Seus empréstimos*\n\n${lines.join('\n\n')}\n\nQual deseja pagar?`, loans.map((l: any, i: number) => ({ id: `loan:${i}`, title: `Contrato ${i + 1} (${brl(l.amount)})` })), 'Contratos');
}

/**
 * "Quanto está minha dívida": mesmo cálculo oficial do app, da régua e do link de pagamento
 * (computeLoanPaymentQuote → interestEngine). Nada é recalculado aqui.
 */
export async function debtText(db: any, userId: string, loanId: string) {
    const customer = await db.customer.findFirst({ where: { userId } });
    const loan = await db.loan.findUnique({ where: { id: loanId }, include: { installments: true, loanRequest: { select: { profileType: true } } } });
    if (!customer || !loan || loan.customerId !== customer.id) return null;
    const { computeLoanPaymentQuote } = await import('../routes/loans');
    const [interest, full] = await Promise.all([computeLoanPaymentQuote(loan, customer, 'interest_only'), computeLoanPaymentQuote(loan, customer, 'full')]);
    const inst = interest.targetInstallment;
    const lines = [
        '🧮 *Quanto está sua dívida*', '',
        `Valor emprestado: ${brl(interest.originalAmount)}`,
        `Saldo devedor: ${brl(interest.remainingAmount)}`,
    ];
    if (inst) {
        lines.push(`Próximo vencimento: ${new Date(inst.dueDate).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
        lines.push('', `Juros do mês (${Math.round(interest.monthlyRate * 100)}%): ${brl(interest.interestAmount)}`);
        if (interest.daysOverdue > 0) lines.push(`⚠️ Em atraso há *${interest.daysOverdue} dia(s)*`, `Multa e juros de atraso: ${brl(interest.lateFeeAmount)}`);
    }
    // Preço com origem divergente não é mostrado: o link também não sai (ver impedimentoDoPreco).
    const preco = (q: any) => (q.impedimento ? 'em conferência com a equipe' : brl(q.paymentAmount));
    lines.push('', `💰 *Para pagar só os juros:* ${preco(interest)}`, `✅ *Para quitar tudo:* ${preco(full)}`);
    if (interest.daysOverdue > 0) lines.push('', '_O valor aumenta a cada dia de atraso._');
    return lines.join('\n');
}

async function loansStep(ev: BotEvent, ctx: Ctx, s: Session, db: any) {
    const id = ev.kind === 'action' ? ev.id : '';
    const ids: string[] = s.data.loanIds || [];
    const pick = /^loan:(\d)$/.exec(id);
    if (pick && ids[Number(pick[1])]) {
        s.data.loanId = ids[Number(pick[1])];
        const text = await debtText(db, s.userId!, s.data.loanId).catch(() => null);
        return ask(ctx, s, `${text || '💳 Contrato selecionado.'}\n\nComo deseja pagar? O link aceita *Pix ou cartão* e a baixa é automática.`, [{ id: 'pay:interest_only', title: '💰 Pagar juros' }, { id: 'pay:full', title: '✅ Quitar tudo' }, { id: 'svc:LOANS', title: '⬅️ Voltar' }]);
    }
    const pay = /^pay:(interest_only|full)$/.exec(id);
    if (pay && s.data.loanId && ids.includes(s.data.loanId)) {
        const customer = await db.customer.findFirst({ where: { userId: s.userId } });
        try {
            // Mesma função do app: o servidor recalcula o valor, valida a posse do contrato e reaproveita o link se nada mudou.
            const charge = await getInfinitePayService().createChargeForCustomer(customer, s.data.loanId, pay[1] as any);
            if (!charge.checkoutUrl) throw new ChargeError('Link indisponível. Tente de novo em instantes.', 'PROVIDER_ERROR' as any);
            await db.auditLog.create({ data: { userId: s.userId!, userName: customer?.name || 'WhatsApp', action: 'WA_BOT_PAYMENT_LINK', entity: 'LOAN', entityId: s.data.loanId, details: `${pay[1]} ${charge.amount}` } }).catch(() => {});
            const desc = charge.description ? `${charge.description}\n` : '';
            await ctx.send({ text: `🔗 *Link de pagamento*\n${desc}Valor: *${brl(charge.amount)}*\n\n${charge.checkoutUrl}\n\nPague por *Pix ou cartão*. A baixa é automática assim que o pagamento for confirmado.` });
        } catch (e: any) {
            await ctx.send({ text: `⚠️ ${e instanceof ChargeError ? e.message : 'Não foi possível gerar o link agora. Tente de novo em instantes.'}` });
        }
        return menu(ctx, s, false);
    }
    return myLoans(ctx, s, db);
}

async function myRequests(ctx: Ctx, s: Session, db: any, thenMenu = true, ownerArg?: VerifiedOwner | null) {
    const owner = ownerArg || await verifySessionOwner(ctx.phone, s, db, ctx.now || new Date());
    if (!owner) { s.step = 'MENU'; s.data.pendingService = 'STATUS'; await identify( { kind: 'ignored' }, ctx, s, db); return; }
    await portalRequests(
        owner,
        s,
        db,
        ctx.send,
        (t, o, lt) => ask(ctx, s, t, o, lt),
        PROFILE_LABEL,
        thenMenu ? () => menu(ctx, s, false) : undefined,
    );
}

async function submit(ctx: Ctx, s: Session, db: any) {
    const p = s.data.profile as Profile;
    const user = await db.user.findUnique({ where: { id: s.userId }, select: { id: true, email: true, name: true, role: true } });
    if (!user || user.role !== 'CLIENT') { s.verified = false; s.userId = null; return menu(ctx, s); }
    // Trava de idempotência: só uma confirmação por sessão vira pedido.
    const lock = await db.waBotSession.updateMany({ where: { phone: s.phone, step: 'CONFIRM' }, data: { step: 'SUBMITTING' } });
    if (!lock.count) return;
    const name = s.data.name || user.name;
    if (user.name === 'Cliente WhatsApp' && name) await db.user.update({ where: { id: user.id }, data: { name } }).catch(() => {});
    const payload = buildPayload(p, s.data, { email: user.email, acceptedAt: (ctx.now || new Date()).toISOString(), messageId: ctx.messageId });
    const r = await submitLoanRequest(payload, { id: user.id, email: user.email, name });
    if (r.status === 201) {
        await db.auditLog.create({ data: { userId: user.id, userName: name, action: 'WA_BOT_REQUEST_SUBMITTED', entity: 'LOAN_REQUEST', entityId: r.body.id, details: `${p} via WhatsApp (botões)` } }).catch(() => {});
        s.step = 'MENU'; s.data = { phone: s.data.phone, ...(ctx.v2 && s.data.__verifiedAt && { __verifiedAt: s.data.__verifiedAt }) };
        await ctx.v2?.pedidoEnviado(r.body.id);
        await ctx.send({ text: ctx.v2 ? `✅ *Solicitação registrada.*\n\nSua solicitação de *${PROFILE_LABEL[p]}* está em análise. Registrar não é aprovar: a resposta chega por aqui e pelo app.` : `✅ *Solicitação enviada!*\n\nSua solicitação de *${PROFILE_LABEL[p]}* está em análise. Avisaremos por aqui e pelo app.\n\nPara acompanhar, digite *menu* › Minhas solicitações.` });
        return;
    }
    s.step = 'CONFIRM';
    await ask(ctx, s, `⚠️ Não foi possível enviar: ${r.body?.error || 'erro inesperado'}.`, [{ id: 'cancel', title: '🏠 Voltar ao menu' }]);
}

// ───────── Atendimento por assunto (sem IA) ─────────
async function helpMenu(ctx: Ctx, s: Session) {
    s.step = 'HELP'; s.data = { phone: s.data.phone };
    await ask(ctx, s, '💬 *Como podemos ajudar?* Escolha o assunto:', TOPICS.map(t => ({ id: t.id, title: t.title, description: t.description }) as Button), 'Assuntos');
}

async function newRequestMenu(ctx: Ctx, s: Session) {
    s.step = 'MENU'; s.data = { phone: s.data.phone };
    await ask(ctx, s, '📝 *Nova solicitação* — escolha o serviço:', PROFILES.map(p => ({ id: `svc:${p.id}`, title: p.title, description: p.description }) as Button), 'Serviços');
}

async function humanStart(ctx: Ctx, s: Session) {
    if (ctx.v2) return ctx.v2.pessoa(s);
    s.step = 'HUMAN_TOPIC'; s.data = { phone: s.data.phone };
    await ask(ctx, s, '👤 *Falar com atendente*\nQual é o assunto? Assim a pessoa certa já te responde.', HUMAN_TOPICS, 'Assuntos');
}

async function helpStep(ev: BotEvent, ctx: Ctx, s: Session, db: any) {
    const id = ev.kind === 'action' ? ev.id : '';
    const text = ev.kind === 'text' ? ev.text.trim() : '';

    // Atendente: assunto → descrição curta → fila
    if (s.step === 'HUMAN_TOPIC') {
        if (id === 'help:menu') { delete s.data.deflected; return menu(ctx, s, false); }
        if (!id.startsWith('hum:')) return humanStart(ctx, s);
        const topic = id.slice(4);
        // Primeiro resolve pelo bot (a maioria dos pedidos de atendente é uma destas perguntas).
        // Só vai para a pessoa se o cliente disser que não resolveu ("Ainda preciso de atendente").
        if (!s.data.deflected) {
            s.data.deflected = topic;
            const still: Button = { id: `hum:${topic}`, title: '👤 Ainda preciso de atendente' };
            const solved = async () => ask(ctx, s, 'Isso resolveu?', [{ id: 'help:menu', title: '✅ Sim, resolveu' }, still]);
            switch (topic) {
                case 'Solicitação':
                    if (!s.verified) break;
                    await myRequests(ctx, s, db, false); s.step = 'HUMAN_TOPIC'; s.data.deflected = topic; return solved();
                case 'Dívida': case 'Quitação':
                    if (!s.verified) break;
                    await myLoans(ctx, s, db); s.data.deflected = topic; s.data.deflectStep = 'LOANS';
                    return ask(ctx, s, 'Os botões acima mostram o valor e geram o link para pagar ou quitar. Se ainda precisar:', [still]);
                case 'Pagamento':
                    s.step = 'HELP'; s.data.deflected = topic;
                    return ask(ctx, s, '💸 Para pagamento você pode:', [{ id: 'svc:LOANS', title: '🔗 Link para pagar' }, { id: 'pay:receipt', title: '📎 Enviar comprovante' }, still]);
                case 'App':
                    await ctx.send({ text: APP_TEXT }); return ask(ctx, s, 'Isso resolveu?', [PWD_BTN, { id: 'help:menu', title: '✅ Sim, resolveu' }, still]);
                case 'Renegociação': {
                    const key = await pixKey(db).catch(() => null);
                    await ctx.send({ text: `🤝 *Atraso ou renegociação*\n\n• Pagando *só os juros* o contrato fica em dia e o valor principal passa para o próximo mês.\n• Com atraso, juros e multa aumentam a cada dia — pagar logo sai mais barato.\n• Toque em *Quanto devo?* para ver o valor exato de hoje e gerar o link.${key ? `\n\nChave Pix: ${key}` : ''}` });
                    return ask(ctx, s, 'Quer ver o valor agora?', [{ id: 'svc:DEBT', title: '🧮 Quanto devo?' }, still]);
                }
                case 'Cobrança indevida':
                    s.step = 'HUMAN_DETAIL'; s.data.topic = topic; delete s.data.deflected;
                    return ask(ctx, s, '⚖️ Conte o que aconteceu: qual cobrança, data e valor. Isso vai direto para a equipe.', [{ id: 'hum:send', title: '➡️ Enviar assim' }]);
            }
            // Sem identificação ou "Outro": segue para a pessoa.
            delete s.data.deflected;
        }
        delete s.data.deflected;
        s.data.topic = topic; s.step = 'HUMAN_DETAIL';
        return ask(ctx, s, `Assunto: *${s.data.topic}*.\nEscreva em uma mensagem o que você precisa (ou toque em *Enviar assim*).`, [{ id: 'hum:send', title: '➡️ Enviar assim' }]);
    }
    if (s.step === 'HUMAN_DETAIL') {
        const detail = id === 'hum:send' ? null : text || (ev.kind === 'media' ? '[enviou arquivo]' : null);
        if (!detail && id !== 'hum:send') return ask(ctx, s, 'Escreva o que precisa ou toque em *Enviar assim*.', [{ id: 'hum:send', title: '➡️ Enviar assim' }]);
        const user = s.userId ? await db.user.findUnique({ where: { id: s.userId }, select: { name: true } }).catch(() => null) : null;
        const open = await requestAttendant(ctx.phone, s.data.topic, detail, { userId: s.userId, name: user?.name }, db, ctx.now);
        s.step = 'HUMAN_WAIT'; s.data = { phone: s.data.phone, topic: s.data.topic, at: (ctx.now || new Date()).toISOString() };
        await ctx.send({ text: open
            ? `✅ Pronto! Um atendente vai te responder *por este WhatsApp* em instantes.\nAssunto: *${s.data.topic}*.`
            : `✅ Pedido registrado! Estamos fora do horário agora; um atendente te responde *por este WhatsApp* no próximo horário de atendimento.\n\n${INFO_TEXT.split('\n\n')[0]}` });
        return ask(ctx, s, 'Enquanto isso, quer resolver algo pelo menu?', [{ id: 'help:menu', title: '📋 Ver menu' }]);
    }
    if (s.step === 'HUMAN_WAIT') {
        if (id === 'help:menu') return menu(ctx, s, false);
        // Mensagem enquanto aguarda: não repete a fila; registra para o atendente.
        if (text || ev.kind === 'media') await db.auditLog.create({ data: { userId: s.userId || 'system', userName: 'WhatsApp', action: 'WA_BOT_HUMAN_MESSAGE', entity: 'WA_BOT', entityId: ctx.phone.slice(-4), details: text.slice(0, 500) || '[arquivo]' } }).catch(() => {});
        return ask(ctx, s, '⏳ Seu pedido já está com a equipe. Recebemos sua mensagem e o atendente vai ver.\nQuer usar o menu enquanto aguarda?', [{ id: 'help:menu', title: '📋 Ver menu' }]);
    }

    if (s.step === 'PWD_EMAIL') {
        if (id === 'help:menu') return menu(ctx, s, false);
        if (!EMAIL_RE.test(text)) return ask(ctx, s, 'Digite o *e-mail do cadastro* (ex.: nome@gmail.com).', [{ id: 'help:menu', title: '⬅️ Voltar' }]);
        return pwdSent(ctx, s, db, text);
    }

    // Comprovante: escolhe contrato/parcela → foto ou PDF → vai para conferência (mesma fila do app)
    if (s.step === 'RECEIPT') {
        if (ev.kind !== 'media' || !['image', 'document'].includes(ev.media)) return ask(ctx, s, 'Envie a *foto* ou o *PDF* do comprovante.', [{ id: 'help:menu', title: '⬅️ Voltar' }]);
        if (!ctx.media?.data) return ctx.send({ text: 'Não consegui baixar o arquivo. Envie de novo, por favor.' });
        const mime = String(ctx.media.mimetype || '').split(';')[0];
        if (!/^(image\/(jpeg|png|webp|heic)|application\/pdf)$/.test(mime)) return ctx.send({ text: 'Formato não aceito. Envie foto ou PDF.' });
        const inst = await db.installment.findUnique({ where: { id: s.data.installmentId }, include: { loan: { select: { customerId: true } } } });
        const customer = await db.customer.findFirst({ where: { userId: s.userId } });
        if (!inst || !customer || inst.loan?.customerId !== customer.id) return helpMenu(ctx, s);
        const dup = await db.paymentReceipt.count({ where: { installmentId: inst.id, status: 'PENDING' } });
        if (dup) { await ctx.send({ text: '📎 Já existe um comprovante desta recorrência em conferência. Assim que a equipe conferir, você recebe o aviso.' }); return menu(ctx, s, false); }
        const url = await saveBufferToStorage(Buffer.from(ctx.media.data, 'base64'), mime, `comprovantes/${customer.id}`, 'whatsapp-comprovante');
        await db.paymentReceipt.create({ data: { installmentId: inst.id, customerId: customer.id, receiptUrl: url, amount: null /* o valor pago só o provedor informa */, status: 'PENDING' } });
        await db.notification.create({ data: { title: '💳 Comprovante Recebido', message: `${customer.name} enviou comprovante pelo WhatsApp (botões)`, type: 'INFO' } }).catch(() => {});
        try { const { sendPushToRole } = await import('../routes/push'); await sendPushToRole('ADMIN', '💳 Comprovante Recebido', `${customer.name} enviou comprovante pelo WhatsApp`); } catch { /* ok */ }
        await ctx.send({ text: ctx.v2 ? 'Recebi o comprovante para conferência. Ele ainda não confirma o pagamento. Não pague novamente enquanto conferimos.' : '✅ *Comprovante recebido!* Ele foi para conferência da equipe. Assim que for confirmado, a recorrência é baixada e você recebe o aviso.' });
        return menu(ctx, s, false);
    }

    // Assuntos
    switch (id) {
        case 'help:menu': return menu(ctx, s, false);
        case 'help:human': return humanStart(ctx, s);
        case 'help:info': await ctx.send({ text: INFO_TEXT }); return helpMenu(ctx, s);
        case 'help:app': await ctx.send({ text: APP_TEXT }); return ask(ctx, s, 'Resolveu?', [PWD_BTN, { id: 'help:menu', title: '✅ Sim, voltar' }, { id: 'hum:App', title: '👤 Falar com atendente' }]);
        case 'pwd:retry': s.step = 'PWD_EMAIL'; return ask(ctx, s, 'Digite o *e-mail do cadastro*:', [{ id: 'help:menu', title: '⬅️ Voltar' }]);
        case 'pwd:reset': {
            const user = s.verified && s.userId ? await db.user.findUnique({ where: { id: s.userId }, select: { email: true } }).catch(() => null) : null;
            if (user?.email) return pwdSent(ctx, s, db, user.email);
            s.step = 'PWD_EMAIL';
            return ask(ctx, s, '🔑 *Esqueci minha senha*\nDigite o *e-mail do seu cadastro* que eu envio o link para criar uma nova senha.', [{ id: 'help:menu', title: '⬅️ Voltar' }]);
        }
        case 'help:payment': s.step = 'HELP'; return ask(ctx, s, '💸 *Pagamento e Pix* — o que você precisa?', [{ id: 'svc:LOANS', title: '🔗 Link para pagar' }, ...(await pixKey(db).catch(() => null) ? [{ id: 'pay:key', title: '🔑 Chave Pix' }] : []), { id: 'pay:receipt', title: '📎 Já paguei (comprovante)' }]);
        case 'help:debt': s.step = 'HELP'; return ask(ctx, s, '🧮 *Dívida e quitação* — escolha:', [{ id: 'svc:DEBT', title: '🧮 Quanto devo / quitar' }, { id: 'hum:Renegociação', title: '🤝 Renegociar / atraso' }]);
        case 'help:request': s.step = 'HELP'; return ask(ctx, s, '📋 *Minha solicitação* — escolha:', [{ id: 'svc:STATUS', title: '🔎 Ver andamento' }, { id: 'req:new', title: '📝 Nova solicitação' }, { id: 'hum:Solicitação', title: '👤 Falar sobre ela' }]);
        case 'help:contract':
            s.step = 'MENU'; s.data.pendingService = 'STATEMENT';
            if (!(await identify(ev, ctx, s, db))) return;
            delete s.data.pendingService;
            return portalStatementAndDocs((await verifySessionOwner(ctx.phone, s, db, ctx.now || new Date()))!, s, db, ctx.send, (t, o, lt) => ask(ctx, s, t, o, lt));
        case 'help:dispute': s.step = 'HUMAN_DETAIL'; s.data.topic = 'Cobrança indevida'; return ask(ctx, s, '⚖️ *Cobrança indevida*\nConte o que aconteceu (qual cobrança, data e valor). Se tiver comprovante, um atendente vai pedir na conversa.', [{ id: 'hum:send', title: '➡️ Enviar assim' }]);
        case 'req:new': return newRequestMenu(ctx, s);
        case 'pay:key': {
            const key = await pixKey(db);
            await ctx.send({ text: key
                ? `🔑 *Chave Pix da Tubarão:*\n${key}\n\nDepois de pagar, toque em *Já paguei* e envie o comprovante para dar baixa.\n_Prefere baixa automática? Use o *Link para pagar*._`
                : '🔑 Chave Pix indisponível no momento. Use o *Link para pagar* (Pix ou cartão, baixa automática).' });
            return ask(ctx, s, 'E agora?', [{ id: 'pay:receipt', title: '📎 Enviar comprovante' }, { id: 'svc:LOANS', title: '🔗 Link para pagar' }, { id: 'help:menu', title: '⬅️ Menu' }]);
        }
        case 'pay:receipt': return receiptPick(ctx, s, db);
    }
    if (id.startsWith('hum:')) { const again = s.data.deflected === id.slice(4); s.step = 'HUMAN_TOPIC'; if (!again) delete s.data.deflected; return helpStep(ev, ctx, s, db); }
    if (/^rcl:\d$/.test(id)) {
        const inst = s.data.insts?.[Number(id.slice(4))];
        if (!inst) return receiptPick(ctx, s, db);
        s.step = 'RECEIPT'; s.data.installmentId = inst.id;
        return ask(ctx, s, `📎 Recorrência de ${brl(inst.amount)} (venc. ${new Date(inst.dueDate).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}).\nEnvie agora a *foto* ou o *PDF* do comprovante.`, [{ id: 'help:menu', title: '⬅️ Voltar' }]);
    }
    return helpMenu(ctx, s);
}

/** Dispara o e-mail de redefinição (mesma lógica do app). Resposta igual exista ou não a conta. */
async function pwdSent(ctx: Ctx, s: Session, db: any, rawEmail: string) {
    const email = rawEmail.trim().toLowerCase();
    await requestPasswordReset(email, db).catch((e: any) => console.error('[WaBot] reset de senha:', e?.message));
    s.step = 'HELP'; s.data = { phone: s.data.phone, deflected: 'App' };
    await ctx.send({ text: `📧 Se *${maskEmail(email)}* estiver cadastrado, o link para criar uma nova senha acabou de ser enviado.\n\n• Procure o e-mail *"Redefinir senha — Tubarão Empréstimos"* (veja também *Spam* e *Promoções*).\n• Toque em *Redefinir Senha*, digite a nova senha duas vezes e entre no app.\n• O link vale *1 hora* e funciona *uma vez*.` });
    return ask(ctx, s, 'Chegou o e-mail?', [{ id: 'help:menu', title: '✅ Sim, voltar' }, { id: 'pwd:retry', title: '🔁 Outro e-mail' }, { id: 'hum:App', title: '👤 Falar com atendente' }]);
}

/** Lista as parcelas em aberto do cliente para anexar o comprovante. */
async function receiptPick(ctx: Ctx, s: Session, db: any) {
    const customer = await db.customer.findFirst({ where: { userId: s.userId }, select: { id: true } });
    const insts = customer ? await db.installment.findMany({ where: { loan: { customerId: customer.id, status: { in: OPEN_LOAN } }, status: { in: ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'] } }, orderBy: { dueDate: 'asc' }, take: 9, select: { id: true, amount: true, dueDate: true } }) : [];
    if (!insts.length) { await ctx.send({ text: 'Não encontrei recorrência em aberto no seu cadastro. Se você acabou de pagar, a baixa pode já ter sido feita. 🎉' }); return menu(ctx, s, false); }
    s.step = 'HELP'; s.data = { phone: s.data.phone, insts: insts.map((i: any) => ({ id: i.id, amount: i.amount, dueDate: i.dueDate })) };
    if (insts.length === 1) return helpStep({ kind: 'action', id: 'rcl:0' }, ctx, s, db);
    return ask(ctx, s, '📎 De qual recorrência é o comprovante?', insts.map((i: any, n: number) => ({ id: `rcl:${n}`, title: `${new Date(i.dueDate).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} ${brl(i.amount)}` })), 'Recorrências');
}

/** Uma mensagem recebida. Sempre responde algo; nunca lança para o webhook. */
export async function handleBotMessage(ev: BotEvent, ctx: Ctx) {
    const db = ctx.db || prisma;
    // Número cadastrado como admin: painel por botões (PIN + sessão). Nunca cai no fluxo de cliente.
    const admin = await adminFor(ctx.phone, db).catch(() => null);
    if (admin) {
        const s = await load(db, ctx.phone);
        const st = { step: s.step.startsWith('ADM_') ? s.step : 'ADM_MENU', data: s.step.startsWith('ADM_') ? s.data : {}, options: s.options };
        try { await handleAdmin(ev, ctx, st, admin, { db }); }
        finally { await db.waBotSession.update({ where: { phone: ctx.phone }, data: { step: st.step, data: st.data, options: st.options } }).catch(() => {}); }
        return;
    }
    const s = await load(db, ctx.phone);
    if (!s.data.phone) s.data.phone = ctx.phone.replace(/^55/, '');
    const now = ctx.now || new Date();
    const draftOwner = s.step === 'FLOW' ? s.userId : null;
    if (draftOwner && !s.data.__verifiedAt) revokeSession(s);
    let owner = s.verified ? await verifySessionOwner(ctx.phone, s, db, now) : null;
    let prevVerifiedAt = s.data.__verifiedAt;
    let fileSaveHandled = false;
    const text = ev.kind === 'text' ? ev.text.trim() : '';
    try {
        if (s.step === 'SUBMITTING') return void (await ctx.send({ text: '⏳ Estou enviando sua solicitação, um instante…' }));
        if (ev.kind === 'action' && ev.id === 'acct:logout') {
            const uid = s.userId;
            revokeSession(s);
            owner = null;
            await db.auditLog?.create?.({ data: { userId: uid || 'system', userName: 'WhatsApp', action: 'WA_BOT_LOGOUT', entity: 'WA_BOT', entityId: ctx.phone.slice(-4), details: 'encerrado pelo titular' } }).catch(() => {});
            await ctx.send({ text: '🔒 *Sessão encerrada com segurança.*\nPara consultar seus dados novamente, será solicitado um novo token no seu e-mail.' });
            await menu(ctx, s, false);
            return;
        }
        if (CANCEL_WORDS.test(text) || (ev.kind === 'action' && ev.id === 'cancel')) { await ctx.send({ text: 'Cancelado. Nada foi enviado.' }); await menu(ctx, s, false); return; }
        if (MENU_WORDS.test(text) && !s.step.startsWith('ID_') && s.step !== 'HUMAN_DETAIL') { await menu(ctx, s); return; }
        if (/^(ajuda|duvidas|dúvidas)$/i.test(text) && !['FLOW', 'CONFIRM'].includes(s.step) && !s.step.startsWith('ID_')) { await helpMenu(ctx, s); return; }
        if (draftOwner && !owner && s.data.profile) {
            // Sessão antiga/expirada: manter respostas, mas nunca transferi-las a outro titular.
            s.data.__resumeOwner = draftOwner;
            s.data.pendingService = s.data.profile;
            s.signHash = null; s.signExpires = null;
            s.step = 'ID_ASK';
            await ask(ctx, s, '🔒 Para continuar seu cadastro, confirme novamente o e-mail e o código. Depois reenvie o arquivo solicitado.', [{ id: 'id:have', title: 'Confirmar e-mail' }]);
            return;
        }
        // "Quero falar com atendente" digitado em qualquer momento (fora de um formulário em andamento).
        if (/(atendente|falar com (algu[eé]m|uma pessoa|humano)|pessoa real)/i.test(text) && !['FLOW', 'CONFIRM'].includes(s.step) && !s.step.startsWith('HUMAN_')) { await humanStart(ctx, s); return; }
        // "Esqueci minha senha" digitado: vai direto para o envio do link.
        if (/(esqueci|redefinir|recuperar|trocar|mudar).{0,12}senha/i.test(text) && !['FLOW', 'CONFIRM'].includes(s.step) && !s.step.startsWith('ID_') && !s.step.startsWith('HUMAN_')) { await helpStep({ kind: 'action', id: 'pwd:reset' }, ctx, s, db); return; }
        const helpId = ev.kind === 'action' ? ev.id : '';
        if (helpId === 'help:topics') { await helpMenu(ctx, s); return; }
        if (helpId === 'req:new' && !s.step.startsWith('ID_')) { await newRequestMenu(ctx, s); return; }
        // Botão de serviço oferecido pelo atendimento ou pelos portais: segue o serviço autenticado.
        if (['HUMAN_TOPIC', 'PORTAL_REQ', 'PORTAL_OFFERS', 'PORTAL_ACCOUNT'].includes(s.step) && (helpId.startsWith('svc:') || helpId === 'pay:receipt')) { delete s.data.deflected; s.step = 'MENU'; }
        // Assuntos públicos que não expõem dados pessoais
        if (['help:human', 'help:info', 'help:app', 'help:dispute', 'help:menu', 'help:payment', 'help:debt', 'help:request', 'pay:key', 'pwd:reset', 'pwd:retry'].includes(helpId) || /^hum:/.test(helpId) || s.step.startsWith('HUMAN_') || s.step === 'PWD_EMAIL') return await helpStep(ev, ctx, s, db);
        if (helpId === 'help:contract') return await helpStep(ev, ctx, s, db);

        // Etapas de ação direta do portal do cliente (exigem titular autenticado)
        if (s.step === 'PORTAL_REQ' && owner) {
            if (helpId === 'req:accept' && s.data.counterOfferReqId) {
                return await acceptCounterofferFromBot(owner, s.data.counterOfferReqId, db, ctx.send, () => menu(ctx, s, false));
            }
            if (helpId === 'req:supp' && s.data.suppReqId) {
                s.step = 'PORTAL_SUPP';
                return await ask(ctx, s, '📎 Envie agora a *foto* ou o *PDF* do documento adicional solicitado pela análise.', [{ id: 'help:menu', title: '⬅️ Voltar ao menu' }]);
            }
        }
        if (s.step === 'PORTAL_SUPP' && owner && s.data.suppReqId) {
            return await uploadSupplementalFromBot(owner, s.data.suppReqId, ev, ctx.media, db, ctx.send, (t, o, lt) => ask(ctx, s, t, o, lt), () => menu(ctx, s, false));
        }
        if (s.step === 'PORTAL_OFFERS' && owner && helpId === 'gold:ask' && s.data.goldLoanId) {
            s.step = 'PORTAL_GOLD';
            return await ask(ctx, s, '🟢 *Confirmar ativação do Nível Ouro Tubarão?*\nSuas recorrências em aberto atuais serão substituídas pelo plano fixo de 5 recorrências.', [{ id: 'gold:confirm', title: '✅ Confirmar 5x' }, { id: 'help:menu', title: '❌ Cancelar' }]);
        }
        if (s.step === 'PORTAL_GOLD' && owner && helpId === 'gold:confirm' && s.data.goldLoanId) {
            return await activateGoldFromBot(owner, s.data.goldLoanId, db, ctx.send, () => menu(ctx, s, false));
        }

        // Comprovante e serviços autenticados: exigem sempre número + e-mail + token válido
        if (helpId === 'pay:receipt' && !owner) { s.step = 'MENU'; s.data.pendingService = helpId; }
        else if (helpId === 'pay:receipt' && owner) { s.step = 'HELP'; return await helpStep(ev, ctx, s, db); }
        if ((s.step === 'HELP' || s.step === 'RECEIPT') && owner) return await helpStep(ev, ctx, s, db);
        if (['LOANS', 'CONFIRM', 'FLOW', 'RECEIPT', 'PORTAL_REQ', 'PORTAL_SUPP', 'PORTAL_OFFERS', 'PORTAL_GOLD', 'PORTAL_ACCOUNT'].includes(s.step) && !owner) {
            s.step = 'MENU';
        }
        if (s.step === 'MENU' || s.step.startsWith('ID_')) {
            let choice = ev.kind === 'action' && ev.id.startsWith('svc:') ? ev.id.slice(4) : ev.kind === 'action' && ev.id === 'pay:receipt' ? ev.id : s.data.pendingService;
            if (!choice) { await menu(ctx, s); return; }
            s.data.pendingService = choice;
            if (!(await identify(ev, ctx, s, db))) return;
            owner = await verifySessionOwner(ctx.phone, s, db, now);
            if (!owner) { await menu(ctx, s); return; }
            prevVerifiedAt = s.data.__verifiedAt;
            delete s.data.pendingService;
            if (s.data.__resumeOwner) {
                if (s.data.__resumeOwner !== owner.user.id || s.data.profile !== choice) {
                    await menu(ctx, s, false);
                    return;
                }
                delete s.data.__resumeOwner;
                s.step = 'FLOW';
                return await advance(ctx, s);
            }
            if (ctx.v2 && String(choice).startsWith('v2:')) {
                const r = await ctx.v2.continuar(String(choice).slice(3), owner, s);
                if (!r) return;
                choice = r.seguirCom;
            }
            const askFn = (t: string, o?: Button[], lt?: string) => ask(ctx, s, t, o, lt);
            if (choice === 'STATUS') return await myRequests(ctx, s, db, true, owner);
            if (choice === 'LOANS' || choice === 'DEBT') return await myLoans(ctx, s, db);
            if (choice === 'STATEMENT') return await portalStatementAndDocs(owner, s, db, ctx.send, askFn);
            if (choice === 'OFFERS') return await portalOffersAndGold(owner, s, db, ctx.send, askFn);
            if (choice === 'REFERRALS') return await portalReferrals(owner, s, db, ctx.send, askFn);
            if (choice === 'ACCOUNT') return await portalAccount(owner, ctx.phone, s, db, ctx.send, askFn);
            if (choice === 'pay:receipt') { s.step = 'HELP'; return await helpStep({ kind: 'action', id: choice }, ctx, s, db); }
            if (!PROFILES.some(p => p.id === choice)) { await menu(ctx, s); return; }
            s.step = 'FLOW'; s.data = { phone: s.data.phone, profile: choice };
            await ctx.send({ text: `Ótimo! Vamos fazer sua solicitação de *${PROFILE_LABEL[choice as Profile]}*.\nA qualquer momento digite *cancelar* para sair.` });
            return await advance(ctx, s);
        }
        if (s.step === 'LOANS') return await loansStep(ev, ctx, s, db);
        if (s.step === 'CONFIRM') {
            if (ev.kind === 'action' && ev.id === 'confirm') { await save(db, s); return await submit(ctx, s, db); }
            return await advance(ctx, s);
        }
        if (s.step === 'FLOW') {
            const st = nextStep(s.data.profile, s.data);
            if (st?.kind === 'file' && (ev.kind === 'media' || helpId === 'done')) {
                // Não confirmar o envio nem pedir o próximo documento antes de gravar o vínculo.
                const cards: Card[] = [];
                const draft = { ...s, data: { ...s.data } };
                await answer(ev, { ...ctx, send: async card => { cards.push(card); } }, draft);
                if (ctx.channel) draft.data.__channel = ctx.channel;
                fileSaveHandled = true;
                try { await save(db, draft); }
                catch {
                    console.error('[WaBot] falha ao vincular anexo ao rascunho');
                    return await ctx.send({ text: 'Não consegui confirmar se foi possível salvar o anexo no cadastro. Fale com um atendente antes de reenviar.' });
                }
                for (const card of cards) await ctx.send(card);
                return;
            }
            return await answer(ev, ctx, s);
        }
        await menu(ctx, s);
    } finally {
        if (ctx.channel) s.data.__channel = ctx.channel;
        if (s.verified && !s.data.__verifiedAt && prevVerifiedAt) s.data.__verifiedAt = prevVerifiedAt;
        // SUBMITTING é controlado pela trava no banco; não sobrescrever.
        if (s.step !== 'SUBMITTING' && !fileSaveHandled) await save(db, s).catch((e: any) => console.error('[WaBot] falha ao salvar sessão:', e?.message));
    }
}

export const botSender = (phone: string, channel?: 'evolution'): Send => (card) =>
    evoButtonsSend(phone, card);

// ───────── Página pública de assinatura (link de uso único) ─────────
export class SignError extends Error { constructor(public status: number, msg: string) { super(msg); } }

async function sessionByToken(db: any, token: unknown, now: Date) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new SignError(404, 'Link inválido');
    const s = await db.waBotSession.findUnique({ where: { signHash: signTokenHash(token) } });
    if (!s || !s.signExpires || s.signExpires < now) throw new SignError(410, 'Este link expirou. Volte ao WhatsApp e toque em "Novo link".');
    return s;
}

/** Dados mínimos para a página (nada sensível: nome e serviço). */
export async function signInfo(token: unknown, db: any = prisma, now = new Date()) {
    const s = await sessionByToken(db, token, now);
    const d = s.data || {};
    return { name: d.name || null, service: PROFILE_LABEL[d.profile as Profile] || null };
}

const dataUrl = (v: unknown, re: RegExp, max: number) => {
    const m = typeof v === 'string' ? v.match(/^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!m || !re.test(m[1])) return null;
    const buf = Buffer.from(m[2], 'base64');
    return buf.length && buf.length <= max ? { mime: m[1], buf } : null;
};

/** Recebe assinatura + foto + localização; grava no R2, fecha a etapa e continua no WhatsApp. */
export async function signSubmit(token: unknown, body: any, meta: { ip: string; ua: string }, deps: { db?: any; send?: (phone: string) => Send; now?: Date } = {}) {
    const db = deps.db || prisma, now = deps.now || new Date();
    const row = await sessionByToken(db, token, now);
    const sig = dataUrl(body?.signature, /^image\/(png|jpeg)$/, 2 * 1024 * 1024);
    const photo = dataUrl(body?.photo, /^image\/(png|jpeg|webp)$/, 8 * 1024 * 1024);
    const lat = Number(body?.lat), lng = Number(body?.lng), accuracy = Number(body?.accuracy);
    if (!sig) throw new SignError(400, 'Assinatura obrigatória');
    if (!photo) throw new SignError(400, 'Foto obrigatória');
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new SignError(400, 'Localização obrigatória');
    // Uso único: só a primeira chamada com este token fecha a etapa.
    const lock = await db.waBotSession.updateMany({ where: { phone: row.phone, signHash: row.signHash }, data: { signHash: null, signExpires: null } });
    if (!lock.count) throw new SignError(410, 'Este link já foi usado.');
    const folder = `solicitacoes/${row.userId || 'whatsapp'}`;
    const [url, photoUrl] = await Promise.all([saveBufferToStorage(sig.buf, sig.mime, folder, 'whatsapp-assinatura'), saveBufferToStorage(photo.buf, photo.mime, folder, 'whatsapp-foto-assinatura')]);
    const s: Session = { ...row, data: row.data || {}, options: Array.isArray(row.options) ? row.options : [], signHash: null, signExpires: null };
    s.data.signature = { url, photoUrl, lat, lng, accuracy: Number.isFinite(accuracy) ? accuracy : null, at: now.toISOString(), ip: meta.ip.slice(0, 64), ua: meta.ua.slice(0, 200) };
    await db.auditLog.create({ data: { userId: row.userId || 'system', userName: s.data.name || 'WhatsApp', action: 'WA_BOT_SIGNED', entity: 'WA_BOT', entityId: row.phone.slice(-4), details: `lat=${lat.toFixed(5)} lng=${lng.toFixed(5)} ip=${meta.ip.slice(0, 64)}` } }).catch(() => {});
    const savedChannel = 'evolution' as const;
    const ctx: Ctx = { phone: row.phone, messageId: `sign:${now.getTime()}`, send: deps.send ? deps.send(row.phone) : botSender(row.phone, savedChannel), db, now, channel: savedChannel };
    await ctx.send({ text: '✅ Assinatura recebida!' }).catch(() => {});
    await advance(ctx, s);
    await save(db, s);
    return { ok: true };
}
