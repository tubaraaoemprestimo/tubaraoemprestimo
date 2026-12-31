// Autorização no servidor com as rotas reais, em PostgreSQL local descartável (nome teste_*). Sem a variável, os testes são pulados.
// Rodar: OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_depois npx vitest --run autorizacao.integration
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs';
import path from 'path';
import jwt from 'jsonwebtoken';
import { AddressInfo } from 'net';
import { PrismaClient } from '@prisma/client';
import { limpar } from '../../services/operacao360/__tests__/cenario';
import { bloquearRede, evolutionSimulada, exigirBancoDescartavel, URL_TESTE, variaveisDeTeste } from '../../services/operacao360/__tests__/ambiente';
import { rotasPublicadas } from './varredura';

// Cada recusa compara o banco inteiro, tabela por tabela; em máquina ocupada passa dos 5 s padrão.
vi.setConfig({ testTimeout: 60000 });
const ACESSO = '/api/admin/send-access';
type Quem = 'adm' | 'titular' | 'outro' | null;
/** O que um cliente comum pode chamar. Rota nova que responda a ele fora desta lista derruba o teste. */
const CLIENTE = new Set(fs.readFileSync(path.join(__dirname, 'rotas-do-cliente.txt'), 'utf8').split(/\r?\n/).map(l => l.split('#')[0].trim()).filter(Boolean));

