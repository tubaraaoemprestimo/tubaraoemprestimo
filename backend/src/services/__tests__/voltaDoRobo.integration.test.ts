// Fila humana de 24 horas com o webhook, o robô e a Central reais, em PostgreSQL local descartável. WhatsApp simulado em 127.0.0.1.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { limpar } from '../operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../operacao360/__tests__/ambiente';

vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });
const SEGREDO = 'x'.repeat(40), INST = 'tubarao-tecnico-v2', ANA = '5511955550001', BIA = '5511955550002', H = 3600_000;

describe.skipIf(!URL_TESTE)('Robô volta depois de 24 horas sem atendente — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', evo: any, rede: any, volta: any, n = 0;
    const conversa = (fone: string, mode: string, horas: number | null, extra: any = {}) => db.waConversation.create({ data: { instance: `evo:${INST}`, remoteJid: `${fone}@s.whatsapp.net`, phone: fone, name: 'Pessoa Fictícia', mode, waitingSince: horas === null ? null : new Date(Date.now() - horas * H), ...extra } });
    const espera = (fone: string) => db.waBotSession.create({ data: { phone: fone, step: 'HUMAN_WAIT', data: { topic: 'Outro' }, options: [] } });
    const conv = (fone: string) => db.waConversation.findFirst({ where: { phone: fone } });
    const dizer = async (fone: string, texto: string) => {
        const antes = evo.chamadas.length; const r = await fetch(`${base}/api/webhooks/evolution-pilot`, { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close', 'x-pilot-secret': SEGREDO }, body: JSON.stringify({ event: 'messages.upsert', instance: INST, data: { key: { id: `MSG${++n}ABCDEF`, remoteJid: `${fone}@s.whatsapp.net`, fromMe: false }, pushName: 'Perfil', messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: texto } } }) });
        expect(r.status).toBe(204); let t = -1; for (let i = 0; i < 40 && t !== evo.chamadas.length; i++) { t = evo.chamadas.length; await new Promise(ok => setTimeout(ok, 350)); if (i < 2) t = -1; }
        return evo.chamadas.slice(antes).filter((c: any) => c.corpo?.number === fone);
    };
    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); Object.assign(process.env, { EVO_PILOT_INSTANCE: INST, EVO_PILOT_WEBHOOK_SECRET: SEGREDO, WA_SEND_MIN_GAP_MS: '1', WA_SEND_MAX_GAP_MS: '2', STRIPE_SECRET_KEY: 'x', RESEND_API_KEY: 'x' }); delete process.env.WA_ATENDIMENTO_V2;
        db = new PrismaClient(); (globalThis as any).prisma = db; volta = require('../voltaDoRobo');
        const a = express(); a.use('/api/webhooks/evolution-pilot', require('../../routes/pilotEvents').pilotHooks); srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    });
    beforeEach(async () => { await limpar(db); evo.chamadas.length = 0; });
    afterAll(async () => { srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); rede?.restaurar(); await db?.$disconnect(); });

    it('dentro das 24 horas o robô fica calado naquela conversa e atende as outras', async () => {
        await conversa(ANA, 'WAITING_HUMAN', 23.9); await espera(ANA); expect(await dizer(ANA, 'oi')).toHaveLength(0); expect((await conv(ANA)).mode).toBe('WAITING_HUMAN');
        await conversa(BIA, 'AI_ACTIVE', null); expect((await dizer(BIA, 'oi')).length).toBeGreaterThan(0);
    });
    it('passou de 24 horas sem atendente: o robô volta e responde a mensagem que chegou', async () => {
        await conversa(ANA, 'WAITING_HUMAN', 24.1); await espera(ANA); const r = await dizer(ANA, 'oi'); expect(r.length).toBeGreaterThan(0); expect(JSON.stringify(r)).not.toMatch(/já está com a equipe/);
        expect(await conv(ANA)).toMatchObject({ mode: 'AI_ACTIVE', waitingSince: null }); expect(await db.auditLog.count({ where: { action: 'WA_BOT_RETURN_24H' } })).toBe(1);
    });
    it('conversa com atendente não é devolvida, por mais antiga que seja', async () => {
        await conversa(ANA, 'HUMAN_ACTIVE', null, { assignedTo: 'op', assignedAt: new Date(Date.now() - 400 * H) }); expect(await dizer(ANA, 'oi')).toHaveLength(0); await volta.varrerFila(); expect((await conv(ANA)).mode).toBe('HUMAN_ACTIVE');
    });
    it('a varredura devolve só as vencidas, não manda mensagem e não muda o resto', async () => {
        await conversa(ANA, 'WAITING_HUMAN', 800); await espera(ANA); await conversa(BIA, 'WAITING_HUMAN', 2); await conversa('5511955550003', 'CLOSED', null); expect(await volta.varrerFila()).toBe(1);
        expect((await conv(ANA)).mode).toBe('AI_ACTIVE'); expect((await conv(BIA)).mode).toBe('WAITING_HUMAN'); expect((await conv('5511955550003')).mode).toBe('CLOSED'); expect((await db.waBotSession.findUnique({ where: { phone: ANA } })).step).toBe('MENU'); expect(evo.chamadas).toHaveLength(0); expect(await volta.varrerFila()).toBe(0);
    });
    it('atendente assumiu no mesmo instante: vale o atendente', async () => {
        const velha = await conversa(ANA, 'WAITING_HUMAN', 30); await db.waConversation.update({ where: { id: velha.id }, data: { mode: 'HUMAN_ACTIVE', assignedTo: 'op', waitingSince: null, version: { increment: 1 } } }); expect(await volta.devolverAoRobo(velha)).toBeNull(); expect((await conv(ANA)).mode).toBe('HUMAN_ACTIVE');
    });
    it('depois da volta, pedir uma pessoa de novo recomeça as 24 horas', async () => {
        await conversa(ANA, 'WAITING_HUMAN', 25); await espera(ANA); await dizer(ANA, 'oi'); await require('../waBotInbox').queueHuman(ANA, 'Outro'); const c = await conv(ANA); expect(c.mode).toBe('WAITING_HUMAN'); expect(Date.now() - +c.waitingSince).toBeLessThan(60000); expect(await dizer(ANA, 'alguém aí?')).toHaveLength(0);
    });
});
