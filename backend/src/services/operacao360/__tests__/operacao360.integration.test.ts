// Integração da Operação 360 em PostgreSQL local descartável (nome teste_*), com Evolution simulada e rede externa bloqueada.
// Rodar: OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_depois npx vitest --run operacao360
// Sem a variável, os testes são pulados. Não importa server.ts: nenhum agendador inicia.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Server } from 'http';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import { AGORA, fotografia, INSTANCIA, semear } from './cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, ligar, montarApp, URL_TESTE, variaveisDeTeste } from './ambiente';

const TODAS = ['OPERACAO_360', 'WHATSAPP_360', 'CLIENTE_360_PAINEL', 'PROMESSAS_PAGAMENTO', 'CENTRAL_DO_DIA'];
const T = '/api/operacao';
let n = 0;
const chave = () => `chave-teste-${++n}`;

describe.skipIf(!URL_TESTE)('Operação 360 — PostgreSQL descartável', () => {
    let db: any, srv: Server, base = '', evo: Awaited<ReturnType<typeof evolutionSimulada>>, rede: ReturnType<typeof bloquearRede>, consultas: string[] = [], inbox: any;
    const relogio = (s: string) => vi.setSystemTime(new Date(s));
    async function api(user: string | null, metodo: string, rota: string, corpo?: any) {
        // Toda a Operação 360 é POST com filtros no corpo; aqui a consulta é escrita como caminho?filtro=valor.
        if (metodo === 'GET' && rota.startsWith(T)) { const [r, q] = rota.split('?'); return api(user, 'POST', r, Object.fromEntries(new URLSearchParams(q))); }
        const token = user && jwt.sign({ id: user, email: 'x', name: 'x', role: user.startsWith('op-') ? 'ADMIN' : 'CLIENT' }, process.env.JWT_SECRET!, { expiresIn: '1h' });
        const r = await fetch(base + rota, { method: metodo, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
        const t = await r.text(); let j: any = t; try { j = JSON.parse(t); } catch { /* texto */ }
        return { s: r.status, j, h: r.headers };
    }
    const daMoto = (extra: object = {}) => ({ clienteId: 'c-aurora', modalidade: 'LOAN', contratoId: 'loan-moto-aurora', parcelaId: 'inst-moto-2', valor: '150.00', moeda: 'BRL', data: '2027-03-11', origem: 'CONVERSA', conversaId: 'conv-aurora', mensagemId: 'm-aurora-3', chave: chave(), ...extra });
    const daFicha = (extra: object = {}) => daMoto({ origem: 'FICHA', conversaId: undefined, mensagemId: undefined, ...extra });
    const criar = async (c = daMoto(), quem = 'op-ana') => { const r = await api(quem, 'POST', `${T}/promessas`, c); expect(r.s, JSON.stringify(r.j)).toBe(200); return r.j.promessa; };
    const agir = (id: string, acao: string, corpo: object, quem = 'op-ana') => api(quem, 'POST', `${T}/promessas/${id}/${acao}`, { chave: chave(), ...corpo });
    const fila = async (nome: string, q = '', quem = 'op-ana') => { const r = await api(quem, 'GET', `${T}/central/${nome}?${q}`); expect(r.s, JSON.stringify(r.j)).toBe(200); return r.j; };
    const cartao = async (nome: string, q = '', quem = 'op-ana') => (await api(quem, 'GET', `${T}/central?${q}`)).j.cartoes.find((c: any) => c.id === nome);
    const total = () => db.paymentPromise.count();

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url);
        db = new PrismaClient({ log: [{ emit: 'event', level: 'query' }] }); db.$on('query', (e: any) => consultas.push(e.query));
        (globalThis as any).prisma = db; // prisma.ts reaproveita esta instância
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.useFakeTimers({ toFake: ['Date'], now: AGORA });
        inbox = await import('../../inbox');
        const app = await montarApp();
        srv = await new Promise(ok => { const s = app.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as any).port}`;
    }, 60000);
    beforeEach(async () => { vi.setSystemTime(AGORA); ligar(...TODAS); evo.estado.modo = 'ok'; evo.estado.atraso = 0; evo.chamadas.length = 0; await semear(db, evo.url); consultas = []; }, 30000);
    afterAll(async () => { vi.useRealTimers(); srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); await db?.$disconnect(); expect(rede?.externas).toEqual([]); rede?.restaurar(); });

    it('T01 | tudo desligado: rotas novas não existem, sessão sem campo novo e nenhuma consulta às tabelas novas', async () => {
        ligar();
        const inexistente = await api('op-ana', 'GET', '/api/nada');
        for (const [m, r] of [['GET', '/central'], ['GET', '/central/conversas'], ['GET', '/clientes/c-aurora/ficha'], ['GET', '/clientes/busca?q=aurora'], ['POST', '/promessas'], ['GET', '/promessas/x'], ['POST', '/conversas/conv-aurora/ficha'], ['GET', '/equipe']]) {
            const x = await api('op-ana', m, T + r, m === 'POST' ? {} : undefined);
            expect([x.s, x.j]).toEqual([404, inexistente.j]);
        }
        expect((await api('op-ana', 'GET', '/api/auth/managed-access?email=op-ana@exemplo.invalid')).j).toEqual({ hasAccess: true });
        const todas = (await api('op-ana', 'GET', '/api/inbox/conversations?filter=all')).j;
        expect((await api('op-ana', 'GET', '/api/inbox/conversations?filter=promessa_hoje')).j).toEqual(todas); // filtro desconhecido sempre caiu em "todas"
        for (const f of ['unread', 'waiting', 'ai', 'human', 'mine', 'unassigned', 'closed', 'archived']) expect((await api('op-ana', 'GET', `/api/inbox/conversations?filter=${f}`)).s).toBe(200);
        expect((await api('op-ana', 'GET', '/api/inbox/conversations/conv-aurora/contact')).j.customer.id).toBe('c-aurora');
        expect((await api('op-ana', 'GET', '/api/customers/c-aurora/overview')).s).toBe(200);
        expect((await api('op-ana', 'GET', '/api/finance/today-summary')).s).toBe(200);
        expect(consultas.filter(q => /payment_promise/i.test(q))).toEqual([]);
    });

    it('T01b/T02 | banco da versão anterior, sem as tabelas: desligado funciona; ligado, só a parte de promessas falha', async () => {
        const url = URL_TESTE.replace(/\/teste_[a-z0-9_]+/, '/teste_antes'); exigirBancoDescartavel(url);
        const antigo: any = new PrismaClient({ datasources: { db: { url } } });
        await semear(antigo, evo.url);
        const metodos = ['paymentPromise', 'paymentPromiseEvent', 'paymentPromiseCredit'].map(k => [k, db[k]] as const);
        try {
            for (const [k] of metodos) Object.defineProperty(db, k, { value: antigo[k], configurable: true, writable: true });
            ligar(); expect((await api('op-ana', 'GET', '/api/inbox/conversations?filter=all')).s).toBe(200);
            ligar(...TODAS);
            const c = (await api('op-ana', 'GET', `${T}/central`)).j.cartoes;
            expect(c.filter((x: any) => x.estado === 'ERRO').map((x: any) => x.id).sort()).toEqual(['promessas_conferir', 'promessas_dia', 'promessas_nao_cumpridas']);
            expect(c.find((x: any) => x.id === 'conversas')).toMatchObject({ estado: 'OK', quantidade: 2 });
            const f = (await api('op-ana', 'POST', `${T}/conversas/conv-aurora/ficha`, {})).j.ficha;
            expect(f.promessas).toEqual({ ok: false, origem: 'Acompanhamento de promessas' }); expect(f.contratos.ok).toBe(true);
            expect(await api('op-ana', 'POST', `${T}/promessas`, daMoto())).toMatchObject({ s: 503, j: { codigo: 'INDISPONIVEL' } });
        } finally { for (const [k, v] of metodos) Object.defineProperty(db, k, { value: v, configurable: true, writable: true }); await antigo.$disconnect(); }
    });

    it('T02 | chave geral desligada vence as individuais; cada módulo liga sozinho', async () => {
        ligar(...TODAS.slice(1));
        expect((await api('op-ana', 'GET', `${T}/central`)).s).toBe(404);
        expect((await api('op-ana', 'GET', '/api/auth/managed-access?email=x')).j).toEqual({ hasAccess: false });
        ligar('OPERACAO_360', 'CENTRAL_DO_DIA');
        const c = (await api('op-ana', 'GET', `${T}/central`)).j.cartoes.map((x: any) => x.id);
        expect(c).toContain('conversas'); expect(c.some((x: string) => x.startsWith('promessas'))).toBe(false);
        expect((await api('op-ana', 'GET', `${T}/central/promessas_dia`)).s).toBe(404);
        for (const r of ['/clientes/c-aurora/ficha', '/promessas/x', '/clientes/c-aurora/promessas']) expect((await api('op-ana', 'GET', T + r)).s).toBe(403);
        expect(consultas.filter(q => /payment_promise/i.test(q))).toEqual([]);
        ligar('OPERACAO_360', 'CLIENTE_360_PAINEL');
        const f = await api('op-ana', 'GET', `${T}/clientes/c-aurora/ficha`); expect(f.s).toBe(200); expect('promessas' in f.j.ficha).toBe(false);
        expect((await api('op-ana', 'GET', `${T}/central`)).s).toBe(403);
        ligar('OPERACAO_360', 'PROMESSAS_PAGAMENTO');
        expect((await api('op-ana', 'POST', `${T}/promessas`, daFicha())).s).toBe(200);
        ligar('OPERACAO_360', 'WHATSAPP_360');
        expect((await api('op-ana', 'GET', '/api/auth/managed-access?email=x')).j.operacao360).toEqual({ whatsapp: true, cliente: false, promessas: false, central: false });
        expect((await api('op-ana', 'GET', '/api/inbox/conversations?filter=atraso')).j.items.length).toBe((await api('op-ana', 'GET', '/api/inbox/conversations?filter=all')).j.items.length);
    });

    it('T03 | sem sessão, cliente e administração fora do piloto não leem nem gravam', async () => {
        const p = await criar();
        const rotas: [string, string, any?][] = [['GET', '/central'], ['GET', '/central/promessas_dia'], ['GET', '/clientes/busca?q=aurora'], ['GET', '/clientes/c-aurora/ficha'], ['GET', '/clientes/c-aurora/promessas'], ['GET', `/promessas/${p.id}`], ['GET', '/promessas/indicadores?de=2027-03-01&ate=2027-03-31'], ['GET', '/equipe'], ['POST', '/promessas', daMoto()], ['POST', `/promessas/${p.id}/cancelar`, { versao: 1, motivo: 'teste', chave: chave() }], ['POST', '/conversas/conv-aurora/ficha', {}], ['POST', '/conversas/conv-dividido/conferir', { clienteId: 'c-bruno', cpfFinal: '2233' }]];
        process.env.OPERACAO_360_PILOTO = 'op-ana,op-beto';
        for (const [m, r, b] of rotas) {
            expect((await api(null, m, T + r, b)).s, r).toBe(401);
            for (const u of ['cli-login', 'op-fora']) { const x = await api(u, m, T + r, b); expect(x.s, `${u} ${r}`).toBe(403); expect(JSON.stringify(x.j)).not.toMatch(/Aurora|150|15000/); }
        }
        expect((await api('cli-login', 'GET', '/api/auth/managed-access?email=x')).j).toEqual({ hasAccess: false });
        expect((await api('op-fora', 'GET', '/api/auth/managed-access?email=x')).j).toEqual({ hasAccess: false });
        expect((await api('op-ana', 'GET', `${T}/equipe`)).j.itens.map((u: any) => u.id).sort()).toEqual(['op-ana', 'op-beto']);
        expect(await total()).toBe(1);
        // Fechado por padrão: sem piloto e sem abertura explícita, ninguém, mesmo com as partes ligadas.
        for (const v of ['', ' , ', 'nao-existe', '*']) { process.env.OPERACAO_360_PILOTO = v; delete process.env.OPERACAO_360_TODOS; for (const u of ['op-ana', 'op-beto']) { for (const [m, r, b] of rotas) expect((await api(u, m, T + r, b)).s, `"${v}" ${u} ${r}`).toBe(403); expect((await api(u, 'GET', '/api/auth/managed-access?email=x')).j).toEqual({ hasAccess: false }); } }
        process.env.OPERACAO_360_PILOTO = 'op-ana,op-beto';
        // Escopos misturados: conversa de outra instância e parcela de outro cliente.
        await db.waConversation.create({ data: { id: 'conv-alheia', instance: 'outra-instancia', remoteJid: '5511955550001@s.whatsapp.net', customerId: 'c-aurora' } });
        expect((await api('op-ana', 'POST', `${T}/conversas/conv-alheia/ficha`, {})).s).toBe(404);
        expect((await api('op-ana', 'POST', `${T}/promessas`, daMoto({ conversaId: 'conv-alheia', mensagemId: undefined }))).s).toBe(404);
    });

    it('T04 | identidade: telefone nunca basta; conferência vale só para a conversa, o operador e o prazo', async () => {
        expect((await api('op-ana', 'POST', `${T}/conversas/conv-dividido/ficha`, {})).j).toEqual({ identidade: 'PENDENTE', ficha: null });
        const busca = (await api('op-ana', 'GET', `${T}/clientes/busca?q=5511955550002`)).j.itens;
        expect(busca.map((c: any) => c.id)).toEqual(['c-bia', 'c-bruno']);
        expect(JSON.stringify(busca)).not.toMatch(/99900022233|99900033344|955550002|2233/);
        for (const q of ['11955550002', '1155550002', '(11) 95555-0002', '+55 11 95555 0002']) expect((await api('op-ana', 'GET', `${T}/clientes/busca?q=${encodeURIComponent(q)}`)).j.itens.length, q).toBe(2);
        expect((await api('op-ana', 'GET', `${T}/clientes/busca?q=14155550100`)).j.itens).toEqual([]); // número internacional não vira brasileiro
        const p = (final: string, clienteId = 'c-bruno') => api('op-ana', 'POST', `${T}/conversas/conv-dividido/conferir`, { clienteId, cpfFinal: final });
        expect((await p('0000')).j.codigo).toBe('CPF_NAO_CONFERE');
        const { comprovante } = (await p('2233')).j;
        const f = (await api('op-ana', 'POST', `${T}/conversas/conv-dividido/ficha`, { comprovante })).j;
        expect(f).toMatchObject({ identidade: 'CONFERENCIA', ficha: { cliente: { id: 'c-bruno' } } });
        expect((await api('op-beto', 'POST', `${T}/conversas/conv-dividido/ficha`, { comprovante })).j.identidade).toBe('PENDENTE');
        expect((await api('op-ana', 'POST', `${T}/conversas/conv-sem-cadastro/ficha`, { comprovante })).j.identidade).toBe('PENDENTE');
        expect((await db.waConversation.findUnique({ where: { id: 'conv-dividido' } })).customerId).toBeNull(); // não grava vínculo
        const b = { clienteId: 'c-bruno', modalidade: 'LOAN', contratoId: 'loan-diario-bruno', parcelaId: 'inst-dia-3', valor: '50', data: '2027-03-12', origem: 'CONVERSA', conversaId: 'conv-dividido' };
        expect((await api('op-ana', 'POST', `${T}/promessas`, { ...b, chave: chave() })).j.codigo).toBe('IDENTIDADE_NAO_CONFIRMADA');
        expect((await api('op-ana', 'POST', `${T}/promessas`, { ...b, verificacao: comprovante, clienteId: 'c-bia', contratoId: 'loan-quitado-bia', parcelaId: 'inst-bia-1', chave: chave() })).j.codigo).toBe('IDENTIDADE_NAO_CONFIRMADA');
        expect((await api('op-ana', 'POST', `${T}/promessas`, { ...b, verificacao: comprovante, chave: chave() })).s).toBe(200);
        relogio('2027-03-10T17:31:00Z');
        expect((await api('op-ana', 'POST', `${T}/conversas/conv-dividido/ficha`, { comprovante })).j.identidade).toBe('PENDENTE');
        for (let i = 0; i < 5; i++) await p('9999');
        expect((await p('2233')).s).toBe(429);
        expect((await api('op-ana', 'GET', `${T}/clientes/c-davi/ficha`)).j.ficha.contratos.dados[0]).toMatchObject({ saldoConferido: false, principalCentavos: null, quitacaoCentavos: null });
        const aurora = (await api('op-ana', 'POST', `${T}/conversas/conv-aurora/ficha`, {})).j.ficha;
        expect(aurora.contratos.dados.length).toBe(2); expect(aurora.cliente.contato).toBe('(11) •••••-0001'); expect(JSON.stringify(aurora)).not.toContain('99900011122');
    });

    it('T05 | mensagens: repetição, eco fromMe, iguais com ids diferentes, fora de ordem, reconexão e ouvintes', async () => {
        const rec = (id: string, texto: string, seg: number, fromMe = false) => ({ key: { id, remoteJid: '5511955550001@s.whatsapp.net', fromMe }, message: { conversation: texto }, messageTimestamp: Math.floor(+AGORA / 1000) + seg });
        const up = (r: any) => inbox.handleWebhookEvent({ event: 'messages.upsert', data: r }, INSTANCIA);
        const antes = (await db.waMessage.count({ where: { conversationId: 'conv-aurora' } }));
        relogio('2027-03-10T17:02:00Z');
        expect((await up(rec('A1', 'ok', 60))).created).toBe(true); expect((await up(rec('A1', 'ok', 60))).created).toBe(false);
        expect((await up(rec('A2', 'ok', 60))).created).toBe(true); // texto e minuto iguais, id diferente
        await up(rec('A0', 'chegou atrasada', 30)); await up(rec('E1', 'eco do celular', 61, true));
        await inbox.handleWebhookEvent({ event: 'messages.update', data: { keyId: 'E1', status: 'READ' } }, INSTANCIA); await inbox.handleWebhookEvent({ event: 'messages.update', data: { keyId: 'E1', status: 'DELIVERY_ACK' } }, INSTANCIA);
        const m = (await api('op-ana', 'GET', '/api/inbox/conversations/conv-aurora/messages?limit=50')).j.items;
        expect(m.length).toBe(antes + 4); expect(m.slice(-4).map((x: any) => x.externalId)).toEqual(['A0', 'A1', 'A2', 'E1'].map(x => expect.stringMatching(new RegExp(x === 'A1' || x === 'A2' ? 'A[12]' : x))));
        expect(m.find((x: any) => x.externalId === 'E1')).toMatchObject({ fromMe: true, status: 'READ' });
        expect(evo.chamadas).toEqual([]); // eco não gera resposta
        expect((await api('op-ana', 'GET', `/api/inbox/conversations/conv-aurora/messages?limit=10&before=${encodeURIComponent(m[m.length - 4].timestamp)}`)).j.items.some((x: any) => x.externalId === 'A1')).toBe(false);
        const ouvintes = inbox.inboxBus.listenerCount('event'), ctrl = new AbortController(), token = jwt.sign({ id: 'op-ana' }, process.env.JWT_SECRET!);
        const s = await fetch(`${base}/api/inbox/stream`, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal }); await s.body!.getReader().read();
        expect(inbox.inboxBus.listenerCount('event')).toBe(ouvintes + 1); ctrl.abort();
        await vi.waitFor(() => expect(inbox.inboxBus.listenerCount('event')).toBe(ouvintes));
    });

    it('T06 | atendimento: assumir, responder pelo adaptador simulado, clique duplo, tempo esgotado e devolver à IA', async () => {
        const v = async (id: string) => db.waConversation.findUnique({ where: { id } });
        expect((await api('op-ana', 'POST', '/api/inbox/conversations/conv-dividido/assume', { version: 0 })).j.conversation).toMatchObject({ mode: 'HUMAN_ACTIVE', assignedTo: 'op-ana' });
        expect((await api('op-beto', 'POST', '/api/inbox/conversations/conv-dividido/assume', { version: 0 })).s).toBe(409); // ação desatualizada
        expect((await api('op-beto', 'POST', '/api/inbox/conversations/conv-dividido/send', { text: 'oi', clientRequestId: 'r-beto' })).s).toBe(409);
        const envio = { text: 'Olá', clientRequestId: 'r-1' };
        const r = await Promise.all([api('op-ana', 'POST', '/api/inbox/conversations/conv-dividido/send', envio), api('op-ana', 'POST', '/api/inbox/conversations/conv-dividido/send', envio)]);
        expect(evo.chamadas.length).toBe(1); expect(evo.chamadas[0].corpo).toMatchObject({ number: '5511955550002', text: 'Olá' }); expect(r.some(x => x.s === 200)).toBe(true);
        expect((await api('op-ana', 'POST', '/api/inbox/conversations/conv-dividido/send', envio)).j.duplicate).toBe(true); expect(evo.chamadas.length).toBe(1);
        evo.estado.modo = 'sem_resposta';
        const t = await api('op-ana', 'POST', '/api/inbox/conversations/conv-dividido/send', { text: 'Segue', clientRequestId: 'r-2' });
        expect(t).toMatchObject({ s: 202, j: { message: { status: 'UNKNOWN' } } }); expect(evo.chamadas.length).toBe(2);
        evo.estado.modo = 'ok';
        expect((await api('op-ana', 'POST', '/api/inbox/conversations/conv-dividido/send', { text: 'Segue', clientRequestId: 'r-2' })).j).toMatchObject({ duplicate: true, message: { status: 'UNKNOWN' } });
        expect(evo.chamadas.length).toBe(2); // não reenvia sozinho
        evo.estado.modo = 'sem_resposta'; ligar();
        expect((await api('op-ana', 'POST', '/api/inbox/conversations/conv-dividido/send', { text: 'Legado', clientRequestId: 'r-3' })).s).toBe(502); // desligado: resposta de antes
        const c = await v('conv-dividido');
        expect((await api('op-ana', 'POST', '/api/inbox/conversations/conv-dividido/return-ai', { version: c.version })).j.conversation).toMatchObject({ mode: 'AI_ACTIVE', assignedTo: null });
    });

    it('T07 | ponta a ponta: a mensagem não cria nada; confirmar cria uma promessa, visível nas três visões e após a virada', async () => {
        relogio('2027-03-10T17:00:00Z');
        await inbox.handleWebhookEvent({ event: 'messages.upsert', data: { key: { id: 'PG', remoteJid: '5511955550001@s.whatsapp.net', fromMe: false }, message: { conversation: 'Pago 150 amanhã' }, messageTimestamp: +AGORA / 1000 } }, INSTANCIA);
        for (const r of [`${T}/central`, `${T}/clientes/c-aurora/ficha`]) await api('op-ana', 'GET', r);
        expect(await total()).toBe(0);
        const m = await db.waMessage.findFirst({ where: { externalId: 'PG' } });
        const p = await criar(daMoto({ mensagemId: m.id, responsavelId: 'op-beto' }));
        expect(p).toMatchObject({ valorCentavos: 15000, moeda: 'BRL', data: '2027-03-11', hora: null, estado: 'OPEN', prazo: 'AGENDADA', contratoId: 'loan-moto-aurora', parcelaId: 'inst-moto-2', autor: { id: 'op-ana' }, responsavel: { id: 'op-beto' }, conversaId: 'conv-aurora', mensagemId: m.id });
        expect(await total()).toBe(1);
        expect((await api('op-ana', 'POST', `${T}/conversas/conv-aurora/ficha`, {})).j.ficha.promessas.dados.itens.map((x: any) => x.id)).toEqual([p.id]); // conversa
        expect((await api('op-ana', 'GET', `${T}/clientes/c-aurora/ficha`)).j.ficha.promessas.dados.itens.map((x: any) => x.id)).toEqual([p.id]); // cadastro
        expect((await fila('promessas_dia', 'data=2027-03-11')).itens.map((x: any) => x.id)).toEqual([p.id]);
        expect((await fila('promessas_dia', 'data=2027-03-10')).total).toBe(0);
        relogio('2027-03-11T02:59:59Z'); expect((await fila('promessas_dia')).total).toBe(0); // 23h59 do dia 10
        relogio('2027-03-11T03:00:00Z'); const hoje = await fila('promessas_dia'); // 00h00 do dia 11
        expect(hoje.data).toBe('2027-03-11'); expect(hoje.itens[0]).toMatchObject({ id: p.id, valorCentavos: 15000, promessa: { prazo: 'PARA_HOJE' } });
        expect(evo.chamadas).toEqual([]);
    });

    it('T08 | idempotência, concorrência, versão antiga e transação que falha', async () => {
        const c = daMoto();
        const r = await Promise.all([1, 2, 3].map(() => api('op-ana', 'POST', `${T}/promessas`, c)));
        expect(new Set(r.map(x => x.j.promessa?.id)).size).toBe(1); expect(r.every(x => x.s === 200)).toBe(true); expect(r.filter(x => !x.j.repetida).length).toBe(1);
        expect((await api('op-ana', 'POST', `${T}/promessas`, { ...c, valor: '151.00' })).j.codigo).toBe('CHAVE_REUTILIZADA');
        expect((await api('op-beto', 'POST', `${T}/promessas`, c)).j).toMatchObject({ codigo: 'PROMESSA_JA_EXISTE', existente: { id: r[0].j.promessa.id, versao: 1, data: '2027-03-11' } }); // chave é por pessoa
        expect(await total()).toBe(1); expect(await db.paymentPromiseEvent.count()).toBe(1);
        const d = await Promise.all(['op-ana', 'op-beto'].map(u => api(u, 'POST', `${T}/promessas`, daFicha({ parcelaId: 'inst-moto-3', chave: chave() }))));
        expect(d.map(x => x.s).sort()).toEqual([200, 409]); expect(d.find(x => x.s === 409)!.j.codigo).toBe('PROMESSA_JA_EXISTE'); expect(await total()).toBe(2);
        const id = r[0].j.promessa.id;
        const e = await Promise.all([agir(id, 'corrigir', { versao: 1, valor: '100', motivo: 'valor certo' }), agir(id, 'responsavel', { versao: 1, responsavelId: 'op-beto' }, 'op-beto')]);
        expect(e.map(x => x.s).sort()).toEqual([200, 409]); expect(e.find(x => x.s === 409)!.j.codigo).toBe('VERSAO_ANTIGA');
        expect((await db.paymentPromise.findUnique({ where: { id } })).version).toBe(2); expect(await db.paymentPromiseEvent.count({ where: { promiseId: id } })).toBe(2);
        // Falha no meio da transação: nem registro nem evento ficam.
        await db.$executeRawUnsafe(`ALTER TABLE payment_promise_events ADD CONSTRAINT falha_simulada CHECK (action <> 'CANCEL')`);
        try { expect((await agir(id, 'cancelar', { versao: 2, motivo: 'desistiu' })).s).toBe(503); } finally { await db.$executeRawUnsafe('ALTER TABLE payment_promise_events DROP CONSTRAINT falha_simulada'); }
        expect(await db.paymentPromise.findUnique({ where: { id } })).toMatchObject({ status: 'OPEN', version: 2 });
        for (const k of [undefined, '', 'curta', 'com espaço aqui']) expect((await api('op-ana', 'POST', `${T}/promessas`, { ...daMoto(), chave: k })).j.codigo).toBe('CHAVE_OBRIGATORIA');
    });

    it('T09 | reagendar, trocar responsável, cancelar, filas e prazos com e sem horário', async () => {
        const p = await criar();
        const n2 = (await agir(p.id, 'reagendar', { versao: 1, data: '2027-03-12', motivo: 'recebe na sexta' })).j.promessa;
        expect(n2).toMatchObject({ data: '2027-03-12', estado: 'OPEN', versao: 1, substitui: p.id, valorCentavos: 15000 });
        expect((await api('op-ana', 'GET', `${T}/promessas/${p.id}`)).j.promessa).toMatchObject({ estado: 'REPLACED', historico: [{ acao: 'CREATE' }, { acao: 'RESCHEDULE', motivo: 'recebe na sexta' }] });
        expect((await fila('promessas_dia', 'data=2027-03-11')).total).toBe(0); expect((await fila('promessas_dia', 'data=2027-03-12')).total).toBe(1);
        const ind = (await api('op-ana', 'GET', `${T}/promessas/indicadores?de=2027-03-01&ate=2027-03-31`)).j; expect(ind.prometido).toEqual({ quantidade: 1, valorCentavos: 15000 }); expect(ind.previstas.quantidade).toBe(1);
        expect((await agir(p.id, 'cancelar', { versao: 2, motivo: 'já substituída' })).j.codigo).toBe('ESTADO_NAO_PERMITE');
        const t = (await agir(n2.id, 'responsavel', { versao: 1, responsavelId: 'op-beto' })).j.promessa; expect(t).toMatchObject({ versao: 2, responsavel: { id: 'op-beto', nome: 'Operador Beto' } });
        expect((await fila('promessas_dia', 'data=2027-03-12&escopo=minha')).total).toBe(0); expect((await fila('promessas_dia', 'data=2027-03-12&escopo=minha', 'op-beto')).total).toBe(1);
        expect((await fila('promessas_dia', 'data=2027-03-12&escopo=equipe')).total).toBe(1); expect((await fila('promessas_dia', 'data=2027-03-12&responsavel=op-beto')).total).toBe(1);
        expect((await agir(n2.id, 'responsavel', { versao: 2, responsavelId: 'cli-login' })).j.codigo).toBe('RESPONSAVEL_INVALIDO');
        expect((await agir(n2.id, 'cancelar', { versao: 2 })).j.codigo).toBe('MOTIVO_OBRIGATORIO');
        expect((await agir(n2.id, 'cancelar', { versao: 2, motivo: 'cliente desistiu' })).j.promessa.estado).toBe('CANCELLED'); expect((await fila('promessas_dia', 'data=2027-03-12')).total).toBe(0);
        // Horário explícito: vence no fim do minuto. Sem horário: no fim do dia local. Virada de mês.
        const h = await criar(daMoto({ data: '2027-03-11', hora: '15:30' }));
        relogio('2027-03-11T18:30:59Z'); expect((await fila('promessas_conferir')).total).toBe(0);
        relogio('2027-03-11T18:31:00Z'); expect((await fila('promessas_conferir')).itens[0]).toMatchObject({ id: h.id, situacao: 'Sem pagamento confirmado' });
        expect((await db.paymentPromise.findUnique({ where: { id: h.id } })).status).toBe('OPEN'); // passar do prazo não muda estado
        const v = await criar(daFicha({ parcelaId: 'inst-moto-3', data: '2027-03-31' }));
        relogio('2027-04-01T02:59:00Z'); expect((await api('op-ana', 'GET', `${T}/promessas/${v.id}`)).j.promessa.prazo).toBe('PARA_HOJE');
        relogio('2027-04-01T03:00:00Z'); expect((await api('op-ana', 'GET', `${T}/promessas/${v.id}`)).j.promessa).toMatchObject({ prazo: 'PRAZO_PASSADO', data: '2027-03-31' });
        expect((await agir(v.id, 'nao-cumprida', { versao: 1 })).j.promessa.estado).toBe('BROKEN'); expect((await fila('promessas_nao_cumpridas')).itens.map((x: any) => x.id)).toEqual([]); // há outra em aberto no mesmo contrato
        await agir(h.id, 'cancelar', { versao: 1, motivo: 'encerrada' }); expect((await fila('promessas_nao_cumpridas')).itens.map((x: any) => x.id)).toEqual([v.id]);
    });

    it('T10 | valores e vínculos', async () => {
        const tenta = async (x: object) => { const r = await api('op-ana', 'POST', `${T}/promessas`, daFicha(x)); return r.s === 200 ? r.j.promessa.valorCentavos : r.j.codigo; };
        for (const [v, e] of [['0', 'VALOR_INVALIDO'], ['0.00', 'VALOR_INVALIDO'], ['-10', 'VALOR_INVALIDO'], ['10.001', 'VALOR_INVALIDO'], ['1,50', 'VALOR_INVALIDO'], ['1e3', 'VALOR_INVALIDO'], ['', 'VALOR_INVALIDO'], ['abc', 'VALOR_INVALIDO'], [null, 'VALOR_INVALIDO'], ['999999999', 'VALOR_INVALIDO']] as const) expect(await tenta({ valor: v }), String(v)).toBe(e);
        expect(await tenta({ moeda: 'USD' })).toBe('MOEDA_INVALIDA');
        for (const [d, e] of [['2027-02-30', 'DATA_INVALIDA'], ['11/03/2027', 'DATA_INVALIDA'], ['', 'DATA_INVALIDA'], ['2027-03-09', 'DATA_PASSADA'], ['2029-01-01', 'DATA_INVALIDA']]) expect(await tenta({ data: d }), d).toBe(e);
        expect(await tenta({ data: '2027-03-10', hora: '13:59' })).toBe('DATA_PASSADA'); expect(await tenta({ hora: '25:00' })).toBe('HORA_INVALIDA');
        expect(await tenta({ parcelaId: 'inst-moto-1' })).toBe('OBRIGACAO_ENCERRADA'); expect(await tenta({ parcelaId: 'inst-moto-x' })).toBe('OBRIGACAO_ENCERRADA');
        expect(await tenta({ parcelaId: 'inst-clt-jul' })).toBe('OBRIGACAO_NAO_ENCONTRADA'); expect(await tenta({ parcelaId: 'inst-dia-1' })).toBe('OBRIGACAO_NAO_ENCONTRADA');
        expect(await tenta({ contratoId: 'loan-diario-bruno', parcelaId: 'inst-dia-1' })).toBe('OBRIGACAO_NAO_ENCONTRADA'); expect(await tenta({ parcelaId: null })).toBe('PARCELA_OBRIGATORIA');
        expect(await tenta({ clienteId: 'c-bia', contratoId: 'loan-quitado-bia', parcelaId: 'inst-bia-1' })).toBe('OBRIGACAO_ENCERRADA');
        expect(await tenta({ valor: '250.01' })).toBe('ACIMA_DO_SALDO'); expect(await tenta({ observacao: 'x'.repeat(501) })).toBe('OBSERVACAO_LONGA');
        expect(await total()).toBe(0);
        expect(await tenta({ valor: '0.01' })).toBe(1); expect(await tenta({ valor: '250', parcelaId: 'inst-moto-3' })).toBe(25000);
        expect(await tenta({ contratoId: 'loan-clt-aurora', parcelaId: 'inst-clt-jul', valor: '300.5', acimaDoSaldoRevisado: true })).toBe(30050);
        expect(await db.paymentPromise.findFirst({ where: { loanId: 'loan-clt-aurora' } })).toMatchObject({ obligationKind: 'INTEREST' });
        const cel = { clienteId: 'c-celia', modalidade: 'PHONE', contratoId: 'sale-celia', parcelaId: 'cel-1' };
        expect(await tenta({ ...cel, valor: '70.06' })).toBe('ACIMA_DO_SALDO'); expect(await tenta({ ...cel, valor: '70.05' })).toBe(7005);
        expect(await db.paymentPromise.findFirst({ where: { modality: 'PHONE' } })).toMatchObject({ loanId: null, installmentId: null, phoneInstallmentId: 'cel-1' });
        const davi = { clienteId: 'c-davi', contratoId: 'loan-antigo-davi', parcelaId: null }; expect(await tenta({ ...davi, valor: '80' })).toBe(8000);
        expect(await db.paymentPromise.findFirst({ where: { customerId: 'c-davi' } })).toMatchObject({ obligationKind: 'CONTRACT', installmentId: null }); expect(await tenta({ ...davi, valor: '81' })).toBe('PROMESSA_JA_EXISTE');
        // O banco também recusa mistura de modalidades e valor zero.
        const cru = (cols: string) => db.$executeRawUnsafe(`INSERT INTO payment_promises (id, modality, obligation_kind, customer_id, origin, promised_date, due_at, author_id, owner_id, ${cols.split('=>')[0]}) VALUES ('cru','LOAN','INSTALLMENT','c','FICHA','2027-03-11',now(),'a','a', ${cols.split('=>')[1]})`);
        await expect(cru("loan_id, installment_id, phone_sale_id, amount_cents=>'l','i','s',100")).rejects.toThrow(); await expect(cru("loan_id, installment_id, amount_cents=>'l','i',0")).rejects.toThrow();
        // Cliente de juros: a promessa não muda principal nem parcela.
        expect(await db.loan.findUnique({ where: { id: 'loan-clt-aurora' } })).toMatchObject({ remainingAmount: 1000, principalAmount: 1000 }); expect((await db.installment.findUnique({ where: { id: 'inst-clt-jul' } })).amount).toBe(300);
    });

    it('T11 | conferência só com pagamento oficial, sem crédito em dobro, com estorno e renegociação sinalizados', async () => {
        const p = await criar(); const ver = async (id = p.id) => (await api('op-ana', 'GET', `${T}/promessas/${id}`)).j.promessa.conferencia;
        const recibo = (id: string, amount: number, status: string, em: string, installmentId = 'inst-moto-2') => db.paymentReceipt.create({ data: { id, installmentId, customerId: 'c-aurora', receiptUrl: '/x', amount, status, createdAt: new Date(em) } });
        await recibo('r-antes', 150, 'APPROVED', '2027-03-10T10:00:00Z'); expect((await ver()).situacao).toBe('SEM_PAGAMENTO'); // pagamento anterior ao combinado
        relogio('2027-03-11T13:00:00Z');
        await recibo('r-pend', 150, 'PENDING', '2027-03-11T12:00:00Z'); expect(await ver()).toMatchObject({ situacao: 'A_CONFERIR', comprovantesPendentes: 1, creditos: [] });
        const f = (creditos: any[], extra = {}) => agir(p.id, 'cumprir', { versao: 1, revisado: true, creditos, ...extra });
        expect((await f([{ tipo: 'RECEIPT', id: 'r-pend' }])).j.codigo).toBe('SEM_PAGAMENTO_COMPATIVEL'); expect((await f([{ tipo: 'RECEIPT', id: 'r-antes' }])).j.codigo).toBe('SEM_PAGAMENTO_COMPATIVEL'); expect((await f([])).j.codigo).toBe('SEM_PAGAMENTO_COMPATIVEL');
        await recibo('r-parcial', 100, 'APPROVED', '2027-03-11T12:10:00Z'); expect((await ver()).situacao).toBe('A_CONFERIR'); expect((await f([{ tipo: 'RECEIPT', id: 'r-parcial' }])).j.codigo).toBe('PAGAMENTO_PARCIAL');
        await db.transaction.create({ data: { id: 'tx-parc', type: 'IN', category: 'PAYMENT', amount: 60, date: new Date('2027-03-11T12:30:00Z'), description: 'Pagamento parcial contrato:loan-moto-aurora method:PIX' } });
        expect(await ver()).toMatchObject({ situacao: 'COMPATIVEL' }); expect((await db.paymentPromise.findUnique({ where: { id: p.id } })).status).toBe('OPEN'); // nada automático
        const outra = await criar(daFicha({ parcelaId: 'inst-moto-3', valor: '60', data: '2027-03-12' })); await db.paymentPromise.update({ where: { id: outra.id }, data: { createdAt: AGORA } });
        expect((await f([{ tipo: 'RECEIPT', id: 'r-parcial' }, { tipo: 'TRANSACTION', id: 'tx-parc' }], { revisado: false })).j.codigo).toBe('REVISAO_OBRIGATORIA');
        const ok = await f([{ tipo: 'RECEIPT', id: 'r-parcial' }, { tipo: 'TRANSACTION', id: 'tx-parc' }]); expect(ok.j.promessa).toMatchObject({ estado: 'FULFILLED', conferencia: { situacao: 'CONFIRMADA' } });
        expect(await ver(outra.id)).toMatchObject({ situacao: 'A_CONFERIR', motivo: expect.stringContaining('outra promessa') });
        expect((await agir(outra.id, 'cumprir', { versao: 1, revisado: true, creditos: [{ tipo: 'TRANSACTION', id: 'tx-parc' }] })).j.codigo).toBe('CREDITO_JA_USADO');
        await expect(db.paymentPromiseCredit.create({ data: { promiseId: outra.id, kind: 'TRANSACTION', creditId: 'tx-parc', amountCents: 6000 } })).rejects.toThrow(); // o banco garante
        await db.paymentReceipt.update({ where: { id: 'r-parcial' }, data: { status: 'REJECTED' } }); expect((await ver()).situacao).toBe('REVISAR'); // desfeito depois
        expect((await agir(p.id, 'nao-cumprida', { versao: 2 })).j.codigo).toBe('MOTIVO_OBRIGATORIO'); expect((await agir(p.id, 'nao-cumprida', { versao: 2, motivo: 'pagamento desfeito' })).j.promessa.estado).toBe('BROKEN');
        await db.installment.update({ where: { id: 'inst-moto-3' }, data: { status: 'CANCELLED' } }); expect(await ver(outra.id)).toMatchObject({ situacao: 'REVISAR', motivo: expect.stringContaining('renegociada') });
        expect((await agir(outra.id, 'reagendar', { versao: 1, data: '2027-03-20' })).j.codigo).toBe('OBRIGACAO_ENCERRADA');
        // Celular: baixa parcial, baixa válida e estorno.
        const cel = await criar(daFicha({ clienteId: 'c-celia', modalidade: 'PHONE', contratoId: 'sale-celia', parcelaId: 'cel-1', valor: '70.05', data: '2027-03-12' }));
        const pg = await db.phoneSalePayment.create({ data: { saleId: 'sale-celia', provider: 'MANUAL', amountCents: 7005, status: 'PAID', paidAt: new Date('2027-03-11T14:00:00Z') } }); const al = await db.phonePaymentAllocation.create({ data: { paymentId: pg.id, installmentId: 'cel-1', amountCents: 7005 } });
        expect(await ver(cel.id)).toMatchObject({ situacao: 'COMPATIVEL', creditos: [{ tipo: 'PHONE_ALLOCATION', valorCentavos: 7005 }] });
        expect((await agir(cel.id, 'cumprir', { versao: 1, revisado: true, creditos: [{ tipo: 'PHONE_ALLOCATION', id: al.id }] })).j.promessa.estado).toBe('FULFILLED');
        await db.phoneSalePayment.update({ where: { id: pg.id }, data: { status: 'REFUNDED' } }); expect((await ver(cel.id)).situacao).toBe('REVISAR');
        expect((await agir(outra.id, 'nao-cumprida', { versao: 1 })).j.codigo).toBe('PRAZO_ABERTO');
    });

    it('T11b | encargos na baixa manual, pagamento online sem contar duas vezes, quitação total e fila de não cumpridas', async () => {
        const ver = async (id: string) => (await api('op-ana', 'GET', `${T}/promessas/${id}`)).j.promessa;
        const recibo = (id: string, installmentId: string, amount: number, em: string, extra = {}) => db.paymentReceipt.create({ data: { id, installmentId, customerId: 'c-aurora', receiptUrl: '/x', amount, status: 'APPROVED', createdAt: new Date(em), ...extra } });
        // Comprovante parcial aprovado antes do combinado não esconde a baixa manual feita depois; os encargos entram.
        await db.installment.update({ where: { id: 'inst-moto-2' }, data: { lateFeeAmount: 72 } }); await recibo('r-velho', 'inst-moto-2', 20, '2027-03-09T12:00:00Z');
        const p1 = await criar(daMoto({ valor: '322.00' })); await db.installment.update({ where: { id: 'inst-moto-2' }, data: { status: 'PAID', paidAt: new Date('2027-03-10T18:00:00Z') } }); relogio('2027-03-10T19:00:00Z');
        expect((await ver(p1.id)).conferencia).toMatchObject({ situacao: 'COMPATIVEL', creditos: [{ tipo: 'INSTALLMENT', valorCentavos: 32200 }, { tipo: 'RECEIPT' }].slice(0, 1) });
        expect((await agir(p1.id, 'cumprir', { versao: 1, revisado: true, creditos: [{ tipo: 'INSTALLMENT', id: 'inst-moto-2' }] })).j.promessa.estado).toBe('FULFILLED');
        // Pagamento online grava cobrança e comprovante do mesmo dinheiro: conta uma vez.
        const p2 = await criar(daFicha({ parcelaId: 'inst-moto-3', valor: '150', data: '2027-03-11' }));
        await db.paymentCharge.create({ data: { id: 'cob-1', customerId: 'c-aurora', loanId: 'loan-moto-aurora', installmentId: 'inst-moto-3', chargeType: 'INSTALLMENT', description: 'x', amountCents: 15000, paidAmountCents: 15000, status: 'PAID', paidAt: new Date('2027-03-10T20:00:00Z') } }); await recibo('r-online', 'inst-moto-3', 150, '2027-03-10T20:00:00Z', { reviewedBy: 'INFINITEPAY' });
        relogio('2027-03-12T12:00:00Z'); expect((await ver(p2.id)).conferencia.creditos.map((c: any) => [c.tipo, c.valorCentavos])).toEqual([['RECEIPT', 15000]]);
        // Não cumprida sai da fila quando a obrigação foi paga por outra promessa; e volta a valer se o pagamento ainda pode confirmá-la.
        await agir(p2.id, 'nao-cumprida', { versao: 1 }); expect((await fila('promessas_nao_cumpridas')).itens.map((i: any) => [i.id, i.situacao])).toEqual([[p2.id, 'Revisar']]);
        const p3 = await criar(daFicha({ parcelaId: 'inst-moto-3', valor: '100', data: '2027-03-13' })); await db.paymentPromise.update({ where: { id: p3.id }, data: { createdAt: AGORA } });
        expect((await agir(p3.id, 'cumprir', { versao: 1, revisado: true, creditos: [{ tipo: 'RECEIPT', id: 'r-online' }] })).s).toBe(200); await db.installment.update({ where: { id: 'inst-moto-3' }, data: { status: 'PAID', paidAt: new Date() } });
        expect((await fila('promessas_nao_cumpridas')).total).toBe(0);
        // Contrato sem recorrência quitado de uma vez: não manda cobrar quem já pagou.
        const p4 = await criar(daFicha({ clienteId: 'c-davi', contratoId: 'loan-antigo-davi', parcelaId: null, valor: '80', data: '2027-03-20' })); await db.loan.update({ where: { id: 'loan-antigo-davi' }, data: { status: 'COMPLETED', remainingAmount: 0 } });
        expect((await ver(p4.id)).conferencia).toMatchObject({ situacao: 'REVISAR', motivo: expect.stringContaining('quitado') });
    });

    it('T12 | nada financeiro muda e nenhum canal externo é chamado em todo o fluxo de promessas', async () => {
        relogio('2027-03-10T17:00:00Z'); const antes = await fotografia(db);
        await api('op-ana', 'GET', `${T}/central`); for (const c of (await api('op-ana', 'GET', `${T}/central`)).j.cartoes) await api('op-ana', 'GET', `${T}/central/${c.id}`);
        await api('op-ana', 'GET', `${T}/clientes/c-aurora/ficha`); await api('op-ana', 'POST', `${T}/conversas/conv-aurora/ficha`, {}); await api('op-ana', 'GET', `${T}/clientes/busca?q=aurora`);
        for (const x of ['atraso', 'promessa_hoje', 'retorno_vencido']) await api('op-ana', 'GET', `/api/inbox/conversations?filter=${x}`);
        const p = await criar(); await agir(p.id, 'corrigir', { versao: 1, valor: '140.00', observacao: 'paga à tarde', motivo: 'valor certo' });
        const n2 = (await agir(p.id, 'reagendar', { versao: 2, data: '2027-03-12' })).j.promessa; await agir(n2.id, 'responsavel', { versao: 1, responsavelId: 'op-beto' });
        await agir(n2.id, 'cancelar', { versao: 2, motivo: 'fim do teste' }); const q = await criar(daFicha({ parcelaId: 'inst-moto-3' })); relogio('2027-03-12T12:00:00Z'); await agir(q.id, 'nao-cumprida', { versao: 1 });
        expect(await fotografia(db)).toEqual(antes); expect(evo.chamadas).toEqual([]); expect(rede.externas).toEqual([]);
        expect(await db.paymentPromise.count()).toBe(3);
        expect((await db.paymentPromiseEvent.findMany({ orderBy: { createdAt: 'asc' } })).length).toBe(8);
        expect(JSON.stringify(await db.paymentPromiseEvent.findMany())).not.toContain('paga à tarde'); // observação não vai para o histórico
    });

    it('T13 | cartão = lista = fonte; previsto e recebido iguais ao painel; promessa não soma em finanças', async () => {
        const confere = async (q = '') => { const r = (await api('op-ana', 'GET', `${T}/central?${q}`)).j; for (const c of r.cartoes.filter((x: any) => x.estado === 'OK')) { let ids: string[] = [], soma = 0, pag = 1, l: any; do { l = await fila(c.id, `${q}&pagina=${pag++}`); ids.push(...l.itens.map((i: any) => i.id)); soma += l.itens.reduce((s: number, i: any) => s + (i.valorCentavos || 0), 0); } while (pag <= l.paginas); expect(new Set(ids).size, c.id).toBe(c.quantidade); if (c.valorCentavos !== null) expect(soma, c.id).toBe(c.valorCentavos); } return r; };
        const r = await confere(); const q = (id: string) => r.cartoes.find((c: any) => c.id === id);
        const painel = (await api('op-ana', 'GET', '/api/finance/today-summary')).j;
        expect(q('previsto')).toMatchObject({ quantidade: painel.installmentsDueCount, valorCentavos: Math.round(painel.totalDueToday * 100) });
        // O painel antigo usa o relógio da máquina; com servidor fora de Brasília, o dia dele vira em outra hora. A Central usa sempre Brasília.
        if (+new Date(2027, 2, 10) === Date.parse('2027-03-10T03:00:00Z')) expect(q('recebido')).toMatchObject({ quantidade: painel.paymentsReceivedCount, valorCentavos: Math.round(painel.paymentsReceivedToday * 100) });
        expect(q('recebido')).toMatchObject({ quantidade: 1, valorCentavos: 12050 });
        expect((await fila('atrasos')).itens.filter((i: any) => i.produto !== 'Financiamento de celular').map((i: any) => i.id)).toEqual(painel.loansInDefault.map((l: any) => l.loanId)); expect(q('atrasos').quantidade).toBe(2);
        expect((await fila('vencendo')).itens.map((i: any) => i.id).sort()).toEqual(['inst-dia-2', 'inst-moto-2']); expect(q('comprovantes').quantidade).toBe(1); expect(q('solicitacoes').quantidade).toBe(1); expect(q('falhas').quantidade).toBe(2);
        expect((await fila('conversas')).itens.map((i: any) => i.id)).toEqual(['conv-dividido', 'conv-aurora']); expect(q('renegociacoes')).toMatchObject({ estado: 'INDISPONIVEL' }); expect('quantidade' in q('renegociacoes')).toBe(false);
        const antes = [q('previsto').valorCentavos, q('recebido').valorCentavos]; await criar(daMoto({ data: '2027-03-10', valor: '150.00' }));
        const d = await confere(); expect([d.cartoes.find((c: any) => c.id === 'previsto').valorCentavos, d.cartoes.find((c: any) => c.id === 'recebido').valorCentavos]).toEqual(antes); expect(d.cartoes.find((c: any) => c.id === 'promessas_dia')).toMatchObject({ quantidade: 1, valorCentavos: 15000 });
        for (const x of ['data=2027-03-11', 'data=2027-03-09', 'escopo=minha', 'responsavel=op-beto', 'q=bruno', `produto=${encodeURIComponent('Financiamento de celular')}`]) await confere(x);
        relogio('2027-03-11T02:59:59Z'); expect((await api('op-ana', 'GET', `${T}/central`)).j).toMatchObject({ data: '2027-03-10', momento: 'HOJE' }); expect((await cartao('recebido')).valorCentavos).toBe(12050);
        relogio('2027-03-11T03:00:00Z'); expect((await api('op-ana', 'GET', `${T}/central`)).j).toMatchObject({ data: '2027-03-11' }); expect((await cartao('recebido')).quantidade).toBe(0); expect((await cartao('recebido', 'data=2027-03-09')).valorCentavos).toBe(8000);
        const guarda = db.waConversation.findMany; try { db.waConversation.findMany = () => { throw new Error('fora do ar'); }; expect((await cartao('conversas')).estado).toBe('ERRO'); expect((await cartao('comprovantes')).estado).toBe('OK'); } finally { db.waConversation.findMany = guarda; }
        expect((await api('op-ana', 'GET', `${T}/central?data=2027-02-31`)).s).toBe(400);
        const { limpar } = await import('./cenario'); await limpar(db); await db.user.create({ data: { id: 'op-ana', name: 'Ana', email: 'a@exemplo.invalid', password: 'x', role: 'ADMIN' } });
        expect((await api('op-ana', 'GET', `${T}/central`)).j.cartoes.filter((c: any) => c.estado === 'OK').every((c: any) => c.quantidade === 0)).toBe(true);
    });

    it('T13b | filtros da lista de conversas usam só vínculo confirmado', async () => {
        const ids = async (f: string) => (await api('op-ana', 'GET', `/api/inbox/conversations?filter=${f}`)).j.items.map((i: any) => i.id);
        expect(await ids('atraso')).toEqual(['conv-bruno']); // conv-dividido tem o mesmo telefone e não entra
        await criar(daMoto({ data: '2027-03-10' })); expect(await ids('promessa_hoje')).toEqual(['conv-aurora']); expect(await ids('retorno_vencido')).toEqual([]);
        relogio('2027-03-11T12:00:00Z'); expect(await ids('promessa_hoje')).toEqual([]); expect(await ids('retorno_vencido')).toEqual(['conv-aurora']);
        expect((await db.waConversation.findUnique({ where: { id: 'conv-bruno' } })).unreadCount).toBe(3); // filtrar não marca como lida
    });

    it('T15 | volume sintético: consultas não crescem com os itens', async () => {
        const mede = async (r: string) => { await new Promise(f => setTimeout(f, 300)); /* o aviso das consultas de antes chega com atraso */ consultas = []; const t = performance.now(); const x = await api('op-ana', 'GET', r); return { s: x.s, consultas: consultas.length, ms: Math.round(performance.now() - t), kb: Math.round(JSON.stringify(x.j).length / 1024) }; };
        const pequeno = { central: await mede(`${T}/central`), promessas: await mede(`${T}/central/promessas_dia?data=2027-03-11`), ficha: await mede(`${T}/clientes/c-aurora/ficha`) };
        const N = 2000, ms = (i: number) => new Date(+AGORA - i * 60000);
        await db.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `v-c${i}`, name: `Cliente Volume ${i}`, cpf: `8${String(i).padStart(10, '0')}`, email: `v${i}@exemplo.invalid`, phone: `1190${String(i).padStart(7, '0')}` })) });
        await db.loanRequest.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `v-r${i}`, customerId: `v-c${i}`, clientName: 'x', cpf: 'x', email: 'x', phone: 'x', status: 'APPROVED', profileType: i % 2 ? 'CLT' : 'MOTO' })) });
        await db.loan.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `v-l${i}`, customerId: `v-c${i}`, requestId: `v-r${i}`, amount: 1000, principalAmount: 1000, remainingAmount: 1000, installmentsCount: 3, startDate: AGORA })) });
        await db.installment.createMany({ data: Array.from({ length: N * 3 }, (_, i) => ({ id: `v-i${i}`, loanId: `v-l${i % N}`, amount: 100, dueDate: new Date(+AGORA + ((i % 40) - 20) * 864e5) })) });
        await db.waConversation.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `v-v${i}`, instance: INSTANCIA, remoteJid: `5511${String(i).padStart(9, '0')}@s.whatsapp.net`, customerId: `v-c${i}`, mode: i % 3 ? 'AI_ACTIVE' : 'WAITING_HUMAN', waitingSince: ms(i), lastMessageAt: ms(i), lastMessageFromMe: false })) });
        await db.waMessage.createMany({ data: Array.from({ length: 20000 }, (_, i) => ({ id: `v-m${i}`, conversationId: `v-v${i % N}`, instance: INSTANCIA, externalId: `v-e${i}`, fromMe: i % 2 === 0, origin: 'CLIENTE', type: 'text', text: 'x', timestamp: ms(i), updatedAt: ms(i) })) });
        await db.paymentPromise.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `v-p${i}`, modality: 'LOAN', obligationKind: 'INSTALLMENT', customerId: `v-c${i}`, loanId: `v-l${i}`, installmentId: `v-i${i}`, origin: 'FICHA', amountCents: 1000 + i, promisedDate: new Date('2027-03-11'), dueAt: new Date('2027-03-12T03:00:00Z'), authorId: 'op-ana', ownerId: i % 2 ? 'op-ana' : 'op-beto', createdAt: AGORA })) });
        await db.$executeRawUnsafe('ANALYZE');
        const grande = { central: await mede(`${T}/central`), promessas: await mede(`${T}/central/promessas_dia?data=2027-03-11`), ficha: await mede(`${T}/clientes/v-c1/ficha`), atraso: await mede('/api/inbox/conversations?filter=atraso'), mensagens: await mede('/api/inbox/conversations/v-v1/messages?limit=50'), mudancas: await mede(`/api/inbox/changes?since=${encodeURIComponent(AGORA.toISOString())}`) };
        consultas = []; await api('op-ana', 'GET', '/api/finance/today-summary'); const painel = consultas.length;
        console.info('[T15]', JSON.stringify({ pequeno, grande, consultasDoPainelAtual: painel }));
        expect(grande.central.consultas).toBeLessThanOrEqual(pequeno.central.consultas + 12); expect(grande.promessas.consultas).toBeLessThanOrEqual(pequeno.promessas.consultas + 12);
        expect(grande.promessas.kb).toBeLessThan(80); expect(grande.central.ms).toBeLessThan(8000); expect(grande.mudancas.kb).toBeLessThan(5);
        const l = await fila('promessas_dia', 'data=2027-03-11&pagina=2'); expect(l).toMatchObject({ total: N, pagina: 2, paginas: 100 }); expect(l.itens.length).toBe(20);
        const duas = await Promise.all(['op-ana', 'op-beto'].map(u => api(u, 'GET', `${T}/central?data=2027-03-11&escopo=minha`))); expect(duas.map(x => x.j.cartoes.find((c: any) => c.id === 'promessas_dia').quantidade)).toEqual([1000, 1000]);
    }, 120000);

    it('T16 | desligar mantém o legado e os registros; religar não reproduz mensagem', async () => {
        const p = await criar(); const guardado = JSON.stringify(await db.paymentPromise.findMany({ include: { events: true } }));
        ligar(); consultas = [];
        expect((await api('op-ana', 'GET', `${T}/promessas/${p.id}`)).s).toBe(404); expect((await api('op-ana', 'GET', '/api/inbox/conversations?filter=all')).s).toBe(200);
        expect((await api('op-ana', 'POST', '/api/inbox/conversations/conv-aurora/send', { text: 'legado', clientRequestId: 'r-leg' })).s).toBe(200); expect(evo.chamadas.length).toBe(1);
        expect(consultas.filter(q => /payment_promise/i.test(q))).toEqual([]);
        ligar(...TODAS); expect((await api('op-ana', 'GET', `${T}/promessas/${p.id}`)).j.promessa).toMatchObject({ id: p.id, estado: 'OPEN', valorCentavos: 15000 });
        expect(JSON.stringify(await db.paymentPromise.findMany({ include: { events: true } }))).toBe(guardado); expect(evo.chamadas.length).toBe(1);
    });
});
