import { cadastroDaConta, idsDaConta } from '../services/vinculo';
import { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { emailService } from '../services/email';
import { sendWhatsAppMessage } from '../services/whatsapp';
import { sendClientWhatsApp } from '../services/communication';
import { sendPushToUser, sendPushToRole } from './push';
import { publicMediaUrl } from './loans';
import { buildReconciliationReport } from '../services/receiptReconciliation';
import { baixaPeloPainel } from '../services/baixaPeloPainel';
import { reaisParaCentavos } from '../services/valorExato';
import { comprovantesAbertos, registrarConferencia } from '../services/comprovantesAbertos';
import { ErroOperacao } from '../services/operacao360/erro';

export const paymentReceiptsRouter = Router();
paymentReceiptsRouter.use(authenticate);

// POST /api/payment-receipts — Cliente envia comprovante
paymentReceiptsRouter.post('/', async (req: Request, res: Response) => {
    try {
        const { installmentId, receiptUrl, amount } = req.body;

        if (!installmentId || !receiptUrl) {
            res.status(400).json({ error: 'installmentId e receiptUrl são obrigatórios' });
            return;
        }

        const installment = await prisma.installment.findUnique({
            where: { id: installmentId },
            include: { loan: { include: { customer: true } } }
        });

        if (!installment) {
            res.status(404).json({ error: 'Recorrência não encontrada' });
            return;
        }

        const customer = installment.loan?.customer;
        if (!customer) {
            res.status(404).json({ error: 'Cliente não encontrado' });
            return;
        }
        // Cliente só envia comprovante da própria parcela (mesma resposta de "não encontrada").
        if (req.user!.role !== 'ADMIN' && !(await cadastroDaConta(req.user!.id, undefined, customer.id))) {
            res.status(404).json({ error: 'Recorrência não encontrada' });
            return;
        }

        // Valor informado por quem enviou. Sem valor, fica em branco: não se presume que pagou o devido.
        const informado = reaisParaCentavos(amount);
        const dados = { installmentId, customerId: customer.id, receiptUrl, amount: informado ? informado / 100 : null, status: 'PENDING' };
        // Toque duplo, nova tentativa e recarga: enquanto houver um comprovante desta parcela em análise, o cliente não cria outro.
        const receipt = await prisma.$transaction(async (tx: any) => {
            if (req.user!.role === 'ADMIN') return tx.paymentReceipt.create({ data: dados });
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`comprovante:${installmentId}`}))`;
            return (await tx.paymentReceipt.count({ where: { installmentId, customerId: customer.id, status: 'PENDING' } })) ? null : tx.paymentReceipt.create({ data: dados });
        });
        if (!receipt) { res.status(409).json({ error: 'Já recebemos um comprovante desta parcela. Ele está aguardando análise.', code: 'JA_EM_ANALISE' }); return; }

        const valorInformado = receipt.amount == null ? 'valor não informado' : `R$ ${Number(receipt.amount).toFixed(2)}`;
        // Notificar admins
        await prisma.notification.create({
            data: {
                title: '💳 Comprovante Recebido',
                message: `${customer.name} enviou comprovante (${valorInformado})`,
                type: 'INFO'
            }
        }).catch(() => {});

        // Push para admins
        sendPushToRole('ADMIN', '💳 Comprovante Recebido', `${customer.name} enviou comprovante de pagamento`).catch(() => {});

        // WhatsApp para admins
        try {
            const admins = await prisma.user.findMany({ where: { role: 'ADMIN', phone: { not: null } } });
            for (const admin of admins) {
                if (admin.phone) {
                    await sendWhatsAppMessage(admin.phone,
                        `💳 *Comprovante Recebido*\n\nCliente: ${customer.name}\nValor: ${valorInformado}\n\nAcesse o painel para conferir. A baixa só sai com o pagamento confirmado pela InfinitePay.`
                    );
                }
            }
        } catch (e) { }

        res.json({ success: true, id: receipt.id });
    } catch (error: any) {
        console.error('[PaymentReceipts] Create error:', error);
        res.status(500).json({ error: 'Erro ao enviar comprovante' });
    }
});

// GET /api/payment-receipts — Listar comprovantes (admin: todos, client: próprios)
paymentReceiptsRouter.get('/', async (req: Request, res: Response) => {
    try {
        const isAdmin = req.user!.role === 'ADMIN';
        let where: any = {};

        if (!isAdmin) {
            const ids = await idsDaConta(req.user!.id);
            if (!ids.length) { res.json([]); return; }
            where = { customerId: { in: ids } };
        }

        // Filtrar por status (ignorar 'ALL')
        const statusFilter = req.query.status as string;
        if (statusFilter && statusFilter !== 'ALL') {
            where.status = statusFilter;
        }

        const receipts = await prisma.paymentReceipt.findMany({
            where,
            orderBy: { createdAt: 'desc' }
        });

        if (receipts.length === 0) { res.json([]); return; }

        // Enriquecer com customerName e loanId (campos não existem no modelo direto)
        const customerIds = [...new Set(receipts.map((r: any) => r.customerId))];
        const installmentIds = [...new Set(receipts.map((r: any) => r.installmentId))];

        const [customers, installments] = await Promise.all([
            prisma.customer.findMany({ where: { id: { in: customerIds as string[] } }, select: { id: true, name: true } }),
            prisma.installment.findMany({ where: { id: { in: installmentIds as string[] } }, select: { id: true, loanId: true, dueDate: true, amount: true } })
        ]);

        const customerMap = new Map<string, string>(customers.map((c: any) => [c.id, c.name]));
        type InstInfo = { loanId: string; dueDate: Date; amount: number };
        const installmentMap = new Map<string, InstInfo>(installments.map((i: any) => [i.id, { loanId: i.loanId, dueDate: i.dueDate, amount: Number(i.amount) }]));

        const enriched = receipts.map((r: any) => {
            const inst = installmentMap.get(r.installmentId);
            const customerName = customerMap.get(r.customerId) || '';

            // Debug log
            if (!customerName) {
                console.log(`[PaymentReceipts] ⚠️ customerName vazio para receipt ${r.id}, customerId: ${r.customerId}`);
            }

            return {
                ...r,
                // Para o cliente, `notes` só vale como motivo da recusa. O resto é anotação do painel.
                ...(isAdmin ? {} : { notes: r.status === 'REJECTED' ? r.notes : null, reviewedBy: null }),
                customerName,
                loanId: inst ? inst.loanId : '',
                installmentDueDate: inst ? inst.dueDate : null,
                installmentAmount: inst ? inst.amount : null
            };
        });

        console.log(`[PaymentReceipts] GET retornando ${enriched.length} receipts, primeiro customerName: ${enriched[0]?.customerName || 'N/A'}`);
        res.json(enriched);
    } catch (error) {
        res.status(500).json({ error: 'Erro ao buscar comprovantes' });
    }
});

// GET /api/payment-receipts/reconciliation — comprovantes pendentes de parcelas já pagas,
// classificados. Somente leitura (não altera saldo nem status).
paymentReceiptsRouter.get('/reconciliation', requireAdmin, async (req: Request, res: Response) => {
    try {
        const items = await buildReconciliationReport(prisma);
        res.json({ items: items.map(i => ({ ...i, receiptUrl: publicMediaUrl(i.receiptUrl, req) })) });
    } catch (error: any) {
        console.error('[PaymentReceipts] Conciliação:', error?.message);
        res.status(500).json({ error: 'Erro ao montar conciliação' });
    }
});

// GET /api/payment-receipts/abertos — comprovantes pendentes de parcela ainda não paga. Somente leitura.
paymentReceiptsRouter.get('/abertos', requireAdmin, async (req: Request, res: Response) => {
    try {
        res.set('Cache-Control', 'private, no-store');
        res.json({ items: (await comprovantesAbertos()).map(i => ({ ...i, receiptUrl: publicMediaUrl(i.receiptUrl, req) })) });
    } catch (error: any) {
        console.error('[PaymentReceipts] Abertos:', error?.code || error?.name);
        res.status(500).json({ error: 'Erro ao montar a lista de comprovantes em aberto' });
    }
});

// POST /api/payment-receipts/:id/conferencia — anota o que a equipe verificou. Não dá baixa e não avisa o cliente.
paymentReceiptsRouter.post('/:id/conferencia', requireAdmin, async (req: Request, res: Response) => {
    try { res.json({ success: true, ...(await registrarConferencia(req.user!, String(req.params.id), req.body)) }); }
    catch (e: any) {
        if (e instanceof ErroOperacao) { res.status(e.status).json({ error: e.message, code: e.codigo }); return; }
        console.error('[PaymentReceipts] Conferência:', e?.code || e?.name);
        res.status(500).json({ error: 'Não foi possível registrar a conferência' });
    }
});

// PUT /api/payment-receipts/:id/approve — Confere o pagamento na InfinitePay.
// O arquivo não prova o recebimento: sem confirmação do provedor no valor exato, o comprovante continua pendente e nada muda.
paymentReceiptsRouter.put('/:id/approve', requireAdmin, async (req: Request, res: Response) => {
    try {
        const receipt = await prisma.paymentReceipt.findUnique({ where: { id: req.params.id as string } });
        if (!receipt) { res.status(404).json({ error: 'Comprovante não encontrado', code: 'INVALID' }); return; }
        if (receipt.status !== 'PENDING') { res.status(409).json({ error: `Comprovante já ${receipt.status === 'APPROVED' ? 'aprovado' : 'rejeitado'}`, code: 'ALREADY_REVIEWED' }); return; }
        const installment = await prisma.installment.findUnique({ where: { id: receipt.installmentId }, select: { status: true, loanId: true } });
        if (!installment) { res.status(404).json({ error: 'Recorrência não encontrada', code: 'INSTALLMENT_NOT_FOUND' }); return; }
        const quitacao = req.body?.isDischarge === true;
        if (!quitacao && installment.status === 'PAID') { res.status(409).json({ error: 'Esta recorrência já está paga. Rejeite o comprovante com o motivo.', code: 'INSTALLMENT_ALREADY_PAID' }); return; }
        await baixaPeloPainel(req, res, { rota: 'payment-receipts/approve', loanId: installment.loanId, installmentId: receipt.installmentId, quitacao, informado: req.body?.amount ?? receipt.amount, comprovanteId: receipt.id });
    } catch (error: any) {
        console.error('[PaymentReceipts] Falha na conferência (nada foi aplicado):', error?.message);
        res.status(500).json({ error: 'Erro ao conferir comprovante' });
    }
});

// PUT /api/payment-receipts/:id/reject — Admin rejeita comprovante
paymentReceiptsRouter.put('/:id/reject', requireAdmin, async (req: Request, res: Response) => {
    try {
        // Só rejeita pendente: nunca desfaz um pagamento já aprovado.
        const claimed = await prisma.paymentReceipt.updateMany({
            where: { id: req.params.id as string, status: 'PENDING' },
            data: {
                status: 'REJECTED',
                reviewedBy: req.user!.id,
                reviewedAt: new Date(),
                notes: req.body.notes || 'Comprovante não aceito'
            }
        });
        if (claimed.count !== 1) {
            res.status(409).json({ error: 'Comprovante não está pendente', code: 'ALREADY_REVIEWED' });
            return;
        }
        const receipt = await prisma.paymentReceipt.findUniqueOrThrow({ where: { id: req.params.id as string } });

        const customer = await prisma.customer.findUnique({ where: { id: receipt.customerId } });
        if (customer) {
            await prisma.notification.create({
                data: {
                    customerId: customer.id,
                    customerEmail: customer.email,
                    title: '⚠️ Comprovante Não Aceito',
                    message: `Seu comprovante de pagamento não foi aceito. ${req.body.notes || 'Envie um novo comprovante.'}`,
                    type: 'WARNING'
                }
            }).catch(() => {});

            // Email de rejeição de comprovante
            if (customer.email) {
                const reasonText = req.body.notes || 'Envie um novo comprovante.';
                const html = `
                <div style="font-family:Arial;max-width:600px;margin:0 auto;background:#000;color:#fff;padding:30px;border-radius:12px;">
                    <div style="text-align:center;margin-bottom:20px;"><h1 style="color:#D4AF37;font-size:24px;">🦈 Tubarão Empréstimos</h1></div>
                    <h2 style="color:#FF6B6B;">⚠️ Comprovante Não Aceito</h2>
                    <p>Olá, <strong>${customer.name}</strong>!</p>
                    <p>Seu comprovante de pagamento não foi aceito.</p>
                    <p><strong>Motivo:</strong> ${reasonText}</p>
                    <p style="color:#aaa;">Acesse o app e envie um novo comprovante.</p>
                    <div style="text-align:center;margin:20px 0;">
                        <a href="https://www.tubaraoemprestimo.com.br" style="background:#D4AF37;color:#000;padding:12px 30px;border-radius:8px;text-decoration:none;font-weight:bold;">Enviar Novo Comprovante</a>
                    </div>
                    <hr style="border-color:#333;margin:25px 0;" />
                    <p style="color:#666;font-size:12px;text-align:center;">Tubarão Empréstimos — Plataforma de Crédito Premium</p>
                </div>`;
                emailService.send(customer.email, '⚠️ Comprovante Não Aceito — Tubarão Empréstimos', html).catch(err => console.error('[PaymentReceipts] Email rejection failed:', err.message));
            }

            if (customer.id) {
                sendClientWhatsApp(customer.id, 'PAYMENT_REJECTED',
                    `⚠️ *Comprovante Não Aceito*\n\nOlá, ${customer.name.split(' ')[0]}.\n\nSeu comprovante de pagamento não foi aceito.\nMotivo: ${req.body.notes || 'Envie um novo comprovante.'}\n\nAcesse o app para enviar novamente.\n\n_Tubarão Empréstimos 🦈_`
                ).catch(() => {});
            }

            if (customer.userId) {
                sendPushToUser(customer.userId, '⚠️ Comprovante Não Aceito', 'Seu comprovante de pagamento não foi aceito. Envie um novo.').catch(() => {});
            }
        }

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: 'Erro ao rejeitar comprovante' });
    }
});
