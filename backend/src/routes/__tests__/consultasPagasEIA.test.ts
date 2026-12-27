import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';

/** Consulta de CPF e IA gastam crédito da empresa e tratam dado de terceiros: só administração, sem nada sensível no registro. */
const uso = vi.hoisted(() => ({ fora: [] as string[], banco: 0, falha: null as any, linhas: [] as string[], pasta: [] as string[] }));
const PAPEL: Record<string, string> = { adm: 'ADMIN', cli: 'CLIENT', parceiro: 'PARTNER' }, CPF = '52998224725';
vi.mock('../../services/prisma', () => ({ prisma: { user: { findUnique: async ({ where }: any) => (PAPEL[where.id] ? { id: where.id, email: 'x', name: 'x', role: PAPEL[where.id] } : null) }, aiChatbotConfig: { findFirst: async () => { uso.banco++; return { provider: 'gemini', geminiApiKey: 'chave-ficticia-ia' }; } } } }));
vi.mock('@prisma/client', () => ({ PrismaClient: class { trackFlowQuery = { findMany: async () => { uso.banco++; return []; }, findFirst: async () => { uso.banco++; return null; }, create: async () => { uso.banco++; return { id: 'q' }; } }; } }));
vi.mock('axios', () => { const f = async (url: string, o?: any) => { uso.fora.push(url); if (uso.falha) throw uso.falha; return { status: 200, headers: { 'content-type': 'image/png' }, data: /models\?key/.test(url) ? { models: [] } : /generateContent/.test(url) ? { candidates: [{ content: { parts: [{ text: 'legenda' }] } }] } : o?.responseType ? Buffer.from('x') : { success: true, data: {} } }; }; return { default: { get: f, post: (u: string, _b: any, o: any) => f(u, o) } }; });
vi.mock('../../services/storageService', () => ({ saveBufferToStorage: async (_b: any, _m: any, pasta: string) => { uso.pasta.push(pasta); return 'https://arquivos.exemplo.invalid/x'; } }));

let srv: any, base = ''; const OK = 'https://arquivos.exemplo.invalid/solicitacoes/adm/foto.png';
beforeAll(async () => {
    Object.assign(process.env, { JWT_SECRET: 'segredo-somente-de-teste', R2_PUBLIC_URL: 'https://arquivos.exemplo.invalid', TRACKFLOW_API_TOKEN: 'chave-ficticia-trackflow' });
    for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation((...a) => { uso.linhas.push(a.map(x => (x instanceof Error ? `${x.message} ${x.stack}` : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); });
    const a = express(); a.use(express.json()); a.use('/trackflow', ((await import('../trackflow')) as any).default); a.use('/cpf', ((await import('../cpfLookup')) as any).default); a.use('/ai', (await import('../ai')).aiRouter); a.use('/upload', (await import('../upload')).uploadRouter);
    srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
});
afterAll(() => { srv?.close(); vi.restoreAllMocks(); });
beforeEach(() => { uso.fora.length = 0; uso.linhas.length = 0; uso.pasta.length = 0; uso.banco = 0; uso.falha = null; });
const pedir = async (quem: string | null, m: string, u: string, corpo?: any) => { const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(quem ? { authorization: `Bearer ${jwt.sign({ id: quem }, process.env.JWT_SECRET!)}` } : {}) }, body: corpo && JSON.stringify(corpo) }); return { s: r.status, j: await r.json() as any }; };
const ROTAS: [string, string, any?][] = [['POST', '/trackflow/query', { apiType: 'cpf', queryParams: { cpf: CPF } }], ['GET', '/trackflow/history'], ['GET', '/trackflow/query/x'], ['GET', `/cpf/trackflow/${CPF}`], ['POST', '/ai/generate-caption-from-url', { imageUrl: OK }], ['GET', '/ai/list-models']];

describe('Consultas pagas e IA', () => {
    it('sem sessão 401; cliente e parceiro 403; nenhuma chamada paga e nenhuma leitura', async () => {
        for (const [m, u, c] of ROTAS) { expect((await pedir(null, m, u, c)).s, u).toBe(401); for (const q of ['cli', 'parceiro']) expect((await pedir(q, m, u, c)).s, `${q} ${u}`).toBe(403); }
        expect([uso.fora, uso.banco]).toEqual([[], 0]);
    });
    it('administração continua usando', async () => { for (const [m, u, c] of ROTAS) expect([200, 404], u).toContain((await pedir('adm', m, u, c)).s); expect(uso.fora.length).toBe(5); });
    it('nem sucesso nem falha escrevem CPF ou chave no registro', async () => {
        const erro = Object.assign(new Error(`falha em https://x?cpf=${CPF}&token=chave-ficticia-trackflow`), { response: { status: 500, data: { cpf: CPF, token: 'chave-ficticia-trackflow' } } });
        for (const f of [null, erro]) { uso.falha = f; for (const [m, u, c] of ROTAS) await pedir('adm', m, u, c); }
        expect(uso.linhas.length).toBeGreaterThan(0); expect(uso.linhas.join('\n')).not.toMatch(/52998224725|chave-ficticia|[a-f0-9]{64}/);
    });
    it('o servidor não baixa endereço de fora, da rede interna nem disfarçado', async () => {
        for (const x of ['http://127.0.0.1:3001/api', 'http://169.254.169.254/latest', 'https://outro.exemplo.invalid/a.png', 'https://arquivos.exemplo.invalid.mal.invalid/a.png', 'https://arquivos.exemplo.invalid@mal.invalid/a.png', 'http://arquivos.exemplo.invalid/a.png', 'file:///etc/passwd', 'x']) expect((await pedir('adm', 'POST', '/ai/generate-caption-from-url', { imageUrl: x })).s, x).toBe(400);
        expect(uso.fora).toEqual([]);
    });
    it('quem envia arquivo não escolhe a pasta de outra pessoa', async () => { expect((await pedir('cli', 'POST', '/upload/base64', { base64: 'data:image/png;base64,aGk=', folder: 'solicitacoes/adm' })).s).toBe(200); expect(uso.pasta).toEqual(['solicitacoes/cli']); });
});
