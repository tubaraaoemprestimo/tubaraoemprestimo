import { prisma } from '../prisma';
import { centavos } from '../operacao360/financeiro';
import { diaDoVencimento } from '../operacao360/tempo';
import { pagamentoAutomaticoAtivo } from '../baixaPeloPainel';
import type { Pedido, Recusado } from './inicio';

/** Documentos, comprovantes e solicitações do titular. Selfie, vídeo e assinatura não são listados; nota da equipe também não. */
export type Documento = { id: string; categoria: 'CONTRATO' | 'RECIBO' | 'QUITACAO' | 'COMPROVANTE' | 'TRANSFERENCIA' | 'ENVIADO'; titulo: string; contratoId: string | null; contratoFinal: string | null; em: Date; situacao: string; motivo: string | null; valorCentavos: number | null; abrir: { tipo: 'HTML'; id: string } | { tipo: 'ARQUIVO'; url: string } | null; reenviar: string | null };
const ARQUIVOS: [string, string][] = [['idCardUrl', 'Documento de identidade (frente)'], ['idCardBackUrl', 'Documento de identidade (verso)'], ['proofOfAddressUrl', 'Comprovante de endereço'], ['proofIncomeUrl', 'Comprovante de renda'], ['workCardUrl', 'Carteira de trabalho'], ['vehicleUrl', 'Documento do veículo']];
const urls = (v: unknown): string[] => { const s = String(v || '').trim(); if (!s || s.startsWith('data:')) return []; if (s[0] !== '[') return [s]; try { return (JSON.parse(s) as any[]).filter(x => typeof x === 'string' && x && !x.startsWith('data:')); } catch { return []; } };
const final = (id: string | null) => (id ? id.slice(-4) : null);

