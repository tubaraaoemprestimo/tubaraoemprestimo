import { randomInt } from 'crypto';
import { NextFunction, Request, Response, Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../services/prisma';
import { authenticate, optionalAuth } from '../middleware/auth';
import { allowRequest } from '../services/passwordReset';
import { registrarEntrada } from '../services/conta/acessos';
import { enforceLoginLocation, exigeLocalizacao, temLocalizacao } from '../services/loginLocation';
import { registrarIndicacao } from '../services/indicacao';
import { garantirFicha } from '../services/fichaDoUsuario';
import { phonesMatch } from '../services/waClientPortal';
import { sendPushToRole } from './push';
import { enviarImagem, FotoErro, fotoDoGoogle, responderErro, sugestaoGoogle } from '../services/fotoPerfil';
import { isValidCpf, normalizePhoneBR } from './legacyClients';
import {
    assinarPendente, autenticarGoogle, contaBloqueada, criarDesafio, ehRepetido, FINALIDADES, Finalidade, GoogleErro, guardarRascunho, ipDe, lerPendente, limparVencidos, mascararEmail, modoGoogle, PROVEDOR, registrar, semSenha, sessaoDe, temSenha,
} from '../services/googleIdentidade';

/**
 * /api/auth/google — entrar, cadastrar, vincular e desvincular a conta Google do CLIENTE.
 * O login com senha e a biometria continuam iguais. Administrador não entra por aqui.
 */
export const googleAuthRouter = Router();

const RECUSA = 'Esta conta não pode entrar com o Google. Use e-mail e senha ou fale com o atendimento.';
const CONFERENCIA = 'Não foi possível concluir o cadastro automaticamente, e nossa equipe vai conferir. Se você já tem conta com outro e-mail, entre com ele e a senha e depois vincule o Google em Perfil. Se já era cliente antes do aplicativo, peça ao atendimento o link de ativação.';
const ESPERE = 'Para tentar outro cadastro com esta conta Google, espere 24 horas.';
const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const porSub = (sub: string) => ({ provider_providerSubject: { provider: PROVEDOR, providerSubject: sub } });
const porUsuario = (userId: string) => ({ userId_provider: { userId, provider: PROVEDOR } });

/** Pedido só do próprio aplicativo: outro site não consegue iniciar nem concluir uma entrada no navegador da pessoa. */
function origemPropria(req: Request): boolean {
    const o = req.headers.origin; if (!o || !req.is('application/json')) return false;
    return ['https://www.tubaraoemprestimo.com.br', 'https://tubaraoemprestimo.com.br', 'http://localhost:5173', 'http://localhost:3000', process.env.CORS_ORIGIN, process.env.FRONTEND_URL?.replace(/\/$/, '')].includes(o);
}
/** Erros esperados viram resposta curta. O log leva só a mensagem, nunca o corpo do pedido. */
const rota = (f: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    try { await f(req, res); }
    catch (e: any) {
        if (e instanceof GoogleErro) { res.status(e.status).json({ error: e.message, code: e.code }); return; }
        console.error('[Google]', e?.code || '', String(e?.message).slice(0, 300));
        if (!res.headersSent) res.status(500).json({ error: 'Não foi possível concluir agora. Tente de novo.' });
    }
};
const limite = (nome: string, max: number) => (req: Request, res: Response, next: NextFunction) => {
    if (!allowRequest(`google-${nome}:${ipDe(req)}`, max)) { res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos e tente de novo.', code: 'MUITAS_TENTATIVAS' }); return; }
    next();
};
const limitePessoa = (chave: string, max: number) => { if (!allowRequest(`google-${chave}`, max)) throw new GoogleErro(429, 'MUITAS_TENTATIVAS', 'Muitas tentativas. Aguarde 15 minutos e tente de novo.'); };

// Operadoras de celular põem muita gente no mesmo endereço: o limite por endereço é folgado e o que protege a conta é o limite por pessoa.
/** O aplicativo pergunta antes de mostrar o botão. Desligado aqui, o botão some sem nova publicação. */
googleAuthRouter.get('/config', (_req, res) => { const modo = modoGoogle(); limparVencidos().catch(() => { /* tenta na próxima */ }); res.json({ modo, clientId: modo === 'desligado' ? null : process.env.GOOGLE_CLIENT_ID, exigeLocalizacao: exigeLocalizacao() }); });

googleAuthRouter.use((req, res, next) => {
    if (modoGoogle() === 'desligado' && req.method !== 'GET' && req.path !== '/desvincular') { res.status(503).json({ error: 'Entrada com Google indisponível. Use e-mail e senha.', code: 'GOOGLE_DESLIGADO' }); return; }
    if (req.method !== 'GET' && !origemPropria(req)) { res.status(403).json({ error: 'Pedido não reconhecido.', code: 'ORIGEM' }); return; }
    next();
});

googleAuthRouter.post('/desafio', limite('desafio', 300), optionalAuth, rota(async (req, res) => {
    const finalidade = req.body?.finalidade as Finalidade;
    if (!FINALIDADES.includes(finalidade)) throw new GoogleErro(400, 'FINALIDADE', 'Pedido inválido.');
    const daConta = finalidade === 'VINCULAR' || finalidade === 'CONFIRMAR';
    if (daConta && !req.user) throw new GoogleErro(401, 'SESSAO', 'Entre na sua conta para continuar.');
    res.json(await criarDesafio(finalidade, daConta ? req.user!.id : null));
}));

/** Últimas conferências, comuns a toda entrada: papel, bloqueio e localização. */
async function abrirSessao(req: Request, res: Response, user: any, extra: object = {}) {
    if (user.role !== 'CLIENT') { await registrar(req, user, 'GOOGLE_RECUSADO', { motivo: 'papel' }); throw new GoogleErro(403, 'NAO_PERMITIDO', RECUSA); }
    if (await contaBloqueada(user.id)) { await registrar(req, user, 'GOOGLE_RECUSADO', { motivo: 'bloqueio' }); throw new GoogleErro(403, 'NAO_PERMITIDO', RECUSA); }
    if (!(await enforceLoginLocation(req, res, user, 'GOOGLE'))) return;
    await prisma.externalIdentity.updateMany({ where: { userId: user.id, provider: PROVEDOR }, data: { lastLoginAt: new Date() } });
    await registrarEntrada(req, user, 'GOOGLE');
    res.json({ situacao: 'ENTROU', ...extra, ...sessaoDe(user) });
}

googleAuthRouter.post('/entrar', limite('entrar', 100), rota(async (req, res) => {
    const g = await autenticarGoogle(req.body, 'ENTRAR');
    const vinculo = await prisma.externalIdentity.findUnique({ where: porSub(g.sub), include: { user: true } });
    if (vinculo) { await abrirSessao(req, res, vinculo.user); return; }

    // O Google provou que o e-mail é da pessoa, então dizer a ela que há conta com ele não revela nada a terceiros. Mesmo assim não liga sozinho.
    const conta = await prisma.user.findUnique({ where: { email: g.email }, select: { role: true } });
    if (conta) {
        if (conta.role !== 'CLIENT') throw new GoogleErro(403, 'NAO_PERMITIDO', RECUSA);
        res.json({ situacao: 'CONTA_EXISTENTE', pendente: assinarPendente('VINCULO', g), email: g.email }); return;
    }
    if (await prisma.customer.findFirst({ where: { email: { equals: g.email, mode: 'insensitive' } }, select: { id: true } })) { await conferencia(req, g, { name: g.nome }, 'e-mail já cadastrado'); res.json({ situacao: 'CONFERENCIA', mensagem: CONFERENCIA }); return; }
    const antes = await rascunhoDe(g.sub);
    if (recente(antes) && antes.attempts >= TENTATIVAS) { res.json({ situacao: 'CONFERENCIA', mensagem: `${CONFERENCIA} ${ESPERE}` }); return; }
    const r = await guardarRascunho(g, antes && !recente(antes) ? { status: 'PENDENTE', attempts: 0 } : {}); // passou um dia: recomeça
    sugestaoGoogle.guardar(g.sub, g.foto);
    res.json({ situacao: 'CADASTRO', pendente: assinarPendente('CADASTRO', g), email: g.email, nome: r.name || g.nome, telefone: r.phone || '', temFoto: !!g.foto });
}));

/** Conta tradicional com o mesmo e-mail: só liga com a senha dela, digitada agora. */
googleAuthRouter.post('/vincular-existente', limite('vincular', 60), rota(async (req, res) => {
    const p = lerPendente(req.body?.pendente, 'VINCULO'); limitePessoa(`senha:${p.sub}`, 6);
    if (req.body?.confirmo !== true) throw new GoogleErro(400, 'CONFIRMACAO', 'Confirme que quer ligar sua conta Google a este cadastro.');
    const user = await prisma.user.findUnique({ where: { email: p.email } });
    if (!user || user.role !== 'CLIENT' || typeof req.body?.password !== 'string' || !(await bcrypt.compare(req.body.password, user.password))) throw new GoogleErro(401, 'SENHA', 'Senha incorreta. Se não lembra, use "Esqueceu sua senha?".');
    if (await contaBloqueada(user.id)) throw new GoogleErro(403, 'NAO_PERMITIDO', RECUSA);
    if (exigeLocalizacao() && !temLocalizacao(req.body)) { await enforceLoginLocation(req, res, user, 'GOOGLE'); return; }
    await criarVinculo(req, user, p);
    await garantirFicha(user).catch((e: any) => console.error('[Google] ficha:', e?.message)); // o vínculo já foi feito
    await abrirSessao(req, res, user, { vinculado: true });
}));

async function criarVinculo(req: Request, user: { id: string; name: string }, g: { sub: string; email: string }) {
    try {
        await prisma.$transaction([
            prisma.externalIdentity.create({ data: { userId: user.id, provider: PROVEDOR, providerSubject: g.sub, providerEmail: g.email } }),
            prisma.externalSignup.deleteMany({ where: { provider: PROVEDOR, providerSubject: g.sub } }),
        ]);
    } catch (e) {
        if (!ehRepetido(e)) throw e;
        const ja = await prisma.externalIdentity.findUnique({ where: porSub(g.sub), select: { userId: true } });
        if (ja?.userId === user.id) return; // o mesmo pedido chegou duas vezes
        throw new GoogleErro(409, 'JA_VINCULADA', 'Esta conta Google ou este cadastro já tem outro vínculo. Fale com o atendimento.');
    }
    await registrar(req, user, 'GOOGLE_VINCULADO', { email: mascararEmail(g.email) });
}

const TENTATIVAS = 3, ESPERA_MS = 864e5;
const rascunhoDe = (sub: string) => prisma.externalSignup.findUnique({ where: porSub(sub), select: { status: true, attempts: true, updatedAt: true } });
const recente = (r: { updatedAt: Date } | null) => !!r && Date.now() - +r.updatedAt < ESPERA_MS;
/** Três coincidências com outros cadastros e a mesma conta Google espera um dia: dá para corrigir um erro de digitação, não para testar CPF ou telefone de outras pessoas. */
const emEspera = async (sub: string) => { const r = await rascunhoDe(sub); return recente(r) && r.attempts >= TENTATIVAS; };

/** Dados que batem com cadastro existente: ninguém é ligado nem criado. A equipe recebe um aviso por dia. Devolve se a pessoa ainda pode corrigir. */
async function conferencia(req: Request, p: { sub: string; email: string; nome?: string }, dados: { name?: string; phone?: string }, motivo: string): Promise<boolean> {
    const antes = await rascunhoDe(p.sub), vale = recente(antes), attempts = (vale ? antes.attempts : 0) + 1;
    await guardarRascunho(p, { ...dados, status: 'CONFERENCIA', attempts });
    if (!(vale && antes.status === 'CONFERENCIA')) {
        await prisma.notification.create({ data: { title: 'Cadastro com Google para conferir', message: `${dados.name || 'Uma pessoa'} (${mascararEmail(p.email)}) tentou se cadastrar com Google. Motivo: ${motivo}. Se já tem conta, oriente a entrar com o e-mail dela e vincular o Google em Perfil. Se é cliente antigo sem conta, envie o link de ativação.`, type: 'WARNING' } }).catch(() => { /* aviso não derruba */ });
        await registrar(req, { id: `google:${p.sub.slice(-6)}`, name: dados.name || 'Cadastro com Google' }, 'GOOGLE_CONFERENCIA', { motivo });
    }
    return attempts < TENTATIVAS;
}

googleAuthRouter.post('/cadastro/salvar', limite('rascunho', 100), rota(async (req, res) => {
    const p = lerPendente(req.body?.pendente, 'CADASTRO');
    await guardarRascunho(p, { name: texto(req.body?.name, 120), phone: normalizePhoneBR(req.body?.phone) || undefined });
    res.json({ ok: true });
}));

/** A foto da conta Google só para mostrar: nada é gravado aqui. Quem confirma manda a imagem recortada em /api/auth/foto, já com a conta aberta. */
const comFoto = (f: (req: Request) => Promise<Buffer>) => rota(async (req, res) => { try { enviarImagem(res, await f(req)); } catch (e) { if (e instanceof FotoErro) responderErro(res, e); else throw e; } });
googleAuthRouter.post('/cadastro/foto', limite('foto', 60), comFoto(async req => { const p = lerPendente(req.body?.pendente, 'CADASTRO'); limitePessoa(`foto:${p.sub}`, 10); return fotoDoGoogle(sugestaoGoogle.ler(p.sub)); }));

/** Um pedido por pessoa de cada vez: toque duplo não gera alerta falso, e ninguém testa vários dados em paralelo. */
const concluindo = new Set<string>();
googleAuthRouter.post('/cadastro/concluir', limite('cadastro', 60), rota(async (req, res) => {
    const p = lerPendente(req.body?.pendente, 'CADASTRO'); limitePessoa(`cadastro:${p.sub}`, 12);
    if (concluindo.has(p.sub)) throw new GoogleErro(429, 'EM_ANDAMENTO', 'Seu cadastro já está sendo concluído. Aguarde um instante.');
    concluindo.add(p.sub); try { await concluirCadastro(req, res, p); } finally { concluindo.delete(p.sub); }
}));

async function concluirCadastro(req: Request, res: Response, p: { sub: string; email: string; nome: string }) {
    const name = texto(req.body?.name, 120), phone = normalizePhoneBR(req.body?.phone), cpf = String(req.body?.cpf || '').replace(/\D/g, ''), codigo = texto(req.body?.referralCode, 40).toUpperCase();
    if (name.split(/\s+/).length < 2) throw new GoogleErro(400, 'NOME', 'Informe seu nome completo.');
    if (!phone) throw new GoogleErro(400, 'TELEFONE', 'Informe um telefone válido, com DDD.');
    if (!isValidCpf(cpf)) throw new GoogleErro(400, 'CPF', 'CPF inválido. Confira os números.');
    if (req.body?.acceptTerms !== true) throw new GoogleErro(400, 'TERMOS', 'É preciso aceitar os termos de uso e a política de privacidade.');
    if (exigeLocalizacao() && !temLocalizacao(req.body)) throw new GoogleErro(403, 'LOCATION_REQUIRED', 'Para entrar, ligue a Localização (GPS) do celular e permita a localização para o app.');

    // A conta já é desta pessoa: a resposta anterior se perdeu no caminho.
    const jaExiste = async () => { const m = await prisma.externalIdentity.findUnique({ where: porSub(p.sub), include: { user: true } }); if (m) await abrirSessao(req, res, m.user); return !!m; };
    if (await jaExiste()) return;
    const recusar = async (motivo?: string) => { const podeCorrigir = !!motivo && await conferencia(req, p, { name, phone }, motivo); res.status(409).json({ error: podeCorrigir ? CONFERENCIA : `${CONFERENCIA} ${ESPERE}`, code: 'CONFERENCIA', podeCorrigir }); };
    if (await emEspera(p.sub)) { await recusar(); return; }

    // A mesma resposta para CPF, telefone ou e-mail repetido: quem testa dados de outra pessoa não descobre qual deles tem cadastro.
    const repetido = async (): Promise<string | null> => {
        const [porCpf] = await prisma.$queryRaw`SELECT 1 FROM customers WHERE cpf = ${cpf} UNION ALL SELECT 1 FROM external_identities WHERE declared_cpf = ${cpf} UNION ALL SELECT 1 FROM loan_requests WHERE regexp_replace(cpf, '\\D', '', 'g') = ${cpf} LIMIT 1`;
        if (porCpf) return 'CPF já cadastrado';
        const mesmos: { phone: string }[] = await prisma.$queryRaw`SELECT phone FROM customers WHERE right(regexp_replace(phone, '\\D', '', 'g'), 8) = ${phone.slice(-8)} LIMIT 200`;
        if (mesmos.some(c => phonesMatch(phone, c.phone))) return 'telefone já cadastrado';
        if (await prisma.user.findUnique({ where: { email: p.email }, select: { id: true } }) || await prisma.customer.findFirst({ where: { email: { equals: p.email, mode: 'insensitive' } }, select: { id: true } })) return 'e-mail já cadastrado';
        return null;
    };
    const motivo = await repetido();
    if (motivo) { await recusar(motivo); return; }

    let user: any, customerId = '';
    const criar = () => prisma.$transaction(async (tx: any) => {
        // Dois envios ao mesmo tempo com o mesmo telefone: o segundo espera e encontra o cadastro do primeiro.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`cadastro-google:${phone}`}))`;
        if ((await tx.customer.findFirst({ where: { phone }, select: { id: true } }))) throw Object.assign(new Error('repetido'), { code: 'P2002' });
        const u = await tx.user.create({ data: { name, email: p.email, password: semSenha(), role: 'CLIENT', phone, authId: null } });
        // O CPF só foi digitado, não conferido. Em customers.cpf ele serve para achar a ficha da pessoa; ali fica o provisório de sempre até a análise do pedido.
        const c = await tx.customer.create({ data: { userId: u.id, name, email: p.email, phone, cpf: `REG_${u.id.substring(0, 8)}_${randomInt(1000, 10000)}`, status: 'ACTIVE', source: 'MANUAL', source_detail: 'Google', contractTermsAccepted: true, referralCode: `${name.split(' ')[0].toUpperCase().replace(/[^A-Z]/g, '')}${randomInt(1000, 10000)}` } });
        await tx.externalIdentity.create({ data: { userId: u.id, provider: PROVEDOR, providerSubject: p.sub, providerEmail: p.email, declaredCpf: cpf } });
        await tx.externalSignup.deleteMany({ where: { provider: PROVEDOR, providerSubject: p.sub } });
        return [u, c.id];
    });
    for (let vez = 1; !user; vez++) {
        try { [user, customerId] = await criar(); }
        catch (e: any) {
            if (!ehRepetido(e)) throw e;
            if (vez < 4 && String(e?.meta?.target).includes('referral_code')) continue; // código de indicação sorteado já existia
            if (await jaExiste()) return;
            await recusar('dados já cadastrados'); return;
        }
    }
    sugestaoGoogle.esquecer(p.sub);
    await registrar(req, user, 'GOOGLE_CADASTRO', { customerId, termos: true });
    if (codigo) await registrarIndicacao(codigo, customerId, user).catch((e: any) => console.error('[Google] indicação:', e?.message));
    await prisma.notification.create({ data: { title: '👤 Novo Cliente Cadastrado', message: `${name} acabou de se cadastrar com a conta Google.`, type: 'INFO' } }).catch(() => { /* aviso não derruba */ });
    sendPushToRole('ADMIN', '👤 Novo Cliente', `${name} acabou de se cadastrar`).catch(() => { /* idem */ });
    await abrirSessao(req, res, user, { novo: true });
}

// ───────── Conta já aberta ─────────
googleAuthRouter.get('/minha-conta', authenticate, rota(async (req, res) => {
    const [u, g] = await Promise.all([prisma.user.findUnique({ where: { id: req.user!.id }, select: { password: true, role: true } }), prisma.externalIdentity.findUnique({ where: porUsuario(req.user!.id) })]);
    res.json({ disponivel: modoGoogle() !== 'desligado' && u?.role === 'CLIENT', vinculado: !!g, email: g ? mascararEmail(g.providerEmail) : null, desde: g?.createdAt || null, temSenha: !!u && temSenha(u.password) });
}));

/** Autenticação recente: a senha, digitada agora. Sem senha, só a própria conta Google confirma. */
async function exigirSenha(req: Request) {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } }); limitePessoa(`conta:${req.user!.id}`, 8);
    if (!user || user.role !== 'CLIENT') throw new GoogleErro(403, 'NAO_PERMITIDO', RECUSA);
    if (!temSenha(user.password)) throw new GoogleErro(409, 'SEM_SENHA', 'Crie uma senha antes. Sem ela, você ficaria sem forma de entrar.');
    if (typeof req.body?.password !== 'string' || !(await bcrypt.compare(req.body.password, user.password))) throw new GoogleErro(403, 'SENHA', 'Senha incorreta.');
    return user;
}

