import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';

/** Indicações trazem nome, e-mail e telefone; o funil traz receita. Só administração lê, cria ou altera. */
const banco = vi.hoisted(() => ({ chamadas: [] as string[] }));
vi.mock('../../services/prisma', () => {
    const f = (n: string, v: any) => async (a: any) => { banco.chamadas.push(n); return typeof v === 'function' ? v(a) : v; };
    return { prisma: { user: { findUnique: async ({ where }: any) => ({ id: where.id, email: 'x@exemplo.invalid', name: 'x', role: where.id === 'adm' ? 'ADMIN' : 'CLIENT' }) }, referral: { findMany: f('listar', []), create: f('criar', { id: 'r' }), update: f('alterar', {}) } } };
});
vi.mock('@prisma/client', () => ({ PrismaClient: class { funnelLead = { count: async () => { banco.chamadas.push('funil'); return 0; } }; funnelPurchase = { count: async () => 0, aggregate: async () => ({ _sum: { amount: 0 } }) }; funnelEvent = { groupBy: async () => [], create: async () => ({}) }; } }));

let srv: any, base = '';
beforeAll(async () => { process.env.JWT_SECRET = 'segredo-somente-de-teste'; const [{ referralsRouter }, { funilRouter }] = await Promise.all([import('../referrals'), import('../funil')]); const a = express(); a.use(express.json()); a.use('/api/referrals', referralsRouter); a.use('/api/funil', funilRouter); srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`; });
afterAll(() => srv?.close());
beforeEach(() => { banco.chamadas.length = 0; });
const pedir = async (quem: string | null, m: string, u: string) => (await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(quem ? { authorization: `Bearer ${jwt.sign({ id: quem }, process.env.JWT_SECRET!)}` } : {}) }, body: m === 'GET' ? undefined : JSON.stringify({ status: 'APPROVED', bonus_amount: 999 }) })).status;
const ROTAS: [string, string][] = [['GET', '/api/referrals'], ['POST', '/api/referrals'], ['PUT', '/api/referrals/r1'], ['GET', '/api/funil/analytics']];

describe('Indicações e funil', () => {
    it('sem sessão 401 e cliente 403, sem tocar no banco', async () => {
        for (const [m, u] of ROTAS) { expect(await pedir(null, m, u), `${m} ${u}`).toBe(401); expect(await pedir('cli', m, u), `${m} ${u}`).toBe(403); }
        expect(banco.chamadas).toEqual([]);
    });
    it('administração continua usando', async () => { for (const [m, u] of ROTAS) expect([200, 201], `${m} ${u}`).toContain(await pedir('adm', m, u)); expect(banco.chamadas).toEqual(['listar', 'criar', 'alterar', 'funil']); });
});
