// Seis leituras administrativas que respondiam erro, em PostgreSQL local descartável (nome teste_*). Sem a variável, os testes são pulados.
// Rodar: OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_depois npx vitest --run leituras.integration
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { semear } from '../../services/operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../../services/operacao360/__tests__/ambiente';

describe.skipIf(!URL_TESTE)('Leituras administrativas — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', evo: any, rede: any; const desfazer: string[] = [];
    const ler = async (quem: string | null, rota: string) => {
        const t = quem && jwt.sign({ id: quem }, process.env.JWT_SECRET!, { expiresIn: '1h' }), r = await fetch(`${base}/api${rota}`, { headers: t ? { authorization: `Bearer ${t}` } : {} });
        return { s: r.status, j: await r.json() as any };
    };
    /** Estraga uma peça do banco descartável e devolve no fim do caso. */
    const trocarNome = async (de: string, para: string) => { await db.$executeRawUnsafe(`ALTER TABLE ${de} RENAME ${para}`); const [t, , c] = [de, 0, para]; desfazer.push(/^COLUMN/.test(c) ? `ALTER TABLE ${t} RENAME COLUMN ${c.split(' ')[3]} TO ${c.split(' ')[1]}` : `ALTER TABLE ${c.split(' ')[1]} RENAME TO ${t}`); };

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); db = new PrismaClient(); (globalThis as any).prisma = db;
        vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {}); await semear(db, evo.url);
        const a = express(); a.use(express.json());
        for (const [p, m, n] of [['/finance', '../finance', 'financeRouter'], ['/comments', '../comments', 'commentsRouter'], ['/partners', '../partners', 'partnersRouter'], ['/returning-clients', '../returningClients', 'returningClientsRouter'], ['/inbox', '../inbox', 'inboxRouter']]) a.use(`/api${p}`, ((await import(m)) as any)[n]);
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    }, 60000);
    afterEach(async () => { for (const s of desfazer.splice(0).reverse()) await db.$executeRawUnsafe(s); });
    afterAll(async () => { expect(rede?.externas || []).toEqual([]); srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); rede?.restaurar(); await db?.$disconnect(); });

    const ROTAS = ['/finance/biometrics', '/comments/pending', '/returning-clients', '/returning-clients/x', '/partners/op-ana/stats', '/inbox/pilot-admin'];
    it('sem sessão 401 e cliente 403 nas seis', async () => { const cliente = (await db.user.findFirst({ where: { role: 'CLIENT' } })).id; for (const r of ROTAS) { expect((await ler(null, r)).s, r).toBe(401); expect((await ler(cliente, r)).s, r).toBe(403); } });

    it('biometrias: zero legítimo, contagem por pessoa e erro de verdade continua erro', async () => {
        await db.webAuthnCredential.deleteMany({}); expect(await ler('op-ana', '/finance/biometrics')).toEqual({ s: 200, j: {} });
        const c = (await db.user.findFirst({ where: { role: 'CLIENT' } })).id; for (const [u, k] of [[c, 'k1'], [c, 'k2'], ['op-ana', 'k3']]) await db.webAuthnCredential.create({ data: { userId: u, userEmail: 'x@exemplo.invalid', credentialId: k } });
        expect(await ler('op-ana', '/finance/biometrics')).toEqual({ s: 200, j: { [c]: 2, 'op-ana': 1 } });
        await trocarNome('webauthn_credentials', 'TO webauthn_x'); expect((await ler('op-ana', '/finance/biometrics')).s).toBe(500);
    });
    it('comentários pendentes: só sem resposta da equipe, com aula e módulo; aula apagada não derruba a lista', async () => {
        await db.lessonComment.deleteMany({}); expect(await ler('op-ana', '/comments/pending')).toEqual({ s: 200, j: [] });
        await db.course.create({ data: { id: 'curso-t', title: 'Curso', modules: { create: { id: 'mod-t', title: 'Módulo 1', lessons: { create: { id: 'aula-t', title: 'Aula 1' } } } } } }); const autor = (await db.user.findFirst({ where: { role: 'CLIENT' } })).id;
        try {
            await db.lessonComment.create({ data: { id: 'pend', lessonId: 'aula-t', userId: autor, content: 'dúvida', createdAt: new Date('2027-01-02') } }); await db.lessonComment.create({ data: { id: 'orfao', lessonId: 'aula-apagada', userId: autor, content: 'antiga', createdAt: new Date('2027-01-01') } });
            await db.lessonComment.create({ data: { id: 'resp', lessonId: 'aula-t', userId: autor, content: 'respondida', replies: { create: { lessonId: 'aula-t', userId: 'op-ana', content: 'ok', isAdminReply: true } } } });
            const r = await ler('op-ana', '/comments/pending'); expect(r.s).toBe(200); expect(r.j.map((c: any) => [c.id, c.lesson, Object.keys(c.user)])).toEqual([['pend', { id: 'aula-t', title: 'Aula 1', module: { title: 'Módulo 1' } }, ['id', 'name', 'avatarUrl']], ['orfao', null, ['id', 'name', 'avatarUrl']]]);
        } finally { await db.lessonComment.deleteMany({}); await db.course.delete({ where: { id: 'curso-t' } }); }
    });
    it('clientes antigos (fluxo substituído): diz que foi substituído, nunca lista vazia, e outro erro continua erro', async () => {
        for (const r of ['/returning-clients', '/returning-clients?status=VALIDADO', '/returning-clients/x']) { const x = await ler('op-ana', r); expect(x.s, r).toBe(410); expect(x.j).toMatchObject({ code: 'FLUXO_SUBSTITUIDO', novoCaminho: '/admin/legacy-clients' }); expect(x.j).not.toHaveProperty('migrations'); }
        const { tabelaAusente } = await import('../../utils/tabelaAusente'); for (const e of [null, new Error('x'), { code: 'P2010', meta: { code: '42703' } }, { code: 'P1001' }, { code: 'P2010' }]) expect(tabelaAusente(e)).toBe(false);
    });
    it('números do parceiro: soma o que existe, zero legítimo, parceiro lê só os próprios', async () => {
        const p = await db.user.create({ data: { id: 'parc-t', name: 'Parceiro', email: 'parc-t@exemplo.invalid', password: 'x', role: 'PARTNER', isPartner: true } }), zero = { approved_loans: 0, pending_loans: 0, rejected_loans: 0, total_loan_volume: 0, total_commissions: 0, average_commission: 0, unique_customers: 0 };
        try {
            expect(await ler('op-ana', '/partners/parc-t/stats')).toEqual({ s: 200, j: { success: true, data: zero } });
            const modelo = await db.loanRequest.findFirst(), { id: _i, partnerId: _p, ...resto } = modelo; for (const [id, status, amount] of [['ps-1', 'APPROVED', 1000], ['ps-2', 'APPROVED', 500.5], ['ps-3', 'PENDING', 9], ['ps-4', 'REJECTED', 7]] as any) await db.loanRequest.create({ data: { ...resto, supplementalDocuments: undefined, id, status, amount, partnerId: p.id, isPartnerReferral: true } });
            for (const [l, v] of [['ps-1', 100], ['ps-2', 50]] as any) await db.partnerCommission.create({ data: { partnerId: p.id, loanRequestId: l, totalCommission: v, commissionAmount: v, commissionRate: 10 } });
            const certo = { approved_loans: 2, pending_loans: 1, rejected_loans: 1, total_loan_volume: 1500.5, total_commissions: 150, average_commission: 75, unique_customers: modelo.customerId ? 1 : 0 };
            expect((await ler('op-ana', '/partners/parc-t/stats')).j.data).toEqual(certo); expect((await ler('parc-t', '/partners/parc-t/stats')).j.data).toEqual(certo); expect((await ler('parc-t', '/partners/op-ana/stats')).s).toBe(403);
        } finally { await db.partnerCommission.deleteMany({ where: { partnerId: p.id } }); await db.loanRequest.deleteMany({ where: { partnerId: p.id } }); await db.user.delete({ where: { id: p.id } }); }
    });
    it('controle do piloto: lê quando existe, indisponível em erro, "não configurado" só com a tabela ausente', async () => {
        const falta = !(await db.$queryRawUnsafe(`SELECT to_regclass('public.wa_pilot_evidence')::text AS t`))[0].t;
        if (falta) await db.$executeRawUnsafe(fs.readFileSync(path.resolve(__dirname, '../../../prisma/migrations/20261210010000_inbox_pilot/migration.sql'), 'utf8').match(/CREATE TABLE wa_pilot_evidence[\s\S]*?\n\);/)![0]);
        try {
            const ok = await ler('op-ana', '/inbox/pilot-admin'); expect(ok.s).toBe(200); expect(ok.j).toMatchObject({ evidence: [], routes: [] });
            await trocarNome('wa_pilot_evidence', 'COLUMN note TO note_x'); const quebrado = await ler('op-ana', '/inbox/pilot-admin'); expect(quebrado.s).toBe(503); expect(quebrado.j).not.toHaveProperty('code');
            for (const s of desfazer.splice(0)) await db.$executeRawUnsafe(s); await trocarNome('wa_pilot_evidence', 'TO wa_pilot_evidence_x');
            expect(await ler('op-ana', '/inbox/pilot-admin')).toEqual({ s: 503, j: { error: 'Piloto técnico não configurado neste servidor.', code: 'PILOTO_NAO_CONFIGURADO' } });
        } finally { for (const s of desfazer.splice(0)) await db.$executeRawUnsafe(s); if (falta) await db.$executeRawUnsafe('DROP TABLE wa_pilot_evidence'); }
    });
});

