import { avisarIdentidade, IdentidadeAusente } from './identidadeEmpresa';
import { proximoVencimento, taxaDaContratacao, valorDaRecorrencia } from './contratacao';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { sendWhatsAppMessage } from './whatsapp';
import { sendClientWhatsApp } from './communication';
import { sendPushToUser } from '../routes/push';
import { applyPaymentWaterfall, getLoanPayoffBalance } from './loanPayoffService';

import { BaixaRecusada, reaisParaCentavos } from './valorExato';
import { generateDischargeHTML, generateReceiptHTML, getCompanySettings, saveDocument } from './documentService';
import { sendDischargeEmail, sendReceiptEmail } from './emailService';

/**
 * Aplica a baixa de um pagamento confirmado: atualiza parcela/contrato e
 * registra a entrada. É o ÚNICO lugar do sistema que dá baixa em empréstimo.
 *
 * Regras financeiras (rolagem de juros CLT/GARANTIA, waterfall de amortização
 * e quitação) são as de sempre. O que mudou em 29/12/2026: ninguém chega aqui
 * sem prova. `receipt` tem o id de uma cobrança da InfinitePay que está sendo
 * confirmada NESTA transação, com o valor pago igual ao cobrado, em centavos.
 */
async function exigirProvaExata(tx: Prisma.TransactionClient, receipt: any, quitacao: boolean) {
    const c = receipt?.id ? await tx.paymentCharge.findUnique({ where: { id: receipt.id } }) : null;
    if (!c || c.provider !== 'INFINITEPAY' || c.status !== 'CONFIRMING') throw new BaixaRecusada('baixa sem pagamento confirmado pela InfinitePay');
    if (c.installmentId !== receipt.installmentId || c.customerId !== receipt.customerId || (c.chargeType === 'FULL') !== quitacao)
        throw new BaixaRecusada('pagamento confirmado para outra cobrança', 'OBRIGACAO_MUDOU');
    if (c.paidAmountCents !== c.amountCents || reaisParaCentavos(receipt.amount) !== c.amountCents)
        throw new BaixaRecusada('valor confirmado diferente do valor da cobrança', 'VALOR_DIVERGENTE');
}

