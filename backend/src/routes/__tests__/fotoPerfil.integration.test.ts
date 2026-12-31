// Foto de perfil com as rotas reais, PostgreSQL local descartável (teste_*) e pasta temporária. A foto do Google é simulada; os comprovantes são assinados aqui e conferidos pela biblioteca oficial.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { generateKeyPairSync } from 'crypto';
import fs from 'fs';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { PrismaClient } from '@prisma/client';
import { OAuth2Client } from 'google-auth-library';
import { limpar } from '../../services/operacao360/__tests__/cenario';
import { bloquearRede, exigirBancoDescartavel, ligar, URL_TESTE, variaveisDeTeste } from '../../services/operacao360/__tests__/ambiente';

vi.setConfig({ testTimeout: 60000 }); vi.useFakeTimers({ toFake: ['Date'] });
const CLIENTE = '473035787766-teste.apps.googleusercontent.com', GPS = { latitude: -15.79, longitude: -47.88, accuracy: 10 }, UUID = /^[0-9a-f]{8}-/, chaves = generateKeyPairSync('rsa', { modulusLength: 2048 });
const cor = (r: number, g: number, b: number, w = 600, h = 400, f: 'jpeg' | 'png' | 'webp' = 'jpeg') => sharp({ create: { width: w, height: h, channels: 3, background: { r, g, b } } }).toFormat(f).toBuffer();
const tom = async (b: Buffer) => { const { dominant: d } = await sharp(b).stats(); return d.r > 180 && d.g < 90 ? 'vermelho' : d.g > 120 && d.r < 90 ? 'verde' : d.b > 180 && d.r < 90 ? 'azul' : `${d.r},${d.g},${d.b}`; };