googleAuthRouter.post('/vincular', limite('vincular', 60), authenticate, rota(async (req, res) => {
    const user = await exigirSenha(req), g = await autenticarGoogle(req.body, 'VINCULAR', user.id);
    await criarVinculo(req, user, g);
    res.json({ ok: true, email: mascararEmail(g.email) });
}));

googleAuthRouter.post('/desvincular', limite('desvincular', 60), authenticate, rota(async (req, res) => {
    const user = await exigirSenha(req), r = await prisma.externalIdentity.deleteMany({ where: { userId: user.id, provider: PROVEDOR } });
    if (r.count) await registrar(req, user, 'GOOGLE_DESVINCULADO');
    res.json({ ok: true });
}));

/** Usar ou atualizar a foto do Google no Perfil: prova nova, da mesma conta Google já ligada a este cadastro. */
googleAuthRouter.post('/foto', limite('foto', 60), authenticate, comFoto(async req => {
    limitePessoa(`foto:${req.user!.id}`, 10);
    const g = await autenticarGoogle(req.body, 'CONFIRMAR', req.user!.id), v = await prisma.externalIdentity.findUnique({ where: porUsuario(req.user!.id), select: { providerSubject: true } });
    if (!v || v.providerSubject !== g.sub) throw new GoogleErro(403, 'OUTRA_CONTA', 'Escolha a mesma conta Google ligada a este cadastro.');
    return fotoDoGoogle(g.foto);
}));

/** Primeira senha de uma conta criada com Google: confirma com a mesma conta Google, agora. */
googleAuthRouter.post('/senha', limite('senha', 60), authenticate, rota(async (req, res) => {
    const nova = req.body?.newPassword;
    if (typeof nova !== 'string' || nova.length < 8 || nova.length > 128) throw new GoogleErro(400, 'SENHA_FRACA', 'A senha precisa ter pelo menos 8 caracteres.');
    const g = await autenticarGoogle(req.body, 'CONFIRMAR', req.user!.id), v = await prisma.externalIdentity.findUnique({ where: porUsuario(req.user!.id), include: { user: true } });
    if (!v || v.providerSubject !== g.sub) throw new GoogleErro(403, 'OUTRA_CONTA', 'Confirme com a mesma conta Google ligada a este cadastro.');
    if (temSenha(v.user.password)) throw new GoogleErro(409, 'TEM_SENHA', 'Esta conta já tem senha. Use "Alterar senha".');
    await prisma.user.update({ where: { id: v.userId }, data: { password: await bcrypt.hash(nova, 12) } });
    await registrar(req, v.user, 'GOOGLE_SENHA_CRIADA');
    res.json({ ok: true });
}));
