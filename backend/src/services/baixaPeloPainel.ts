import type { Request, Response } from 'express';
import { prisma } from './prisma';
import { getInfinitePayService } from './infinitepay/infinitepayService';
import { isInfinitePayConfigured } from './infinitepay/infinitepayClient';
import { BaixaRecusada, reaisParaCentavos } from './valorExato';

/** Com a cobrança online ligada, nenhum canal oferece chave Pix solta: ela aceita qualquer valor. */
export const pagamentoAutomaticoAtivo = () => isInfinitePayConfigured();

interface Pedido {
    rota: string;
    loanId: string;
    installmentId?: string;
    quitacao: boolean;
    parcial?: boolean;
    /** Valor digitado ou escrito no comprovante. Fica só na trilha; nunca vira recebimento. */
    informado?: unknown;
    comprovanteId?: string;
    responder?: boolean;
}

/**
 * Resposta comum a todos os botões de baixa do painel. Nenhum deles cria
 * dinheiro: o serviço procura o pagamento na InfinitePay e aplica se for
 * exato. Sem isso, 409, e nada muda no contrato. Vale para qualquer cargo.
 */
export async function baixaPeloPainel(req: Request, res: Response, p: Pedido): Promise<boolean> {
    try {
        const ator = { id: req.user!.id, name: req.user!.name }, contexto = { rota: p.rota, informadoCentavos: reaisParaCentavos(p.informado), comprovanteId: p.comprovanteId || null };
        if (!(await prisma.loan.findUnique({ where: { id: p.loanId }, select: { id: true } }))) { res.status(404).json({ error: 'Contrato não encontrado' }); return false; }
        if (p.parcial) {
            await prisma.auditLog.create({ data: { userId: ator.id, userName: ator.name || 'Painel', action: 'BAIXA_RECUSADA_SEM_PROVA', entity: 'LOAN', entityId: p.loanId, details: JSON.stringify(contexto) } });
            throw new BaixaRecusada('Pagamento parcial não é aceito. Cada cobrança é paga pelo valor exato, pelo link da InfinitePay. Nada foi alterado.', 'VALOR_DIVERGENTE');
        }
        const baixa = await getInfinitePayService().baixarPeloPainel({ loanId: p.loanId, installmentId: p.installmentId, quitacao: p.quitacao }, ator, contexto);
        // O comprovante fica como documento da baixa que a InfinitePay confirmou.
        if (p.comprovanteId) {
            await prisma.paymentReceipt.updateMany({ where: { id: p.comprovanteId, status: 'PENDING' }, data: { status: 'REJECTED', reviewedBy: ator.id, reviewedAt: new Date(), notes: `Arquivado: pagamento já baixado pela confirmação da InfinitePay (cobrança ${baixa.chargeId})` } });
        }
        if (p.responder !== false) res.json({ success: true, settled: true, ...baixa });
        return true;
    } catch (e: any) {
        if (e instanceof BaixaRecusada) { res.status(409).json({ error: e.message, code: e.codigo, settled: false }); return false; }
        console.error(`[Baixa] ${p.rota}:`, e?.message);
        res.status(500).json({ error: 'Não foi possível consultar a InfinitePay agora. Nada foi alterado.' });
        return false;
    }
}