describe.skipIf(!URL_TESTE)('Foto de perfil — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', rede: any, pasta = '', foto: any, n = 0, pedidosGoogle: string[] = [];
    const cab = (t?: string) => ({ origin: 'https://www.tubaraoemprestimo.com.br', 'cf-connecting-ip': `10.1.0.${n % 250}`, ...(t && { authorization: `Bearer ${t}` }) });
    const pedir = async (rota: string, corpo?: any, t?: string, metodo?: string) => { const r = await fetch(base + rota, { method: metodo || (corpo === undefined ? 'GET' : 'POST'), headers: { 'content-type': 'application/json', ...cab(t) }, ...(corpo !== undefined && { body: JSON.stringify(corpo) }) }); const b = Buffer.from(await r.arrayBuffer()); let j: any = null; try { j = JSON.parse(b.toString()); } catch { /* imagem */ } return { s: r.status, b, j, h: r.headers }; };
    const enviar = async (t: string | undefined, dados: Buffer, nome = 'foto.jpg', tipo = 'image/jpeg', campo = 'foto') => { const f = new FormData(); f.append(campo, new Blob([new Uint8Array(dados)], { type: tipo }), nome); const r = await fetch(`${base}/api/auth/foto`, { method: 'POST', headers: cab(t) as any, body: f }); return { s: r.status, j: await r.json() }; };
    const sessao = (id: string) => jwt.sign({ id, email: `${id}@exemplo.invalid`, name: id, role: 'X' }, process.env.JWT_SECRET!);
    const ref = async (id: string) => (await db.user.findUnique({ where: { id } })).avatarUrl, arquivos = () => (fs.existsSync(pasta) ? fs.readdirSync(pasta).length : 0);
    const prova = async (finalidade: string, p: any = {}, t?: string) => { const d = (await pedir('/api/auth/google/desafio', { finalidade }, t)).j; return { credential: jwt.sign({ sub: `g-${n}`, email: 'nova@exemplo.invalid', email_verified: true, name: 'Pessoa Fictícia', nonce: d.nonce, ...p }, chaves.privateKey, { algorithm: 'RS256', keyid: 'k1', audience: CLIENTE, issuer: 'https://accounts.google.com', expiresIn: 3600 }), desafio: d.desafio, verificador: d.verificador }; };
    const FOTO_GOOGLE = 'https://lh3.googleusercontent.com/a/ficticia=s96-c';

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); variaveisDeTeste('http://127.0.0.1:9'); pasta = path.join(os.tmpdir(), `fotos-teste-${process.pid}`); Object.assign(process.env, { GOOGLE_CLIENT_ID: CLIENTE, GOOGLE_AUTH_ENABLED: 'true', FOTOS_PERFIL_DIR: pasta });
        for (const k of ['ADMIN_EMAIL', 'SMTP_USER', 'SMTP_PASS', 'RESEND_API_KEY', 'LOGIN_REQUIRE_LOCATION']) delete process.env[k];
        db = new PrismaClient(); (globalThis as any).prisma = db; foto = require('../../services/fotoPerfil');
        const oficial: any = new OAuth2Client(); oficial.getFederatedSignonCertsAsync = async () => ({ certs: { k1: chaves.publicKey.export({ type: 'spki', format: 'pem' }) }, format: 'PEM' }); require('../../services/googleIdentidade').conferidor.cliente = oficial;
        const a = express(); a.use(express.json({ limit: '30mb' }));
        a.use('/api/auth/google', require('../googleAuth').googleAuthRouter); a.use('/api/auth/foto', require('../fotoPerfil').fotoPerfilRouter); a.use('/api/auth', require('../auth').authRouter); a.use('/api/customers', require('../customers').customersRouter); a.use('/api/operacao', require('../operacao').operacaoRouter);
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    }, 120000);
    beforeEach(async () => {
        n++; vi.setSystemTime(Date.now() + 20 * 60_000); // cada teste em outra janela do limite de trocas
        await limpar(db); fs.rmSync(pasta, { recursive: true, force: true }); ligar('OPERACAO_360', 'CLIENTE_360_PAINEL', 'PROMESSAS_PAGAMENTO'); pedidosGoogle = [];
        foto.buscador.buscar = async (u: string) => { pedidosGoogle.push(u); return new Response(new Uint8Array(await cor(0, 0, 255, 300, 300)), { headers: { 'content-type': 'image/jpeg' } }); };
        const senha = await require('bcryptjs').hash('senha-ficticia', 4);
        for (const [id, role] of [['adm', 'ADMIN'], ['ana', 'CLIENT'], ['bia', 'CLIENT']]) await db.user.create({ data: { id, name: 'Maria Fictícia', email: `${id}@exemplo.invalid`, password: senha, role, phone: '5511955550001' } });
        for (const id of ['ana', 'bia']) await db.customer.create({ data: { id: `c-${id}`, userId: id, name: 'Maria Fictícia', cpf: id === 'ana' ? '99900011122' : '99900022233', email: `${id}@exemplo.invalid`, phone: '5511955550001', profilePic: 'https://exemplo.invalid/whatsapp.jpg' } });
        await db.customer.create({ data: { id: 'c-antigo', name: 'Maria Fictícia', cpf: '99900033344', email: 'ana@exemplo.invalid ', phone: '5511955550001', isLegacy: true } });
    }, 30000);
    afterAll(async () => { srv?.closeAllConnections(); srv?.close(); rede?.restaurar(); fs.rmSync(pasta, { recursive: true, force: true }); await db?.$disconnect(); });

    it('envio: duas versões quadradas, sem EXIF nem GPS, referência privada e resposta pequena', async () => {
        const original = await sharp(await cor(255, 0, 0, 1600, 1200)).withExif({ IFD0: { Artist: 'Pessoa' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '15/1 47/1 0/1' } }).jpeg().toBuffer(); expect((await sharp(original).metadata()).exif).toBeTruthy();
        const r = await enviar(sessao('ana'), original); expect(r).toMatchObject({ s: 200, j: { foto: expect.stringMatching(UUID) } }); expect(await ref('ana')).toBe(`avatar:${r.j.foto}`); expect(arquivos()).toBe(2);
        const p = await pedir('/api/auth/foto?t=p', undefined, sessao('ana')), g = await pedir('/api/auth/foto?t=g', undefined, sessao('ana')), mp = await sharp(p.b).metadata(), mg = await sharp(g.b).metadata();
        expect([mp.width, mp.height, mg.width, mg.height, mp.format]).toEqual([128, 128, 1024, 1024, 'webp']); expect(mg.exif).toBeUndefined(); expect(await tom(g.b)).toBe('vermelho'); expect(p.b.length).toBeLessThan(g.b.length); expect(g.h.get('cache-control')).toBe('private, no-store');
        const me = await pedir('/api/auth/me', undefined, sessao('ana')); expect(me.j.user.foto).toBe(r.j.foto); expect(me.j.user).not.toHaveProperty('avatarUrl');
        expect((await pedir('/api/auth/login', { identifier: 'ana@exemplo.invalid', password: 'senha-ficticia', ...GPS })).j.user).toMatchObject({ id: 'ana', foto: r.j.foto });
    });
    it('foto deitada pela câmera sai em pé e foto pequena não é aumentada', async () => {
        const topo = await sharp({ create: { width: 200, height: 200, channels: 3, background: 'red' } }).composite([{ input: await cor(0, 0, 255, 100, 200, 'png'), left: 0, top: 0 }]).jpeg().withMetadata({ orientation: 6 }).toBuffer();
        await enviar(sessao('ana'), topo); const g = (await pedir('/api/auth/foto?t=g', undefined, sessao('ana'))).b; expect((await sharp(g).metadata()).width).toBe(200);
        expect(await tom(await sharp(g).extract({ left: 0, top: 0, width: 200, height: 80 }).toBuffer())).toBe('azul'); expect(await tom(await sharp(g).extract({ left: 0, top: 120, width: 200, height: 80 }).toBuffer())).toBe('vermelho');
    });
    it('limite de trocas: a vigésima primeira em 15 minutos espera', async () => { for (let i = 0; i < 20; i++) await enviar(sessao('ana'), Buffer.from('x')); expect((await enviar(sessao('ana'), await cor(255, 0, 0))).s).toBe(429); expect((await enviar(sessao('bia'), await cor(255, 0, 0))).s).toBe(200); });
    it('arquivo que não é foto é recusado pelo conteúdo e a foto de antes continua', async () => {
        const antes = (await enviar(sessao('ana'), await cor(255, 0, 0))).j.foto, svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90"><script>alert(1)</script></svg>');
        for (const [d, s] of [[svg, 415], [Buffer.from('%PDF-1.4 nada'), 415], [Buffer.from('GIF89a'), 415], [(await cor(0, 255, 0)).subarray(0, 400), 415], [Buffer.alloc(8 * 1024 * 1024 + 10), 413]] as [Buffer, number][]) expect((await enviar(sessao('ana'), d)).s).toBe(s);
        expect((await enviar(sessao('ana'), await sharp({ create: { width: 7000, height: 7000, channels: 3, background: 'red' } }).png().toBuffer())).s).toBe(415); // bomba de pixels
        expect((await enviar(sessao('ana'), Buffer.alloc(0))).s).toBeGreaterThanOrEqual(400); expect(await ref('ana')).toBe(`avatar:${antes}`); expect(arquivos()).toBe(2);
    });
    it('trocar apaga a versão anterior; remover limpa tudo; dois envios juntos não deixam sobra', async () => {
        const a = (await enviar(sessao('ana'), await cor(255, 0, 0))).j.foto, b = (await enviar(sessao('ana'), await cor(0, 200, 0))).j.foto; expect(b).not.toBe(a); expect(fs.readdirSync(pasta).every(f => f.startsWith(b))).toBe(true); expect(await tom((await pedir('/api/auth/foto', undefined, sessao('ana'))).b)).toBe('verde');
        await Promise.all([1, 2, 3, 4].map(async i => enviar(sessao('ana'), await cor(255, 0, i)))); expect(arquivos()).toBe(2); expect(fs.existsSync(path.join(pasta, `${(await ref('ana')).slice(7)}-g.webp`))).toBe(true);
        expect((await pedir('/api/auth/foto', {}, sessao('ana'), 'DELETE')).j).toEqual({ foto: null }); expect([await ref('ana'), arquivos()]).toEqual([null, 0]); expect((await pedir('/api/auth/foto', undefined, sessao('ana'))).s).toBe(404);
    });
    it('disco com problema: a foto anterior vale, o erro é claro e lista e ficha continuam', async () => {
        const antes = (await enviar(sessao('ana'), await cor(255, 0, 0))).j.foto; process.env.FOTOS_PERFIL_DIR = path.join(pasta, `${antes}-p.webp`); // um arquivo no lugar da pasta
        try { expect(await enviar(sessao('ana'), await cor(0, 200, 0))).toMatchObject({ s: 503 }); expect(await ref('ana')).toBe(`avatar:${antes}`); expect((await pedir('/api/customers', undefined, sessao('adm'))).s).toBe(200); expect((await pedir('/api/operacao/clientes/c-ana/ficha', {}, sessao('adm'))).s).toBe(200); expect([404, 503]).toContain((await pedir('/api/customers/c-ana/foto', undefined, sessao('adm'))).s); }
        finally { process.env.FOTOS_PERFIL_DIR = pasta; }
        expect(await tom((await pedir('/api/auth/foto', undefined, sessao('ana'))).b)).toBe('vermelho');
    });
    it('ninguém lê nem altera a foto de outra pessoa; sem sessão não abre nada', async () => {
        const v = (await enviar(sessao('ana'), await cor(255, 0, 0))).j.foto; expect((await pedir('/api/auth/foto', undefined, sessao('bia'))).s).toBe(404);
        for (const r of ['/api/customers/c-ana/foto', '/api/customers/fotos', '/api/customers']) expect((await pedir(r, undefined, sessao('bia'))).s, r).toBe(403); expect((await pedir('/api/operacao/clientes/c-ana/foto', { t: 'g' }, sessao('bia'))).s).toBe(403);
        for (const r of ['/api/auth/foto', '/api/customers/c-ana/foto', `/api/auth/foto/${v}`, `/api/auth/foto/${v}-g.webp`]) expect((await pedir(r)).s, r).toBe(401); expect((await enviar(undefined, await cor(0, 200, 0))).s).toBe(401);
        await enviar(sessao('bia'), await cor(0, 200, 0)); expect(await ref('ana')).toBe(`avatar:${v}`); expect(await tom((await pedir('/api/auth/foto', undefined, sessao('ana'))).b)).toBe('vermelho');
    });
    it('administração: só pelo vínculo da conta, com nomes iguais; nada de foto do WhatsApp; antigo fica sem', async () => {
        await enviar(sessao('ana'), await cor(255, 0, 0)); await enviar(sessao('bia'), await cor(0, 200, 0)); const r = await pedir('/api/customers', undefined, sessao('adm')), por = Object.fromEntries(r.j.map((c: any) => [c.id, c.foto]));
        expect(por).toEqual({ 'c-ana': expect.stringMatching(UUID), 'c-bia': expect.stringMatching(UUID), 'c-antigo': null }); expect(r.b.toString()).not.toMatch(/avatar:|data:image|avatarUrl/); expect(por).toEqual({ 'c-antigo': null, ...(await pedir('/api/customers/fotos', undefined, sessao('adm'))).j });
        expect(await tom((await pedir('/api/customers/c-ana/foto?t=g', undefined, sessao('adm'))).b)).toBe('vermelho'); expect(await tom((await pedir('/api/customers/c-bia/foto', undefined, sessao('adm'))).b)).toBe('verde'); expect((await pedir('/api/customers/c-antigo/foto', undefined, sessao('adm'))).s).toBe(404); expect((await pedir('/api/customers/c-ana', undefined, sessao('adm'))).j.foto).toBe(por['c-ana']);
        await pedir('/api/auth/foto', {}, sessao('ana'), 'DELETE'); expect((await pedir('/api/customers/c-ana/foto?t=g', undefined, sessao('adm'))).s).toBe(404); expect((await pedir('/api/customers/fotos', undefined, sessao('adm'))).j).not.toHaveProperty('c-ana');
        for (const m of ['POST', 'PUT', 'DELETE']) expect((await pedir('/api/customers/c-bia/foto', {}, sessao('adm'), m)).s).toBe(404); // só consulta
    });
    it('Cliente 360: versão e imagem só com a permissão de cliente, e na conversa só com identidade confirmada', async () => {
        const v = (await enviar(sessao('ana'), await cor(255, 0, 0))).j.foto, ler = (r: string, c = {}) => pedir(`/api/operacao${r}`, c, sessao('adm'));
        expect((await ler('/clientes/c-ana/ficha')).j.ficha.cliente.foto).toBe(v); expect(await tom((await ler('/clientes/c-ana/foto', { t: 'g' })).b)).toBe('vermelho');
        await db.waConversation.create({ data: { id: 'conv', instance: 'whaileys:tubarao-botoes', remoteJid: 'x', phone: '5511955550001', mode: 'AI_ACTIVE' } });
        expect((await ler('/conversas/conv/foto')).s).toBe(404); const { comprovante } = (await ler('/conversas/conv/conferir', { clienteId: 'c-ana', cpfFinal: '1122' })).j; expect((await ler('/conversas/conv/foto', { comprovante })).s).toBe(200); expect((await ler('/conversas/conv/foto', { comprovante: `${comprovante}x` })).s).toBe(404);
        await db.waConversation.update({ where: { id: 'conv' }, data: { customerId: 'c-ana' } }); expect((await ler('/conversas/conv/foto')).s).toBe(200);
        ligar('OPERACAO_360', 'PROMESSAS_PAGAMENTO'); for (const r of ['/clientes/c-ana/foto', '/conversas/conv/foto']) expect((await ler(r)).s, r).toBe(403); expect((await ler('/clientes/c-ana/ficha')).j.ficha.cliente.foto).toBeNull();
    });
    it('foto antiga em Base64: abre reduzida, não aparece nas respostas e pode ser trocada', async () => {
        const antiga = `data:image/jpeg;base64,${(await cor(255, 0, 0, 2000, 1500)).toString('base64')}`; await db.user.update({ where: { id: 'ana' }, data: { avatarUrl: antiga } });
        const r = await pedir('/api/auth/me', undefined, sessao('ana')); expect(r.j.user.foto).toBe('legada'); expect(r.b.length).toBeLessThan(600); expect((await pedir('/api/customers/fotos', undefined, sessao('adm'))).j).toEqual({ 'c-ana': 'legada' });
        expect((await sharp((await pedir('/api/customers/c-ana/foto', undefined, sessao('adm'))).b).metadata()).width).toBe(128); expect(await ref('ana')).toBe(antiga); expect(arquivos()).toBe(0);
        await enviar(sessao('ana'), await cor(0, 200, 0)); expect(await tom((await pedir('/api/customers/c-ana/foto', undefined, sessao('adm'))).b)).toBe('verde');
        await db.user.update({ where: { id: 'ana' }, data: { avatarUrl: 'data:image/png;base64,AAAA' } }); expect((await pedir('/api/auth/foto', undefined, sessao('ana'))).s).toBe(404);
        await db.user.update({ where: { id: 'ana' }, data: { avatarUrl: 'https://exemplo.invalid/x.jpg' } }); expect((await pedir('/api/auth/me', undefined, sessao('ana'))).j.user.foto).toBeNull();
    });
    it('aplicativo antigo: Base64 passa pelo mesmo tratamento; endereço e caminho são recusados; os outros campos continuam', async () => {
        const b64 = `data:image/png;base64,${(await cor(0, 0, 255, 300, 300, 'png')).toString('base64')}`; expect((await pedir('/api/auth/me', { avatarUrl: b64, city: 'Brasília' }, sessao('ana'), 'PUT')).j).toEqual({ success: true }); expect(await ref('ana')).toMatch(/^avatar:/); expect((await db.user.findUnique({ where: { id: 'ana' } })).city).toBe('Brasília'); const boa = await ref('ana');
        for (const v of ['https://exemplo.invalid/x.jpg', '/uploads/2026-01-01/rg.jpg', 'avatar:../../etc/passwd', `avatar:${'0'.repeat(8)}-0000-0000-0000-000000000000`, { a: 1 }, 'data:image/svg+xml;base64,AAAA']) { expect((await pedir('/api/auth/me', { avatarUrl: v }, sessao('ana'), 'PUT')).s).toBe(400); expect((await pedir('/api/auth/avatar', { avatarUrl: v }, sessao('ana'), 'PUT')).s).toBe(400); }
        expect(await ref('ana')).toBe(boa); expect((await pedir('/api/auth/me', { state: 'DF' }, sessao('ana'), 'PUT')).s).toBe(200); expect(await ref('ana')).toBe(boa);
        // Telefone do cliente passa pela equipe: o atalho antigo é recusado inteiro, sem trocar a foto junto.
        expect((await pedir('/api/auth/me', { phone: '5511955559999', avatarUrl: b64 }, sessao('ana'), 'PUT')).s).toBe(409); expect(await ref('ana')).toBe(boa);
    });
    it('Google no cadastro: mostra a sugestão sem gravar nada, e o endereço não sai do servidor', async () => {
        const e = await pedir('/api/auth/google/entrar', { ...(await prova('ENTRAR', { picture: FOTO_GOOGLE })), ...GPS }); expect(e.j).toMatchObject({ situacao: 'CADASTRO', temFoto: true }); expect(e.b.toString()).not.toContain('googleusercontent'); expect(JSON.stringify(jwt.decode(e.j.pendente))).not.toContain('googleusercontent');
        const f = await pedir('/api/auth/google/cadastro/foto', { pendente: e.j.pendente, url: 'https://exemplo.invalid/outra.jpg' }); expect(f.s).toBe(200); expect(await tom(f.b)).toBe('azul'); expect(pedidosGoogle).toEqual(['https://lh3.googleusercontent.com/a/ficticia=s1024-c']); expect(arquivos()).toBe(0); expect(JSON.stringify(await db.externalSignup.findMany())).not.toContain('googleusercontent');
        const r = await pedir('/api/auth/google/cadastro/concluir', { pendente: e.j.pendente, name: 'Pessoa Fictícia', phone: '(11) 95555-7777', cpf: '52998224725', acceptTerms: true, foto: 'x', ...GPS }); expect(r.j).toMatchObject({ situacao: 'ENTROU', novo: true, user: { foto: null } }); expect((await pedir('/api/auth/google/cadastro/foto', { pendente: e.j.pendente })).s).toBe(404); // já usada
        expect((await enviar(r.j.accessToken, f.b, 'g.webp', 'image/webp')).s).toBe(200); await pedir('/api/auth/foto', {}, r.j.accessToken, 'DELETE');
        const volta = await pedir('/api/auth/google/entrar', { ...(await prova('ENTRAR', { picture: FOTO_GOOGLE })), ...GPS }); expect(volta.j).toMatchObject({ situacao: 'ENTROU', user: { foto: null } }); // removida não volta sozinha
    });
    it('Google sem foto, fora do ar, de outro endereço, com redirecionamento ou grande demais: segue sem foto', async () => {
        const entrar = async (p: any) => (await pedir('/api/auth/google/entrar', { ...(await prova('ENTRAR', p)), ...GPS })).j; expect((await entrar({})).temFoto).toBe(false);
        for (const picture of ['http://lh3.googleusercontent.com/a=s96-c', 'https://exemplo.invalid/a.jpg', 'https://lh3.googleusercontent.com.exemplo.invalid/a', 'https://127.0.0.1/a', 'https://lh3.googleusercontent.com:8443/a', 'https://a:b@lh3.googleusercontent.com/a']) expect((await entrar({ picture })).temFoto, picture).toBe(false);
        for (const falha of [async () => { throw new Error('fora'); }, async () => new Response('x', { status: 302 }), async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }), async () => new Response(new Uint8Array(9 * 1024 * 1024), { headers: { 'content-type': 'image/jpeg' } })]) { const { pendente } = await entrar({ picture: FOTO_GOOGLE }); foto.buscador.buscar = falha; expect((await pedir('/api/auth/google/cadastro/foto', { pendente })).s).toBe(404); }
    });
    it('Google no Perfil: exige a mesma conta ligada e prova nova; entrar com senha não muda a foto', async () => {
        await db.externalIdentity.create({ data: { userId: 'ana', provider: 'GOOGLE', providerSubject: `g-${n}`, providerEmail: 'ana@exemplo.invalid' } }); const t = sessao('ana'), p = await prova('CONFIRMAR', { picture: FOTO_GOOGLE }, t), r = await pedir('/api/auth/google/foto', p, t); expect(r.s).toBe(200); expect(await tom(r.b)).toBe('azul'); expect(await ref('ana')).toBeNull();
        expect((await pedir('/api/auth/google/foto', p, t)).s).toBe(401); expect((await pedir('/api/auth/google/foto', await prova('CONFIRMAR', { sub: 'outra', picture: FOTO_GOOGLE }, t), t)).j.code).toBe('OUTRA_CONTA'); expect((await pedir('/api/auth/google/foto', await prova('CONFIRMAR', { picture: FOTO_GOOGLE }, sessao('bia')), sessao('bia'))).j.code).toBe('OUTRA_CONTA'); expect((await pedir('/api/auth/google/foto', await prova('CONFIRMAR', {}, t), t)).s).toBe(404);
        const v = (await enviar(t, r.b, 'g.webp', 'image/webp')).j.foto; await pedir('/api/auth/google/desvincular', { password: 'senha-ficticia' }, t); expect(await ref('ana')).toBe(`avatar:${v}`); expect((await pedir('/api/auth/google/foto', await prova('CONFIRMAR', { picture: FOTO_GOOGLE }, t), t)).j.code).toBe('OUTRA_CONTA');
    });
});
