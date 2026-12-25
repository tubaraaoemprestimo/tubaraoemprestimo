import { abertoDaParcela, centavos } from './financeiro';

/**
 * Conferência da promessa contra pagamentos JÁ confirmados pelos fluxos oficiais (só leitura).
 * Comprovante enviado, texto do cliente ou intenção da IA não provam pagamento. Nada muda de estado aqui.
 */
export type TipoCredito = 'RECEIPT' | 'INSTALLMENT' | 'TRANSACTION' | 'PHONE_ALLOCATION';
export interface Credito { tipo: TipoCredito; id: string; valorCentavos: number; em: Date; origem: string; vinculo: 'RECORRENCIA' | 'CONTRATO'; usadoEmOutra: boolean }
export interface Conferencia {
    situacao: 'SEM_PAGAMENTO' | 'A_CONFERIR' | 'COMPATIVEL' | 'CONFIRMADA' | 'REVISAR';
    motivo: string; creditos: Credito[]; comprovantesPendentes: number;
}
const chave = (tipo: string, id: string) => `${tipo}:${id}`;
const ids = (xs: any[]) => [...new Set(xs.filter(Boolean))] as string[];

export async function conferir(promessas: any[], db: any): Promise<Map<string, Conferencia>> {
    const saida = new Map<string, Conferencia>();
    if (!promessas.length) return saida;
    const parcelas = ids(promessas.map(p => p.installmentId)), contratos = ids(promessas.map(p => p.loanId)), celulares = ids(promessas.map(p => p.phoneInstallmentId));
    const desde = new Date(Math.min(...promessas.map(p => +p.createdAt)));
    const [insts, loans, recibos, lancamentos, celInsts, celBaixas, vinculados] = await Promise.all([
        parcelas.length ? db.installment.findMany({ where: { id: { in: parcelas } }, select: { id: true, status: true, amount: true, lateFeeAmount: true, fineAccumulated: true, paidAt: true, loanId: true } }) : [],
        contratos.length ? db.loan.findMany({ where: { id: { in: contratos } }, select: { id: true, status: true } }) : [],
        parcelas.length ? db.paymentReceipt.findMany({ where: { installmentId: { in: parcelas }, status: { in: ['APPROVED', 'PENDING'] } }, select: { id: true, installmentId: true, amount: true, status: true, createdAt: true } }) : [],
        contratos.length ? db.transaction.findMany({ where: { type: 'IN', category: 'PAYMENT', date: { gte: desde }, description: { contains: 'contrato:' } }, select: { id: true, amount: true, date: true, description: true } }) : [],
        celulares.length ? db.phoneSaleInstallment.findMany({ where: { id: { in: celulares } }, select: { id: true, status: true, sale: { select: { status: true } } } }) : [],
        celulares.length ? db.phonePaymentAllocation.findMany({ where: { installmentId: { in: celulares }, payment: { status: 'PAID' } }, select: { id: true, installmentId: true, amountCents: true, createdAt: true, payment: { select: { paidAt: true } } } }) : [],
        db.paymentPromiseCredit.findMany({ where: { promiseId: { in: promessas.map(p => p.id) }, active: true }, select: { promiseId: true, kind: true, creditId: true } }),
    ]);
    const contratoDo = (t: any) => String(t.description).match(/contrato:([a-zA-Z0-9-]+)/)?.[1];

    const daPromessa = (p: any): Credito[] => {
        const c: Credito[] = [];
        const add = (tipo: TipoCredito, id: string, valorCentavos: number, em: Date | null, origem: string, vinculo: Credito['vinculo'] = 'RECORRENCIA') => {
            if (valorCentavos > 0 && em) c.push({ tipo, id, valorCentavos, em, origem, vinculo, usadoEmOutra: false });
        };
        if (p.modality === 'PHONE') {
            for (const a of celBaixas) if (a.installmentId === p.phoneInstallmentId) add('PHONE_ALLOCATION', a.id, a.amountCents, a.payment?.paidAt || a.createdAt, 'Pagamento de celular confirmado');
            return c;
        }
        // O pagamento online também gera comprovante aprovado (infinitepayService), então a cobrança não entra de novo.
        // Data do envio: comprovante mandado antes do combinado é pagamento anterior, mesmo se aprovado depois.
        for (const r of recibos) if (r.status === 'APPROVED' && r.installmentId === p.installmentId) add('RECEIPT', r.id, centavos(r.amount), r.createdAt, 'Comprovante aprovado');
        for (const t of lancamentos) if (contratoDo(t) === p.loanId) add('TRANSACTION', t.id, centavos(t.amount), t.date, 'Pagamento parcial lançado no contrato', 'CONTRATO');
        // Baixa manual não guarda o valor recebido em outro lugar: vale a recorrência com os encargos. Só quando nenhum
        // comprovante posterior ao combinado explica a mesma baixa.
        const inst = insts.find((i: any) => i.id === p.installmentId);
        if (inst?.status === 'PAID' && !c.some(x => x.tipo === 'RECEIPT' && +x.em >= +p.createdAt)) add('INSTALLMENT', inst.id, abertoDaParcela(inst), inst.paidAt, 'Baixa registrada na recorrência');
        return c;
    };

    const creditosDe = new Map(promessas.map(p => [p.id, daPromessa(p)]));
    const candidatos = [...creditosDe.values()].flat();
    const usados = candidatos.length ? await db.paymentPromiseCredit.findMany({ where: { active: true, creditId: { in: ids(candidatos.map(c => c.id)) } }, select: { kind: true, creditId: true, promiseId: true } }) : [];
    const dono = new Map(usados.map((u: any) => [chave(u.kind, u.creditId), u.promiseId]));

    for (const p of promessas) {
        const todos = creditosDe.get(p.id)!;
        const validos = todos.filter(c => +c.em >= +p.createdAt).map(c => ({ ...c, usadoEmOutra: dono.has(chave(c.tipo, c.id)) && dono.get(chave(c.tipo, c.id)) !== p.id }));
        const livres = validos.filter(c => !c.usadoEmOutra), soma = livres.reduce((s, c) => s + c.valorCentavos, 0);
        const pendentes = recibos.filter((r: any) => r.status === 'PENDING' && r.installmentId === p.installmentId && +r.createdAt >= +p.createdAt).length;
        const inst = insts.find((i: any) => i.id === p.installmentId), loan = loans.find((l: any) => l.id === p.loanId), cel = celInsts.find((i: any) => i.id === p.phoneInstallmentId);
        const mudou = p.modality === 'PHONE'
            ? !cel || cel.status === 'CANCELLED' || cel.sale.status === 'cancelled'
            : !loan || loan.status === 'CANCELLED' || (!!p.installmentId && (!inst || inst.status === 'CANCELLED'));
        const r = (situacao: Conferencia['situacao'], motivo: string) => saida.set(p.id, { situacao, motivo, creditos: validos, comprovantesPendentes: pendentes });

        if (p.status === 'FULFILLED') {
            const meus = vinculados.filter((v: any) => v.promiseId === p.id);
            if (meus.length && meus.every((v: any) => todos.some(c => c.tipo === v.kind && c.id === v.creditId))) r('CONFIRMADA', 'Cumprimento confirmado com pagamento oficial.');
            else r('REVISAR', 'O pagamento usado na confirmação mudou ou foi desfeito. Revise com o financeiro.');
        } else if (p.status === 'BROKEN' && soma >= p.amountCents) r('REVISAR', 'Há pagamento confirmado depois do combinado. Revise esta promessa.');
        else if (p.status !== 'OPEN') r('SEM_PAGAMENTO', '');
        else if (mudou) r('REVISAR', 'A obrigação foi cancelada, renegociada ou não existe mais. Revise o combinado.');
        else if (soma >= p.amountCents) r('COMPATIVEL', 'Há pagamento confirmado compatível. Revise e confirme.');
        else if (soma > 0) r('A_CONFERIR', 'Pagamento confirmado menor que o combinado.');
        else if (validos.length) r('A_CONFERIR', 'O pagamento encontrado já foi usado em outra promessa.');
        else if (!p.installmentId && loan && ['COMPLETED', 'PAID'].includes(loan.status)) r('REVISAR', 'O contrato foi quitado depois do combinado. Confira no financeiro e encerre esta promessa.');
        else if (pendentes) r('A_CONFERIR', 'Comprovante recebido, ainda sem conferência do financeiro.');
        else r('SEM_PAGAMENTO', 'Nenhum pagamento confirmado depois do combinado.');
    }
    return saida;
}
