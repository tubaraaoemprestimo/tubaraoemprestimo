// Envio manual da Central em PostgreSQL local descartável, com Evolution simulada em 127.0.0.1. Conta as chamadas ao adaptador e prova que nada sai da máquina.
// Rodar: OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_depois npx vitest --run envioManual.integration
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import { AddressInfo } from 'net';
import { INSTANCIA, semear } from '../../services/operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, ligar, montarApp, URL_TESTE, variaveisDeTeste } from '../../services/operacao360/__tests__/ambiente';

describe.skipIf(!URL_TESTE)('Envio manual — PostgreSQL descartável e Evolution simulada', () => {
    let db: any, srv: any, base = '', evo: Awaited<ReturnType<typeof evolutionSimulada>>, rede: any, inbox: any, n = 0;
    const CONV = 'conv-dividido', FONE = '5511955550002', api = async (quem: string, rota: string, corpo?: any) => { const r = await fetch(`${base}/api/inbox/conversations/${CONV}${rota}`, { method: corpo ? 'POST' : 'GET', headers: { authorization: `Bearer ${jwt.sign({ id: quem }, process.env.JWT_SECRET!)}`, 'content-type': 'application/json' }, body: corpo && JSON.stringify(corpo) }); return { s: r.status, j: await r.json() as any }; };
    const enviar = (text: string, clientRequestId = `k-${++n}`, quem = 'op-ana', extra = {}) => api(quem, '/send', { text, clientRequestId, ...extra }), linhas = (text: string) => db.waMessage.findMany({ where: { conversationId: CONV, text }, orderBy: { timestamp: 'asc' } });
    const eco = (id: string, texto: string) => inbox.handleWebhookEvent({ event: 'messages.upsert', data: { key: { id, remoteJid: `${FONE}@s.whatsapp.net`, fromMe: true }, message: { conversation: texto }, messageTimestamp: Math.floor(Date.now() / 1000) } }, INSTANCIA), entrega = (id: string, status = 'DELIVERY_ACK') => inbox.applyStatusUpdate({ keyId: id, status }, INSTANCIA);

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); db = new PrismaClient(); (globalThis as any).prisma = db;
        vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {});
        inbox = await import('../../services/inbox'); srv = (await montarApp() as any).listen(0, '127.0.0.1'); await new Promise(ok => srv.once('listening', ok)); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    }, 60000);
    beforeEach(async () => { await semear(db, evo.url); evo.chamadas.length = 0; Object.assign(evo.estado, { modo: 'ok', atraso: 0, resposta: null, antesDeResponder: null }); ligar('OPERACAO_360', 'WHATSAPP_360'); });
    afterAll(async () => { expect(rede?.externas || []).toEqual([]); srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); rede?.restaurar(); await db?.$disconnect(); });

    it('aceita e entregue são coisas diferentes', async () => { const r = await enviar('Olá'); expect(r).toMatchObject({ s: 200, j: { message: { status: 'SENT', externalId: 'EVO-1' } } }); await entrega('EVO-1'); expect((await linhas('Olá'))[0].status).toBe('DELIVERED'); await entrega('EVO-1', 'READ'); expect((await linhas('Olá'))[0].status).toBe('READ'); expect(evo.chamadas.length).toBe(1); });
    it('recusa comprovada: diz que não saiu, guarda uma linha e só tenta de novo com outra ordem da pessoa', async () => {
        evo.estado.modo = 'recusa'; const r = await enviar('Recusada', 'r1'); expect(r).toMatchObject({ s: 502, j: { resultado: 'RECUSADA' } }); expect(r.j.error).toMatch(/^Não saiu/); expect(evo.chamadas.length).toBe(1);
        expect((await enviar('Recusada', 'r1')).j).toMatchObject({ duplicate: true, message: { status: 'FAILED' } }); expect(evo.chamadas.length).toBe(1);
        evo.estado.modo = 'ok'; expect((await enviar('Recusada', 'r2')).s).toBe(200); expect(evo.chamadas.length).toBe(2);
    });
    it('aparelho desconectado: não saiu, com outra explicação', async () => { evo.estado.resposta = { status: 500, corpo: { response: { message: ['Error: Connection Closed'] } } }; expect(await enviar('Sem aparelho')).toMatchObject({ s: 503, j: { resultado: 'INDISPONIVEL' } }); expect((await linhas('Sem aparelho'))[0]).toMatchObject({ status: 'FAILED' }); });
    it('Evolution fora do ar antes de receber: não saiu', async () => { const url = process.env.EVO_PILOT_URL; process.env.EVO_PILOT_URL = 'http://127.0.0.1:9'; try { expect(await enviar('Fora do ar')).toMatchObject({ s: 503, j: { resultado: 'INDISPONIVEL' } }); } finally { process.env.EVO_PILOT_URL = url; } expect(evo.chamadas.length).toBe(0); });
    it('caiu depois de receber, ou falha interna: a confirmar, sem segundo envio', async () => {
        evo.estado.modo = 'sem_resposta'; expect(await enviar('Caiu', 'c1')).toMatchObject({ s: 202, j: { resultado: 'INCERTO', message: { status: 'UNKNOWN' } } }); evo.estado.modo = 'ok'; expect((await enviar('Caiu', 'c1')).j.duplicate).toBe(true); expect(evo.chamadas.length).toBe(1);
        for (const status of [500, 502, 504]) { evo.estado.resposta = { status, corpo: {} }; expect((await enviar(`Interna ${status}`)).s).toBe(202); } evo.estado.resposta = { status: 201, corpo: { ok: true } }; expect((await enviar('Sem número')).s).toBe(202);
    });
    it('confirmação atrasada de um envio incerto entra ao lado, sem juntar por palpite e sem novo envio', async () => {
        evo.estado.modo = 'sem_resposta'; await enviar('Atrasada'); await eco('REAL-1', 'Atrasada'); await entrega('REAL-1'); const l = await linhas('Atrasada');
        expect(l.map((m: any) => [m.status, m.externalId.startsWith('local:')]).sort()).toEqual([['DELIVERED', false], ['UNKNOWN', true]]); expect(evo.chamadas.length).toBe(1);
    });
    it('eco que chega antes da resposta: fica uma mensagem só, do atendente, e nunca "falha"', async () => {
        evo.estado.antesDeResponder = async (id, corpo) => { await eco(id, corpo.text); await entrega(id); }; const r = await enviar('Eco antes', 'e1'); expect(r.s).toBe(200); const l = await linhas('Eco antes'); expect(l.length).toBe(1); expect(l[0]).toMatchObject({ status: 'DELIVERED', origin: 'HUMANO', senderUserId: 'op-ana', clientRequestId: 'e1' });
        evo.estado.antesDeResponder = null; expect((await enviar('Eco antes', 'e1')).j.duplicate).toBe(true); expect(evo.chamadas.length).toBe(1);
    });
    it('clique repetido e pedidos simultâneos com a mesma chave: uma chamada', async () => { evo.estado.atraso = 60; const r = await Promise.all(Array.from({ length: 6 }, () => enviar('Seis cliques', 'seis'))); expect(evo.chamadas.length).toBe(1); expect((await linhas('Seis cliques')).length).toBe(1); expect(r.filter(x => x.s === 200 && !x.j.duplicate).length).toBe(1); expect(r.every(x => [200, 409].includes(x.s))).toBe(true); });
    it('repetição que passa pela primeira checagem antes de o envio terminar: não sai de novo', async () => {
        // Segura só a segunda ordem depois da checagem inicial, até a primeira já ter o ID do WhatsApp.
        const original = db.waConversation.findUnique.bind(db.waConversation); let vez = 0, soltar: () => void = () => {}; const espera = new Promise<void>(ok => { soltar = ok; });
        const espiao = vi.spyOn(db.waConversation, 'findUnique').mockImplementation(((a: any) => (a?.where?.id === CONV && !a.select && ++vez === 1 ? espera.then(() => original(a)) : original(a))) as any);
        try { const lenta = enviar('Lenta', 'lenta'); while (!vez) await new Promise(ok => setTimeout(ok, 10)); const rapida = await enviar('Lenta', 'lenta'); expect(rapida.j.message.externalId).toBe('EVO-1'); soltar(); expect((await lenta).j).toMatchObject({ duplicate: true, message: { externalId: 'EVO-1' } }); } finally { espiao.mockRestore(); }
        expect(evo.chamadas.length).toBe(1); expect((await linhas('Lenta')).length).toBe(1);
    });
    it('dois atendentes ao mesmo tempo: só um assume e envia', async () => { evo.estado.atraso = 60; const r = await Promise.all([enviar('De Ana', 'a', 'op-ana'), enviar('De Beto', 'b', 'op-beto')]); expect(r.map(x => x.s).sort()).toEqual([200, 409]); expect(evo.chamadas.length).toBe(1); expect((await db.waConversation.findUnique({ where: { id: CONV } })).assignedTo).toBe(r[0].s === 200 ? 'op-ana' : 'op-beto'); });
    it('reinício no meio: a mensagem fica pendente, e repetir a mesma ordem não envia de novo', async () => {
        await db.waMessage.create({ data: { conversationId: CONV, instance: INSTANCIA, externalId: 'local:rei', fromMe: true, origin: 'HUMANO', senderUserId: 'op-ana', type: 'text', text: 'Reinício', status: 'PENDING', statusRank: 1, clientRequestId: 'rei', timestamp: new Date(Date.now() - 300000) } });
        const c = await db.waConversation.findUnique({ where: { id: CONV } }); await db.waConversation.update({ where: { id: CONV }, data: { mode: 'HUMAN_ACTIVE', assignedTo: 'op-ana', version: c.version + 1 } }); expect((await enviar('Reinício', 'rei')).j).toMatchObject({ duplicate: true, message: { status: 'PENDING' } }); expect(evo.chamadas.length).toBe(0);
    });
    it('mídia segue a mesma regra', async () => { const m = { media: { kind: 'image', mimetype: 'image/png', base64: 'aGk=', fileName: 'x.png' } }; evo.estado.resposta = { status: 504, corpo: {} }; expect((await enviar('Foto', undefined, 'op-ana', m)).s).toBe(202); evo.estado.resposta = { status: 400, corpo: {} }; expect((await enviar('Foto', undefined, 'op-ana', m)).j.resultado).toBe('RECUSADA'); });
    it('com a chave desligada a resposta é a de antes', async () => { ligar(); evo.estado.modo = 'recusa'; const r = await enviar('Desligada'); expect(r.s).toBe(502); expect(Object.keys(r.j)).toEqual(['error']); expect(r.j.error).toMatch(/^Evolution V2 indisponível/); evo.estado.modo = 'sem_resposta'; expect((await enviar('Desligada 2')).s).toBe(502); });
});
