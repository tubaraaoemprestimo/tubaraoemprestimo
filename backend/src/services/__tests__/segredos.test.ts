import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { exigirSegredos, problemasDosSegredos, segredo, situacaoDoSegredo } from '../segredos';

vi.mock('../prisma', () => ({ prisma: { user: { findUnique: async () => ({ id: 'adm', email: 'a@exemplo.invalid', name: 'x', role: 'ADMIN' }) }, auditLog: { create: async () => ({}) } } }));
const BOM = 'valor-ficticio-de-teste-0123456789-abcdef', OUTRO = 'outro-valor-ficticio-0123456789-abcdefgh';
let antes: any; beforeEach(() => { antes = { ...process.env }; }); afterEach(() => { process.env = antes; vi.restoreAllMocks(); });

describe('Segredos de sessão', () => {
    it('ausente, vazio, só espaços e textos de exemplo não servem; próprio serve', () => {
        expect([undefined, '', '   ', 'default-secret', ' Default-Secret ', 'default-refresh-secret', 'trocar-por-chave-secreta-longa-e-aleatoria', BOM].map(situacaoDoSegredo)).toEqual(['ausente', 'vazio', 'vazio', 'valor de exemplo', 'valor de exemplo', 'valor de exemplo', 'valor de exemplo', 'ok']);
    });
    it('o arranque para com qualquer um dos dois faltando, em qualquer NODE_ENV, sem escrever o valor', () => {
        for (const NODE_ENV of ['production', 'development', '']) for (const e of [{ JWT_REFRESH_SECRET: OUTRO }, { JWT_SECRET: BOM }, { JWT_SECRET: 'default-secret', JWT_REFRESH_SECRET: OUTRO }, { JWT_SECRET: BOM, JWT_REFRESH_SECRET: 'default-refresh-secret' }, { JWT_SECRET: '', JWT_REFRESH_SECRET: OUTRO }]) {
            process.env = { NODE_ENV, ...e } as any; const texto: string[] = []; vi.spyOn(console, 'error').mockImplementation((...a) => { texto.push(a.join(' ')); }); const sair = vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('saiu'); }) as any);
            expect(() => exigirSegredos()).toThrow('saiu'); expect(sair).toHaveBeenCalledWith(1); expect(texto.join()).toMatch(/JWT_(REFRESH_)?SECRET: (ausente|vazio|valor de exemplo)/); for (const v of Object.values(e)) if (v) expect(texto.join()).not.toContain(v); vi.restoreAllMocks();
        }
    });
    it('com os dois definidos, sobe; curto ou repetido só avisa', () => {
        const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {}); process.env = { JWT_SECRET: BOM, JWT_REFRESH_SECRET: OUTRO }; exigirSegredos(); expect(aviso).not.toHaveBeenCalled(); expect(problemasDosSegredos()).toEqual([]);
        process.env = { JWT_SECRET: 'curto-1', JWT_REFRESH_SECRET: 'curto-1' }; exigirSegredos(); expect(aviso).toHaveBeenCalledTimes(2);
    });
    it('sem segredo, sessão assinada com o antigo valor padrão é recusada e nenhuma nova é emitida', async () => {
        delete process.env.JWT_SECRET; delete process.env.JWT_REFRESH_SECRET; const { authenticate, optionalAuth, generateAccessToken, generateRefreshToken } = await import('../../middleware/auth');
        const req: any = { headers: { authorization: `Bearer ${jwt.sign({ id: 'adm', role: 'ADMIN' }, 'default-secret')}` } }, res: any = { status(s: number) { this.s = s; return this; }, json(j: any) { this.j = j; } }, segue = vi.fn();
        await authenticate(req, res, segue); expect([res.s, segue.mock.calls.length, req.user]).toEqual([401, 0, undefined]); await optionalAuth(req, res, segue); expect(req.user).toBeUndefined();
        expect(() => generateAccessToken({ id: 'adm' } as any)).toThrow(/JWT_SECRET: ausente/); expect(() => generateRefreshToken({ id: 'adm' } as any)).toThrow(/JWT_REFRESH_SECRET: ausente/); expect(() => segredo('JWT_SECRET')).toThrow();
    });
});
