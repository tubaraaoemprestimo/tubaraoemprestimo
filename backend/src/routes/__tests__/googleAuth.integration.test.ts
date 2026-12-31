// Entrar com Google com as rotas reais, em PostgreSQL local descartável (nome teste_*). Sem a variável, os testes são pulados.
// Os tokens são assinados aqui com chaves próprias e conferidos pela biblioteca oficial do Google: assinatura, audience, issuer e validade são reais.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { createHash, generateKeyPairSync } from 'crypto';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { OAuth2Client } from 'google-auth-library';
import { limpar } from '../../services/operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../../services/operacao360/__tests__/ambiente';

vi.setConfig({ testTimeout: 60000 });
const CLIENTE = '473035787766-teste.apps.googleusercontent.com', ORIGEM = 'https://www.tubaraoemprestimo.com.br', GPS = { latitude: -15.79, longitude: -47.88, accuracy: 10 };
const chaves = generateKeyPairSync('rsa', { modulusLength: 2048 }), outras = generateKeyPairSync('rsa', { modulusLength: 2048 });
const CPF_NOVO = '52998224725', CPF_ANTIGO = '11144477735';

describe.skipIf(!URL_TESTE)('Entrar com Google — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', evo: any, rede: any, ip = 0;
    const pedir = async (rota: string, corpo?: any, o: { t?: string; origem?: string | null; metodo?: string; ip?: string } = {}) => {
        const origem = o.origem === undefined ? ORIGEM : o.origem;
        const r = await fetch(base + rota, { method: o.metodo || (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json', 'cf-connecting-ip': o.ip || `10.0.0.${ip}`, ...(origem && { origin: origem }), ...(o.t && { authorization: `Bearer ${o.t}` }) }, ...(corpo !== undefined && { body: JSON.stringify(corpo) }) });
        const x = await r.text(); let j: any = x; try { j = JSON.parse(x); } catch { /* texto */ } return { s: r.status, j, x };
    };
    const token = (nonce: string, p: any = {}, o: any = {}) => jwt.sign(JSON.parse(JSON.stringify({ sub: `pessoa-${ip}`, email: 'nova@exemplo.invalid', email_verified: true, name: 'Pessoa Fictícia', nonce, ...p })), (o.chave || chaves).privateKey, { algorithm: 'RS256', keyid: 'k1', audience: o.aud || CLIENTE, issuer: o.iss || 'https://accounts.google.com', expiresIn: o.exp ?? 3600 });
    const desafio = async (finalidade = 'ENTRAR', t?: string) => (await pedir('/api/auth/google/desafio', { finalidade }, { t })).j;
    /** Uma ida completa ao Google. */
    const prova = async (p: any = {}, finalidade = 'ENTRAR', t?: string, o: any = {}) => { const d = await desafio(finalidade, t); return { credential: token(d.nonce, p, o), desafio: d.desafio, verificador: d.verificador }; };
    const entrar = async (p: any = {}, extra: any = GPS) => pedir('/api/auth/google/entrar', { ...(await prova(p)), ...extra });
    const DADOS = { name: 'Pessoa Fictícia', phone: '(11) 95555-7777', cpf: CPF_NOVO, acceptTerms: true, ...GPS };
    const cadastrar = async (p: any = {}, d: any = {}) => { const e = await entrar(p); expect(e.j.situacao, e.x).toBe('CADASTRO'); return pedir('/api/auth/google/cadastro/concluir', { pendente: e.j.pendente, ...DADOS, ...d }); };
    /** Tudo o que é dinheiro, contrato e conversa: precisa ficar igual, linha por linha. */
    const FINANCEIRO = ['loans', 'installments', 'loan_requests', 'payment_receipts', 'payment_charges', 'transactions', 'wa_conversations', 'wa_messages', 'collection_rules'];
    const foto = async () => { const o: any = {}; for (const t of FINANCEIRO) o[t] = (await db.$queryRawUnsafe(`SELECT count(*)::int || ':' || md5(coalesce(string_agg(x::text,'|' ORDER BY x::text),'')) h FROM "${t}" x`))[0].h; return o; };
    const semear = async () => {
        await limpar(db); evo.chamadas.length = 0; ip++;
        const senha = await (require('bcryptjs')).hash('ficticia-antiga-1', 4);
        for (const [id, role] of [['adm', 'ADMIN'], ['titular', 'CLIENT'], ['outro', 'CLIENT']]) await db.user.create({ data: { id, name: `Conta ${id}`, email: `${id}@exemplo.invalid`, password: senha, role, phone: '5511955550001' } });
        await db.customer.create({ data: { id: 'c-titular', userId: 'titular', name: 'Cliente titular', cpf: '00000000001', email: 'titular@exemplo.invalid', phone: '5511955550001' } });
        await db.customer.create({ data: { id: 'c-outro', userId: 'outro', name: 'Cliente outro', cpf: '00000000002', email: 'outro@exemplo.invalid', phone: '5511955550002' } });
        // Cliente antigo com contrato ativo, contrato quitado e parcelas.
        await db.customer.create({ data: { id: 'c-antigo', name: 'Cliente antigo', cpf: CPF_ANTIGO, email: '', phone: '5511955554321', isLegacy: true, activationStatus: 'CONVITE_ENVIADO' } });
        for (const [n, status, saldo] of [['a', 'ACTIVE', 700], ['q', 'COMPLETED', 0]] as const) {
            await db.loanRequest.create({ data: { id: `req-${n}`, customerId: 'c-antigo', clientName: 'Cliente antigo', cpf: CPF_ANTIGO, email: '', phone: '5511955554321', amount: 1000, status: 'APPROVED', profileType: 'CLT' } });
            await db.loan.create({ data: { id: `loan-${n}`, customerId: 'c-antigo', requestId: `req-${n}`, amount: 1000, principalAmount: 1000, remainingAmount: saldo, installmentsCount: 2, totalInstallments: 2, status, startDate: new Date('2026-10-01T12:00:00Z'), isLegacy: true } });
            await db.installment.create({ data: { id: `inst-${n}`, loanId: `loan-${n}`, amount: 300, dueDate: new Date('2027-01-10T12:00:00Z'), status: status === 'ACTIVE' ? 'OPEN' : 'PAID' } });
        }
    };
    const convite = async (id = 'c-antigo') => { const t = `convite-ficticio-${id}-${'x'.repeat(24)}`; await db.activationInvite.create({ data: { customerId: id, tokenHash: createHash('sha256').update(t).digest('hex'), expiresAt: new Date(Date.now() + 864e5), createdBy: 'adm' } }); return t; };

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); Object.assign(process.env, { GOOGLE_CLIENT_ID: CLIENTE, GOOGLE_AUTH_ENABLED: 'true' }); delete process.env.LOGIN_REQUIRE_LOCATION;
        for (const k of ['ADMIN_EMAIL', 'SMTP_USER', 'SMTP_PASS', 'RESEND_API_KEY']) delete process.env[k];
        db = new PrismaClient(); (globalThis as any).prisma = db;
        const oficial: any = new OAuth2Client(); oficial.getFederatedSignonCertsAsync = async () => ({ certs: { k1: chaves.publicKey.export({ type: 'spki', format: 'pem' }) }, format: 'PEM' });
        require('../../services/googleIdentidade').conferidor.cliente = oficial;
        const a = express(); a.use(express.json()); a.use(express.urlencoded({ extended: true }));
        a.use('/api/auth/google', require('../googleAuth').googleAuthRouter); a.use('/api/auth', require('../auth').authRouter); a.use('/api/activation', require('../legacyClients').legacyActivationRouter); a.use('/api/customers', require('../customers').customersRouter);
        a.use((e: any, _q: any, r: any, _n: any) => { r.status(500).json({ error: String(e?.message) }); });
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    }, 120000);
    beforeEach(async () => { process.env.GOOGLE_AUTH_ENABLED = 'true'; await semear(); }, 30000);
    afterAll(async () => { srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); rede?.restaurar(); await db?.$disconnect(); });

    describe('conta nova', () => {
        it('cadastro: cria um usuário, um cliente e um vínculo, sem contrato, e já entra', async () => {
            const antes = await foto(), r = await cadastrar(); expect(r.s, r.x).toBe(200); expect(r.j).toMatchObject({ situacao: 'ENTROU', novo: true, user: { role: 'CLIENT', email: 'nova@exemplo.invalid' } });
            const u = await db.user.findUnique({ where: { email: 'nova@exemplo.invalid' }, include: { customers: true, externalIdentities: true } });
            expect(u.customers).toHaveLength(1); expect(u.customers[0]).toMatchObject({ phone: '5511955557777', contractTermsAccepted: true, source_detail: 'Google' }); expect(u.customers[0].cpf).toMatch(/^REG_/); expect(u.externalIdentities[0]).toMatchObject({ provider: 'GOOGLE', providerSubject: `pessoa-${ip}`, declaredCpf: CPF_NOVO });
            expect(await foto()).toEqual(antes); expect(await db.externalSignup.count()).toBe(0); expect((await pedir('/api/auth/me', undefined, { t: r.j.accessToken })).j.user.id).toBe(u.id);
            expect((await entrar()).j.situacao).toBe('ENTROU'); expect(evo.chamadas).toHaveLength(0);
            expect((await db.accessLog.findMany({ where: { userId: u.id } })).map((a: any) => a.method)).toEqual(['GOOGLE', 'GOOGLE']);
        });
        it('incompleto: nada é criado, o começo fica guardado sem CPF e continua depois', async () => {
            const e = await entrar(), antes = await db.user.count(); await pedir('/api/auth/google/cadastro/salvar', { pendente: e.j.pendente, name: 'Nome Guardado Aqui', phone: '11955557777', cpf: CPF_NOVO });
            const r = await pedir('/api/auth/google/cadastro/concluir', { pendente: e.j.pendente, ...DADOS, cpf: '' }); expect(r.s).toBe(400); expect(await db.user.count()).toBe(antes);
            expect(JSON.stringify(await db.externalSignup.findMany())).not.toContain(CPF_NOVO); expect((await entrar()).j).toMatchObject({ situacao: 'CADASTRO', nome: 'Nome Guardado Aqui', telefone: '5511955557777' });
        });
        it.each([['CPF', { cpf: CPF_ANTIGO }], ['telefone', { phone: '11955554321' }], ['telefone em outro formato', { phone: '(11) 95555-0002' }], ['telefone sem o nono dígito', { phone: '(11) 5555-4321' }]])('%s de outro cadastro: não liga, não cria, resposta neutra e um só aviso à equipe', async (_n, d) => {
            const u = await db.user.count(), c = await db.customer.count(), r = await cadastrar({}, d); expect([r.s, r.j.code]).toEqual([409, 'CONFERENCIA']); expect(r.j.error).not.toMatch(/CPF|telefone/i);
            expect(r.j.podeCorrigir).toBe(true); await cadastrar({}, d); expect([await db.user.count(), await db.customer.count(), await db.externalIdentity.count(), await db.notification.count()]).toEqual([u, c, 0, 1]);
        });
        it('e-mail que já está em um cadastro sem conta vai para conferência', async () => {
            await db.customer.update({ where: { id: 'c-antigo' }, data: { email: 'Nova@Exemplo.invalid' } }); expect((await entrar()).j.situacao).toBe('CONFERENCIA'); expect((await db.customer.findUnique({ where: { id: 'c-antigo' } })).userId).toBeNull();
        });
        it('dez envios ao mesmo tempo: um cadastro só', async () => {
            const e = await entrar(), rs = await Promise.all([...Array(10)].map((_, i) => pedir('/api/auth/google/cadastro/concluir', { pendente: e.j.pendente, ...DADOS }, { ip: `10.9.0.${i}` })));
            expect(await db.customer.count({ where: { email: 'nova@exemplo.invalid' } })).toBe(1); expect(await db.externalIdentity.count()).toBe(1); expect(rs.some(r => r.s === 200)).toBe(true); expect(rs.map(r => r.s).filter(s => ![200, 409, 429].includes(s))).toEqual([]);
        });
        it('concluir de novo, um depois do outro: entra na mesma conta, sem alerta à equipe', async () => { const e = await entrar(), c = () => pedir('/api/auth/google/cadastro/concluir', { pendente: e.j.pendente, ...DADOS }), a = await c(), b = await c(); expect([a.j.situacao, b.j.situacao]).toEqual(['ENTROU', 'ENTROU']); expect(b.j.user.id).toBe(a.j.user.id); expect(await db.externalSignup.count()).toBe(0); });
        it('CPF digitado não vira o CPF da ficha: não atrai o contrato de quem é dono dele', async () => { await cadastrar(); expect(await db.customer.count({ where: { cpf: CPF_NOVO } })).toBe(0); });
        it('CPF que só aparece em um pedido, com pontuação, também vai para conferência', async () => { await db.loanRequest.update({ where: { id: 'req-a' }, data: { cpf: '529.982.247-25' } }); expect((await cadastrar()).j.code).toBe('CONFERENCIA'); });
        it('errou e corrigiu: conclui na hora', async () => { expect((await cadastrar({}, { phone: '11955554321' })).j.podeCorrigir).toBe(true); expect((await cadastrar()).j.situacao).toBe('ENTROU'); });
        it('três coincidências: espera um dia, avisa na tela, e depois conclui normalmente', async () => {
            await cadastrar({}, { cpf: CPF_ANTIGO }); await cadastrar({}, { cpf: CPF_ANTIGO }); const x = await cadastrar({}, { cpf: CPF_ANTIGO }); expect(x.j.podeCorrigir).toBe(false); expect(x.j.error).toMatch(/24 horas/);
            const e = await entrar(); expect(e.j.situacao).toBe('CONFERENCIA'); expect(e.j.mensagem).toMatch(/24 horas/); await db.$executeRaw`UPDATE external_signups SET updated_at = now() - interval '25 hours'`; expect((await cadastrar()).j.situacao).toBe('ENTROU');
        });
        it('sem localização não cria conta pela metade', async () => { const r = await cadastrar({}, { latitude: undefined }); expect([r.s, r.j.code]).toEqual([403, 'LOCATION_REQUIRED']); expect(await db.user.count()).toBe(3); });
        it('indicação vale no cadastro com Google', async () => {
            await db.customer.update({ where: { id: 'c-outro' }, data: { referralCode: 'AMIGO1', email: '', phone: '' } }); await cadastrar({}, { referralCode: 'amigo1' }); expect(await db.referral.count({ where: { referrerCustomerId: 'c-outro' } })).toBe(1);
        });
    });

    describe('token e desafio', () => {
        it.each([['assinado por outra chave', {}, { chave: outras }], ['vencido', {}, { exp: -3600 }], ['de outro aplicativo', {}, { aud: 'outro.apps.googleusercontent.com' }], ['de outro emissor', {}, { iss: 'https://falso.invalid' }], ['sem nonce', { nonce: undefined }, {}]])('token %s é recusado', async (_n, p, o) => {
            const r = await pedir('/api/auth/google/entrar', { ...(await prova(p, 'ENTRAR', undefined, o)), ...GPS }); expect([r.s, r.j.code]).toEqual([401, 'GOOGLE_INVALIDO']); expect(await db.externalSignup.count()).toBe(0);
        });
        it('token inventado ou vazio é recusado', async () => {
            const d = await desafio(); for (const credential of ['', 'a.b.c', null, 'x'.repeat(9000), { a: 1 }]) expect((await pedir('/api/auth/google/entrar', { credential, desafio: d.desafio, verificador: d.verificador, ...GPS })).s).toBe(401);
        });
        it('nonce de outra tentativa, verificador trocado, desafio vencido ou de outra finalidade são recusados', async () => {
            const a = await desafio(), b = await desafio(), v = await desafio('ATIVAR'), t = await desafio(); await db.externalAuthChallenge.update({ where: { id: t.desafio }, data: { expiresAt: new Date(Date.now() - 1000) } });
            for (const c of [{ credential: token(a.nonce), desafio: b.desafio, verificador: b.verificador }, { credential: token(a.nonce), desafio: a.desafio, verificador: b.verificador }, { credential: token(a.nonce), desafio: a.desafio }, { credential: token(v.nonce), desafio: v.desafio, verificador: v.verificador }, { credential: token(t.nonce), desafio: t.desafio, verificador: t.verificador }]) expect((await pedir('/api/auth/google/entrar', { ...c, ...GPS })).j.code).toBe('DESAFIO_INVALIDO');
        });
        it('repetição: o mesmo pedido só passa uma vez, mesmo junto', async () => {
            const c = { ...(await prova()), ...GPS }, rs = await Promise.all([...Array(6)].map(() => pedir('/api/auth/google/entrar', c))); expect(rs.filter(r => r.s === 200)).toHaveLength(1); expect((await pedir('/api/auth/google/entrar', c)).j.code).toBe('DESAFIO_INVALIDO');
        });
        it('pedido vindo de outro site, sem origem ou como formulário é recusado', async () => {
            const c = { ...(await prova()), ...GPS }; for (const origem of ['https://site-falso.invalid', null, 'null']) expect((await pedir('/api/auth/google/entrar', c, { origem })).j.code).toBe('ORIGEM');
            const f = await fetch(`${base}/api/auth/google/entrar`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: ORIGEM }, body: new URLSearchParams(c as any) }); expect(f.status).toBe(403);
        });
        it('e-mail não verificado não entra', async () => { for (const email_verified of [false, 'true', undefined]) expect((await entrar({ email_verified })).j.code).toBe('EMAIL_NAO_VERIFICADO'); });
        it('Google fora do ar: 503 e o login com senha continua', async () => {
            const { conferidor } = require('../../services/googleIdentidade'), guardado = conferidor.cliente, c = { ...(await prova()), ...GPS }; conferidor.cliente = new OAuth2Client();
            const r = await pedir('/api/auth/google/entrar', c); conferidor.cliente = guardado; expect([r.s, r.j.code], r.x).toEqual([503, 'GOOGLE_INDISPONIVEL']);
            expect((await pedir('/api/auth/login', { identifier: 'titular@exemplo.invalid', password: 'ficticia-antiga-1', ...GPS })).s).toBe(200);
        });
        it('desligado: a configuração avisa, nada entra e o login com senha segue', async () => {
            process.env.GOOGLE_AUTH_ENABLED = 'false'; expect((await pedir('/api/auth/google/config')).j).toMatchObject({ modo: 'desligado', clientId: null }); expect((await pedir('/api/auth/google/desafio', { finalidade: 'ENTRAR' })).s).toBe(503);
            expect((await pedir('/api/auth/login', { identifier: 'titular@exemplo.invalid', password: 'ficticia-antiga-1', ...GPS })).s).toBe(200);
        });
        it('limite de tentativas por endereço', async () => { let u = 0; for (let i = 0; i < 105; i++) u = (await pedir('/api/auth/google/entrar', {}, { ip: '10.200.0.1' })).s; expect(u).toBe(429); });
        it('a prova intermediária não serve de sessão', async () => { const e = await entrar(); expect((await pedir('/api/auth/me', undefined, { t: e.j.pendente })).s).toBe(401); });
        it('papel e identificadores mandados pelo navegador são ignorados', async () => {
            const r = await cadastrar({}, { role: 'ADMIN', userId: 'adm', customerId: 'c-antigo', isPartner: true }); expect(r.j.user.role).toBe('CLIENT'); expect((await db.customer.findUnique({ where: { id: 'c-antigo' } })).userId).toBeNull();
        });
    });

    describe('conta tradicional que já existe', () => {
        const pend = async (p: any = { email: 'titular@exemplo.invalid', sub: 'sub-t' }) => (await entrar(p)).j;
        const ligar = (extra: any) => pedir('/api/auth/google/vincular-existente', { confirmo: true, password: 'ficticia-antiga-1', ...GPS, ...extra });
        it('mesmo e-mail não liga sozinho; liga com a senha e a confirmação', async () => {
            const e = await pend(); expect(e.situacao).toBe('CONTA_EXISTENTE'); expect(e.accessToken).toBeUndefined(); expect(await db.externalIdentity.count()).toBe(0);
            expect((await ligar({ pendente: e.pendente, password: 'errada' })).s).toBe(401); expect((await ligar({ pendente: e.pendente, confirmo: undefined })).s).toBe(400);
            const r = await ligar({ pendente: e.pendente }); expect(r.j, r.x).toMatchObject({ situacao: 'ENTROU', vinculado: true, user: { id: 'titular' } });
            expect(await db.auditLog.count({ where: { action: 'GOOGLE_VINCULADO', userId: 'titular' } })).toBe(1); expect((await pend()).user.id).toBe('titular');
            expect((await pedir('/api/auth/login', { identifier: 'titular@exemplo.invalid', password: 'ficticia-antiga-1', ...GPS })).s).toBe(200);
        });
        it('ficha migrada ligada só por e-mail aparece também para quem liga o Google', async () => { await db.customer.update({ where: { id: 'c-titular' }, data: { userId: null } }); await ligar({ pendente: (await pend()).pendente }); expect((await db.customer.findUnique({ where: { id: 'c-titular' } })).userId).toBe('titular'); });
        it('login com senha não toma a ficha que já é de outra pessoa', async () => { await db.customer.update({ where: { id: 'c-outro' }, data: { email: 'titular@exemplo.invalid' } }); await db.customer.delete({ where: { id: 'c-titular' } }); expect((await pedir('/api/auth/login', { identifier: 'titular@exemplo.invalid', password: 'ficticia-antiga-1', ...GPS })).s).toBe(200); expect((await db.customer.findUnique({ where: { id: 'c-outro' } })).userId).toBe('outro'); expect(await db.customer.count({ where: { userId: 'titular' } })).toBe(1); });
        it('o e-mail do Google pode mudar: quem vale é o identificador', async () => { await ligar({ pendente: (await pend()).pendente }); expect((await entrar({ sub: 'sub-t', email: 'outro@exemplo.invalid' })).j.user.id).toBe('titular'); });
        it('administrador não entra nem vincula', async () => {
            const p = { email: 'adm@exemplo.invalid', sub: 'sub-adm' }; expect((await entrar(p)).s).toBe(403);
            await db.externalIdentity.create({ data: { userId: 'adm', providerSubject: 'sub-adm', providerEmail: p.email } }); const f = await entrar(p); expect(f.s).toBe(403); expect(f.j.accessToken).toBeUndefined();
        });
        it('cliente bloqueado continua bloqueado', async () => {
            await db.externalIdentity.create({ data: { userId: 'titular', providerSubject: 'sub-t', providerEmail: 'titular@exemplo.invalid' } }); await db.customer.update({ where: { id: 'c-titular' }, data: { status: 'BLOCKED' } }); expect((await entrar({ sub: 'sub-t' })).s).toBe(403);
            await db.customer.update({ where: { id: 'c-titular' }, data: { status: 'ACTIVE' } }); await db.securityBlock.create({ data: { userId: 'titular', blockType: 'MANUAL', blockReason: 'teste' } }); expect((await entrar({ sub: 'sub-t' })).s).toBe(403);
            await db.securityBlock.updateMany({ data: { isResolved: true } }); expect((await entrar({ sub: 'sub-t' })).s).toBe(200);
        });
        it('sem localização não abre sessão', async () => { await db.externalIdentity.create({ data: { userId: 'titular', providerSubject: 'sub-t', providerEmail: 'titular@exemplo.invalid' } }); const r = await entrar({ sub: 'sub-t' }, {}); expect([r.s, r.j.code]).toEqual([403, 'LOCATION_REQUIRED']); });
    });

    describe('segurança da conta', () => {
        const senha = 'ficticia-antiga-1', sessao = async (id = 'titular') => (await pedir('/api/auth/login', { identifier: `${id}@exemplo.invalid`, password: senha, ...GPS })).j.accessToken;
        const minha = async (t: string) => (await pedir('/api/auth/google/minha-conta', undefined, { t })).j;
        const vincular = async (t: string, p: any, password = senha) => pedir('/api/auth/google/vincular', { ...(await prova(p, 'VINCULAR', t)), password }, { t });
        const criarSenha = async (t: string, p: any, newPassword: string) => pedir('/api/auth/google/senha', { ...(await prova(p, 'CONFIRMAR', t)), newPassword }, { t });
        const desvincular = (t: string, password: string) => pedir('/api/auth/google/desvincular', { password }, { t });
        it('vincula com a senha atual, desvincula com a senha, e uma conta Google só serve a um usuário', async () => {
            const t = await sessao(), o = await sessao('outro'), g = { sub: 'sub-x', email: 'qualquer@exemplo.invalid' };
            expect((await vincular(t, g, 'errada')).s).toBe(403); expect((await vincular(t, g)).s).toBe(200); expect(await minha(t)).toMatchObject({ vinculado: true, email: 'qu••••••@exemplo.invalid', temSenha: true });
            expect((await vincular(o, g)).j.code).toBe('JA_VINCULADA'); expect((await vincular(t, { ...g, sub: 'sub-y' })).j.code).toBe('JA_VINCULADA');
            expect((await desvincular(t, 'errada')).s).toBe(403); expect((await desvincular(t, senha)).s).toBe(200); expect(await db.externalIdentity.count()).toBe(0);
        });
        it('desafio de vínculo de uma pessoa não serve para outra, nem sem sessão', async () => {
            const t = await sessao(), o = await sessao('outro'), c = await prova({ sub: 'sub-z' }, 'VINCULAR', t); expect((await pedir('/api/auth/google/vincular', { ...c, password: senha }, { t: o })).j.code).toBe('DESAFIO_INVALIDO');
            expect((await pedir('/api/auth/google/vincular', { ...c, password: senha })).s).toBe(401); expect((await pedir('/api/auth/google/desafio', { finalidade: 'VINCULAR' })).s).toBe(401);
        });
        it('conta só com Google: não desvincula sem senha; cria a senha com a mesma conta Google; depois entra dos dois jeitos', async () => {
            const t = (await cadastrar()).j.accessToken; expect((await minha(t)).temSenha).toBe(false); expect((await desvincular(t, '')).j.code).toBe('SEM_SENHA');
            const guardada = (await db.user.findUnique({ where: { email: 'nova@exemplo.invalid' } })).password; for (const p of ['', 'google', guardada]) expect([400, 401]).toContain((await pedir('/api/auth/login', { identifier: 'nova@exemplo.invalid', password: p, ...GPS })).s);
            expect((await criarSenha(t, { sub: 'outra' }, 'ficticia-nova-1')).j.code).toBe('OUTRA_CONTA'); expect((await criarSenha(t, {}, 'ficticia-nova-1')).s).toBe(200); expect((await criarSenha(t, {}, 'senha-nova-9')).j.code).toBe('TEM_SENHA');
            expect((await pedir('/api/auth/login', { identifier: 'nova@exemplo.invalid', password: 'ficticia-nova-1', ...GPS })).s).toBe(200); expect((await entrar()).j.situacao).toBe('ENTROU'); expect((await desvincular(t, 'ficticia-nova-1')).s).toBe(200);
        });
        it('"Esqueci minha senha" funciona para conta criada com Google', async () => {
            await cadastrar(); const { requestPasswordReset, resetPassword } = require('../../services/passwordReset'); let link = ''; expect(await requestPasswordReset('nova@exemplo.invalid', db, { sendPasswordReset: async (_e: string, _n: string, t: string) => { link = t; return true; } })).toBe(true);
            await resetPassword(link, 'ficticia-nova-2', db); expect((await pedir('/api/auth/login', { identifier: 'nova@exemplo.invalid', password: 'ficticia-nova-2', ...GPS })).s).toBe(200); expect((await entrar()).j.situacao).toBe('ENTROU');
        });
        it('trocar a senha exige a atual; a rota antiga não troca mais', async () => {
            const t = await sessao(), trocar = (oldPassword: string, newPassword: string) => pedir('/api/auth/change-password', { oldPassword, newPassword }, { t, metodo: 'PUT' }); expect((await trocar('errada', 'nova-senha')).s).toBe(400); expect((await trocar(senha, '1')).s).toBe(400);
            expect((await pedir('/api/auth/update-password', { password: 'ficticia-invadida' }, { t, metodo: 'PUT' })).s).toBe(410); expect(await sessao()).toBeTruthy(); expect((await trocar(senha, 'nova-senha')).s).toBe(200); expect(await sessao()).toBeUndefined();
        });
        it('excluir a conta apaga o vínculo', async () => { await db.user.create({ data: { id: 'sai', name: 'x', email: 'sai@exemplo.invalid', password: 'x' } }); await db.externalIdentity.create({ data: { userId: 'sai', providerSubject: 's', providerEmail: 'x' } }); await db.user.delete({ where: { id: 'sai' } }); expect(await db.externalIdentity.count()).toBe(0); });
    });

    describe('cadastro e login tradicionais', () => {
        it('cadastro com senha, repetido e entrada continuam iguais', async () => {
            const b = { email: 'Tradicional@exemplo.invalid', password: 'ficticia-1234', name: 'Conta Tradicional' }; expect((await pedir('/api/auth/register', b)).s).toBe(201); expect((await pedir('/api/auth/register', b)).s).toBe(400);
            expect((await pedir('/api/auth/login', { identifier: b.email, password: b.password, ...GPS })).s).toBe(200); expect((await pedir('/api/auth/login', { identifier: b.email, password: 'x', ...GPS })).s).toBe(401); expect(await db.customer.count({ where: { email: 'tradicional@exemplo.invalid' } })).toBe(1);
        });
    });

    describe('cliente antigo', () => {
        const ID = { phoneLast4: '4321', cpf: CPF_ANTIGO, acceptTerms: true, ...GPS }, ativar = async (t: string, d: any = {}, p: any = { sub: 'sub-a', email: 'antiga@exemplo.invalid' }) => pedir('/api/activation/google', { token: t, ...ID, ...(await prova(p, 'ATIVAR')), ...d });
        const dono = async () => (await db.customer.findUnique({ where: { id: 'c-antigo' } })).userId;
        it('ativa no cadastro que já existe: contratos, parcelas e histórico iguais, sem duplicar', async () => {
            const antes = await foto(), n = await db.customer.count(), t = await convite(), r = await ativar(t); expect(r.s, r.x).toBe(201); expect(r.j.accessToken).toBeTruthy();
            const c = await db.customer.findUnique({ where: { id: 'c-antigo' }, include: { loans: true } }); expect(c).toMatchObject({ userId: r.j.user.id, email: 'antiga@exemplo.invalid', activationStatus: 'CONTA_ATIVA', cpf: CPF_ANTIGO }); expect(c.loans.map((l: any) => l.id).sort()).toEqual(['loan-a', 'loan-q']);
            expect(await foto()).toEqual(antes); expect(await db.customer.count()).toBe(n); expect((await entrar({ sub: 'sub-a', email: 'antiga@exemplo.invalid' })).j.user.id).toBe(r.j.user.id); expect((await ativar(t)).s).toBe(404); expect(evo.chamadas).toHaveLength(0);
        });
        it('só o Google não basta: telefone ou CPF errado contam tentativa e travam o convite', async () => {
            const t = await convite(); for (let i = 4; i >= 0; i--) expect((await ativar(t, i % 2 ? { phoneLast4: '0000' } : { cpf: CPF_NOVO })).j.attemptsLeft).toBe(i); expect((await ativar(t)).s).toBe(404); expect(await dono()).toBeNull();
        });
        it('conta Google ou e-mail de outra pessoa não ativa, e o convite continua valendo', async () => {
            const t = await convite(); expect((await ativar(t, {}, { sub: 's', email: 'titular@exemplo.invalid' })).j.code).toBe('EMAIL_IN_USE'); await db.externalIdentity.create({ data: { userId: 'outro', providerSubject: 'sub-o', providerEmail: 'x' } });
            expect((await ativar(t, {}, { sub: 'sub-o', email: 'livre@exemplo.invalid' })).s).toBe(409); expect((await ativar(t)).s).toBe(201);
        });
        it('cliente bloqueado não ativa, nem com Google nem com senha', async () => { const t = await convite(); await db.customer.update({ where: { id: 'c-antigo' }, data: { status: 'BLOCKED' } }); expect((await ativar(t)).s).toBe(403); expect((await pedir('/api/activation/complete', { token: t, ...ID, email: 'x@exemplo.invalid', password: 'ficticia-forte-1' })).s).toBe(403); expect(await dono()).toBeNull(); });
        it('sem aceite, com desafio de outra finalidade ou convite vencido não ativa', async () => {
            const t = await convite(); expect((await ativar(t, { acceptTerms: false })).s).toBe(400); expect((await pedir('/api/activation/google', { token: t, ...ID, ...(await prova({ sub: 'sub-a' }, 'ENTRAR')) })).j.code).toBe('DESAFIO_INVALIDO');
            await db.activationInvite.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } }); expect((await ativar(t)).s).toBe(404); expect(await dono()).toBeNull();
        });
        it('duas ativações ao mesmo tempo: uma conta', async () => { const t = await convite(), rs = await Promise.all([ativar(t), ativar(t, {}, { sub: 'sub-b', email: 'outra@exemplo.invalid' })]); expect(rs.filter(r => r.s === 201)).toHaveLength(1); expect(await db.externalIdentity.count()).toBe(1); expect(await db.user.count()).toBe(4); });
        it('a ativação com senha continua igual', async () => {
            const t = await convite(), b = { token: t, ...ID, email: 'com.senha@exemplo.invalid', password: 'ficticia-forte-1', name: 'Nome Completo' }, com = (x: any) => pedir('/api/activation/complete', x); expect((await com({ ...b, password: 'curta' })).s).toBe(400); expect((await com(b)).s).toBe(201);
            expect((await pedir('/api/auth/login', { identifier: b.email, password: b.password, ...GPS })).s).toBe(200); expect((await com(b)).s).toBe(404);
        });
        it('sem localização a conta é ativada e a pessoa entra depois', async () => { const r = await ativar(await convite(), { latitude: undefined }); expect(r.s).toBe(201); expect(r.j.accessToken).toBeUndefined(); expect(await dono()).toBeTruthy(); });
    });

    it('ficha administrativa mostra o método e o e-mail mascarado, sem identificador técnico', async () => {
        const t = jwt.sign({ id: 'adm' }, process.env.JWT_SECRET!), r = await cadastrar(), c = await db.customer.findFirst({ where: { email: 'nova@exemplo.invalid' } }), f = await pedir(`/api/customers/${c.id}/overview`, undefined, { t });
        expect(f.j.acesso).toMatchObject({ conta: true, senha: false, completo: true, cpfInformado: '***.982.***-25', google: { email: 'no••@exemplo.invalid', emailVerificado: true } }); expect(f.x).not.toMatch(/pessoa-\d|!google/);
        expect((await pedir('/api/customers/c-antigo/overview', undefined, { t })).j.acesso).toMatchObject({ conta: false, google: null }); expect((await pedir(`/api/customers/${c.id}/overview`, undefined, { t: r.j.accessToken })).s).toBe(403);
    });
    it('nada de token, verificador ou nonce em claro no log, na trilha e no banco', async () => {
        const l: any[] = [], esp = (['log', 'warn', 'error'] as const).map(n => vi.spyOn(console, n).mockImplementation((...a) => { l.push(a); })), d = await desafio(), c = { credential: token(d.nonce), desafio: d.desafio, verificador: d.verificador, ...GPS };
        await pedir('/api/auth/google/entrar', c); await pedir('/api/auth/google/entrar', c); esp.forEach(x => x.mockRestore()); const tudo = JSON.stringify([l, await db.auditLog.findMany(), await db.externalAuthChallenge.findMany(), await db.externalSignup.findMany()]); for (const s of [c.credential, c.verificador, d.nonce]) expect(tudo).not.toContain(s);
    });
});
