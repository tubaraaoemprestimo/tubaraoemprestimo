/**
 * Cenário fictício da Operação 360. Relógio da operação: 10/03/2027, 14h (America/Sao_Paulo).
 * Nomes, CPFs e telefones são inventados. Só para banco local descartável.
 */
export const AGORA = new Date('2027-03-10T17:00:00Z');
export const INSTANCIA = 'tubarao-teste';
const d = (s: string) => new Date(s);
/** Vencimento como o sistema grava em servidor no fuso de Brasília: meia-noite local. */
const venc = (dia: string) => new Date(`${dia}T03:00:00Z`);

export async function limpar(db: any) {
    const t: { tablename: string }[] = await db.$queryRaw`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
    await db.$executeRawUnsafe(`TRUNCATE ${t.map(x => `"${x.tablename}"`).join(',')} CASCADE`);
}

async function contrato(db: any, p: { id: string; cliente: string; perfil: string; valor: number; saldo: number; status?: string; freq?: string; antigo?: boolean; conferido?: boolean }) {
    const c = await db.customer.findUnique({ where: { id: p.cliente } });
    await db.loanRequest.create({ data: { id: `req-${p.id}`, customerId: c.id, clientName: c.name, cpf: c.cpf, email: c.email, phone: c.phone, amount: p.valor, status: p.status === 'COMPLETED' ? 'COMPLETED' : 'APPROVED', profileType: p.perfil, createdAt: d('2026-12-01T15:00:00Z') } });
    await db.loan.create({ data: { id: p.id, customerId: c.id, requestId: `req-${p.id}`, amount: p.valor, principalAmount: p.valor, remainingAmount: p.saldo, installmentsCount: 3, totalInstallments: 3, status: p.status || 'ACTIVE', paymentFrequency: p.freq || 'MONTHLY', startDate: d('2026-12-01T15:00:00Z'), createdAt: d('2026-12-01T15:00:00Z'), isLegacy: !!p.antigo, legacyBalanceConfirmed: !!p.conferido, ...(p.freq === 'DAILY' ? { dailyInstallmentAmount: 50 } : {}) } });
}
const parcela = (db: any, id: string, loanId: string, dia: string, amount: number, extra: object = {}) => db.installment.create({ data: { id, loanId, dueDate: venc(dia), amount, status: 'OPEN', createdAt: d('2026-12-01T15:00:00Z'), ...extra } });

export async function semear(db: any, evolutionUrl: string) {
    await limpar(db);
    const usuario = (id: string, name: string, role = 'ADMIN') => db.user.create({ data: { id, name, email: `${id}@exemplo.invalid`, password: 'x', role } });
    await usuario('op-ana', 'Operadora Ana'); await usuario('op-beto', 'Operador Beto'); await usuario('op-fora', 'Administração sem piloto'); await usuario('cli-login', 'Cliente com login', 'CLIENT');
    await db.whatsappConfig.create({ data: { apiUrl: evolutionUrl, apiKey: 'chave-de-teste', instanceName: INSTANCIA, isConnected: true } });
    const cliente = (id: string, name: string, cpf: string, phone: string, extra: object = {}) => db.customer.create({ data: { id, name, cpf, phone, email: `${id}@exemplo.invalid`, joinedAt: d('2026-11-01T15:00:00Z'), ...extra } });
    await cliente('c-aurora', 'Aurora Fictícia de Teste', '99900011122', '11955550001', { internalScore: 720 });
    await cliente('c-bruno', 'Bruno Fictício', '99900022233', '11955550002');
    await cliente('c-bia', 'Bia Fictícia', '99900033344', '(11) 95555-0002'); // mesmo aparelho do Bruno
    await cliente('c-celia', 'Célia Fictícia', '99900044455', '1155550003');
    await cliente('c-davi', 'Davi Fictício', 'REG_davi', '11955550004', { isLegacy: true });

    // Dois contratos para a mesma pessoa: juros mensais (não amortiza) e recorrências fixas.
    await contrato(db, { id: 'loan-clt-aurora', cliente: 'c-aurora', perfil: 'CLT', valor: 1000, saldo: 1000 });
    await parcela(db, 'inst-clt-jul', 'loan-clt-aurora', '2027-03-15', 300, { isInterestPayment: true });
    await contrato(db, { id: 'loan-moto-aurora', cliente: 'c-aurora', perfil: 'MOTO', valor: 750, saldo: 500 });
    await parcela(db, 'inst-moto-1', 'loan-moto-aurora', '2027-02-10', 250, { status: 'PAID', paidAt: d('2027-02-10T14:00:00Z') });
    await parcela(db, 'inst-moto-2', 'loan-moto-aurora', '2027-03-10', 250);
    await parcela(db, 'inst-moto-3', 'loan-moto-aurora', '2027-04-10', 250);
    await parcela(db, 'inst-moto-x', 'loan-moto-aurora', '2027-01-10', 250, { status: 'CANCELLED' });

    await contrato(db, { id: 'loan-diario-bruno', cliente: 'c-bruno', perfil: 'AUTONOMO', valor: 1000, saldo: 700, freq: 'DAILY' });
    await parcela(db, 'inst-dia-1', 'loan-diario-bruno', '2027-03-08', 50, { status: 'LATE', lateFeeAmount: 5 });
    await parcela(db, 'inst-dia-2', 'loan-diario-bruno', '2027-03-10', 50);
    await parcela(db, 'inst-dia-3', 'loan-diario-bruno', '2027-03-11', 50);
    await contrato(db, { id: 'loan-quitado-bia', cliente: 'c-bia', perfil: 'MOTO', valor: 300, saldo: 0, status: 'COMPLETED' });
    await parcela(db, 'inst-bia-1', 'loan-quitado-bia', '2027-02-01', 300, { status: 'PAID', paidAt: d('2027-02-01T14:00:00Z') });
    // Contrato antigo, sem recorrência individual e com saldo ainda não conferido.
    await contrato(db, { id: 'loan-antigo-davi', cliente: 'c-davi', perfil: 'GARANTIA', valor: 800, saldo: 800, antigo: true });

    // Celular em centavos.
    await db.phoneProduct.create({ data: { id: 'ph-prod', brand: 'Marca', model: 'Modelo de teste' } });
    await db.phoneSku.create({ data: { id: 'ph-sku', productId: 'ph-prod', sku: 'SKU-TESTE', costCents: 80000, cashPriceCents: 100000 } });
    await db.phoneInventoryUnit.create({ data: { id: 'ph-unit', skuId: 'ph-sku', serialNumber: 'SERIE-TESTE' } });
    await db.phoneFinancingApplication.create({ data: { id: 'ph-app', protocol: 'PH-TESTE-1', customerId: 'c-celia', userId: 'cli-login', status: 'active', lgpdConsentAt: AGORA, termsVersion: '1' } });
    await db.phoneSale.create({ data: { id: 'sale-celia', applicationId: 'ph-app', customerId: 'c-celia', unitId: 'ph-unit', cashPriceCents: 100000, downPaymentCents: 0, financedCents: 100000, totalCents: 30030, installmentsCount: 3, monthlyInterestBps: 0, firstDueDate: venc('2027-03-05'), status: 'active' } });
    await db.phoneSaleInstallment.createMany({ data: [
        { id: 'cel-1', saleId: 'sale-celia', number: 1, dueDate: venc('2027-03-05'), amountCents: 10010, paidCents: 3005, status: 'PARTIAL' },
        { id: 'cel-2', saleId: 'sale-celia', number: 2, dueDate: venc('2027-04-05'), amountCents: 10010 }, { id: 'cel-3', saleId: 'sale-celia', number: 3, dueDate: venc('2027-05-05'), amountCents: 10010 }] });

    const conversa = (id: string, phone: string | null, name: string, extra: object) => db.waConversation.create({ data: { id, instance: INSTANCIA, remoteJid: phone ? `${phone}@s.whatsapp.net` : '123456789@lid', phone, name, lastMessageAt: AGORA, lastMessageFromMe: false, updatedAt: AGORA, createdAt: AGORA, ...extra } });
    await conversa('conv-aurora', '5511955550001', 'Aurora', { customerId: 'c-aurora', mode: 'HUMAN_ACTIVE', assignedTo: 'op-ana', unreadCount: 1, lastMessageAt: d('2027-03-10T16:58:00Z'), lastMessagePreview: 'consigo pagar 150 amanhã' });
    await conversa('conv-dividido', '5511955550002', 'Aparelho da família', { mode: 'WAITING_HUMAN', waitingSince: d('2027-03-10T15:00:00Z'), lastMessageAt: d('2027-03-10T15:00:00Z'), lastMessagePreview: 'Oi, tudo bem?' });
    await conversa('conv-bruno', '5511955550009', 'Bruno', { customerId: 'c-bruno', mode: 'AI_ACTIVE', unreadCount: 3, lastMessageAt: d('2027-03-10T14:00:00Z'), lastMessagePreview: 'ok' });
    await conversa('conv-sem-cadastro', '14155550100', 'Contato internacional', { mode: 'AI_ACTIVE', lastMessageAt: d('2027-03-09T12:00:00Z'), lastMessagePreview: 'Hello' });
    await conversa('conv-lid', null, 'Contato oculto', { mode: 'HUMAN_ACTIVE', assignedTo: 'op-beto', lastMessageFromMe: true, lastMessageAt: d('2027-03-08T12:00:00Z'), lastMessagePreview: 'Certo' });
    const msg = (id: string, conversationId: string, text: string, quando: string, extra: object = {}) => db.waMessage.create({ data: { id, conversationId, instance: INSTANCIA, externalId: `ext-${id}`, fromMe: false, origin: 'CLIENTE', type: 'text', text, status: 'DELIVERED', statusRank: 3, timestamp: d(quando), createdAt: d(quando), updatedAt: d(quando), ...extra } });
    await msg('m-aurora-1', 'conv-aurora', 'Oi, quero falar da minha recorrência', '2027-03-10T16:50:00Z');
    await msg('m-aurora-2', 'conv-aurora', 'Claro, posso ajudar.', '2027-03-10T16:55:00Z', { fromMe: true, origin: 'HUMANO', senderUserId: 'op-ana', status: 'READ', statusRank: 4 });
    await msg('m-aurora-3', 'conv-aurora', 'consigo pagar 150 amanhã', '2027-03-10T16:58:00Z');
    await msg('m-dividido-1', 'conv-dividido', 'Oi, tudo bem?', '2027-03-10T15:00:00Z');
    await msg('m-bruno-1', 'conv-bruno', 'ok', '2027-03-10T14:00:00Z');
    await msg('m-falha', 'conv-bruno', 'Aviso que falhou', '2027-03-10T13:00:00Z', { fromMe: true, origin: 'HUMANO', senderUserId: 'op-ana', status: 'FAILED', statusRank: 0, error: 'Falha simulada' });

    await db.paymentReceipt.create({ data: { id: 'rec-bruno', installmentId: 'inst-dia-1', customerId: 'c-bruno', receiptUrl: '/uploads/teste.png', amount: 55, status: 'PENDING', createdAt: d('2027-03-10T12:00:00Z') } });
    await db.loanRequest.create({ data: { id: 'req-nova', customerId: 'c-bia', clientName: 'Bia Fictícia', cpf: '99900033344', email: 'c-bia@exemplo.invalid', phone: '11955550002', amount: 900, status: 'PENDING', profileType: 'CLT', createdAt: d('2027-03-09T18:00:00Z') } });
    await db.collectionDispatch.create({ data: { id: 'disp-falha', loanId: 'loan-diario-bruno', installmentId: 'inst-dia-1', customerId: 'c-bruno', triggerEvent: 'OVERDUE', dueDate: venc('2027-03-08'), status: 'FAILED', createdAt: d('2027-03-10T12:05:00Z') } });
    await db.transaction.createMany({ data: [
        { id: 'tx-hoje', type: 'IN', category: 'PAYMENT', description: 'Pagamento confirmado - fictício', amount: 120.5, date: d('2027-03-10T15:00:00Z') },
        { id: 'tx-ontem', type: 'IN', category: 'PAYMENT', description: 'Pagamento confirmado - fictício', amount: 80, date: d('2027-03-10T02:59:59Z') },
        { id: 'tx-saida', type: 'OUT', category: 'EXPENSE', description: 'Despesa fictícia', amount: 10, date: d('2027-03-10T15:00:00Z') }] });
}

/** Fotografia das tabelas financeiras e de atendimento (T12). */
export async function fotografia(db: any) {
    const tabelas = ['customers', 'loan_requests', 'loans', 'installments', 'transactions', 'payment_receipts', 'payment_charges', 'collection_dispatches', 'phone_sales', 'phone_sale_installments', 'phone_sale_payments', 'phone_payment_allocations', 'notifications', 'notification_logs', 'message_templates', 'collection_rules', 'system_settings', 'audit_logs', 'wa_conversations', 'wa_messages', 'users'];
    const s: Record<string, string> = {};
    for (const t of tabelas) s[t] = JSON.stringify(await db.$queryRawUnsafe(`SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM ${t} x`));
    return s;
}
