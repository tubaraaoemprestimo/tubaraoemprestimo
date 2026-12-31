// Campanhas e cupons com a rota real, o schema real e PostgreSQL local descartável (teste_*). WhatsApp, e-mail e push são simulados: nada sai para a rede.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import webpush from 'web-push';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { limpar } from '../../services/operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../../services/operacao360/__tests__/ambiente';

const axios = require('axios'); // a mesma cópia que o servidor carrega
vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });
const FINANCEIRO = ['loans', 'installments', 'transactions', 'payment_charges', 'payment_receipts', 'payment_promises', 'collection_dispatches', 'loan_requests', 'notifications', 'service_tickets'];

describe.skipIf(!URL_TESTE)('Campanhas e cupons — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', rede: any, evo: any, campanhas: any, k = 0;
    const emails: string[] = [], pushes: { endpoint: string; p256dh: string; auth: string; corpo: any }[] = [];
    let email: (para: string) => void = () => {}, push: (endpoint: string) => void = () => {};
    const chave = () => `chave-${++k}-${Date.now()}`, dias = (n: number) => new Date(Date.now() + n * 864e5);
    const pedir = async (quem: string | null, metodo: string, rota: string, corpo?: any) => {
        const role = quem === 'chefe' || quem === 'chefe2' ? 'ADMIN' : 'CLIENT', r = await fetch(base + rota, { method: metodo, headers: { 'content-type': 'application/json', connection: 'close', ...(quem && { authorization: `Bearer ${jwt.sign({ id: quem, email: `${quem}@loja.com.br`, name: quem, role }, process.env.JWT_SECRET!)}` }) }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
        const x = await r.text(); let j: any = x; try { j = JSON.parse(x); } catch { /* texto */ } return { s: r.status, j };
    };
    const enviar = (corpo: any, quem = 'chefe') => pedir(quem, 'POST', '/api/campaigns/send', { chave: chave(), confirmo: true, declaro: true, publico: 'CLIENTES', ...corpo });
    const fim = async (id: string) => { for (let i = 0; i < 400; i++) { const r = (await pedir('chefe', 'GET', `/api/campaigns/envios/${id}`)).j.envio; if (!['ACEITO', 'PROCESSANDO'].includes(r.status)) return r; await new Promise(f => setTimeout(f, 25)); } throw new Error('envio não terminou'); };
    const concluir = async (corpo: any) => { const r = await enviar(corpo); expect(r.s, JSON.stringify(r.j)).toBe(202); return fim(r.j.envio.id); };
    const motivos = (c: any) => Object.fromEntries(c.motivos.map((m: any) => [m.codigo, m.n]));
    const foto = async () => { const s: any = {}; for (const t of FINANCEIRO) s[t] = (await db.$queryRawUnsafe(`SELECT count(*)::int n, md5(coalesce(string_agg(x::text,'|' ORDER BY x::text),'')) h FROM ${t} x`))[0]; return s; };
    const pessoa = async (id: string, fone: string, p: { conta?: boolean; aparelhos?: number; cliente?: any; escolhas?: Record<string, boolean> } = {}) => {
        if (p.conta !== false) await db.user.create({ data: { id, name: `Pessoa ${id}`, email: `${id}@loja.com.br`, password: 'x', role: 'CLIENT' } });
        await db.customer.create({ data: { id: `c-${id}`, userId: p.conta === false ? null : id, name: `Pessoa ${id}`, cpf: `REG_${id}`, email: `${id}@loja.com.br`, phone: fone, ...p.cliente } });
        for (let i = 1; i <= (p.aparelhos || 0); i++) await db.pushSubscription.create({ data: { userId: id, endpoint: `https://push.simulado/${id}-${i}`, p256dh: `P-${id}-${i}`, auth: `A-${id}-${i}` } });
        for (const [canal, sim] of Object.entries(p.escolhas || {})) await db.communicationChoice.create({ data: { userId: id, channel: canal, category: 'OFERTAS', enabled: sim } });
    };
    const campanha = (id = 'camp-1', extra: any = {}) => db.campaign.create({ data: { id, title: 'Semana do cliente', description: 'Condição <b>especial</b> & simples', startDate: dias(-1), endDate: dias(5), ...extra } });
    const cupom = (id: string, extra: any = {}) => db.coupon.create({ data: { id, code: id.toUpperCase(), discount: 10, description: 'Parceiro local', expiresAt: dias(5), ...extra } });
    const zap = () => evo.chamadas.map((c: any) => String(c.corpo?.number || '')).sort();

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url);
        Object.assign(process.env, { RESEND_API_KEY: 're_teste', WA_SEND_MIN_GAP_MS: '0', WA_SEND_MAX_GAP_MS: '0', VAPID_SUBJECT: 'mailto:teste@loja.com.br' });
        const v = webpush.generateVAPIDKeys(); process.env.VAPID_PUBLIC_KEY = v.publicKey; process.env.VAPID_PRIVATE_KEY = v.privateKey;
        vi.spyOn(webpush, 'sendNotification').mockImplementation(async (s: any, corpo: any) => { push(s.endpoint); pushes.push({ endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth, corpo: JSON.parse(corpo) }); return { statusCode: 201 } as any; });
        const original = axios.post.bind(axios);
        vi.spyOn(axios, 'post').mockImplementation(async (url: string, corpo?: any, cfg?: any) => { if (!url.includes('api.resend.com')) return original(url, corpo, cfg); email(corpo.to[0]); emails.push(`${corpo.to[0]} ${corpo.html.includes('<b>') ? 'HTML-CRU' : 'ok'}`); return { data: { id: 'r' } } as any; });
        db = new PrismaClient(); (globalThis as any).prisma = db;
        const a = express(); a.use(express.json()); a.use('/api/campaigns', require('../campaigns').campaignsRouter); a.use('/api/communication', require('../communication').communicationRouter); campanhas = require('../../services/campanhas');
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    });
    beforeEach(async () => {
        await limpar(db); evo.chamadas.length = 0; Object.assign(evo.estado, { modo: 'ok', atraso: 0, resposta: null, antesDeResponder: null }); emails.length = 0; pushes.length = 0; email = () => {}; push = () => {};
        for (const id of ['chefe', 'chefe2']) await db.user.create({ data: { id, name: id, email: `${id}@loja.com.br`, password: 'x', role: 'ADMIN' } });
    });
    afterAll(async () => { srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); rede?.restaurar(); vi.restoreAllMocks(); await db?.$disconnect(); });

    it('campanha geral: três canais, dois aparelhos, sem conta, sem push, recusa e destino repetido, com contagem separada', async () => {
        await pessoa('ana', '11955550001', { aparelhos: 2 }); await pessoa('bia', '11955550002', { escolhas: { EMAIL: false, PUSH: false }, aparelhos: 1 }); await pessoa('caio', '11955550003', { conta: false });
        await pessoa('duda', '(11) 95555-0001', { cliente: { promoOptOut: false } }); await pessoa('eva', '11955550005', { cliente: { promoOptOut: true } }); await pessoa('fabi', '11955550006', { cliente: { commSuspendedReason: 'Pedido da pessoa' } }); await pessoa('gil', '11955550007', { cliente: { status: 'BLOCKED' } });
        await campanha(); const antes = await foto();
        const p = (await pedir('chefe', 'POST', '/api/campaigns/previa', { type: 'campaign', id: 'camp-1', publico: 'CLIENTES' })).j;
        expect([p.pessoas, p.canais.WHATSAPP.destinos, p.canais.EMAIL.destinos, p.canais.PUSH.destinos, p.canais.PUSH.pessoas]).toEqual([4, 3, 3, 2, 1]);
        expect(evo.chamadas.length + emails.length + pushes.length).toBe(0); expect(await db.campaignRun.count()).toBe(0);
        const r = await concluir({ type: 'campaign', id: 'camp-1' });
        expect(r.status).toBe('CONCLUIDO'); expect(r.pessoas).toBe(4);
        expect(r.canais.WHATSAPP).toMatchObject({ aceitos: 3, falhas: 0, indeterminados: 0, pessoas: 3 }); expect(motivos(r.canais.WHATSAPP)).toEqual({ REPETIDO: 1, RECUSOU: 1, SUSPENSO: 1 });
        expect(r.canais.EMAIL).toMatchObject({ aceitos: 3, pessoas: 3 }); expect(motivos(r.canais.EMAIL)).toEqual({ RECUSOU: 2, SUSPENSO: 1 });
        expect(r.canais.PUSH).toMatchObject({ aceitos: 2, pessoas: 1 }); expect(motivos(r.canais.PUSH)).toEqual({ RECUSOU: 2, SEM_CONTA: 1, SEM_APARELHO: 1, SUSPENSO: 1 });
        expect(zap()).toEqual(['5511955550001', '5511955550002', '5511955550003']); expect(emails.sort()).toEqual(['ana', 'caio', 'duda'].map(x => `${x}@loja.com.br ok`));
        expect(pushes.map(x => [x.endpoint, x.p256dh, x.auth, x.corpo.data.link]).sort()).toEqual([['https://push.simulado/ana-1', 'P-ana-1', 'A-ana-1', '/#/client/dashboard'], ['https://push.simulado/ana-2', 'P-ana-2', 'A-ana-2', '/#/client/dashboard']]);
        const guardado = JSON.stringify([await db.campaignDelivery.findMany(), await db.notificationLog.findMany()]); for (const x of ['955550001', '@loja', 'push.simulado', 'P-ana']) expect(guardado).not.toContain(x);
        expect(await foto()).toEqual(antes); expect(rede.externas).toEqual([]);
    });

    it('sem autorização registrada ninguém entra no público padrão; cadastro ativo não é consentimento', async () => {
        await pessoa('ana', '11955550001', { aparelhos: 1 }); await pessoa('bia', '11955550002', { escolhas: { PUSH: true, EMAIL: true, WHATSAPP: true }, aparelhos: 1 }); await pessoa('caio', '11955550003', { cliente: { commPrefsUpdatedAt: new Date() } }); await campanha(); // telefone conferido pela equipe não é autorização
        const r = await concluir({ type: 'campaign', id: 'camp-1', publico: 'AUTORIZADOS', declaro: undefined }); expect(r.status).toBe('CONCLUIDO');
        expect([zap(), emails, pushes.map(p => p.endpoint)]).toEqual([['5511955550002'], ['bia@loja.com.br ok'], ['https://push.simulado/bia-1']]); expect(motivos(r.canais.EMAIL)).toEqual({ SEM_ESCOLHA: 2 });
    });

    it('recusa e suspensão valem para o contato, mesmo em outro cadastro; escolha do titular reabre só o canal dela', async () => {
        await pessoa('ana', '11955550001', { cliente: { promoOptOut: true } }); await pessoa('bia', '(11) 95555-0001', { cliente: { email: 'ANA@loja.com.br' } }); await pessoa('caio', '11955550003', { cliente: { promoOptOut: true }, escolhas: { EMAIL: true } }); await pessoa('duda', '11955550004', { escolhas: { WHATSAPP: false } }); await pessoa('eva', '11955550004', { conta: false }); await campanha();
        const r = await concluir({ type: 'campaign', id: 'camp-1' }); expect(zap()).toEqual([]); expect(emails.sort()).toEqual(['caio', 'duda', 'eva'].map(x => `${x}@loja.com.br ok`)); expect(motivos(r.canais.WHATSAPP)).toEqual({ RECUSOU: 5 });
    });

    it('e-mail do cupom é comparado por inteiro: _ não é curinga', async () => { await pessoa('ana', '11955550001', { cliente: { email: 'ana.lima@loja.com.br' } }); await cupom('curinga', { customerEmail: 'ana_lima@loja.com.br' }); expect(await enviar({ type: 'coupon', id: 'curinga' })).toMatchObject({ s: 409, j: { codigo: 'ALVO_NAO_ENCONTRADO' } }); });

    it('canal que cai no meio do lote deixa o resultado parcial, não concluído', async () => {
        for (const [i, id] of ['ana', 'bia'].entries()) await pessoa(id, `1195555000${i + 1}`, { cliente: { email: `${id}@sem.invalid` } }); await campanha(); evo.estado.antesDeResponder = async () => { evo.estado.antesDeResponder = null; await db.systemSetting.create({ data: { key: 'communication_settings', value: JSON.stringify({ automationEnabled: false }) } }); vi.setSystemTime(new Date(Date.now() + 61_000)); };
        vi.useFakeTimers({ toFake: ['Date'] }); try { const r = await concluir({ type: 'campaign', id: 'camp-1' }); expect(r.status).toBe('PARCIAL'); expect(motivos(r.canais.WHATSAPP)).toEqual({ CANAL_PAUSADO: 1 }); } finally { vi.useRealTimers(); }
    });

    it('sem ninguém elegível é SEM_PUBLICO, não sucesso', async () => {
        await pessoa('ana', '11955550001'); await campanha(); const r = await enviar({ type: 'campaign', id: 'camp-1', publico: 'AUTORIZADOS' });
        expect(r.s).toBe(202); expect(r.j.envio).toMatchObject({ status: 'SEM_PUBLICO', pessoas: 0 }); expect(evo.chamadas).toEqual([]);
    });

    it('público, declaração, confirmação e versão antiga da tela são exigidos no servidor', async () => {
        await pessoa('ana', '11955550001'); await campanha(); const b = { type: 'campaign', id: 'camp-1' };
        expect((await pedir('chefe', 'POST', '/api/campaigns/send', b))).toMatchObject({ s: 409, j: { codigo: 'APP_ANTIGO' } }); expect(await enviar({ ...b, publico: undefined })).toMatchObject({ s: 422, j: { codigo: 'PUBLICO_OBRIGATORIO' } });
        expect(await enviar({ ...b, declaro: false })).toMatchObject({ s: 422, j: { codigo: 'DECLARACAO_OBRIGATORIA' } }); expect(await enviar({ ...b, confirmo: false })).toMatchObject({ s: 422, j: { codigo: 'CONFIRMACAO_OBRIGATORIA' } });
        expect(await db.campaignRun.count()).toBe(0); expect(evo.chamadas).toEqual([]);
    });

    it('item inexistente, tipo desconhecido, vencido, inativo, futuro e esgotado não iniciam envio', async () => {
        await pessoa('ana', '11955550001'); await campanha('velha', { endDate: dias(-1), startDate: dias(-3) }); await campanha('futura', { startDate: dias(1) }); await campanha('parada', { active: false }); await cupom('vencido', { expiresAt: dias(-1) }); await cupom('cheio', { usageLimit: 1, usageCount: 1 }); await cupom('morto', { active: false });
        for (const [type, id, s, codigo] of [['campaign', 'nao-ha', 404, 'ITEM_NAO_ENCONTRADO'], ['coupon', 'velha', 404, 'ITEM_NAO_ENCONTRADO'], ['status', 'velha', 400, 'TIPO_INVALIDO'], ['campaign', undefined, 400, 'ITEM_INVALIDO'], ['campaign', 'velha', 409, 'VENCIDO'], ['campaign', 'futura', 409, 'NAO_COMECOU'], ['campaign', 'parada', 409, 'INATIVO'], ['coupon', 'vencido', 409, 'VENCIDO'], ['coupon', 'cheio', 409, 'ESGOTADO'], ['coupon', 'morto', 409, 'INATIVO']] as any[])
            expect(await enviar({ type, id }), `${type} ${id}`).toMatchObject({ s, j: { codigo } });
        expect(await db.campaignRun.count()).toBe(0);
    });

    it('cupom individual só vai para a pessoa certa; alvo ausente ou ambíguo não vira campanha geral', async () => {
        await pessoa('ana', '11955550001', { aparelhos: 1 }); await pessoa('bia', '11955550002', { aparelhos: 1 }); await pessoa('caio', '11955550003', { cliente: { email: 'ANA2@loja.com.br' } }); await pessoa('duda', '11955550004', { cliente: { email: 'ana2@loja.com.br' } });
        await cupom('so-bia', { customerEmail: ' BIA@loja.com.br' }); await cupom('ninguem', { customerEmail: 'outra@loja.com.br' }); await cupom('dois', { customerEmail: 'ana2@loja.com.br' }); await cupom('torto', { customerId: 'c-ana', customerEmail: 'bia@loja.com.br' });
        const r = await concluir({ type: 'coupon', id: 'so-bia', publico: 'CLIENTES' }); expect(r).toMatchObject({ status: 'CONCLUIDO', publico: 'DIRECIONADO', pessoas: 1 });
        expect([zap(), emails, pushes.map(p => p.endpoint)]).toEqual([['5511955550002'], ['bia@loja.com.br ok'], ['https://push.simulado/bia-1']]);
        for (const [id, codigo] of [['ninguem', 'ALVO_NAO_ENCONTRADO'], ['dois', 'ALVO_AMBIGUO'], ['torto', 'ALVO_AMBIGUO']]) expect(await enviar({ type: 'coupon', id })).toMatchObject({ s: 409, j: { codigo } });
        expect(evo.chamadas.length).toBe(1);
    });

    it('sem login 401 e cliente 403 em todas as rotas de disparo', async () => {
        await pessoa('ana', '11955550001');
        for (const [m, r] of [['POST', 'send'], ['POST', 'previa'], ['GET', 'envios'], ['GET', 'envios/x'], ['POST', 'envios/x/parar'], ['PUT', 'x']]) { expect((await pedir(null, m, `/api/campaigns/${r}`, m === 'GET' ? undefined : {})).s).toBe(401); expect((await pedir('ana', m, `/api/campaigns/${r}`, m === 'GET' ? undefined : {})).s).toBe(403); }
    });

    it('aparelho que trocou de conta só recebe pela conta mais recente, e registro antigo sem chave é ignorado', async () => {
        await pessoa('ana', '11955550001', { aparelhos: 1 }); await pessoa('bia', '11955550002'); const antigo = new Date(Date.now() - 9e8);
        await db.pushSubscription.updateMany({ data: { createdAt: antigo } }); await db.pushSubscription.create({ data: { userId: 'bia', endpoint: 'https://push.simulado/ana-1', p256dh: 'P-bia', auth: 'A-bia' } }); await db.pushSubscription.create({ data: { userId: 'ana', endpoint: 'token-firebase', p256dh: '', auth: '' } });
        await cupom('so-ana', { customerId: 'c-ana' }); const r = await concluir({ type: 'coupon', id: 'so-ana' }); expect(pushes).toEqual([]); expect(motivos(r.canais.PUSH)).toEqual({ SEM_APARELHO: 1 }); expect(await db.pushSubscription.count()).toBe(3);
    });

    it('conta com dois cadastros recebe uma vez, pelo cadastro comprovado', async () => {
        await pessoa('ana', '11955550001', { aparelhos: 1, cliente: { joinedAt: new Date() } }); await db.customer.create({ data: { id: 'c-ana-2', userId: 'ana', name: 'Outra', cpf: 'REG_x2', email: 'outra@loja.com.br', phone: '11955550009', joinedAt: dias(3) } });
        await campanha(); const r = await concluir({ type: 'campaign', id: 'camp-1' }); expect(pushes.length).toBe(1); expect(motivos(r.canais.PUSH)).toEqual({ VINCULO_A_CONFERIR: 1 });
    });

    it('preferência, contato e item mudados durante o lote valem para quem ainda não recebeu', async () => {
        for (const [i, id] of ['ana', 'bia', 'caio'].entries()) await pessoa(id, `1195555000${i + 1}`, { cliente: { email: `${id}@sem.invalid` } }); await campanha(); let primeiro = true;
        evo.estado.antesDeResponder = async (_: string, corpo: any) => { if (!primeiro) return; primeiro = false; const outros = ['1', '2', '3'].filter(n => !corpo.number.endsWith(n)); await db.customer.updateMany({ where: { phone: `1195555000${outros[0]}` }, data: { promoOptOut: true } }); await db.customer.updateMany({ where: { phone: `1195555000${outros[1]}` }, data: { phone: '11955550099' } }); };
        const r = await concluir({ type: 'campaign', id: 'camp-1' }); expect(evo.chamadas.length).toBe(1); expect(motivos(r.canais.WHATSAPP)).toEqual({ RECUSOU: 1, CONTATO_MUDOU: 1 });
        await campanha('camp-2'); primeiro = true; await db.customer.updateMany({ data: { promoOptOut: false } }); evo.chamadas.length = 0; evo.estado.antesDeResponder = async () => { await db.campaign.update({ where: { id: 'camp-2' }, data: { active: false } }); };
        const s = await concluir({ type: 'campaign', id: 'camp-2' }); expect(evo.chamadas.length).toBe(1); expect(s).toMatchObject({ status: 'PARCIAL', codigo: 'ITEM_INVALIDO' }); expect(motivos(s.canais.WHATSAPP)).toEqual({ ITEM_INVALIDO: 2 });
    });

    it('recusa vira falha; sem resposta vira indeterminado; resultado parcial; nada é repetido', async () => {
        await pessoa('ana', '11955550001', { aparelhos: 3 }); await campanha(); evo.estado.modo = 'sem_resposta';
        push = e => { if (e.endsWith('-1')) throw Object.assign(new Error('gone'), { statusCode: 410 }); if (e.endsWith('-2')) throw new Error('Socket timeout'); }; email = () => { throw Object.assign(new Error('x'), { response: { status: 422 } }); };
        const r = await concluir({ type: 'campaign', id: 'camp-1' }); expect(r.status).toBe('PARCIAL');
        expect(r.canais.WHATSAPP).toMatchObject({ aceitos: 0, indeterminados: 1 }); expect(r.canais.EMAIL).toMatchObject({ falhas: 1 }); expect(r.canais.PUSH).toMatchObject({ aceitos: 1, falhas: 1, indeterminados: 1 });
        expect(evo.chamadas.length).toBe(1); expect(await db.pushSubscription.count()).toBe(2); await campanhas.retomarEnvios(); expect(evo.chamadas.length).toBe(1);
        // Novo envio do mesmo item: o que foi aceito ou ficou em dúvida não recebe de novo; o que falhou pode.
        evo.estado.modo = 'ok'; email = () => {}; push = () => {}; const s = await concluir({ type: 'campaign', id: 'camp-1' }); expect(evo.chamadas.length).toBe(1); expect(emails.length).toBe(1); expect(motivos(s.canais.WHATSAPP)).toEqual({ JA_ENVIADO: 1 }); expect(motivos(s.canais.PUSH)).toEqual({ JA_ENVIADO: 2 });
    });

    it('todos os provedores recusam: FALHOU', async () => { await pessoa('ana', '11955550001'); await campanha(); evo.estado.modo = 'recusa'; email = () => { throw Object.assign(new Error('x'), { response: { status: 401 } }); }; expect(await concluir({ type: 'campaign', id: 'camp-1' })).toMatchObject({ status: 'FALHOU' }); });

    it('WhatsApp desconectado, pausado ou em teste não conta como envio e não derruba os outros canais', async () => {
        await pessoa('ana', '11955550001'); await campanha(); const guardar = (v: any) => db.systemSetting.upsert({ where: { key: 'communication_settings' }, create: { key: 'communication_settings', value: JSON.stringify(v) }, update: { value: JSON.stringify(v) } });
        await guardar({ testPhone: '11955559999' }); expect(motivos((await concluir({ type: 'campaign', id: 'camp-1' })).canais.WHATSAPP)).toEqual({ MODO_DE_TESTE: 1 }); await campanha('b'); await guardar({ automationEnabled: false, testPhone: '' }); expect(motivos((await concluir({ type: 'campaign', id: 'b' })).canais.WHATSAPP)).toEqual({ CANAL_PAUSADO: 1 });
        await campanha('c'); await guardar({ automationEnabled: true, testPhone: '' }); const url = process.env.EVO_PILOT_URL; process.env.EVO_PILOT_URL = 'http://127.0.0.1:9'; const r = await concluir({ type: 'campaign', id: 'c' }); process.env.EVO_PILOT_URL = url; expect(motivos(r.canais.WHATSAPP)).toEqual({ CANAL_INDISPONIVEL: 1 }); expect(emails.length).toBe(3); expect(evo.chamadas).toEqual([]);
    });

    it('duplo clique e pedidos simultâneos criam um lote só', async () => {
        await pessoa('ana', '11955550001', { aparelhos: 1 }); await campanha(); evo.estado.atraso = 150; const c = chave(), b = { type: 'campaign', id: 'camp-1', chave: c };
        const [x, y] = await Promise.all([enviar(b), enviar(b)]); expect([x.s, y.s]).toEqual([202, 202]); expect(x.j.envio.id).toBe(y.j.envio.id);
        expect(await enviar({ type: 'campaign', id: 'camp-1' }, 'chefe2')).toMatchObject({ s: 409, j: { codigo: 'JA_EM_ANDAMENTO', envioId: x.j.envio.id } });
        await fim(x.j.envio.id); expect((await enviar(b)).j).toMatchObject({ repetido: true, envio: { id: x.j.envio.id } }); expect([evo.chamadas.length, emails.length, pushes.length, await db.campaignRun.count()]).toEqual([1, 1, 1, 1]);
        expect((await pedir('chefe2', 'GET', '/api/campaigns/envios')).j.itens[0]).toMatchObject({ id: x.j.envio.id, status: 'CONCLUIDO' });
    });

    it('reinício: o que estava saindo vira indeterminado e só o que não foi tentado continua', async () => {
        await pessoa('ana', '11955550001'); await pessoa('bia', '11955550002'); await campanha(); evo.estado.modo = 'ok'; const feito = await concluir({ type: 'campaign', id: 'camp-1' }); evo.chamadas.length = 0; emails.length = 0;
        const z = await db.campaignDelivery.findMany({ where: { channel: 'WHATSAPP' }, orderBy: { id: 'asc' } }); await db.campaignRun.update({ where: { id: feito.id }, data: { status: 'PROCESSANDO', finishedAt: null } });
        await db.campaignDelivery.update({ where: { id: z[0].id }, data: { status: 'ENVIANDO', attemptedAt: new Date(Date.now() - 6 * 60_000) } }); await db.campaignDelivery.update({ where: { id: z[1].id }, data: { status: 'PENDENTE', attemptedAt: null } });
        await Promise.all([campanhas.retomarEnvios(), campanhas.retomarEnvios()]); const r = await fim(feito.id); expect(r).toMatchObject({ status: 'PARCIAL' }); expect(r.canais.WHATSAPP).toMatchObject({ aceitos: 1, indeterminados: 1 }); expect(evo.chamadas.length).toBe(1); expect(emails).toEqual([]);
        await db.campaignRun.update({ where: { id: feito.id }, data: { status: 'PROCESSANDO' } }); await db.campaignDelivery.update({ where: { id: z[0].id }, data: { status: 'ENVIANDO', attemptedAt: new Date() } }); await campanhas.retomarEnvios();
        expect((await db.campaignRun.findUnique({ where: { id: feito.id } })).status).toBe('PROCESSANDO'); expect(evo.chamadas.length).toBe(1); // recente demais: espera a próxima varredura
    });

    it('falha ao ler a preferência não autoriza; falha ao gravar o resultado não repete o envio', async () => {
        await pessoa('ana', '11955550001', { aparelhos: 1 }); await campanha(); const corpo = { type: 'campaign', id: 'camp-1' }, r = await enviar({ ...corpo, publico: 'CLIENTES' }), feito = await fim(r.j.envio.id); expect(feito.status).toBe('CONCLUIDO');
        await db.campaignRun.update({ where: { id: feito.id }, data: { status: 'PROCESSANDO' } }); await db.campaignDelivery.updateMany({ data: { status: 'PENDENTE' } }); evo.chamadas.length = 0; emails.length = 0; pushes.length = 0;
        await db.$executeRawUnsafe('ALTER TABLE communication_choices RENAME TO communication_choices_fora'); try { await campanhas.retomarEnvios(); } finally { await db.$executeRawUnsafe('ALTER TABLE communication_choices_fora RENAME TO communication_choices'); }
        const s = await fim(feito.id); expect(s.status).toBe('FALHOU'); expect(motivos(s.canais.EMAIL)).toEqual({ PREFERENCIA_NAO_CONFERIDA: 1 }); expect([evo.chamadas.length, emails.length, pushes.length]).toEqual([0, 0, 0]);
        await db.campaignRun.update({ where: { id: feito.id }, data: { status: 'PROCESSANDO' } }); await db.campaignDelivery.updateMany({ where: { channel: 'WHATSAPP' }, data: { status: 'PENDENTE' } });
        await db.$executeRawUnsafe(`CREATE FUNCTION recusar_aceito() RETURNS trigger AS $$ BEGIN IF NEW.status = 'ACEITO' THEN RAISE EXCEPTION 'disco'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`); await db.$executeRawUnsafe('CREATE TRIGGER t_recusar BEFORE UPDATE ON campaign_deliveries FOR EACH ROW EXECUTE FUNCTION recusar_aceito()');
        try { await campanhas.retomarEnvios(); } finally { await db.$executeRawUnsafe('DROP TRIGGER t_recusar ON campaign_deliveries'); await db.$executeRawUnsafe('DROP FUNCTION recusar_aceito'); }
        expect(evo.chamadas.length).toBe(1); expect((await db.campaignDelivery.findFirst({ where: { channel: 'WHATSAPP' } })).status).toBe('ENVIANDO'); await db.campaignDelivery.updateMany({ where: { status: 'ENVIANDO' }, data: { attemptedAt: new Date(Date.now() - 9 * 60_000) } });
        await campanhas.retomarEnvios(); expect(evo.chamadas.length).toBe(1); expect((await fim(feito.id)).canais.WHATSAPP).toMatchObject({ indeterminados: 1 });
    });

    it('parar encerra o que falta', async () => {
        for (let i = 1; i <= 4; i++) await pessoa(`p${i}`, `1195555001${i}`); await campanha(); evo.estado.atraso = 60; email = () => {}; const r = await enviar({ type: 'campaign', id: 'camp-1' }); await new Promise(f => setTimeout(f, 30));
        expect((await pedir('chefe', 'POST', `/api/campaigns/envios/${r.j.envio.id}/parar`, {})).j.envio.status).toBe('PARADO'); await new Promise(f => setTimeout(f, 900)); const n = evo.chamadas.length + emails.length; expect(n).toBeLessThan(8); await campanhas.retomarEnvios(); expect(evo.chamadas.length + emails.length).toBe(n); expect(await db.campaignDelivery.count({ where: { status: 'PENDENTE' } })).toBe(0);
        const [d] = await db.campaignDelivery.findMany({ take: 1 }); await db.campaignDelivery.update({ where: { id: d.id }, data: { status: 'ENVIANDO', attemptedAt: new Date(Date.now() - 9 * 60_000) } }); await campanhas.retomarEnvios(); expect((await db.campaignDelivery.findUnique({ where: { id: d.id } })).status).toBe('INDETERMINADO'); expect(evo.chamadas.length + emails.length).toBe(n);
    });

    it('cadastro de campanha valida datas e link, e editar funciona', async () => {
        const b = { title: 'Nova', description: 'x', startDate: '2027-01-01', endDate: '2027-01-10', link: '/client/dashboard' }; const c = await pedir('chefe', 'POST', '/api/campaigns', b); expect(c.s).toBe(200);
        expect(await pedir('chefe', 'POST', '/api/campaigns', { ...b, endDate: '2026-01-01' })).toMatchObject({ s: 422 }); expect(await pedir('chefe', 'POST', '/api/campaigns', { ...b, link: 'javascript:alert(1)' })).toMatchObject({ s: 422 }); expect(await pedir('chefe', 'POST', '/api/campaigns', { ...b, startDate: '' })).toMatchObject({ s: 422 });
        expect((await pedir('chefe', 'PUT', `/api/campaigns/${c.j.id}`, { ...b, title: 'Mudou', active: false })).s).toBe(200); expect(await db.campaign.findMany()).toMatchObject([{ title: 'Mudou', active: false }]); expect((await pedir('chefe', 'PUT', '/api/campaigns/nao-ha', b)).s).toBe(404);
    });
});
