import { createHash, randomBytes } from 'crypto';
import { Request } from 'express';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { prisma } from './prisma';
import { segredo } from './segredos';
import { generateAccessToken, generateRefreshToken } from '../middleware/auth';
import { enderecoGoogle, versaoDaFoto } from './fotoPerfil';

/**
 * Entrar com Google: o navegador entrega o ID token e o servidor confere tudo aqui.
 * - Assinatura, audience, issuer e validade: biblioteca oficial (google-auth-library).
 * - Uso único: cada entrada parte de um desafio curto, gravado como resumo e consumido uma vez.
 * - O identificador da pessoa é o `sub`. E-mail, telefone ou CPF iguais nunca ligam contas sozinhos.
 * - Nenhum token do Google é gravado nem escrito em log.
 */
export const PROVEDOR = 'GOOGLE';
const DESAFIO_MS = 10 * 60_000, PENDENTE = '15m', RASCUNHO_DIAS = 30;
export type Finalidade = 'ENTRAR' | 'ATIVAR' | 'VINCULAR' | 'CONFIRMAR';
export const FINALIDADES: Finalidade[] = ['ENTRAR', 'ATIVAR', 'VINCULAR', 'CONFIRMAR'];

export class GoogleErro extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

/** `true` liga para todos; `piloto` responde, mas o botão só aparece para quem abre com o endereço de homologação. */
export function modoGoogle(): 'ligado' | 'piloto' | 'desligado' {
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(process.env.GOOGLE_CLIENT_ID || '')) return 'desligado';
    return process.env.GOOGLE_AUTH_ENABLED === 'true' ? 'ligado' : process.env.GOOGLE_AUTH_ENABLED === 'piloto' ? 'piloto' : 'desligado';
}

const resumo = (s: string) => createHash('sha256').update(s).digest('hex');
const texto = (v: unknown, max: number) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
/** Trocável nos testes por um cliente com certificados próprios. */
export const conferidor: { cliente: Pick<OAuth2Client, 'verifyIdToken'> } = { cliente: new OAuth2Client() };

export interface PessoaGoogle { sub: string; email: string; emailVerificado: boolean; nome: string; nonce: string; /** Endereço da foto no Google, se houver. Nunca é gravado nem sai do servidor. */ foto: string | null }

export async function conferirToken(credential: unknown): Promise<PessoaGoogle> {
    const idToken = texto(credential, 8192), invalido = () => new GoogleErro(401, 'GOOGLE_INVALIDO', 'Não foi possível confirmar sua conta Google. Tente de novo.');
    if (!idToken) throw invalido();
    let p: any;
    try { p = (await conferidor.cliente.verifyIdToken({ idToken, audience: process.env.GOOGLE_CLIENT_ID! })).getPayload(); }
    catch (e: any) {
        // Sem as chaves públicas do Google não dá para conferir: não entra, e a pessoa recebe o motivo certo.
        if (/Failed to retrieve verification certificates/i.test(String(e?.message))) throw new GoogleErro(503, 'GOOGLE_INDISPONIVEL', 'O Google não respondeu agora. Entre com e-mail e senha ou tente mais tarde.');
        throw invalido();
    }
    if (!texto(p?.sub, 255) || !texto(p?.email, 254) || !texto(p?.nonce, 200)) throw invalido();
    return { sub: p.sub, email: String(p.email).trim().toLowerCase(), emailVerificado: p.email_verified === true, nome: String(p.name || '').trim().slice(0, 120), nonce: p.nonce, foto: enderecoGoogle(p.picture) };
}

/** Desafio vencido há um dia e cadastro parado há 30 dias saem do banco. Roda quando o aplicativo consulta a configuração, mesmo com o Google desligado. */
let ultimaLimpeza = 0;
export async function limparVencidos(agora = Date.now()) {
    if (agora - ultimaLimpeza < 3600_000) return; ultimaLimpeza = agora;
    await prisma.externalAuthChallenge.deleteMany({ where: { expiresAt: { lt: new Date(agora - 864e5) } } });
    await prisma.externalSignup.deleteMany({ where: { updatedAt: { lt: new Date(agora - RASCUNHO_DIAS * 864e5) } } });
}

/** O `verificador` fica só na memória da página que pediu; o banco guarda os resumos. */
export async function criarDesafio(finalidade: Finalidade, userId: string | null) {
    const nonce = randomBytes(32).toString('base64url'), verificador = randomBytes(32).toString('base64url'), agora = Date.now();
    const d = await prisma.externalAuthChallenge.create({ data: { purpose: finalidade, userId, nonceHash: resumo(nonce), verifierHash: resumo(verificador), expiresAt: new Date(agora + DESAFIO_MS) } });
    return { desafio: d.id as string, nonce, verificador, validoPorMs: DESAFIO_MS };
}