// O espelho do piloto na estrutura real do banco (o teste em memória usa uma cópia reduzida).
describe.skipIf(!URL_TESTE)('Piloto técnico na estrutura real', () => {
    it('envia uma vez, espelha na conversa certa e aplica a confirmação que chegou antes', async () => {
        const db: any = new PrismaClient(), erros = vi.spyOn(console, 'error').mockImplementation(() => {}); (globalThis as any).prisma = db;
        const enviado: any[] = []; vi.doMock('../../services/pilotTransport', () => ({ pilotTransport: () => ({ state: async () => 'open', send: async (...a: any[]) => { enviado.push(a); return 'PIL-1'; } }) })); vi.resetModules();
        await semear(db, 'http://127.0.0.1:9'); await db.$executeRawUnsafe('TRUNCATE wa_pilot_operations, wa_pilot_configs, wa_pilot_events'); await db.waConversation.update({ where: { id: 'conv-dividido' }, data: { mode: 'HUMAN_ACTIVE', assignedTo: 'op-ana', customerId: null } });
        const piloto = await import('../../services/inboxPilot'), c = await db.waConversation.findUnique({ where: { id: 'conv-dividido' } });
        await piloto.configurePilot(c.id, { provider: 'evolution', technical: true, features: ['text'] }); await db.$executeRawUnsafe(`INSERT INTO wa_pilot_events(instance,event_key,event_type,external_id,payload) VALUES ('tubarao-tecnico-v2','ack-1','messages.update','PIL-1','{"state":"delivered"}')`);
        const ordem = { clientRequestId: 'pil-1', kind: 'text', payload: { text: 'Oi' } }, r = await Promise.all([piloto.sendPilot(c.id, 'op-ana', ordem), piloto.sendPilot(c.id, 'op-ana', ordem)]); await piloto.sendPilot(c.id, 'op-ana', ordem);
        expect(enviado.length).toBe(1); expect(r.filter(x => !x.duplicate).length).toBe(1); const m = await db.waMessage.findMany({ where: { text: { startsWith: '[Teste técnico' } } });
        expect(m.map((x: any) => [x.conversationId, x.instance, x.status, x.origin, x.senderUserId])).toEqual([[c.id, c.instance, 'DELIVERED', 'HUMANO', 'op-ana']]); expect(erros.mock.calls).toEqual([]);
        await db.$executeRawUnsafe('TRUNCATE wa_pilot_operations, wa_pilot_configs, wa_pilot_events'); vi.doUnmock('../../services/pilotTransport'); erros.mockRestore(); await db.$disconnect();
    }, 30000);
});