export const SITUACAO_COMPROVANTE: Record<string, string> = { PENDING: 'Recebido, aguardando análise', APPROVED: 'Aprovado', REJECTED: 'Recusado' };
/** Recibo criado pela cobrança online usa o id da cobrança: é registro do sistema, não um arquivo que a pessoa enviou. */
export async function comprovantesDaConta(clientes: string[]) {
    const rows = await prisma.paymentReceipt.findMany({ where: { customerId: { in: clientes } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
    if (!rows.length) return [];
    const [parcelas, cobrancas] = await Promise.all([
        prisma.installment.findMany({ where: { id: { in: rows.map((r: any) => r.installmentId) } }, select: { id: true, loanId: true, dueDate: true, status: true } }),
        prisma.paymentCharge.findMany({ where: { id: { in: rows.map((r: any) => r.id) } }, select: { id: true } }),
    ]);
    const p = new Map(parcelas.map((x: any) => [x.id, x])), doSistema = new Set(cobrancas.map((c: any) => c.id)), automatico = pagamentoAutomaticoAtivo();
    return rows.filter((r: any) => !doSistema.has(r.id) && p.has(r.installmentId)).map((r: any, i: number, todos: any[]) => {
        const x: any = p.get(r.installmentId), ultimo = todos.find(y => y.installmentId === r.installmentId)?.id === r.id, aberta = ['OPEN', 'LATE', 'AWAITING_CONFIRMATION'].includes(x.status);
        return {
            id: r.id, contratoId: x.loanId as string, contratoFinal: final(x.loanId)!, obrigacaoId: x.id as string, vencimento: diaDoVencimento(x.dueDate), em: r.createdAt as Date, analisadoEm: r.reviewedAt as Date | null, valorCentavos: r.amount == null ? null : centavos(r.amount),
            status: r.status as string, situacao: SITUACAO_COMPROVANTE[r.status] || r.status,
            // `notes` só é texto para o cliente na recusa; nos outros casos é anotação do painel.
            motivo: r.status === 'REJECTED' ? (r.notes as string | null) : null, url: r.receiptUrl as string, vale: ultimo && aberta, podeReenviar: r.status === 'REJECTED' && ultimo && aberta && !automatico,
        };
    });
}
export const recusadosEmAberto = async (clientes: string[]): Promise<Recusado[]> => (await comprovantesDaConta(clientes)).filter(r => r.status === 'REJECTED' && r.vale).map(r => ({ id: r.id, contratoId: r.contratoId, contratoFinal: r.contratoFinal, obrigacaoId: r.obrigacaoId, vencimento: r.vencimento, motivo: r.motivo, em: r.analisadoEm || r.em, podeReenviar: r.podeReenviar }));

const ANDAMENTO = ['PENDING', 'RETURNING_PENDING', 'WAITING_DOCS', 'PENDING_ACCEPTANCE'];
/** Mesma leitura da tela: texto da equipe; JSON antigo com dados do formulário não é pedido. */
const pedidoComplementar = (r: any) => { const antigo = String(r.supplementalDescription || ''); return (r.supplementalPrompt || (/^\s*[\[{]/.test(antigo) ? '' : antigo)).slice(0, 600) || null; };
export async function pedidosDaConta(userId: string): Promise<Pedido[]> {
    const rows = await prisma.loanRequest.findMany({ where: { userId, status: { in: ANDAMENTO } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], select: { id: true, status: true, amount: true, approvedAmount: true, createdAt: true, counterOfferAccepted: true, supplementalPrompt: true, supplementalDescription: true, supplementalReviewStatus: true, supplementalReviewReason: true, supplementalRequestedAt: true, supplementalUploadedAt: true } });
    return rows.map((r: any) => ({ id: r.id, status: r.status, valorCentavos: centavos(r.approvedAmount ?? r.amount) || null, criadoEm: r.createdAt, aceitou: r.counterOfferAccepted, complementar: r.supplementalRequestedAt || r.status === 'WAITING_DOCS' ? { pedido: pedidoComplementar(r), revisao: r.supplementalReviewStatus || (r.supplementalUploadedAt >= r.supplementalRequestedAt && r.supplementalUploadedAt ? 'PENDING' : null), motivo: r.supplementalReviewReason, pedidoEm: r.supplementalRequestedAt, enviadoEm: r.supplementalUploadedAt } : null }));
}

export async function documentosDaConta(userId: string, clientes: string[]): Promise<Documento[]> {
    const [gerados, pedidos, loans, comprovantes] = await Promise.all([
        clientes.length ? prisma.$queryRaw<any[]>`SELECT id, type, loan_id, title, amount, created_at FROM generated_documents WHERE customer_id = ANY(${clientes})` : [],
        prisma.loanRequest.findMany({ where: { OR: [{ userId }, ...(clientes.length ? [{ customerId: { in: clientes }, userId: null }] : [])] }, include: { loan: { select: { id: true } } } }),
        clientes.length ? prisma.loan.findMany({ where: { customerId: { in: clientes }, isInvestment: false, pixReceiptUrl: { not: null } }, select: { id: true, pixReceiptUrl: true, startDate: true, amount: true } }) : [],
        clientes.length ? comprovantesDaConta(clientes) : [],
    ]);
    const saida: Documento[] = [];
    for (const g of gerados) saida.push({ id: g.id, categoria: g.type === 'CONTRACT' ? 'CONTRATO' : g.type === 'DISCHARGE' ? 'QUITACAO' : 'RECIBO', titulo: g.title, contratoId: g.loan_id, contratoFinal: final(g.loan_id), em: g.created_at, situacao: g.type === 'CONTRACT' ? 'Emitido' : 'Confirmado', motivo: null, valorCentavos: g.amount == null ? null : centavos(Number(g.amount)), abrir: { tipo: 'HTML', id: g.id }, reenviar: null });
    for (const l of loans as any[]) if (urls(l.pixReceiptUrl)[0]) saida.push({ id: `pix:${l.id}`, categoria: 'TRANSFERENCIA', titulo: 'Transferência feita pela empresa', contratoId: l.id, contratoFinal: final(l.id), em: l.startDate, situacao: 'Registrada', motivo: null, valorCentavos: null, abrir: { tipo: 'ARQUIVO', url: urls(l.pixReceiptUrl)[0] }, reenviar: null });
    for (const c of comprovantes) saida.push({ id: c.id, categoria: 'COMPROVANTE', titulo: `Comprovante da parcela de ${c.vencimento.split('-').reverse().join('/')}`, contratoId: c.contratoId, contratoFinal: c.contratoFinal, em: c.em, situacao: c.situacao, motivo: c.motivo, valorCentavos: c.valorCentavos, abrir: urls(c.url)[0] ? { tipo: 'ARQUIVO', url: urls(c.url)[0] } : null, reenviar: c.podeReenviar ? `/client/contracts?contrato=${c.contratoId}&parcela=${c.obrigacaoId}` : null });
    for (const p of pedidos as any[]) {
        const contratoId = p.loan?.id || null, base = { contratoId, contratoFinal: final(contratoId), motivo: null, valorCentavos: null, reenviar: null };
        if (urls(p.contractPdfUrl)[0]) saida.push({ ...base, id: `pdf:${p.id}`, categoria: 'CONTRATO', titulo: 'Contrato em PDF', em: p.approvedAt || p.createdAt, situacao: 'Disponível', abrir: { tipo: 'ARQUIVO', url: urls(p.contractPdfUrl)[0] } });
        for (const [k, titulo] of ARQUIVOS) urls(p[k]).forEach((url, i, l) => saida.push({ ...base, id: `${k}:${p.id}:${i}`, categoria: 'ENVIADO', titulo: l.length > 1 ? `${titulo}, ${i + 1} de ${l.length}` : titulo, em: p.createdAt, situacao: 'Enviado', abrir: { tipo: 'ARQUIVO', url } }));
        const r = p.supplementalReviewStatus, recusado = r === 'REJECTED';
        urls(p.supplementalDocUrl).forEach((url, i, l) => saida.push({ ...base, id: `extra:${p.id}:${i}`, categoria: 'ENVIADO', titulo: l.length > 1 ? `Documento solicitado, ${i + 1} de ${l.length}` : 'Documento solicitado', em: p.supplementalUploadedAt || p.createdAt, situacao: recusado ? 'Recusado' : r === 'APPROVED' ? 'Aprovado' : 'Aguardando análise', motivo: recusado ? p.supplementalReviewReason : null, abrir: { tipo: 'ARQUIVO', url }, reenviar: recusado && p.status === 'WAITING_DOCS' ? '/client/dashboard?abrir=documento' : null }));
    }
    return saida.sort((a, b) => +b.em - +a.em || (a.id < b.id ? -1 : 1));
}
