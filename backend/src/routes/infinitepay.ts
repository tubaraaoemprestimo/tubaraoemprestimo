import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/auth';
import { ChargeError, getInfinitePayService } from '../services/infinitepay/infinitepayService';
import { getPhonePaymentService, isPhoneOrder } from '../services/phoneFinancing/phonePayments';

// Rotas do cliente (autenticadas): criar cobrança e acompanhar status.
export const paymentsRouter = Router();
// Link compartilhável assinado, sem dados do cliente e sem gerar uma segunda cobrança.
paymentsRouter.get('/infinitepay/open/:id/:signature', async (req, res) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
    try {
        const url = await getInfinitePayService().resolveCheckout(String(req.params.id), String(req.params.signature));
        if (url) return void res.redirect(302, url);
        res.status(410).type('text/plain').send('Link indisponível ou desatualizado. Se já pagou, não pague novamente. Consulte seus contratos no aplicativo ou fale com a equipe.');
    } catch {
        res.status(503).type('text/plain').send('Não foi possível verificar o pagamento. Consulte a equipe antes de pagar.');
    }
});
paymentsRouter.use(authenticate);

const HTTP_BY_CODE: Record<ChargeError['code'], number> = {
    NOT_CONFIGURED: 503,
    NOT_FOUND: 404,
    FORBIDDEN: 403,
    NOTHING_DUE: 400,
    IN_PROGRESS: 409,
    ALREADY_PAID: 409,
    PROVIDER_ERROR: 502,
    QUOTE_REVIEW: 409,
    PRICE_CHANGED: 409,
    FIELD_NOT_ALLOWED: 400,
};

function sendError(res: Response, error: any, tag: string) {
    if (error instanceof ChargeError) {
        res.status(HTTP_BY_CODE[error.code]).json({ error: error.message, code: error.code });
        return;
    }
    console.error(`[Payments] ${tag}:`, error?.message);
    res.status(500).json({ error: 'Erro ao processar pagamento' });
}

// GET /api/payments/infinitepay/enabled — o app decide se mostra "Pagar online"
paymentsRouter.get('/infinitepay/enabled', (_req: Request, res: Response) => {
    res.json({ enabled: getInfinitePayService().isEnabled() });
});

// GET /api/payments/infinitepay/options/:loanId — o que dá para pagar agora, com o valor fechado
paymentsRouter.get('/infinitepay/options/:loanId', async (req: Request, res: Response) => {
    try {
        res.json({ success: true, ...(await getInfinitePayService().getOptions(req.user!.id, req.user!.role === 'ADMIN', String(req.params.loanId))) });
    } catch (error: any) {
        sendError(res, error, 'Opções de pagamento');
    }
});

// POST /api/payments/infinitepay/charges — { loanId, type: 'interest_only' | 'full' }
// Valor, quantidade, desconto e destinatário são do servidor. `expectedAmount` só confere se a tela está atualizada.
paymentsRouter.post('/infinitepay/charges', async (req: Request, res: Response) => {
    try {
        const { loanId, type } = req.body || {};
        if (typeof loanId !== 'string' || !loanId) {
            res.status(400).json({ error: 'loanId obrigatório' });
            return;
        }
        if (type !== 'interest_only' && type !== 'full') {
            res.status(400).json({ error: 'Tipo inválido. Use: interest_only ou full' });
            return;
        }
        const charge = await getInfinitePayService().createCharge(req.user!.id, loanId, type, req.body);
        res.json({ success: true, charge });
    } catch (error: any) {
        sendError(res, error, 'Criar cobrança');
    }
});

// GET /api/payments/infinitepay/charges/:id — status (reconcilia com payment_check)
paymentsRouter.get('/infinitepay/charges/:id', async (req: Request, res: Response) => {
    try {
        const str = (v: unknown) => (typeof v === 'string' && v.length <= 200 ? v : undefined);
        const charge = await getInfinitePayService().getChargeStatus(
            req.user!.id,
            req.user!.role === 'ADMIN',
            req.params.id as string,
            { transactionNsu: str(req.query.transaction_nsu), slug: str(req.query.slug) }
        );
        res.json({ success: true, charge });
    } catch (error: any) {
        sendError(res, error, 'Status da cobrança');
    }
});

// Webhook público da InfinitePay. Não confia no corpo: a baixa só acontece
// depois de payment_check na API oficial (ver processWebhook).
export const infinitePayWebhookRouter = Router();

infinitePayWebhookRouter.post('/', async (req: Request, res: Response) => {
    try {
        // Financiamento de celulares usa a mesma conta/webhook, com order_nsu "PH-…".
        // Qualquer outro order_nsu segue exatamente o fluxo antigo de empréstimos.
        const result = isPhoneOrder(req.body?.order_nsu)
            ? await getPhonePaymentService().processWebhook(req.body)
            : await getInfinitePayService().processWebhook(req.body || {});
        console.log(`[InfinitePay] Webhook ${req.body?.order_nsu || '-'}: ${result}`);
    } catch (error: any) {
        // Só chega aqui quando o aviso não pôde ser guardado (banco fora). Sem o 200, a InfinitePay manda de novo.
        console.error('[InfinitePay] Aviso não registrado:', error?.message);
        res.status(400).json({ received: false });
        return;
    }
    res.status(200).json({ received: true });
});