describe.skipIf(!URL_TESTE)('Autorização por papel e titular — PostgreSQL descartável', () => {
    let db: any, srv: any, base = '', evo: any, rede: any; const correio: any[] = [];
    const pedir = async (quem: Quem, metodo: string, rota: string, corpo?: any) => {
        const t = quem && jwt.sign({ id: quem }, process.env.JWT_SECRET!, { expiresIn: '1h' });
        const r = await fetch(base + rota, { method: metodo, headers: { 'content-type': 'application/json', ...(t && { authorization: `Bearer ${t}` }) }, ...(metodo !== 'GET' && { body: JSON.stringify(corpo ?? {}) }) }), x = await r.text();
        let j: any = x; try { j = JSON.parse(x); } catch { /* texto */ } return { s: r.status, j, x };
    };
    /** Tudo, menos a própria trilha: uma recusa não pode mexer em mais nada. */
    const foto = async () => { const o: Record<string, string> = {}; for (const { tablename: t } of await db.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'audit_logs' ORDER BY 1`) o[t] = (await db.$queryRawUnsafe(`SELECT count(*)::int || md5(coalesce(string_agg(x::text,'|' ORDER BY x::text),'')) h FROM "${t}" x`))[0].h; return o; };
    const semear = async () => {
        await limpar(db); correio.length = 0; evo.chamadas.length = 0;
        for (const [id, role] of [['adm', 'ADMIN'], ['titular', 'CLIENT'], ['outro', 'CLIENT'], ['parceira', 'CLIENT']]) await db.user.create({ data: { id, name: `Conta ${id}`, email: `${id}@exemplo.invalid`, password: 'HASH-FICTICIO-NAO-VAZAR', role, isPartner: id === 'parceira', phone: '11955550000', address: 'Rua Fictícia' } });
        for (const id of ['titular', 'outro']) await db.customer.create({ data: { id: `c-${id}`, userId: id, name: `Cliente ${id}`, cpf: `000000000${id === 'titular' ? '01' : '02'}`, email: `${id}@exemplo.invalid`, phone: '11955550001' } });
        await db.loanRequest.create({ data: { id: 'req-t', userId: 'titular', customerId: 'c-titular', clientName: 'Cliente titular', cpf: '00000000001', email: 'titular@exemplo.invalid', phone: '11955550001', amount: 1000, status: 'ACTIVE', profileType: 'CLT' } });
        await db.loan.create({ data: { id: 'loan-t', customerId: 'c-titular', requestId: 'req-t', amount: 1000, principalAmount: 1000, remainingAmount: 1000, installmentsCount: 1, totalInstallments: 1, status: 'ACTIVE', startDate: new Date(), interestRate: 30 } });
        await db.installment.create({ data: { id: 'inst-t', loanId: 'loan-t', amount: 300, dueDate: new Date(Date.now() + 9 * 864e5) } });
        for (const [key, value] of [['monthlyInterestRate', '30'], ['pixKey', '11111111-2222-4333-8444-555555555555'], ['pixKeyType', 'ALEATORIA'], ['pixReceiverName', 'EMPRESA FICTICIA'], ['pix_key', '11111111-2222-4333-8444-555555555555'], ['admin_phone', '11999990000'], ['payment_receipts_data', '[]'], ['max_devices_per_user', '2']]) await db.systemSetting.create({ data: { key, value } });
        await db.aiChatbotConfig.create({ data: { enabled: true, provider: 'gemini', apiKey: 'CHAVE-DE-PROVEDOR-FICTICIA', systemPrompt: 'instrução interna' } as any });
        await db.creditScore.create({ data: { id: 'cs-t', customerId: 'c-titular', score: 612, classification: 'B', source: 'INTERNAL' } }); await db.openFinanceConsent.create({ data: { id: 'of-t', customerId: 'c-titular', scope: ['INCOME'], status: 'ACTIVE', expiresAt: new Date(Date.now() + 864e5) } });
        await db.notification.createMany({ data: [{ id: 'n-t', title: 'Do titular', message: 'x', type: 'INFO', customerEmail: 'titular@exemplo.invalid' }, { id: 'n-o', title: 'Do outro', message: 'x', type: 'INFO', customerEmail: 'outro@exemplo.invalid' }, { id: 'n-a', title: 'Da equipe', message: 'x', type: 'INFO' }] });
        await db.trustedDevice.create({ data: { id: 'dev-t', userId: 'titular', deviceFingerprint: 'fp-t', deviceName: 'Aparelho' } });
        await db.paymentCharge.create({ data: { id: 'ch-t', customerId: 'c-titular', loanId: 'loan-t', installmentId: 'inst-t', chargeType: 'INTEREST_ONLY', description: 'Fictícia', amountCents: 30000, status: 'PAYMENT_LINK_CREATED' } });
    };
    beforeAll(async () => {
        exigirBancoDescartavel(); rede = bloquearRede(); evo = await evolutionSimulada(); variaveisDeTeste(evo.url); Object.assign(process.env, { STRIPE_SECRET_KEY: 'sk_ficticia', RESEND_API_KEY: 're_ficticia', R2_ACCOUNT_ID: 'x', R2_ACCESS_KEY_ID: 'x', R2_SECRET_ACCESS_KEY: 'x', WA_SEND_MIN_GAP_MS: '1', WA_SEND_MAX_GAP_MS: '2' });
        for (const k of ['ADMIN_EMAIL', 'SMTP_USER', 'SMTP_PASS']) delete process.env[k];
        db = new PrismaClient(); (globalThis as any).prisma = db; for (const n of ['log', 'warn', 'error'] as const) vi.spyOn(console, n).mockImplementation(() => {});
        // Correio de mentira na fronteira: qualquer envio à API do provedor cai aqui.
        const ax: any = require('axios'), alvo = ax.default || ax; vi.spyOn(alvo, 'post').mockImplementation(async (u: any, c: any) => { if (/api\.resend\.com/.test(String(u))) { correio.push(c); return { data: { id: 'mail-1' } }; } throw new Error('sem rede'); });
        const a = express(); a.use(express.json({ limit: '5mb' })); const fonte = fs.readFileSync(path.join(__dirname, '../../server.ts'), 'utf8'), de = new Map<string, [string, string]>();
        for (const m of fonte.matchAll(/^import (\w+)?,?\s*(?:\{([^}]+)\})?\s*from '(\.\/routes\/[^']+)';/gm)) { if (m[1]) de.set(m[1], [m[3], 'default']); for (const n of (m[2] || '').split(',')) if (n.trim()) de.set(n.trim(), [m[3], n.trim()]); }
        for (const m of fonte.matchAll(/^app\.use\('(\/api\/[^']+)', (?:express\.raw\([^)]*\), )?(\w+)\);/gm)) { const o = de.get(m[2]); if (o) a.use(m[1], require(path.join(__dirname, '../..', o[0]))[o[1]]); }
        a.use((_q, r) => { r.status(404).json({ error: 'nao existe' }); });
        srv = await new Promise(ok => { const s = a.listen(0, '127.0.0.1', () => ok(s)); }); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    }, 120000);
    beforeEach(semear, 30000);
    afterAll(async () => { srv?.closeAllConnections(); srv?.close(); await evo?.fechar(); rede?.restaurar(); await db?.$disconnect(); });

    // T44: chave Pix, taxas, empresa e políticas
    const SENSIVEIS: [string, string, any][] = [
        ['PUT', '/api/antifraud/security-settings', { setting_key: 'pixKey', setting_value: 'trocada' }], ['PUT', '/api/antifraud/security-settings', { setting_key: 'max_devices_per_user', setting_value: '9' }], ['PUT', '/api/settings', { pixKey: 'trocada', monthlyInterestRate: '1' }],
        ['PUT', '/api/settings/brand', { companyName: 'Outra' }], ['PUT', '/api/settings/theme', {}], ['PUT', '/api/settings/goals', { monthlyLoanGoal: 1 }], ['PUT', '/api/settings/whatsapp', { apiUrl: 'x', apiKey: 'x', instanceName: 'x' }], ['PUT', '/api/pix/key', { key: 'trocada' }], ['PUT', '/api/chatbot/config', { enabled: false }],
        ['POST', '/api/settings/packages', { name: 'x', minValue: 1, maxValue: 2, minInstallments: 1, maxInstallments: 2, interestRate: 1 }], ['POST', '/api/settings/collection-rules', { daysOffset: 1, type: 'x', messageTemplate: 'x' }], ['PUT', '/api/collection-automation/rules', { enabled: false }],
        // T45 a T47: parceiros, análise de crédito e envios
        ['GET', '/api/partners', null], ['GET', '/api/partners/parceira', null], ['POST', '/api/partners', { userId: 'outro' }], ['POST', '/api/partners/outro/toggle', { isPartner: true }],
        ['GET', '/api/open-finance/scores/c-titular', null], ['GET', '/api/open-finance/analyses/c-titular', null], ['GET', '/api/open-finance/consents/c-titular', null], ['POST', '/api/open-finance/score/c-titular', {}], ['POST', '/api/open-finance/income-analysis/c-titular', {}], ['POST', '/api/open-finance/full-analysis/c-titular', {}], ['POST', '/api/open-finance/external-analysis/c-titular', {}], ['POST', '/api/open-finance/consult-cpf', { cpf: '00000000001' }], ['POST', '/api/open-finance/consent', { customerId: 'c-titular' }], ['PUT', '/api/open-finance/consent/of-t/revoke', {}],
        ['POST', '/api/email/send', { to: 'alvo@exemplo.invalid', subject: 'x', html: 'x' }], ['POST', '/api/email/test', {}], ['POST', '/api/notifications', { title: 'Aviso falso', message: 'x', customerEmail: 'titular@exemplo.invalid' }], ['POST', '/api/notifications', { title: 'Aviso falso à equipe', message: 'x' }], ['POST', '/api/push/send', { title: 'x', body: 'x' }],
        // Crédito, caixa, aparelhos e consultas (T48)
        ['PUT', '/api/loan-requests/req-t/approve', {}], ['PUT', '/api/loan-requests/req-t/approve-with-counteroffer', { approvedAmount: 1 }], ['POST', '/api/loan-requests/req-t/activate-contract', {}], ['PUT', '/api/loan-requests/req-t/reject', {}], ['POST', '/api/collection-automation/run', {}], ['GET', '/api/finance/transactions', null], ['GET', '/api/finance/dashboard', null], ['GET', '/api/customers', null], ['GET', '/api/users', null],
        ['GET', '/api/antifraud/risk-logs', null], ['GET', '/api/antifraud/security-blocks', null], ['GET', '/api/antifraud/security-alerts', null], ['GET', '/api/antifraud/security-settings', null], ['GET', '/api/antifraud/blacklist/00000000001', null], ['PUT', '/api/antifraud/device/dev-t/verify', {}], ['GET', '/api/antifraud/device/list?user_id=titular', null], ['PUT', '/api/antifraud/device/dev-t/activity', {}], ['PUT', '/api/antifraud/device/dev-t/set-primary', { user_id: 'titular' }], ['POST', '/api/antifraud/device/trust', { user_id: 'titular', device_fingerprint: 'x' }], ['POST', '/api/antifraud/security-block', { user_id: 'titular', block_type: 'x', block_reason: 'x' }],
        ['GET', '/api/settings/collection-rules', null], ['GET', '/api/settings/goals', null], ['GET', '/api/chatbot/history/11955550001', null], ['POST', '/api/cpf/lookup', { cpf: '00000000001' }], ['POST', '/api/pix/generate/inst-t', {}],
    ];
    it.each(SENSIVEIS)('%s %s: outro cliente recebe 403, sem sessão 401, e nada muda', async (m, r, c) => {
        const antes = await foto(), o = await pedir('outro', m, r, c), s = await pedir(null, m, r, c);
        expect([o.s, s.s], o.x.slice(0, 200)).toEqual([403, 401]); expect(await foto()).toEqual(antes); expect(correio).toHaveLength(0); expect(evo.chamadas).toHaveLength(0);
    });
    it('cobrança, contrato, comprovante e documento de outra pessoa são negados sem efeito', async () => {
        const antes = await foto();
        for (const [m, r, c] of [['GET', '/api/payments/infinitepay/charges/ch-t', null], ['POST', '/api/payments/infinitepay/charges', { loanId: 'loan-t', type: 'full' }], ['GET', '/api/loans/loan-t', null], ['POST', '/api/payment-receipts', { installmentId: 'inst-t', receiptUrl: 'x', amount: 1 }], ['POST', '/api/finance/receipts', { installment_id: 'inst-t', customer_id: 'c-titular', amount: 1 }], ['PUT', '/api/loan-requests/req-t/accept-counteroffer', {}], ['GET', '/api/arquivos/solicitacoes/titular/x.png?u=outro', null]] as [string, string, any][]) { const o = await pedir('outro', m, r, c); expect([401, 403, 404, 503], `${m} ${r} ${o.x.slice(0, 120)}`).toContain(o.s); }
        expect(await foto()).toEqual(antes);
    });
    it('varredura: nenhuma rota fora da lista responde com sucesso a cliente comum ou a quem não entrou', async () => {
        const passou: string[] = [], semLogin: string[] = [];
        for (const { metodo, caminho } of rotasPublicadas()) {
            const chave = `${metodo} ${caminho}`, r = caminho.replace(/:[A-Za-z]+\??/g, 'nao-e-meu'); if (/-regex$/.test(r)) continue;
            const o = await pedir('outro', metodo, r); if (o.s !== 401 && o.s !== 403 && !CLIENTE.has(chave)) passou.push(`${chave} ${o.s}`);
            const s = await pedir(null, metodo, r); if (s.s !== 401 && s.s !== 403 && !CLIENTE.has(chave + ' PUBLICA')) semLogin.push(`${chave} ${s.s}`);
        }
        if (process.env.LISTAR_ROTAS) fs.writeFileSync(process.env.LISTAR_ROTAS, [...passou, '--', ...semLogin].join('\n'));
        expect({ passou, semLogin }).toEqual({ passou: [], semLogin: [] });
    }, 180000);

    it('nenhuma resposta leva senha, chave de provedor ou configuração interna', async () => {
        for (const q of ['adm', 'titular', 'outro'] as const) for (const r of ['/api/partners', '/api/partners/parceira', '/api/partners/my-dashboard', '/api/users', '/api/customers', '/api/loans', '/api/auth/me']) expect((await pedir(q, 'GET', r)).x, `${q} ${r}`).not.toMatch(/HASH-FICTICIO|"password"/);
        for (const c of [['POST', '/api/partners/outro/toggle', { isPartner: true }], ['PUT', '/api/partners/parceira', { partnerScore: 60 }], ['POST', '/api/partners', { userId: 'titular' }]] as const) { const r = await pedir('adm', ...c); expect(r.s, r.x).toBe(200); expect(r.x).not.toMatch(/HASH-FICTICIO|"password"/); }
        const s = await pedir('outro', 'GET', '/api/settings'); expect(s.s).toBe(200); expect(s.j).toMatchObject({ pixKey: '11111111-2222-4333-8444-555555555555', monthlyInterestRate: '30' }); expect(Object.keys(s.j)).not.toEqual(expect.arrayContaining(['admin_phone'])); expect(s.x).not.toMatch(/payment_receipts_data|max_devices/);
        const b = await pedir('outro', 'GET', '/api/chatbot/config'); expect(b.x).not.toMatch(/CHAVE-DE-PROVEDOR|instrução interna/); expect((await pedir('adm', 'GET', '/api/chatbot/config')).x).toMatch(/CHAVE-DE-PROVEDOR/);
    });
    it('administração continua fazendo o que fazia', async () => {
        for (const [m, r, c] of [['GET', '/api/partners', null], ['GET', '/api/settings', null], ['PUT', '/api/settings', { pixKey: 'nova-chave-ficticia', lateInterestDaily: '20' }], ['PUT', '/api/antifraud/security-settings', { setting_key: 'max_devices_per_user', setting_value: '1' }], ['PUT', '/api/settings/brand', { systemName: 'Marca', companyName: 'Empresa' }], ['PUT', '/api/pix/key', { key: 'nova', type: 'ALEATORIA' }], ['GET', '/api/open-finance/scores/c-titular', null], ['POST', '/api/open-finance/income-analysis/c-titular', { declaredIncome: 3000 }], ['GET', '/api/antifraud/risk-logs', null], ['GET', '/api/antifraud/device/list?user_id=titular', null], ['POST', '/api/email/send', { to: 'alvo@exemplo.invalid', subject: 'x', html: 'x' }], ['POST', '/api/notifications', { title: 'Oi', message: 'x', customer_email: 'titular@exemplo.invalid' }]] as [string, string, any][]) { const o = await pedir('adm', m, r, c); expect(o.s, `${m} ${r} ${o.x.slice(0, 200)}`).toBe(200); }
        expect(correio).toHaveLength(1); expect(await db.notification.count({ where: { customerEmail: 'titular@exemplo.invalid' } })).toBe(2);
    });
    it('titular continua usando o que é dele', async () => {
        for (const [m, r, c] of [['GET', '/api/open-finance/scores/c-titular', null], ['GET', '/api/open-finance/consents/c-titular', null], ['PUT', '/api/open-finance/consent/of-t/revoke', {}], ['GET', '/api/antifraud/device/list', null], ['PUT', '/api/antifraud/device/dev-t/activity', {}], ['GET', '/api/loans', null], ['GET', '/api/loan-requests', null], ['GET', '/api/documents', null], ['GET', '/api/notifications', null], ['GET', '/api/settings', null], ['GET', '/api/pix/key', null], ['PUT', '/api/customers/location', { latitude: -15, longitude: -47 }]] as [string, string, any][]) { const o = await pedir('titular', m, r, c); expect(o.s, `${m} ${r} ${o.x.slice(0, 200)}`).toBe(200); }
    });
    it('aparelho que o cliente cadastra não nasce verificado', async () => { const r = await pedir('outro', 'POST', '/api/antifraud/device/trust', { device_fingerprint: 'fp', is_verified: true, trust_score: 100 }); expect(r.j).toMatchObject({ user_id: 'outro', is_verified: false, trust_score: 50 }); });
    it('notificações: cada um lê, marca e apaga só as suas, diga o que disser no pedido', async () => {
        expect((await pedir('outro', 'GET', '/api/notifications?forRole=ADMIN&email=titular@exemplo.invalid')).j.map((n: any) => n.id)).toEqual(['n-o']);
        expect((await pedir('outro', 'GET', '/api/notifications/count?forRole=ADMIN')).j.count).toBe(1);
        await pedir('outro', 'DELETE', '/api/notifications/n-t'); await pedir('outro', 'DELETE', '/api/notifications/n-a'); await pedir('outro', 'PUT', '/api/notifications/n-t/read'); await pedir('outro', 'PUT', '/api/notifications/read-all', { forRole: 'ADMIN' }); await pedir('outro', 'DELETE', "/api/notifications/clear-all?email=titular@exemplo.invalid");
        const n = await db.notification.findMany({ orderBy: { id: 'asc' } }); expect(n.map((x: any) => [x.id, x.isRead])).toEqual([['n-a', false], ['n-t', false]]);
        expect((await pedir('adm', 'GET', '/api/notifications?forRole=ADMIN')).j.map((x: any) => x.id)).toEqual(['n-a']); expect((await pedir('adm', 'GET', '/api/notifications?email=titular@exemplo.invalid')).j.map((x: any) => x.id)).toEqual(['n-t']);
    });
    it('o alerta de antifraude do aplicativo chega à equipe com texto do servidor, uma vez', async () => {
        for (let i = 0; i < 3; i++) expect((await pedir('titular', 'POST', '/api/notifications', { title: '🚨 Alerta crítico de antifraude', message: 'TEXTO DO CLIENTE', customer_email: null })).s).toBe(200);
        const n = await db.notification.findMany({ where: { type: 'WARNING' } }); expect(n).toHaveLength(1); expect(n[0].message).not.toMatch(/TEXTO DO CLIENTE/);
    });
    it('trilha: mudança confirmada tem autor da sessão, valores ocultos e correlação; recusa fica separada', async () => {
        const r = await fetch(`${base}/api/settings`, { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt.sign({ id: 'adm' }, process.env.JWT_SECRET!)}` }, body: JSON.stringify({ pixKey: 'chave-ficticia-novaaaa', monthlyInterestRate: '29', userId: 'outro', motivo: 'troca pedida pela diretoria' }) }); expect(r.status).toBe(200);
        const [l] = await db.auditLog.findMany({ where: { action: 'CONFIG_ALTERADA' } }), d = JSON.parse(l.details); expect(l).toMatchObject({ userId: 'adm', userName: 'Conta adm', entity: 'SETTINGS' }); expect(d).toMatchObject({ resultado: 'CONFIRMADA', motivo: 'troca pedida pela diretoria', correlacao: r.headers.get('x-correlacao') });
        expect(d.mudancas).toEqual(expect.arrayContaining([{ campo: 'monthlyInterestRate', antes: '30', depois: '29' }])); expect(l.details).not.toMatch(/chave-ficticia/); expect(await db.systemSetting.count({ where: { key: 'motivo' } })).toBe(0);
        await pedir('outro', 'PUT', '/api/settings', { pixKey: 'x' }); await pedir('outro', 'PUT', '/api/settings', { pixKey: 'x' }); await new Promise(ok => setTimeout(ok, 100));
        const rec = await db.auditLog.findMany({ where: { action: 'ACESSO_RECUSADO', userId: 'outro', entityId: 'PUT /api/settings/' } }); expect(rec.length).toBeLessThanOrEqual(1); for (const x of rec) expect(JSON.parse(x.details)).toMatchObject({ resultado: 'RECUSADA', efeito: 'nenhum' });
    });
    it('toda ação administrativa que dá certo deixa registro com autor, sem o corpo do pedido', async () => {
        expect((await pedir('adm', 'PUT', '/api/users/outro', { name: 'Novo nome', role: 'CLIENT', phone: '11955557777' })).s).toBe(200); expect((await pedir('adm', 'PUT', '/api/loan-requests/req-t/pause', { reason: 'x' })).s).toBe(200); await new Promise(ok => setTimeout(ok, 150));
        const l = await db.auditLog.findMany({ where: { userId: 'adm' }, orderBy: { timestamp: 'asc' } }); expect(l.map((x: any) => `${x.action} ${x.entityId}`)).toEqual(['USUARIO_ALTERADO outro', 'ACAO_ADMINISTRATIVA PUT /api/loan-requests/req-t/pause']); expect(l[0].details).not.toMatch(/11955557777/);
    });
    it('enviar acesso sem e-mail não troca a senha de outra conta, e nunca a de alguém da equipe', async () => {
        const r = await pedir('adm', 'POST', ACESSO, { name: 'Pessoa Nova', phone: '11955558888' }); expect(r.s, r.x).toBeLessThan(300);
        for (const id of ['adm', 'titular', 'outro', 'parceira']) expect((await db.user.findUnique({ where: { id } })).password).toBe('HASH-FICTICIO-NAO-VAZAR');
        expect((await pedir('adm', 'POST', ACESSO, { name: 'x', phone: '11955558888', email: 'adm@exemplo.invalid' })).s).toBe(409); expect((await db.user.findUnique({ where: { id: 'adm' } })).password).toBe('HASH-FICTICIO-NAO-VAZAR');
    }, 30000);
    it('se a trilha não puder ser gravada, a mudança também não fica', async () => {
        await db.$executeRawUnsafe('ALTER TABLE audit_logs RENAME TO audit_logs_x'); let s = 0; try { s = (await pedir('adm', 'PUT', '/api/settings', { pixKey: 'sem-trilha' })).s; } finally { await db.$executeRawUnsafe('ALTER TABLE audit_logs_x RENAME TO audit_logs'); }
        expect(s).toBe(500); expect((await db.systemSetting.findUnique({ where: { key: 'pixKey' } })).value).toBe('11111111-2222-4333-8444-555555555555');
    });
    it('o aviso de pedido novo continua saindo do servidor: um para o cliente e um para a equipe', async () => {
        const { submitLoanRequest } = require('../loanRequests'); const r = await submitLoanRequest({ profileType: 'LIMPA_NOME', clientName: 'Cliente outro', cpf: '00000000002', phone: '11955550002', signatureUrl: 'x', amount: 0 }, { id: 'outro', email: 'outro@exemplo.invalid', name: 'Cliente outro' }); expect(r.status, JSON.stringify(r.body)).toBe(201);
        await new Promise(ok => setTimeout(ok, 1500)); expect(correio.map(c => c.to[0]).filter(t => t === 'outro@exemplo.invalid')).toHaveLength(1); expect(correio).toHaveLength(2);
    }, 30000);
});
