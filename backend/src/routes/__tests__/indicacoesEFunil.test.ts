import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';

/** Indicações trazem nome, e-mail e telefone; o funil traz receita. Só administração lê, cria ou altera. */
const banco = vi.hoisted(() => ({ chamadas: [] as string[], donos: [] as string[], onde: [] as any[] }));
const PAPEL: Record<string, string> = { adm: 'ADMIN', cli: 'CLIENT', outro: 'CLIENT', parceiro: 'PARTNER', minusculo: 'admin' };
vi.mock('../../services/prisma', () => {
    const f = (n: string, v: any) => async (a: any) => { banco.chamadas.push(n); return typeof v === 'function' ? v(a) : v; };
    const TODAS = [{ id: 'r-cli', referrerCustomerId: 'c-cli', referredName: 'Pessoa do titular', bonusAmount: 10 }, { id: 'r-outro', referrerCustomerId: 'c-outro', referredName: 'Pessoa de outra conta', bonusAmount: 99 }];
    return { prisma: {
        user: { findUnique: async ({ where }: any) => (PAPEL[where.id] ? { id: where.id, email: `${where.id}@exemplo.invalid`, name: 'x', role: PAPEL[where.id] } : null) },
        customer: { findMany: f('titular', ({ where }: any) => { banco.onde.push(where); return [{ id: `c-${where.userId}`, userId: where.userId, referralCode: `COD-${where.userId}`, referralPoints: 5 }]; }) },
        referral: { findMany: f('listar', ({ where }: any) => { banco.donos.push(where.referrerCustomerId); return TODAS.filter(r => !where.referrerCustomerId || r.referrerCustomerId === where.referrerCustomerId); }), create: f('criar', { id: 'r' }), update: f('alterar', {}) },
    } };
});
vi.mock('@prisma/client', () => ({ PrismaClient: class {
    funnelLead = { count: async () => { banco.chamadas.push('funil'); return 0; }, upsert: async () => ({ id: 'l' }) }; funnelPurchase = { count: async () => 0, aggregate: async () => ({ _sum: { amount: 0 } }) }; funnelEvent = { groupBy: async () => [], create: async () => ({ id: 'e' }) };
} }));

let srv: any, base = '';
beforeAll(async () => {
    process.env.JWT_SECRET = 'segredo-somente-de-teste';
    const [{ referralsRouter }, { funilRouter }] = await Promise.all([import('../referrals'), import('../funil')]);
    const a = express(); a.use(express.json()); a.use('/api/referrals', referralsRouter); a.use('/api/funil', funilRouter);
    srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
});
afterAll(() => srv?.close());
beforeEach(() => { banco.chamadas.length = 0; banco.donos.length = 0; banco.onde.length = 0; });

const cracha = (id: string, o: jwt.SignOptions = { expiresIn: '1h' }, segredo = process.env.JWT_SECRET!) => `Bearer ${jwt.sign({ id, role: 'ADMIN' }, segredo, o)}`;
const pedir = async (autorizacao: string | null, m: string, u: string, corpo: any = { status: 'APPROVED', bonus_amount: 999 }) => {
    const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(autorizacao ? { authorization: autorizacao } : {}) }, body: m === 'GET' ? undefined : JSON.stringify(corpo) });
    return { s: r.status, j: await r.json() as any };
};
const ROTAS: [string, string][] = [['GET', '/api/referrals'], ['GET', '/api/referrals?customer_id=c-cli'], ['POST', '/api/referrals'], ['PUT', '/api/referrals/r1'], ['GET', '/api/funil/analytics']];

describe('Indicações e funil', () => {
    it('sem sessão, vencida, falsa ou de conta apagada: 401, sem tocar no banco', async () => {
        const ruins: [string, string | null][] = [['ausente', null], ['vencida', cracha('adm', { expiresIn: -10 })], ['assinatura falsa', cracha('adm', {}, 'outro')], ['conta apagada', cracha('sumiu')], ['malformada', 'Bearer x.y.z'], ['outro esquema', 'Basic YWRtOmFkbQ==']];
        for (const [m, u] of ROTAS) for (const [n, a] of ruins) expect((await pedir(a, m, u)).s, `${n} ${m} ${u}`).toBe(401);
        expect(banco.chamadas).toEqual([]);
    });
    it('cliente e perfil restrito: 403, mesmo com papel de administrador escrito no crachá', async () => {
        for (const [m, u] of ROTAS) for (const q of ['cli', 'parceiro', 'minusculo']) { const r = await pedir(cracha(q), m, u); expect(r.s, `${q} ${m} ${u}`).toBe(403); expect(Object.keys(r.j)).toEqual(['error']); }
        expect(banco.chamadas).toEqual([]);
    });
    it('administração continua usando', async () => {
        for (const [m, u] of ROTAS) expect([200, 201], `${m} ${u}`).toContain((await pedir(cracha('adm'), m, u)).s);
        expect(banco.chamadas).toEqual(['listar', 'listar', 'criar', 'alterar', 'funil']);
    });
    it('cada cliente consulta só as próprias indicações, e parâmetro na URL não troca o titular', async () => {
        const meu = await pedir(cracha('cli'), 'GET', '/api/referrals/my?customer_id=c-outro&referrer_customer_id=c-outro'), dele = await pedir(cracha('outro'), 'GET', '/api/referrals/my');
        expect([meu.s, meu.j.referralCode, meu.j.referrals.map((r: any) => r.id)]).toEqual([200, 'COD-cli', ['r-cli']]);
        expect([dele.s, dele.j.referralCode, dele.j.referrals.map((r: any) => r.id)]).toEqual([200, 'COD-outro', ['r-outro']]);
        expect(banco.donos).toEqual(['c-cli', 'c-outro']); expect((await pedir(null, 'GET', '/api/referrals/my')).s).toBe(401);
    });
    it('a página pública do funil continua registrando etapa sem login', async () => { expect((await pedir(null, 'POST', '/api/funil/track', { sessionId: 's', step: 1, eventType: 'STEP_VIEW' })).s).toBe(201); });
});
