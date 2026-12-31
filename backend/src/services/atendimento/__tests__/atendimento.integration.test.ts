// Atendimento com quatro assuntos: webhook, bot, Central e financeiro reais; Evolution, InfinitePay e e-mail simulados em 127.0.0.1.
// Rodar: OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_wa npx vitest --run atendimento.integration
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { limpar } from '../../operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../../operacao360/__tests__/ambiente';

vi.setConfig({ testTimeout: 300000, hookTimeout: 120000 });
// Quarta-feira, 12h em Brasília: dentro do horário de atendimento.
const AGORA = new Date('2027-03-10T15:00:00Z'), MIN = 60e3, HORA = 60 * MIN, DIA = 24 * HORA;
const ANA = '5511955550001', BIA = '5511955550002', EQUIPE = '5511900000001', SEGREDO = 'x'.repeat(40);
const SAIDA = process.env.WA_SAIDA;

describe.skipIf(!URL_TESTE)('Atendimento no WhatsApp — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', evo: any, rede: any, ip: any, webhook: any, guarda: any, uploads: string;
    const correio: any[] = [], conversa: any[] = []; let n = 0, ultimaTela = 0;

    async function infinitePay() {
        const e = { links: [] as any[], respostas: new Map<string, any>(), fora: false, url: '', fechar: async () => {} };
        const s = http.createServer((q, r) => { let b = ''; q.on('data', d => { b += d; }).on('end', () => { r.setHeader('content-type', 'application/json'); if (e.fora) { r.statusCode = 503; r.end('{}'); return; } const c = JSON.parse(b || '{}'); if (q.url === '/links') { e.links.push(c); r.end(JSON.stringify({ url: `https://checkout.infinitepay.io/simulado/${e.links.length}` })); } else r.end(JSON.stringify(e.respostas.get(c.order_nsu) ?? { success: true, paid: false })); }); });
        await new Promise<void>(ok => s.listen(0, '127.0.0.1', ok)); e.url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; e.fechar = () => new Promise(ok => { s.closeAllConnections(); s.close(() => ok()); }); return e;
    }
    const passar = (ms: number) => vi.setSystemTime(new Date(Date.now() + ms));
    const pedir = async (quem: string | null, metodo: string, rota: string, corpo?: any) => {
        const r = await fetch(base + rota, { method: metodo, headers: { 'content-type': 'application/json', connection: 'close', ...(quem && { authorization: `Bearer ${jwt.sign({ id: quem }, process.env.JWT_SECRET!, { expiresIn: '9h' })}` }) }, ...(metodo !== 'GET' && { body: JSON.stringify(corpo ?? {}) }) });
        const t = await r.text(); try { return { s: r.status, j: JSON.parse(t) }; } catch { return { s: r.status, j: t as any }; }
    };

    /** O que o aparelho do cliente recebeu desde a última leitura: texto e opções. */
    const tela = () => {
        const novas = evo.chamadas.slice(ultimaTela); ultimaTela = evo.chamadas.length;
        return novas.map((c: any, i: number) => ({ para: c.corpo.number, id: `EVO-${ultimaTela - novas.length + i + 1}`, texto: String(c.corpo.text ?? c.corpo.description ?? ''), op: (c.corpo.buttons?.map((b: any) => ({ id: b.id, t: b.displayText })) ?? c.corpo.sections?.flatMap((s: any) => s.rows.map((r: any) => ({ id: r.rowId, t: r.title }))) ?? []) as { id: string; t: string }[], lista: !!c.corpo.sections }));
    };
    let vistas: ReturnType<typeof tela> = [];
    const paraCliente = (fone: string) => vistas.filter(m => m.para === fone);
    const corpoDe = (fone: string, message: any, o: any = {}) => ({ event: 'messages.upsert', instance: 'tubarao-tecnico-v2', data: { key: { id: o.id || `MSG${++n}ABCDEF`, remoteJid: o.jid || `${fone}@s.whatsapp.net`, fromMe: !!o.fromMe }, pushName: 'Perfil', messageTimestamp: Math.floor((o.em ?? Date.now()) / 1000), message } });
    const entregar = async (corpo: any, segredo = SEGREDO) => {
        const r = await fetch(`${base}/api/webhooks/evolution-pilot`, { method: 'POST', headers: { 'content-type': 'application/json', connection: 'close', 'x-pilot-secret': segredo }, body: JSON.stringify(corpo) });
        await webhook.ociosa(corpo.data?.key?.remoteJid?.split('@')[0]);
        return r.status;
    };
    /** Cliente escreve. Devolve o que chegou no aparelho dele. */
    const dizer = async (fone: string, texto: string, o: any = {}) => { passar(o.depois ?? 10e3); await entregar(corpoDe(fone, { conversation: texto }, o)); vistas = tela(); const r = paraCliente(fone); conversa.push({ de: 'cliente', texto }, ...r.map(x => ({ de: 'bot', texto: x.texto, op: x.op.map(z => z.t) }))); return r; };
    const tocar = async (fone: string, id: string, citada?: string, o: any = {}) => { passar(o.depois ?? 10e3); await entregar(corpoDe(fone, { listResponseMessage: { title: id, singleSelectReply: { selectedRowId: id }, ...(citada && { contextInfo: { stanzaId: citada } }) } }, o)); vistas = tela(); const r = paraCliente(fone); conversa.push({ de: 'cliente', texto: `[toque] ${id}` }, ...r.map(x => ({ de: 'bot', texto: x.texto, op: x.op.map(z => z.t) }))); return r; };
    /** Toca na opção pelo que está escrito, citando a mensagem certa. */
    const escolher = async (fone: string, r: ReturnType<typeof tela>, titulo: RegExp, o: any = {}) => { const m = [...r].reverse().find(x => x.op.some(z => titulo.test(z.t)))!; expect(m, `opção ${titulo} em ${JSON.stringify(r)}`).toBeTruthy(); return tocar(fone, m.op.find(z => titulo.test(z.t))!.id, m.id, o); };
    const foto = async (fone: string, legenda?: string, bytes = Buffer.from([255, 216, 255, 1, 2, n++ % 250])) => { passar(10e3); await entregar(corpoDe(fone, { imageMessage: { mimetype: 'image/jpeg', caption: legenda, base64: bytes.toString('base64') } })); vistas = tela(); return paraCliente(fone); };
    const identificar = async (fone: string, email: string, r?: ReturnType<typeof tela>) => {
        const a = r || await dizer(fone, 'meu pedido'); await escolher(fone, a, /Já tenho conta/); await dizer(fone, email);
        const codigo = /código: (\d{6})/i.exec(correio.at(-1).html)![1]; return dizer(fone, codigo);
    };
    const conv = (fone = ANA) => db.waConversation.findFirst({ where: { phone: fone } });
    const sessao = (fone = ANA) => db.waBotSession.findUnique({ where: { phone: fone } });
    const eventos = async () => (await db.auditLog.findMany({ where: { action: 'WA_DEMANDA' }, orderBy: { timestamp: 'asc' } })).map((l: any) => ({ id: l.entityId, ...JSON.parse(l.details) }));
    const quantos = async () => ({ pedidos: await db.loanRequest.count(), cobrancas: await db.paymentCharge.count(), entradas: await db.transaction.count({ where: { type: 'IN' } }), comprovantes: await db.paymentReceipt.count(), links: ip.links.length });
    const texto = (r: ReturnType<typeof tela>) => r.map(m => m.texto).join('\n');

    async function moto(dono = 'ana', id = 'moto-0001') {
        await db.loanRequest.create({ data: { id: `ped-${id}`, userId: dono, customerId: `c-${dono}`, clientName: dono, cpf: '1', email: 'x@exemplo.invalid', phone: '1', amount: 970, status: 'ACTIVE', profileType: 'MOTO', createdAt: new Date(AGORA.getTime() - 40 * DIA) } });
        await db.loan.create({ data: { id, customerId: `c-${dono}`, requestId: `ped-${id}`, amount: 970, principalAmount: 970, remainingAmount: 970, installmentsCount: 2, totalInstallments: 2, status: 'ACTIVE', startDate: AGORA } });
        for (const [k, d] of [[1, 5], [2, 35]]) await db.installment.create({ data: { id: `${id}-p${k}`, loanId: id, amount: 485, dueDate: new Date(AGORA.getTime() + d * DIA), status: 'OPEN' } });
    }
    const pedido = (id: string, status: string, extra: object = {}, dono = 'ana') => db.loanRequest.create({ data: { id, userId: dono, customerId: `c-${dono}`, clientName: dono, cpf: '1', email: 'x@exemplo.invalid', phone: '1', amount: 1000, status, profileType: 'CLT', createdAt: new Date(AGORA.getTime() - 2 * DIA), ...extra } });

    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); ip = await infinitePay();
        Object.assign(process.env, { EVO_PILOT_INSTANCE: 'tubarao-tecnico-v2', EVO_PILOT_WEBHOOK_SECRET: SEGREDO, STRIPE_SECRET_KEY: 'x', RESEND_API_KEY: 'x', WA_SEND_MIN_GAP_MS: '1', WA_SEND_MAX_GAP_MS: '2', WA_OWNER_ALERT_PHONE: '', WA_BOT_ALERT_PHONE: EQUIPE,
            INFINITEPAY_HANDLE: 'loja-ficticia', INFINITEPAY_API_URL: ip.url, INFINITEPAY_WEBHOOK_URL: 'https://api.exemplo.invalid/api/webhooks/infinitepay', INFINITEPAY_REDIRECT_URL: 'https://app.exemplo.invalid/#/pagamento/retorno', INFINITEPAY_LINK_SECRET: 's'.repeat(40) });
        for (const k of ['ADMIN_EMAIL', 'SMTP_USER', 'SMTP_PASS', 'R2_PUBLIC_URL', 'R2_ACCOUNT_ID']) delete process.env[k];
        db = new PrismaClient(); (globalThis as any).prisma = db;
        vi.useFakeTimers({ toFake: ['Date'], now: AGORA });
        for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => {});
        const ax: any = require('axios'), alvo = ax.default || ax, original = alvo.post.bind(alvo);
        vi.spyOn(alvo, 'post').mockImplementation(async (u: any, c: any, o: any) => { if (/api\.resend\.com/.test(String(u))) { correio.push(c); return { data: { id: 'm' } }; } return original(u, c, o); });
        const a = express(), raiz = path.join(__dirname, '../../..');
        webhook = require(path.join(raiz, 'routes/pilotEvents')); guarda = require(path.join(raiz, 'services/waInboundGuard'));
        a.use('/api/webhooks/evolution-pilot', webhook.pilotHooks); a.use(express.json({ limit: '20mb' }));
        for (const [r, f, m] of [['/api/inbox', 'inbox', 'inboxRouter'], ['/api/payments', 'infinitepay', 'paymentsRouter'], ['/api/webhooks/infinitepay', 'infinitepay', 'infinitePayWebhookRouter'], ['/api/settings', 'settings', 'settingsRouter'], ['/api/loans', 'loans', 'loansRouter']]) a.use(r, require(path.join(raiz, 'routes', f))[m]);
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
        uploads = path.join(process.cwd(), 'uploads', '2027-03-10');
    });
    beforeEach(async () => {
        await limpar(db); correio.length = 0; conversa.length = 0; ip.links.length = 0; ip.respostas.clear(); ip.fora = false; Object.assign(evo.estado, { modo: 'ok', atraso: 0, resposta: null, antesDeResponder: null });
        guarda.__resetInboundGuard(); vi.setSystemTime(AGORA); tela();
        Object.assign(process.env, { WA_ATENDIMENTO_V2: 'true', WA_ATENDIMENTO_V2_INSTANCIA: 'tubarao-tecnico-v2', WA_ATENDIMENTO_V2_CONVERSAS: '*' }); delete process.env.WA_ATENDIMENTO_V2_LISTA;
        for (const [id, role, fone] of [['ana', 'CLIENT', ANA], ['bia', 'CLIENT', BIA], ['op1', 'ADMIN', null], ['op2', 'ADMIN', null]] as const) {
            await db.user.create({ data: { id, name: `Pessoa ${id}`, email: `${id}@exemplo.invalid`, password: 'x', role, phone: fone } });
            if (role === 'CLIENT') await db.customer.create({ data: { id: `c-${id}`, userId: id, name: `Pessoa ${id}`, cpf: `111444777${id === 'ana' ? '35' : '36'}`, email: `${id}@exemplo.invalid`, phone: fone } });
        }
        for (const [key, value] of [['monthlyInterestRate', '30'], ['pix_key', 'chave-ficticia'], ['admin_phone', EQUIPE]]) await db.systemSetting.create({ data: { key, value } });
    });
    afterAll(async () => { vi.useRealTimers(); if (uploads) fs.rmSync(uploads, { recursive: true, force: true }); srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); await ip?.fechar(); rede?.restaurar(); await db?.$disconnect(); });
    const guardar = (nome: string) => { if (SAIDA) fs.writeFileSync(path.join(SAIDA, `${nome}.json`), JSON.stringify(conversa, null, 1)); };

    describe('01 · primeiro contato e solicitação', () => {
        it('saudação: uma mensagem, lista com as quatro opções, sem "Falar com atendente"', async () => {
            const r = await dizer(ANA, 'Oi'); expect(r).toHaveLength(1); expect(r[0].lista).toBe(true);
            expect(r[0].texto).toBe('Olá! Sou o assistente virtual da Tubarão 🦈 Como posso ajudar? Pode escrever sua dúvida ou escolher uma opção abaixo.');
            expect(r[0].op.map(o => o.t)).toEqual(['1. Solicitar crédito', '2. Consultar meu pedido', '3. Parcelas e pagamentos', '4. Outros assuntos']);
            expect((await db.waMessage.findFirst({ where: { fromMe: true } })).text).toContain('4. Outros assuntos'); expect(await eventos()).toEqual([]);
        });
        it('conector sem lista: as mesmas quatro opções em texto, uma vez', async () => {
            process.env.WA_ATENDIMENTO_V2_LISTA = 'false'; const r = await dizer(ANA, 'bom dia'); expect(r).toHaveLength(1); expect(r[0].op).toEqual([]); expect(r[0].texto.match(/^\d\. /gm)).toHaveLength(4);
            expect(texto(await dizer(ANA, '3'))).toContain('parcelas e pagamentos');
        });
        it.each(['Quero um empréstimo', 'quero credito', 'como faço pra pedir?', 'Oi! preciso de um emprestimu'])('"%s" abre a solicitação sem passar pelo menu', async t => { const r = await dizer(ANA, t); expect(r).toHaveLength(1); expect(r[0].op.some(o => /CLT/.test(o.t))).toBe(true); expect(texto(r)).not.toContain('assistente virtual'); });
        it('saudação no meio não reinicia; "menu" reabre', async () => { await dizer(ANA, 'quero credito'); expect(texto(await dizer(ANA, 'boa tarde'))).not.toContain('assistente virtual'); expect((await dizer(ANA, 'menu'))[0].op).toHaveLength(4); });
        const RESPOSTAS: Record<string, string> = { name: 'Ana Fictícia da Silva', cpf: '11144477735', birthDate: '25/03/1990', instagram: '@ficticia', occupation: 'Atendente', company: 'Empresa Fictícia', income: '3000', cep: '01001000', number: '10', ref1Name: 'Contato Um', ref1Phone: '11955550201', ref2Name: 'Contato Dois', ref2Phone: '11955550202' };
        async function preencher(ate = 60, parar?: string) {
            const { nextStep } = require('../../waBotSteps');
            for (let i = 0; i < ate; i++) {
                const s = await sessao(); if (s.step !== 'FLOW') return s; const st = nextStep(s.data.profile, s.data);
                if (!st || st.key === parar || st.kind === 'sign') return s;
                if (st.kind === 'choice') { const o = st.options.find((z: any) => !(st.stop && st.stop[z.id])) || st.options[0]; await tocar(ANA, o.id); } else if (st.kind === 'info') await tocar(ANA, 'next'); else await dizer(ANA, RESPOSTAS[st.key] ?? (st.optional ? 'x' : /Phone|phone/.test(st.key) ? '11955550203' : /cep/i.test(st.key) ? '01001000' : 'Texto Fictício'));
            }
            return sessao();
        }
        it('jornada: formulário, interrupção, retomada, assinatura e um único pedido', async () => {
            const a = await quantos(); let r = await dizer(ANA, 'Oi'); r = await escolher(ANA, r, /Solicitar crédito/); r = await escolher(ANA, r, /Limpar nome/i); expect(texto(r)).toMatch(/confirmar quem é você/);
            r = await identificar(ANA, 'ana@exemplo.invalid', r); let s = await preencher(4); expect(s.step).toBe('FLOW'); const feito = Object.keys(s.data).length;
            r = await dizer(ANA, 'menu'); expect(r[0].op).toHaveLength(4); r = await dizer(ANA, 'quero um empréstimo'); expect(texto(r)).toMatch(/continuar de onde parou/); r = await dizer(ANA, 'sim');
            s = await sessao(); expect(s.step).toBe('FLOW'); expect(Object.keys(s.data).length).toBeGreaterThanOrEqual(feito); s = await preencher();
            const token = /assinar\/([\w-]+)/.exec(texto(tela().concat(vistas)) + (await db.waMessage.findMany({ where: { fromMe: true } })).map((m: any) => m.text).join('\n'))![1];
            const { signSubmit } = require('../../waBot'); await signSubmit(token, { signature: `data:image/png;base64,${Buffer.from('89504e470d0a1a0a', 'hex').toString('base64')}`, photo: `data:image/jpeg;base64,${Buffer.from([255, 216, 255, 1]).toString('base64')}`, lat: -23.5, lng: -46.6 }, { ip: '127.0.0.1', ua: 'teste' }, { db });
            vistas = tela(); expect((await sessao()).step).toBe('CONFIRM'); r = await dizer(ANA, '1'); expect((await quantos()).pedidos, 'número não conclui').toBe(a.pedidos);
            await Promise.all([tocar(ANA, 'confirm'), tocar(ANA, 'confirm')]); expect((await quantos()).pedidos).toBe(a.pedidos + 1);
            expect((await eventos()).filter((e: any) => e.e === 'RESOLVIDA_BOT')).toHaveLength(1);
            r = await dizer(ANA, 'quero um empréstimo'); r = await escolher(ANA, r, /Empréstimo CLT/); expect(texto(r)).toMatch(/já tem uma solicitação em andamento/); expect((await quantos()).pedidos).toBe(a.pedidos + 1); guardar('01-solicitacao');
        });
        it('no formulário, "Atendente" como profissão é resposta; "quero falar com atendente" vai para a fila e preserva o preenchido', async () => {
            await db.waBotSession.create({ data: { phone: ANA, step: 'FLOW', verified: true, userId: 'ana', data: { phone: '11955550001', profile: 'LIMPA_NOME', __verifiedAt: AGORA.toISOString() }, options: [] } });
            const s = await preencher(40, 'occupation');
            if (require('../../waBotSteps').nextStep('LIMPA_NOME', s.data)?.key === 'occupation') { await dizer(ANA, 'Atendente'); expect((await sessao()).data.occupation).toBe('Atendente'); expect((await conv()).mode).toBe('AI_ACTIVE'); }
            const antes = (await sessao()).data; await dizer(ANA, 'quero falar com atendente'); expect((await conv()).mode).toBe('WAITING_HUMAN'); expect((await sessao()).data).toMatchObject({ profile: antes.profile });
        });
    });

    describe('02 · consulta do pedido', () => {
        it('sem identificar, nada particular aparece; depois do código a consulta continua sozinha', async () => {
            await pedido('pedido-abc1', 'PENDING'); let r = await dizer(ANA, 'Meu pedido foi aprovado?'); expect(texto(r)).toMatch(/confirmar quem é você/); expect(texto(r)).not.toMatch(/análise|abc1/);
            r = await identificar(ANA, 'ana@exemplo.invalid', r); expect(texto(r)).toMatch(/em análise/); expect(texto(r)).toContain('abc1'); guardar('02-consulta');
            expect(texto(await dizer(ANA, 'obrigado'))).toMatch(/Por nada/); expect((await eventos()).map((e: any) => e.e)).toEqual(['INICIO', 'CONSULTA_OK', 'RESOLVIDA_BOT']);
        });
        const CASOS: [string, string, object, RegExp, RegExp][] = [
            ['documento recusado', 'WAITING_DOCS', { supplementalReviewStatus: 'REJECTED', supplementalReviewReason: 'Foto cortada' }, /documento recusado[\s\S]*Foto cortada/, /aprovado/],
            ['documento recusado sem motivo', 'WAITING_DOCS', { supplementalReviewStatus: 'REJECTED' }, /não traz o motivo/, /cortada/],
            ['documento pedido', 'WAITING_DOCS', { supplementalPrompt: 'Holerite de janeiro' }, /aguardando documento[\s\S]*Holerite/, /recusado/],
            ['aprovado sem liberação', 'APPROVED', {}, /liberação do dinheiro ainda não foi registrada/, /contrato ativo/],
            ['proposta', 'PENDING_ACCEPTANCE', { approvedAmount: 800 }, /ainda não é dinheiro liberado/, /aceita com sucesso/],
            ['recusado', 'REJECTED', {}, /não aprovado[\s\S]*não traz o motivo/, /liberado/],
        ];
        it.each(CASOS)('%s: mostra o estado real', async (_n, st, extra, sim, nao) => { await pedido('p-1234', st, extra); const r = await identificar(ANA, 'ana@exemplo.invalid'); expect(texto(r)).toMatch(sim); expect(texto(r)).not.toMatch(nao); expect(await db.loan.count()).toBe(0); });
        it('sem pedido oferece começar; com vários pede para escolher e aceita "a segunda"', async () => {
            expect(texto(await identificar(ANA, 'ana@exemplo.invalid'))).toMatch(/Não encontrei solicitação/); await pedido('p-0001', 'PENDING'); await pedido('p-0002', 'WAITING_DOCS', { profileType: 'MOTO', createdAt: new Date(AGORA.getTime() - 9 * DIA) });
            let r = await dizer(ANA, 'meu pedido'); expect(r[0].op).toHaveLength(2); r = await dizer(ANA, 'a segunda'); expect(texto(r)).toMatch(/0002[\s\S]*aguardando documento/);
        });
        it('contexto: "cadê meu Pix?" depois do pedido consulta a liberação e não gera cobrança', async () => { await pedido('p-1', 'APPROVED'); await identificar(ANA, 'ana@exemplo.invalid'); expect(texto(await dizer(ANA, 'Cadê meu Pix?'))).toMatch(/liberação do dinheiro/); expect(ip.links).toHaveLength(0); });
        it('outro titular: o e-mail de outra pessoa não abre a conta neste número', async () => { await pedido('p-bia1', 'PENDING', {}, 'bia'); let r = await dizer(ANA, 'meu pedido'); r = await escolher(ANA, r, /Já tenho conta/); r = await dizer(ANA, 'bia@exemplo.invalid'); expect(texto(r)).not.toMatch(/bia1|código de 6/); expect(correio).toHaveLength(0); });
        it('sessão vencida pede identificação de novo', async () => { await pedido('p-1', 'PENDING'); await identificar(ANA, 'ana@exemplo.invalid'); passar(13 * HORA); expect(texto(await dizer(ANA, 'meu pedido'))).toMatch(/confirmar quem é você/); });
        it('serviço fora do ar: não inventa situação, oferece tentar de novo e se recupera', async () => {
            await pedido('p-9999', 'PENDING'); await identificar(ANA, 'ana@exemplo.invalid'); await db.$executeRawUnsafe('ALTER TABLE loan_requests RENAME TO loan_requests_fora'); let r;
            try { r = await dizer(ANA, 'meu pedido'); expect(texto(r)).toBe('Não consegui consultar o sistema agora. Posso tentar de novo ou chamar uma pessoa.'); } finally { await db.$executeRawUnsafe('ALTER TABLE loan_requests_fora RENAME TO loan_requests'); }
            expect(texto(await escolher(ANA, r!, /Tentar de novo/))).toMatch(/em análise/); expect((await eventos()).some((e: any) => e.e === 'NAO_ENTENDEU')).toBe(false);
        });
    });

    describe('03 · parcelas e pagamento', () => {
        const pagarMoto = async () => { let r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'quero pagar')); return r; };
        const cobranca = () => db.paymentCharge.findFirst({ orderBy: { createdAt: 'desc' } });
        const avisar = async (id: string, amount: number, pago: number, nsu = 'nsu-1') => { ip.respostas.set(id, { success: true, paid: true, amount, paid_amount: pago, installments: 1, capture_method: 'pix' }); await pedir(null, 'POST', '/api/webhooks/infinitepay', { order_nsu: id, transaction_nsu: nsu, amount, paid_amount: pago, invoice_slug: 's' }); };
        it('jornada: duas de R$ 485,00; confirma, um link fixo, clique repetido, pagamento exato e aviso repetido', async () => {
            await moto(); let r = await pagarMoto(); expect(texto(r)).toMatch(/parcela de R\$ 485,00[\s\S]*15\/03\/2027[\s\S]*Posso gerar/); expect(ip.links).toHaveLength(0);
            expect(texto(await dizer(ANA, '1'))).toMatch(/número não confirma/); expect(ip.links).toHaveLength(0);
            const conf = r; r = await dizer(ANA, 'sim'); expect(texto(r)).toMatch(/Abrir pagamento de R\$ 485,00/); expect(ip.links).toHaveLength(1); expect(ip.links[0].items).toEqual([expect.objectContaining({ quantity: 1, price: 48500 })]);
            const dup = await escolher(ANA, conf, /Confirmar/); expect(texto(dup)).toMatch(/mensagem anterior/); expect(ip.links).toHaveLength(1);
            expect((await eventos()).some((e: any) => e.e === 'RESOLVIDA_BOT'), 'link enviado não resolve').toBe(false); await dizer(ANA, 'obrigado'); expect((await eventos()).some((e: any) => e.e === 'RESOLVIDA_BOT')).toBe(false);
            const c = await cobranca(); await avisar(c.id, 48500, 48500); await avisar(c.id, 48500, 48500);
            expect(await quantos()).toMatchObject({ cobrancas: 1, entradas: 1 }); expect((await db.loan.findFirst()).status).toBe('ACTIVE'); expect(await db.installment.count({ where: { status: 'OPEN' } })).toBe(1);
            r = await dizer(ANA, 'já paguei'); expect(texto(r)).toMatch(/Pagamento confirmado: R\$ 485,00[\s\S]*Saldo atual do contrato: R\$ 485,00/); expect((await eventos()).filter((e: any) => e.e === 'RESOLVIDA_BOT')).toHaveLength(1); guardar('03-pagamento');
        });
        it.each([[48499, 'abaixo'], [48501, 'acima']])('R$ %i centavos (%s): conferência, sem baixa e sem outro Pix', async pago => {
            await moto(); await pagarMoto(); await dizer(ANA, 'sim'); await avisar((await cobranca()).id, 48500, pago); expect(await db.transaction.count({ where: { type: 'IN' } })).toBe(0); expect(await db.installment.count({ where: { status: 'OPEN' } })).toBe(2);
            expect(texto(await dizer(ANA, 'já paguei'))).toMatch(/valor diferente do cobrado[\s\S]*Não pague novamente/); const r = await dizer(ANA, 'quero pagar'); expect(texto(r)).toMatch(/conferência/); expect(ip.links).toHaveLength(1);
        });
        it('segunda transação de verdade fica pendente; uma baixa só', async () => { await moto(); await pagarMoto(); await dizer(ANA, 'sim'); const c = await cobranca(); await avisar(c.id, 48500, 48500); await avisar(c.id, 48500, 48500, 'nsu-2'); expect(await db.transaction.count({ where: { type: 'IN' } })).toBe(1); expect(await db.paymentCharge.count({ where: { status: 'NEEDS_REVIEW' } })).toBe(1); });
        it.each(['485,00', 'R$ 100,00', 'quero pagar 100 reais'])('valor digitado (%s) nunca vira preço', async t => { await moto(); await pagarMoto(); await dizer(ANA, t); await dizer(ANA, 'sim'); expect(ip.links.every((l: any) => l.items[0].price === 48500)).toBe(true); });
        it('preço mudou antes de confirmar: avisa e pede confirmação de novo', async () => {
            await moto(); await pagarMoto(); await db.installment.update({ where: { id: 'moto-0001-p1' }, data: { amount: 480 } }); let r = await dizer(ANA, 'sim'); expect(texto(r)).toMatch(/valor mudou[\s\S]*480,00/); expect(ip.links).toHaveLength(0);
            r = await dizer(ANA, 'sim'); expect(ip.links[0].items[0].price).toBe(48000);
        });
        it('link vencido não abre; pedir de novo gera outro com o preço do dia', async () => { await moto(); await pagarMoto(); await dizer(ANA, 'sim'); const c = await cobranca(); passar(25 * HORA); const { getInfinitePayService } = require('../../infinitepay/infinitepayService'); const s = getInfinitePayService(); const v = await s.getChargeStatus('ana', false, c.id); expect(v.checkoutUrl).toBeNull(); await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'quero pagar')); await dizer(ANA, 'sim'); expect(ip.links).toHaveLength(2); expect((await cobranca()).id).not.toBe(c.id); });
        it('sem obrigação aberta não oferece Pix; quanto falta sem contexto pergunta e depois responde os dois', async () => {
            let r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'quero pagar')); expect(texto(r)).toMatch(/Não há parcela em aberto/); expect(texto(r)).not.toMatch(/Pagar agora/);
            await moto(); await dizer(ANA, 'menu'); await dizer(ANA, 'cancelar'); await db.systemSetting.deleteMany({ where: { key: { startsWith: 'wa_atendimento:' } } }); r = await dizer(ANA, 'quanto falta?'); expect(texto(r)).toMatch(/saldo em aberto ou quantas parcelas/); r = await dizer(ANA, 'a segunda'); expect(texto(r)).toMatch(/R\$ 970,00[\s\S]*Parcelas em aberto: 2/);
        });
        it('dois contratos: escolhe antes de cotar; escolher outro assunto descarta o contrato', async () => { await moto(); await moto('ana', 'moto-0002'); let r = await pagarMoto(); expect(texto(r)).toMatch(/mais de um contrato/); r = await dizer(ANA, 'o primeiro'); expect(texto(r)).toMatch(/Posso gerar/); await dizer(ANA, 'meu pedido'); expect(texto(await dizer(ANA, 'sim'))).not.toMatch(/Abrir pagamento/); expect(ip.links).toHaveLength(0); });
        it('InfinitePay fora: falha dita como falha, sem link inventado', async () => { await moto(); await pagarMoto(); ip.fora = true; const r = await dizer(ANA, 'sim'); expect(texto(r)).toMatch(/Não consegui consultar[\s\S]*Não pague novamente/); });
    });

    describe('04 · "já paguei" e comprovante', () => {
        it('"cadê meu Pix?" sem contexto pergunta e não gera link', async () => { const r = await dizer(ANA, 'Cadê meu Pix?'); expect(texto(r)).toBe('Você quer receber o empréstimo, pagar uma parcela ou conferir um Pix que já fez?'); expect(r[0].op).toHaveLength(3); });
        it('"ainda não paguei" leva a pagar, não a conferir', async () => { await moto(); const r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'Ainda não paguei')); expect(texto(r)).toMatch(/Posso gerar/); });
        it('jornada: nada localizado, comprovante guardado uma vez, sem baixa, sem cobrança nova', async () => {
            await moto(); const a = await quantos(); let r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'Já paguei')); expect(texto(r)).toMatch(/Ainda não encontrei[\s\S]*Não pague novamente/);
            r = await escolher(ANA, r, /Enviar comprovante/); r = await escolher(ANA, r, /15\/03/); r = await foto(ANA); expect(texto(r)).toMatch(/^Recebi o comprovante para conferência/);
            expect(await quantos()).toMatchObject({ comprovantes: a.comprovantes + 1, entradas: 0, cobrancas: 0, links: 0 }); expect((await db.paymentReceipt.findFirst()).amount).toBeNull();
            r = await dizer(ANA, 'segue o comprovante do pix'); r = await escolher(ANA, r, /15\/03/); r = await foto(ANA); expect(texto(r)).toMatch(/Já existe um comprovante/); expect((await quantos()).comprovantes).toBe(a.comprovantes + 1);
            expect(texto(await dizer(ANA, 'já paguei'))).toMatch(/em conferência/); expect((await eventos()).some((e: any) => e.e === 'RESOLVIDA_BOT')).toBe(false); guardar('04-comprovante');
        });
        const cobrar = (id: string, loanId: string, status: string, dias: number, extra: object = {}) => db.paymentCharge.create({ data: { id, customerId: 'c-ana', loanId, installmentId: `${loanId}-p1`, chargeType: 'INTEREST_ONLY', description: 'Fictícia', amountCents: 48500, status, checkoutUrl: `https://checkout.infinitepay.io/simulado/${id}`, expiresAt: new Date(AGORA.getTime() + DIA), createdAt: new Date(AGORA.getTime() - dias * DIA), ...(status === 'PAID' && { paidAt: new Date(AGORA.getTime() - dias * DIA), paidAmountCents: 48500, transactionNsu: `n-${id}` }), ...extra } });
        const resolveu = async () => (await eventos()).some((e: any) => e.e === 'RESOLVIDA_BOT');
        it('dois contratos: pagamento confirmado de um não responde pelo outro', async () => {
            await moto(); await moto('ana', 'moto-0002'); await cobrar('paga-1', 'moto-0001', 'PAID', 3); await db.installment.update({ where: { id: 'moto-0001-p1' }, data: { status: 'PAID' } });
            let r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'já paguei')); expect(texto(r)).toMatch(/mais de um contrato/); expect(texto(r)).not.toMatch(/confirmado/);
            const lista = r; r = await escolher(ANA, lista, /0002/); expect(texto(r)).toMatch(/final 0002[\s\S]*Ainda não encontrei/); expect(texto(r)).not.toMatch(/Pagamento confirmado|quitado/); expect(await resolveu()).toBe(false);
            r = await escolher(ANA, r, /Outro contrato/); expect(texto(r)).toMatch(/mais de um contrato/); r = await escolher(ANA, r, /0001/); expect(texto(r)).toMatch(/final 0001[\s\S]*Pagamento confirmado: R\$ 485,00/);
        });
        it('conferência em outro contrato não trava a resposta deste', async () => {
            await moto(); await moto('ana', 'moto-0002'); await cobrar('rev-1', 'moto-0001', 'NEEDS_REVIEW', 1, { paidAmountCents: 48400 });
            const r = await escolher(ANA, await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'já paguei')), /0002/); expect(texto(r)).toMatch(/Ainda não encontrei/); expect(texto(r)).not.toMatch(/valor diferente/);
        });
        it('conferência antiga de parcela já resolvida não responde pela parcela atual', async () => {
            await moto(); await cobrar('rev-velha', 'moto-0001', 'NEEDS_REVIEW', 20, { paidAmountCents: 48400 }); await db.installment.update({ where: { id: 'moto-0001-p1' }, data: { status: 'PAID' } }); await cobrar('nova', 'moto-0001', 'PAYMENT_LINK_CREATED', 0.1, { installmentId: 'moto-0001-p2' });
            const r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'já paguei')); expect(texto(r)).toMatch(/Ainda não encontrei/); expect(texto(r)).not.toMatch(/conferência\. Não|valor diferente/);
        });
        it('recibo antigo pago e link novo aberto: não confirma o antigo no lugar do atual', async () => {
            await moto(); await cobrar('velha', 'moto-0001', 'PAID', 20); await db.installment.update({ where: { id: 'moto-0001-p1' }, data: { status: 'PAID' } }); await cobrar('nova', 'moto-0001', 'PAYMENT_LINK_CREATED', 0.1, { installmentId: 'moto-0001-p2' });
            const r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'já paguei')); expect(texto(r)).toMatch(/Ainda não encontrei/); expect(texto(r)).not.toMatch(/confirmado:/);
        });
        it('último pagamento confirmado e parcela seguinte aberta: diz as duas coisas e não encerra o caso', async () => {
            await moto(); await cobrar('velha', 'moto-0001', 'PAID', 20); await db.installment.update({ where: { id: 'moto-0001-p1' }, data: { status: 'PAID' } }); await db.loan.update({ where: { id: 'moto-0001' }, data: { remainingAmount: 485 } });
            const r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'já paguei')); expect(texto(r)).toMatch(/Pagamento confirmado: R\$ 485,00[\s\S]*Saldo atual do contrato: R\$ 485,00[\s\S]*14\/04\/2027 continua em aberto/); expect(await resolveu()).toBe(false);
        });
        it.each([['saldo zerado com contrato ativo', { remainingAmount: 0 }, /sendo conferida pela equipe/], ['encerrado com parcela aberta', { remainingAmount: 0, status: 'COMPLETED' }, /sendo conferida pela equipe/]])('%s: não afirma quitação', async (_n, dados, esperado) => {
            await moto(); await cobrar('paga', 'moto-0001', 'PAID', 1); await db.loan.update({ where: { id: 'moto-0001' }, data: dados });
            const r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'já paguei')); expect(texto(r)).toMatch(esperado); expect(texto(r)).not.toMatch(/está quitado/);
        });
        it('contrato encerrado de verdade: confirma e diz que está quitado', async () => {
            await moto(); await cobrar('paga', 'moto-0001', 'PAID', 1); await db.installment.updateMany({ data: { status: 'PAID' } }); await db.loan.update({ where: { id: 'moto-0001' }, data: { remainingAmount: 0, status: 'COMPLETED' } });
            const r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'já paguei')); expect(texto(r)).toMatch(/O contrato está quitado/); expect(await resolveu()).toBe(true);
        });
        it('arquivo inválido não é guardado', async () => { await moto(); let r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'comprovante do pix')); r = await escolher(ANA, r, /15\/03/); r = await foto(ANA, undefined, Buffer.from('isto não é imagem')); expect(texto(r)).toMatch(/Não consegui baixar/); expect(await db.paymentReceipt.count()).toBe(0); });
        it('parcela de outra pessoa não recebe o comprovante', async () => { await moto('bia'); let r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'comprovante do pix')); expect(texto(r)).toMatch(/Não encontrei recorrência/); await db.waBotSession.update({ where: { phone: ANA }, data: { step: 'RECEIPT', data: { ...(await sessao()).data, installmentId: 'moto-0001-p1' } } }); await foto(ANA); expect(await db.paymentReceipt.count()).toBe(0); });
        it('foto sem contexto: pergunta de que é e não guarda nada', async () => { const r = await foto(ANA); expect(texto(r)).toMatch(/ainda não guardei/); expect(await db.paymentReceipt.count()).toBe(0); });
        it('comprovante de renda vai para o pedido', async () => { await pedido('p-7', 'WAITING_DOCS', { supplementalPrompt: 'Renda' }); const r = await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'Enviei o comprovante de renda')); expect(texto(r)).toMatch(/aguardando documento/); });
        it('consulta fora do ar: não diz que não pagou e pede para não pagar de novo', async () => { await moto(); await identificar(ANA, 'ana@exemplo.invalid'); await db.$executeRawUnsafe('ALTER TABLE payment_charges RENAME TO pc_fora'); try { expect(texto(await dizer(ANA, 'já paguei'))).toMatch(/Não consegui consultar[\s\S]*Não pague novamente/); } finally { await db.$executeRawUnsafe('ALTER TABLE pc_fora RENAME TO payment_charges'); } });
    });

    describe('05 · pessoa', () => {
        const assumir = async (op = 'op1') => pedir(op, 'POST', `/api/inbox/conversations/${(await conv()).id}/assume`);
        it('primeiro contato, sem assunto: entra na fila antes da pergunta; silêncio não tira; repetir não muda a posição', async () => {
            const r = await dizer(ANA, 'Quero atendente'); expect(texto(r)).toBe('Claro! Sobre qual assunto? Assim encaminho seu atendimento com o contexto.\n\nVocê já está na fila. Responder é opcional.');
            const c = await conv(); expect(c.mode).toBe('WAITING_HUMAN'); passar(20 * HORA); expect((await conv()).mode).toBe('WAITING_HUMAN');
            expect(await dizer(ANA, 'atendente')).toHaveLength(0); expect(await dizer(ANA, 'oi')).toHaveLength(0); expect((await conv()).waitingSince).toEqual(c.waitingSince); expect((await eventos()).filter((e: any) => e.e === 'FILA')).toHaveLength(1);
        });
        it.each([['Quero atendente porque meu pagamento não caiu', 'Pagamento já feito'], ['Minha parcela venceu e quero falar com alguém', 'Parcelas e pagamentos'], ['quero falar com alguém sobre meu pedido', 'Consultar pedido']])('"%s": não pergunta o assunto de novo', async (t, a) => { const r = await dizer(ANA, t); expect(texto(r)).toMatch(new RegExp(`entrou na fila[\\s\\S]*${a}`)); expect(texto(r)).not.toMatch(/Sobre qual assunto/); });
        it('pedido durante a identificação também entra', async () => { await dizer(ANA, 'meu pedido'); await dizer(ANA, 'quero falar com uma pessoa'); expect((await conv()).mode).toBe('WAITING_HUMAN'); });
        it('mensagem na espera completa a ficha sem resposta; ficha mostra assunto, motivo e histórico', async () => {
            await dizer(ANA, 'humano'); expect(await dizer(ANA, 'é sobre meu empréstimo em análise')).toHaveLength(0);
            const { j } = await pedir('op1', 'GET', `/api/inbox/conversations/${(await conv()).id}/atendimento`); expect(j.ficha).toMatchObject({ assunto: 'Consultar pedido', etapa: 'Em fila', identificacao: 'Pendente', motivo: 'PEDIDO_DIRETO', demanda: 'humano' });
            expect((await pedir('ana', 'GET', `/api/inbox/conversations/${(await conv()).id}/atendimento`)).s).toBe(403);
        });
        it('duas incompreensões seguidas oferecem uma pessoa; recusar mantém o bot; aceitar entra na fila', async () => {
            expect(texto(await dizer(ANA, 'xpto blah'))).toMatch(/Não entendi/); let r = await dizer(ANA, 'zzz qwe'); expect(texto(r)).toBe('Posso chamar uma pessoa para ajudar. Quer que eu encaminhe agora?'); expect(r[0].op.map(o => o.t)).toEqual(['Falar com atendente', 'Continuar aqui']);
            expect((await conv()).mode).toBe('AI_ACTIVE'); r = await dizer(ANA, 'não'); expect(texto(r)).toMatch(/seguimos por aqui/); expect(texto(await dizer(ANA, 'asdf qwer'))).not.toMatch(/Quer que eu encaminhe/); await dizer(ANA, 'quanto devo'); await dizer(ANA, 'cancelar'); await dizer(ANA, 'xpto'); r = await dizer(ANA, 'xpta'); await dizer(ANA, 'sim'); expect((await conv()).mode).toBe('WAITING_HUMAN');
            expect((await eventos()).find((e: any) => e.e === 'PEDIU_PESSOA').m).toBe('NAO_ENTENDEU');
        });
        it('mensagem repetida pelo provedor não conta como segunda incompreensão', async () => { const o = { id: 'REPETIDA001' }; await dizer(ANA, 'xpto blah', o); expect(await dizer(ANA, 'xpto blah', o)).toHaveLength(0); expect((await eventos()).filter((e: any) => e.e === 'NAO_ENTENDEU')).toHaveLength(1); });
        it('"não quero atendente, quero um empréstimo" segue com o bot', async () => { const r = await dizer(ANA, 'não quero atendente, quero um empréstimo'); expect((await conv()).mode).toBe('AI_ACTIVE'); expect(r[0].op.some(o => /CLT/.test(o.t))).toBe(true); });
        it('fila indisponível: não promete; tentar de novo funciona', async () => {
            await dizer(ANA, 'oi'); await db.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION falha_fila() RETURNS trigger AS $$ BEGIN IF NEW.mode = 'WAITING_HUMAN' THEN RAISE EXCEPTION 'fila fora'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`); await db.$executeRawUnsafe('CREATE TRIGGER falha_fila BEFORE UPDATE ON wa_conversations FOR EACH ROW EXECUTE FUNCTION falha_fila()'); let r;
            try { r = await dizer(ANA, 'atendente'); expect(texto(r)).toMatch(/Não consegui colocar você na fila/); expect((await conv()).mode).toBe('AI_ACTIVE'); } finally { await db.$executeRawUnsafe('DROP TRIGGER falha_fila ON wa_conversations'); }
            r = await escolher(ANA, r!, /Tentar de novo/); expect(texto(r)).toMatch(/já está na fila/); expect((await conv()).mode).toBe('WAITING_HUMAN');
        });
        it('equipe assume no meio da consulta: a resposta atrasada não sai, nem depois da devolução', async () => {
            await pedido('p-5555', 'PENDING'); await identificar(ANA, 'ana@exemplo.invalid'); const { getInfinitePayService } = require('../../infinitepay/infinitepayService'); await moto(); const s = getInfinitePayService(), original = s.getOptions;
            for (const devolver of [false, true]) {
                s.getOptions = async (...a: any[]) => { const r = await original.apply(s, a); expect((await assumir()).s).toBe(200); if (devolver) await pedir('op1', 'POST', `/api/inbox/conversations/${(await conv()).id}/return-ai`); return r; };
                try { expect(await dizer(ANA, 'quanto devo')).toHaveLength(0); } finally { s.getOptions = original; }
                expect(await db.auditLog.count({ where: { action: 'WA_ENVIO_DESCARTADO' } })).toBeGreaterThan(0); if (!devolver) { expect(await dizer(ANA, 'menu')).toHaveLength(0); await pedir('op1', 'POST', `/api/inbox/conversations/${(await conv()).id}/return-ai`); }
            }
        });
        it('jornada: fila, dois operadores (um assume), bot calado, devolução com contexto, encerramento e novo contato', async () => {
            await dizer(ANA, 'quero falar com alguém sobre meu pedido'); const v = (await conv()).version, id = (await conv()).id; const [a, b] = await Promise.all([pedir('op1', 'POST', `/api/inbox/conversations/${id}/assume`, { version: v }), pedir('op2', 'POST', `/api/inbox/conversations/${id}/assume`, { version: v })]); expect([a.s, b.s].sort()).toEqual([200, 409]);
            const dono = a.s === 200 ? 'op1' : 'op2'; for (const t of ['oi', 'menu', '4', 'já paguei']) expect(await dizer(ANA, t)).toHaveLength(0); guarda.__resetInboundGuard(); passar(30 * HORA); expect(await dizer(ANA, 'tem alguém aí?')).toHaveLength(0); expect((await conv()).mode).toBe('HUMAN_ACTIVE');
            await pedir(dono, 'POST', `/api/inbox/conversations/${id}/return-ai`); expect(tela()).toHaveLength(0); expect((await dizer(ANA, 'menu'))[0].op).toHaveLength(4); await dizer(ANA, 'atendente'); await pedir(dono, 'POST', `/api/inbox/conversations/${id}/assume`); await pedir(dono, 'POST', `/api/inbox/conversations/${id}/close`); expect((await conv()).mode).toBe('CLOSED');
            expect((await dizer(ANA, 'oi'))[0].op).toHaveLength(4); const ev = await eventos(); expect(ev.some((e: any) => e.e === 'RESOLVIDA_EQUIPE')).toBe(true); expect(ev.some((e: any) => e.e === 'RESOLVIDA_BOT')).toBe(false); guardar('05-pessoa');
        });
    });

    describe('casos transversais', () => {
        it('menu antigo: 4 é Pix; menu novo: 4 é Outros assuntos; sem menu: pergunta', async () => {
            process.env.WA_ATENDIMENTO_V2 = 'false'; const velho = await dizer(ANA, 'oi'); expect(velho.at(-1)!.op).toHaveLength(10); process.env.WA_ATENDIMENTO_V2 = 'true';
            await dizer(ANA, '4'); expect((await sessao()).data.pendingService).toBe('v2:PAGAR'); await dizer(BIA, 'oi'); expect(texto(await dizer(BIA, '4'))).toMatch(/Pode escrever sua dúvida ou escolher/);
            await db.waBotSession.deleteMany(); await db.systemSetting.deleteMany({ where: { key: { startsWith: 'wa_atendimento:' } } }); expect(texto(await dizer(BIA, '4'))).toBe('Você quer pagar com Pix ou falar de outro assunto?');
        });
        it.each([[1, /serviços/], [2, /quem é você/], [3, /quem é você/], [5, /quem é você/], [6, /quem é você/], [7, /quem é você/], [8, /quem é você/], [9, /quem é você/], [10, /fila/]])('menu antigo, opção %i continua valendo', async (k, re) => { process.env.WA_ATENDIMENTO_V2 = 'false'; await dizer(ANA, 'oi'); process.env.WA_ATENDIMENTO_V2 = 'true'; expect(texto(await dizer(ANA, String(k)))).toMatch(re); });
        it('10 sem contexto chama uma pessoa; documento, código e valor não são opção', async () => { expect(texto(await dizer(BIA, '10'))).toMatch(/fila/); await dizer(ANA, 'oi'); for (const t of ['11144477735', '123456', '485,00']) expect(texto(await dizer(ANA, t))).not.toMatch(/quem é você|serviços/); });
        it('seleção de outra conversa, forjada ou vencida não executa nada', async () => {
            const daBia = await dizer(BIA, 'oi'); await dizer(ANA, 'xpto'); expect(texto(await tocar(ANA, 'v4:CREDITO', daBia[0].id))).toMatch(/mensagem anterior/); expect(texto(await tocar(ANA, 'v2:emitir', 'EVO-9999'))).toMatch(/mensagem anterior/); expect(texto(await tocar(ANA, 'v2:emitir'))).toMatch(/mensagem anterior/); expect(ip.links).toHaveLength(0);
        });
        it('grupo, status, eco e segredo errado não geram resposta', async () => { for (const o of [{ jid: '1203@g.us' }, { jid: 'status@broadcast' }, { fromMe: true }]) expect(await dizer(ANA, 'oi', o)).toHaveLength(0); expect(await entregar(corpoDe(ANA, { conversation: 'oi' }), 'errado')).toBe(403); expect(tela()).toHaveLength(0); });
        it('instância diferente é recusada; dois clientes não se misturam', async () => { const c = corpoDe(ANA, { conversation: 'oi' }); c.instance = 'outra'; expect(await entregar(c)).toBe(403); await pedido('p-ana1', 'PENDING'); await pedido('p-bia1', 'PENDING', {}, 'bia'); await identificar(ANA, 'ana@exemplo.invalid'); const r = await identificar(BIA, 'bia@exemplo.invalid'); expect(texto(r)).toContain('bia1'); expect(texto(r)).not.toContain('ana1'); });
        it('evento atrasado aparece na Central e não recebe resposta', async () => { expect(await dizer(ANA, 'quero pagar', { em: Date.now() - HORA })).toHaveLength(0); expect(await db.waMessage.count()).toBe(1); });
        it('mensagens em sequência: a última não some e o pedido de pessoa vale mesmo colado na anterior', async () => { await dizer(ANA, 'oi'); await dizer(ANA, 'quero falar com atendente', { depois: 200 }); expect((await conv()).mode).toBe('WAITING_HUMAN'); });
        it('IA ligada pela equipe nesta conversa: o atendimento novo não assume; devolvida ao bot, volta', async () => {
            await dizer(ANA, 'oi'); const id = (await conv()).id, chave = { key: `wa_bot_ai:${id}` }, estado = async () => (await db.systemSetting.findUnique({ where: { key: `wa_atendimento:${id}` } })).value; await db.systemSetting.create({ data: { ...chave, value: 'on' } }); const antes = await estado();
            await dizer(ANA, 'menu'); expect(await estado()).toBe(antes); await db.systemSetting.delete({ where: chave }); expect((await dizer(ANA, 'menu'))[0].op).toHaveLength(4);
        });
        it('quem repetiu a mesma frase e foi tomado por robô ainda alcança uma pessoa; robô de verdade não', async () => {
            for (let i = 0; i < 3; i++) await dizer(ANA, 'meu pagamento caiu ou nao caiu'); expect(await dizer(ANA, 'menu')).toHaveLength(0); expect(texto(await dizer(ANA, 'quero um atendente'))).toMatch(/fila/); expect((await conv()).mode).toBe('WAITING_HUMAN');
            await dizer(BIA, 'Sou um assistente virtual. Digite a opcao ou peca um atendente'); expect(vistas).toHaveLength(0); expect((await conv(BIA)).mode).toBe('AI_ACTIVE');
        });
        it('envio sem confirmação não é repetido em texto', async () => { evo.estado.modo = 'sem_resposta'; await dizer(ANA, 'oi'); expect(vistas).toHaveLength(1); expect(await db.auditLog.count({ where: { action: 'WA_ENVIO_INCERTO' } })).toBe(1); });
        it('número da administração continua no painel por botões', async () => { await db.waAdminPhone.create({ data: { phone: BIA, userId: 'op1', pinHash: 'x', active: true } }).catch(() => null); if (await db.waAdminPhone.count()) { const r = await dizer(BIA, 'oi'); expect(texto(r)).not.toContain('assistente virtual'); } });
        it('desligado, ou fora da lista, responde o fluxo antigo; desligar com a fila aberta não religa o bot', async () => {
            process.env.WA_ATENDIMENTO_V2_CONVERSAS = BIA; expect((await dizer(ANA, 'oi')).at(-1)!.op).toHaveLength(10); expect((await dizer(BIA, 'oi'))[0].op).toHaveLength(4); await dizer(BIA, 'atendente'); process.env.WA_ATENDIMENTO_V2 = 'false';
            expect(await dizer(BIA, 'oi')).toHaveLength(0); expect((await conv(BIA)).mode).toBe('WAITING_HUMAN'); process.env.WA_ATENDIMENTO_V2 = 'true'; process.env.WA_ATENDIMENTO_V2_INSTANCIA = 'outra'; expect((await dizer(ANA, 'oi')).at(-1)!.op).toHaveLength(10);
        });
        it('estado da conversa não sai nas configurações nem guarda texto, telefone ou valor', async () => {
            await moto(); await identificar(ANA, 'ana@exemplo.invalid', await dizer(ANA, 'quero pagar')); await dizer(ANA, 'sim'); await dizer(ANA, 'segredo do cliente 11144477735');
            expect(Object.keys((await pedir('op1', 'GET', '/api/settings')).j).some(k => k.startsWith('wa_atendimento'))).toBe(false); const bruto = JSON.stringify([await db.systemSetting.findMany({ where: { key: { startsWith: 'wa_atendimento:' } } }), await db.auditLog.findMany({ where: { action: 'WA_DEMANDA' } })]);
            for (const x of ['segredo', '11144477735', '955550001', 'checkout', 'ana@']) expect(bruto, x).not.toContain(x);
            expect(bruto).not.toMatch(/(?<![\da-f-])485(?:00|[.,]00)?(?![\da-f-])/i); // o valor, e não um pedaço de identificador sorteado
        });
    });

    describe('indicadores', () => {
        it('batem com uma massa de resultados conhecidos', async () => {
            await pedido('p-1', 'PENDING'); await identificar(ANA, 'ana@exemplo.invalid'); await dizer(ANA, 'obrigado'); // 1 resolvida pelo bot
            await dizer(ANA, 'meu pedido'); // 2 recontato, em aberto
            await dizer(BIA, 'oi'); await dizer(BIA, 'xpto blah'); await dizer(BIA, 'quero pagar'); // 3 em aberto, mesma demanda do esclarecimento
            const F = '5511955550003', G = '5511955550004', H = '5511955550005'; await dizer(F, 'atendente'); // 4 na fila
            await dizer(G, 'quero falar com alguém sobre meu pagamento'); passar(5 * MIN); const g = (await conv(G)).id; await pedir('op1', 'POST', `/api/inbox/conversations/${g}/assume`); // 5 em atendimento
            await dizer(H, 'humano'); passar(15 * MIN); const h = (await conv(H)).id; await pedir('op1', 'POST', `/api/inbox/conversations/${h}/assume`); await pedir('op1', 'POST', `/api/inbox/conversations/${h}/close`); // 6 resolvida pela equipe
            const { s, j } = await pedir('op1', 'GET', '/api/inbox/indicadores?de=2027-03-10&ate=2027-03-10'); expect(s).toBe(200);
            expect(j.total).toMatchObject({ iniciadas: 6, resolvidasBot: 1, transferidas: 3, aguardando: 1, emAtendimento: 1, resolvidasEquipe: 1, abertas: 2, pedidosDiretos: 3, naoCompreendidas: 1, recontatos: 1, taxaResolucaoBot: 16.7, taxaTransferencia: 50 });
            expect(j.total.medianaPrimeiraRespostaMs).toBeGreaterThanOrEqual(10 * MIN - 1000); expect(j.regraDeAbandono).toBeNull(); expect(j.porMotivo).toEqual([{ motivo: 'PEDIDO_DIRETO', quantidade: 3 }]);
            const vazio = (await pedir('op1', 'GET', '/api/inbox/indicadores?de=2027-01-01&ate=2027-01-02')).j; expect([vazio.total.iniciadas, vazio.total.taxaResolucaoBot]).toEqual([0, null]); expect((await pedir('ana', 'GET', '/api/inbox/indicadores?de=2027-03-10&ate=2027-03-10')).s).toBe(403); expect((await pedir('op1', 'GET', '/api/inbox/indicadores')).s).toBe(400);
        });
    });
});