/** Confere o token e gasta o desafio. Dois pedidos com o mesmo desafio: só um passa. */
export async function autenticarGoogle(corpo: any, finalidade: Finalidade, userId: string | null = null): Promise<PessoaGoogle> {
    const pessoa = await conferirToken(corpo?.credential), id = texto(corpo?.desafio, 64), verificador = texto(corpo?.verificador, 200);
    const gasto = id && verificador ? await prisma.externalAuthChallenge.updateMany({
        where: { id, purpose: finalidade, userId, nonceHash: resumo(pessoa.nonce), verifierHash: resumo(verificador), usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() },
    }) : { count: 0 };
    if (gasto.count !== 1) throw new GoogleErro(401, 'DESAFIO_INVALIDO', 'Esta tentativa expirou. Toque no botão do Google de novo.');
    if (!pessoa.emailVerificado) throw new GoogleErro(403, 'EMAIL_NAO_VERIFICADO', 'O Google ainda não confirmou o e-mail desta conta. Confirme na sua conta Google e tente de novo.');
    return pessoa;
}

/** Passo intermediário: a pessoa já provou a conta Google e falta a senha antiga ou os dados do cadastro. Não abre nenhuma rota do sistema. */
export const assinarPendente = (uso: 'VINCULO' | 'CADASTRO', p: PessoaGoogle) => jwt.sign({ type: 'google_pendente', uso, sub: p.sub, email: p.email, nome: p.nome }, segredo('JWT_SECRET'), { expiresIn: PENDENTE });
export function lerPendente(token: unknown, uso: 'VINCULO' | 'CADASTRO'): { sub: string; email: string; nome: string } {
    try { const d: any = jwt.verify(String(token || ''), segredo('JWT_SECRET')); if (d.type === 'google_pendente' && d.uso === uso) return d; } catch { /* abaixo */ }
    throw new GoogleErro(401, 'PENDENTE_INVALIDO', 'O tempo para concluir acabou. Entre com o Google de novo.');
}

/** Conta sem senha própria. Não é um resumo de senha: nenhuma senha digitada confere, e "Esqueci minha senha" cria uma de verdade. */
export const semSenha = () => `!google:${randomBytes(24).toString('hex')}`;
export const temSenha = (hash: string) => !hash.startsWith('!');

export const mascararEmail = (e: string) => { const [u, d] = String(e).split('@'); return d ? `${u.slice(0, 2)}${'•'.repeat(Math.max(2, Math.min(6, u.length - 2)))}@${d}` : ''; };
export const ipDe = (req: Request) => String(req.headers['cf-connecting-ip'] || req.ip || '');

/** Cliente bloqueado pela equipe ou com bloqueio de segurança na conta inteira. Bloqueio de um aparelho continua na conferência do aparelho. */
export async function contaBloqueada(userId: string): Promise<boolean> {
    const [c, s] = await Promise.all([
        prisma.customer.findFirst({ where: { userId, status: 'BLOCKED' }, select: { id: true } }),
        prisma.securityBlock.findFirst({ where: { userId, isResolved: false, deviceFingerprint: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { id: true } }),
    ]);
    return !!(c || s);
}

export async function registrar(req: Request, user: { id: string; name: string }, action: string, detalhes: object = {}) {
    await prisma.auditLog.create({ data: { userId: user.id, userName: user.name, action, entity: 'USER', entityId: user.id, details: JSON.stringify(detalhes), ipAddress: ipDe(req) } }).catch(() => { /* a trilha não derruba a entrada */ });
}

/** A mesma sessão do login com senha. */
export function sessaoDe(u: any) {
    const a = { id: u.id, email: u.email, name: u.name, role: u.role };
    return { user: { ...a, phone: u.phone, foto: versaoDaFoto(u.avatarUrl) }, accessToken: generateAccessToken(a), refreshToken: generateRefreshToken(a) };
}

/** Começo de cadastro guardado para continuar depois. CPF não é guardado antes de concluir. */
export async function guardarRascunho(p: { sub: string; email: string; nome?: string }, dados: { name?: string; phone?: string; status?: 'PENDENTE' | 'CONFERENCIA'; attempts?: number } = {}) {
    const mudar = { providerEmail: p.email, ...(dados.name && { name: dados.name }), ...(dados.phone && { phone: dados.phone }), ...(dados.status && { status: dados.status }), ...(dados.attempts !== undefined && { attempts: dados.attempts }) };
    return prisma.externalSignup.upsert({ where: { provider_providerSubject: { provider: PROVEDOR, providerSubject: p.sub } }, create: { provider: PROVEDOR, providerSubject: p.sub, name: p.nome || null, ...mudar }, update: mudar });
}
export const ehRepetido = (e: any) => e?.code === 'P2002';