export async function applyPaymentInTransaction(tx: Prisma.TransactionClient, receipt: any, opts: { isDischarge?: boolean; isInterestOnly?: boolean }) {
    await exigirProvaExata(tx, receipt, !!opts.isDischarge);
    const { isDischarge, isInterestOnly } = opts;
    const installment = await tx.installment.findUnique({
        where: { id: receipt.installmentId }
    });
    if (!installment) {
        return null;
    }

    // Atualizar remainingAmount do loan
    const loan = await tx.loan.findUnique({
        where: { id: installment.loanId },
        include: { installments: true, customer: true }
    });

    // Buscar o profileType do LoanRequest vinculado
    let profileType = '';
    if (loan) {
        const loanRequest = await tx.loanRequest.findUnique({
            where: { id: loan.requestId },
            select: { profileType: true }
        });
        profileType = (loanRequest as any)?.profileType || '';
    }

    if (loan) {
        let totalPaid = 0; // Declarar no escopo superior

        // Se for quitação total
        if (isDischarge) {
            // Marcar TODAS as parcelas como pagas
            await tx.installment.updateMany({
                where: {
                    loanId: loan.id,
                    status: { not: 'PAID' }
                },
                data: {
                    status: 'PAID',
                    paidAt: new Date()
                }
            });

            // Calcular total pago
            totalPaid = loan.installments
                .filter((i: any) => i.status === 'PAID' || i.id === installment.id)
                .reduce((sum: number, i: any) => sum + Number(i.amount), 0);

            // Marcar loan/request como quitado
            await tx.loan.update({
                where: { id: loan.id },
                data: {
                    remainingAmount: 0,
                    status: 'COMPLETED'
                }
            });
            await tx.loanRequest.update({
                where: { id: loan.requestId },
                data: { status: 'COMPLETED' }
            });

            console.log(`[PaymentReceipts] ✅ Loan ${loan.id} QUITADO (discharge)`);
        } else if (isInterestOnly || (profileType === 'CLT' || profileType === 'GARANTIA' || profileType === 'GARANTIA_VEICULO')) {
            // ============================================================
            // PAGAMENTO DE JUROS (CLT / Garantia) — NÃO abate do principal
            // O juros é receita mensal recorrente (30% a.m.)
            // O remainingAmount (saldo devedor) NÃO muda
            // Gera nova parcela de juros para o próximo mês
            // ============================================================
            const paidAmount = Number(receipt.amount);

            await tx.loan.update({
                where: { id: loan.id },
                data: {
                    lastPaymentDate: new Date()
                    // remainingAmount NÃO MUDA — juros não amortiza o principal
                }
            });

            // Marca o registro pago como pagamento de juros de rolagem (não é amortização)
            await tx.installment.update({
                where: { id: installment.id },
                data: { status: 'PAID', paidAt: new Date(), proofUrl: receipt.receiptUrl, isInterestPayment: true }
            });

            // Gerar nova parcela de juros para o próximo mês
            // Mesma taxa e mesma conta da cobrança: contrato, cliente, configuração, 30%.
            const interestRate = await taxaDaContratacao('CLT', loan.interestRate, loan.customer, tx);
            const nextInterestAmount = valorDaRecorrencia({ perfil: 'CLT', principal: Number(loan.principalAmount || loan.amount), quantidade: 1, fracao: interestRate });
            const nextDueDate = proximoVencimento(installment.dueDate);

            // Contrato criado com várias recorrências já tem a próxima: outra no mesmo mês cobraria o juro duas vezes.
            const inicioDoMes = new Date(nextDueDate.getFullYear(), nextDueDate.getMonth(), 1);
            const jaExiste = loan.installments.some((i: any) => i.id !== installment.id && ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'].includes(i.status) && new Date(i.dueDate) >= inicioDoMes);
            if (!jaExiste) await tx.installment.create({
                data: {
                    loanId: loan.id,
                    amount: nextInterestAmount,
                    dueDate: nextDueDate,
                    status: 'OPEN',
                    isInterestPayment: true
                }
            });

            console.log(`[PaymentReceipts] 💰 Loan ${loan.id} JUROS PAGO: R$ ${paidAmount.toFixed(2)} — principal mantido R$ ${Number(loan.remainingAmount).toFixed(2)} — nova parcela juros R$ ${nextInterestAmount.toFixed(2)} vence ${nextDueDate.toLocaleDateString('pt-BR')}`);
        } else {
            // ============================================================
            // AMORTIZAÇÃO (Comércio/DAILY) — abate do principal
            // Cada pagamento reduz o remainingAmount
            // ============================================================
            const paidAmount = Number(receipt.amount);
            const balance = await getLoanPayoffBalance(loan.id, tx);
            const waterfall = applyPaymentWaterfall({
                paymentAmount: paidAmount,
                principalBalance: balance.principalBalance,
                interestBalance: balance.interestBalance,
                feeBalance: balance.feeBalance,
            });
            const now = new Date();
            // Sobra só pode ser a multa do dia, que ainda não está gravada na recorrência. Mais que isso, o saldo não bate com a cobrança.
            if (Math.round(waterfall.unappliedAmount * 100) > Math.round((paidAmount - Number(installment.amount)) * 100)) {
                throw new BaixaRecusada('valor da cobrança maior que o saldo do contrato', 'OBRIGACAO_MUDOU');
            }

            {
                let remainingFeeReduction = waterfall.appliedToFees;
                const pendingInstallments = await tx.installment.findMany({
                    where: { id: { in: balance.pendingInstallmentIds } },
                    orderBy: { dueDate: 'asc' },
                });

                for (const pending of pendingInstallments) {
                    const currentFee = Number(pending.lateFeeAmount || pending.fineAccumulated || 0);
                    const feeApplied = Math.min(remainingFeeReduction, currentFee);
                    remainingFeeReduction = +(remainingFeeReduction - feeApplied).toFixed(2);
                    const nextFee = +(currentFee - feeApplied).toFixed(2);
                    // O valor pago é exatamente o devido por esta recorrência (exigirProvaExata).
                    const shouldClose = pending.id === installment.id;

                    await tx.installment.update({
                        where: { id: pending.id },
                        data: {
                            lateFeeAmount: nextFee,
                            fineAccumulated: nextFee,
                            ...(pending.id === installment.id && { proofUrl: receipt.receiptUrl }),
                            ...(shouldClose && { status: 'PAID', paidAt: now }),
                        }
                    });
                }

                await tx.loan.update({
                    where: { id: loan.id },
                    data: {
                        remainingAmount: waterfall.remainingPrincipalBalance,
                        lastPaymentDate: now,
                        status: waterfall.remainingTotalBalance <= 0 ? 'COMPLETED' : loan.status
                    }
                });
            }

            console.log(`[PaymentReceipts] Loan ${loan.id} AMORTIZAÇÃO/WATERFALL: pago R$ ${paidAmount.toFixed(2)} fees=${waterfall.appliedToFees} principal=${waterfall.appliedToPrincipal} => remainingAmount = R$ ${waterfall.remainingPrincipalBalance.toFixed(2)}`);
        }

        // Criar transação de entrada
        await tx.transaction.create({
            data: {
                type: 'IN',
                description: `Pagamento confirmado - ${loan.id.substring(0, 8)}`,
                amount: Number(receipt.amount),
                category: 'PAYMENT',
                date: new Date()
            }
        });
    }

    return loan ? { installment, loan } : null;
}

/**
 * Recibo ou declaração de uma cobrança paga, com os avisos ao cliente. O
 * documento tem id fixo: repetir (aviso reenviado, queda depois da baixa) não
 * gera outro documento nem manda os avisos de novo.
 */
export async function entregarDocumentosDaCobranca(chargeId: string): Promise<void> {
    const receipt = await prisma.paymentReceipt.findUnique({ where: { id: chargeId } });
    const charge = await prisma.paymentCharge.findUnique({ where: { id: chargeId } });
    // Baixas anteriores a esta regra têm recibo com outro id e já foram tratadas.
    if (!receipt || !charge || charge.status !== 'PAID') return;
    const installment = await prisma.installment.findUnique({ where: { id: receipt.installmentId } });
    const loan = await prisma.loan.findUnique({ where: { id: charge.loanId }, include: { installments: true, customer: true } });
    if (!installment || !loan) return;
    await notifyApprovedPayment(receipt, { installment, loan }, { isDischarge: charge.chargeType === 'FULL' });
}

export async function notifyApprovedPayment(receipt: any, result: { installment: any; loan: any }, opts: { isDischarge?: boolean }) {
    const { installment, loan } = result;
    const { isDischarge } = opts;
    // Busca dados do cliente
    const customer = await prisma.customer.findUnique({ where: { id: receipt.customerId } });

    if (customer && loan) {
        // ====== GERAR RECIBO OU QUITAÇÃO ======
        const documentoId = `pagamento-${receipt.id}`;
        {
            // Sem credor identificado o documento não é emitido; o pagamento já confirmado e os avisos seguem.
            const settings = await getCompanySettings(loan.loanRequest?.profileType).catch(async (err: any) => { if (!(err instanceof IdentidadeAusente)) throw err; await avisarIdentidade(); return null; });

            if (settings && isDischarge) {
                // Calcular total pago para quitação
                const totalPaidForDischarge = loan.installments
                    .reduce((sum: number, i: any) => sum + Number(i.amount), 0);

                // Gerar declaração de quitação
                const dischargeHTML = generateDischargeHTML({
                    loan,
                    customer,
                    settings,
                    totalPaid: totalPaidForDischarge
                });

                const novo = await saveDocument({
                    id: documentoId,
                    type: 'DISCHARGE',
                    customerId: customer.id,
                    loanId: loan.id,
                    title: `Declaração de Quitação - Contrato #${loan.id.substring(0, 8)}`,
                    htmlContent: dischargeHTML,
                    amount: Number(receipt.amount),
                    metadata: { receiptId: receipt.id }
                });
                if (!novo) return;

                // Enviar email de quitação
                await semInterromper(() => sendDischargeEmail({
                    email: customer.email,
                    name: customer.name,
                    dischargeHTML,
                    loanAmount: Number(receipt.amount)
                }));

                console.log(`[PaymentReceipts] ✅ Quitação gerada e enviada para ${customer.email}`);
            } else if (settings) {
                // Gerar recibo de pagamento
                const receiptHTML = generateReceiptHTML({
                    receipt,
                    installment,
                    loan,
                    customer,
                    settings
                });

                const novo = await saveDocument({
                    id: documentoId,
                    type: 'RECEIPT',
                    customerId: customer.id,
                    loanId: loan.id,
                    installmentId: installment.id,
                    title: `Recibo de Pagamento #${receipt.id.substring(0, 8)}`,
                    htmlContent: receiptHTML,
                    amount: Number(receipt.amount),
                    metadata: { installmentNumber: loan.installments.findIndex((i: any) => i.id === installment.id) + 1 }
                });
                if (!novo) return;

                // Enviar email de recibo
                await semInterromper(() => sendReceiptEmail({
                    email: customer.email,
                    name: customer.name,
                    receiptHTML,
                    amount: Number(receipt.amount),
                    remainingBalance: Number(loan.remainingAmount)
                }));

                console.log(`[PaymentReceipts] ✅ Recibo gerado e enviado para ${customer.email}`);
            }
        }

        // Notificação interna
        await prisma.notification.create({
            data: {
                customerId: customer.id,
                customerEmail: customer.email,
                title: isDischarge ? '🎉 Contrato Quitado' : '✅ Pagamento Confirmado',
                message: isDischarge
                    ? `Parabéns! Seu contrato foi quitado! Total pago: R$ ${Number(receipt.amount).toFixed(2)}`
                    : `Seu pagamento de R$ ${Number(receipt.amount).toFixed(2)} foi confirmado!`,
                type: 'SUCCESS'
            }
        }).catch(() => {});

        // WhatsApp
        if (customer.phone) {
            const waMsg = isDischarge
                ? `🎉 *CONTRATO QUITADO!*

Parabéns, ${customer.name.split(' ')[0]}!

Seu contrato foi quitado com sucesso! 🎊

💰 *Total pago: R$ ${Number(receipt.amount).toFixed(2)}*

Acesse o app para ver sua declaração de quitação.

_Tubarão Empréstimos 🦈_`
                : `✅ *Pagamento Confirmado!*\n\nOlá, ${customer.name.split(' ')[0]}!\n\nSeu pagamento de R$ ${Number(receipt.amount).toFixed(2)} foi confirmado.\n\nAcesse o app para ver seu recibo.\n\n_Tubarão Empréstimos 🦈_`;

            // Valor só vai para telefone confirmado (cliente com conta ou telefone conferido).
            const safeMsg = customer.userId || customer.phoneConfirmed ? waMsg
                : (isDischarge ? `🎉 *Contrato quitado!*

Olá, ${customer.name.split(' ')[0]}! Seu contrato foi quitado. Os detalhes estão no app.

_Tubarão Empréstimos 🦈_` : `✅ *Pagamento confirmado!*

Olá, ${customer.name.split(' ')[0]}! Recebemos seu pagamento. Os detalhes estão no app.

_Tubarão Empréstimos 🦈_`);
            sendClientWhatsApp(customer.id, isDischarge ? 'SETTLED' : 'PAYMENT_CONFIRMED', safeMsg).catch(() => {});
        }

        // Push
        if (customer.userId) {
            sendPushToUser(
                customer.userId,
                isDischarge ? '🎉 Contrato Quitado' : '✅ Pagamento Confirmado',
                isDischarge ? `Parabéns! Contrato quitado! Total: R$ ${Number(receipt.amount).toFixed(2)}` : `Seu pagamento de R$ ${Number(receipt.amount).toFixed(2)} foi confirmado!`
            ).catch(() => {});
        }
    }

}

/** E-mail que falha não derruba os outros avisos: o documento já está salvo. */
async function semInterromper(enviar: () => Promise<unknown>) {
    try { await enviar(); } catch (e: any) { console.error('[PaymentReceipts] Falha ao enviar e-mail:', e?.message); }
}
