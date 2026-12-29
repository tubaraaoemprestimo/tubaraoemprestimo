import { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, negar, podeUsar, requireAdmin } from '../middleware/auth';
import { diferencas, registrarMudanca } from '../services/trilhaAdministrativa';
import { pagamentoAutomaticoAtivo } from '../services/baixaPeloPainel';
import { generateInstallmentPixData, saveInstallmentQRCode } from '../services/pix';

export const pixRouter = Router();
pixRouter.use(authenticate);

// POST /api/pix/generate/:installmentId - Gerar QR Code PIX para parcela
pixRouter.post('/generate/:installmentId', async (req: Request, res: Response) => {
    try {
        if (pagamentoAutomaticoAtivo()) { res.status(409).json({ error: 'O pagamento é feito pelo link da cobrança, com valor fechado e baixa automática.', code: 'USE_ONLINE_PAYMENT' }); return; }
        const installmentId = String(req.params.installmentId);
        const { customerName, customerCity } = req.body;

        // Buscar a parcela
        const installment = await prisma.installment.findUnique({
            where: { id: installmentId },
            include: {
                loan: {
                    include: {
                        customer: true
                    }
                }
            }
        });

        if (!installment) {
            res.status(404).json({ error: 'Recorrência não encontrada' });
            return;
        }

        if (!podeUsar(req, installment.loan?.customer?.userId)) { negar(req, res); return; }

        if (installment.status !== 'OPEN') {
            res.status(400).json({ error: 'Recorrência não está mais pendente' });
            return;
        }

        // Buscar chave PIX padrão
        const pixSetting = await prisma.systemSetting.findUnique({
            where: { key: 'pix_key' }
        });

        if (!pixSetting || !pixSetting.value) {
            res.status(400).json({ error: 'Chave PIX não configurada nas configurações' });
            return;
        }

        const customer = installment.loan?.customer || { name: 'Cliente', city: 'SAO PAULO' };

        // Gerar QR Code
        const { pixCode, qrCodeBuffer } = await generateInstallmentPixData(
            pixSetting.value,
            Number(installment.amount),
            customer.name,
            customer.city,
            installment.loanId ? parseInt(installment.loan.installmentsCount.toString()) - installment.loan.installmentsCount + 1 : undefined,
            installment.loan?.id
        );

        // Salvar QR Code e código na parcela
        const savedQrCodeUrl = await saveInstallmentQRCode(
            prisma,
            installmentId,
            qrCodeBuffer,
            pixCode
        );

        res.json({
            success: true,
            pixCode,
            qrCodeUrl: savedQrCodeUrl,
            amount: installment.amount,
            dueDate: installment.dueDate
        });
    } catch (error: any) {
        console.error('[Pix] Erro ao gerar PIX:', error);
        res.status(500).json({ error: 'Erro ao gerar QR Code PIX' });
    }
});

// GET /api/pix/key - Obter chave PIX pública
pixRouter.get('/key', authenticate, async (_req: Request, res: Response) => {
    try {
        const setting = await prisma.systemSetting.findUnique({
            where: { key: 'pix_key' }
        });

        if (!setting) {
            res.status(404).json({ error: 'Chave PIX não configurada' });
            return;
        }

        res.json({ key: setting.value });
    } catch {
        res.status(500).json({ error: 'Erro ao buscar chave PIX' });
    }
});

// PUT /api/pix/key - Configurar chave PIX (admin)
pixRouter.put('/key', authenticate, requireAdmin, async (req: Request, res: Response) => {
    try {
        const { key, type } = req.body;

        const novas: Record<string, string> = { pix_key: String(key), ...(type && { pix_key_type: String(type) }) };
        await prisma.$transaction(async (tx: any) => {
            const antes = Object.fromEntries((await tx.systemSetting.findMany({ where: { key: { in: Object.keys(novas) } } })).map((s: any) => [s.key, s.value]));
            for (const [k, value] of Object.entries(novas)) await tx.systemSetting.upsert({ where: { key: k }, update: { value }, create: { key: k, value } });
            const mudancas = diferencas(antes, novas);
            if (mudancas.length) await registrarMudanca(tx, req, { acao: 'CHAVE_PIX_ALTERADA', entidade: 'SETTINGS', alvo: 'pix_key', mudancas }, res);
        });

        res.json({ success: true });
    } catch {
        res.status(500). json({ error: 'Erro ao configurar chave PIX' });
    }
});
