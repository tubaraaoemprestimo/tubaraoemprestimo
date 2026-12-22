import type { PrismaClient } from '@prisma/client';
import type { AuthUser } from '../middleware/auth';

export class DocumentError extends Error {
    constructor(public status: number, message: string) { super(message); }
}

const conflict = () => new DocumentError(409, 'O envio foi alterado ou já foi analisado. Atualize a solicitação.');
const invalid = () => new DocumentError(400, 'Envie arquivos válidos do titular da solicitação.');

function files(value: unknown): string[] {
    if (typeof value !== 'string' || !value.trim()) return [];
    let list: unknown;
    try { list = value.trim().startsWith('[') ? JSON.parse(value) : [value]; } catch { return []; }
    return Array.isArray(list) && list.every(v => typeof v === 'string' && v.trim()) ? list : [];
}

export function readUpload(value: unknown, userId: string, base = process.env.R2_PUBLIC_URL): string {
    const urls = files(value);
    if (!userId || !urls.length || urls.length > 20) throw invalid();
    const prefix = `${base}/solicitacoes/${userId}/`;
    for (const url of urls) {
        if (process.env.NODE_ENV !== 'production' && /^\/uploads\/\d{4}-\d\d-\d\d\/[\w.-]+$/.test(url)) continue;
        if (!base || !url.startsWith(prefix) || !/^[\w-][\w.-]*$/.test(url.slice(prefix.length))) throw invalid();
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:' || parsed.href !== url || parsed.username || parsed.password) throw invalid();
    }
    return urls.length === 1 ? urls[0] : JSON.stringify(urls);
}

export function supplementalUpload(docUrl: string) {
    return { supplementalDocUrl: docUrl, supplementalUploadedAt: new Date(), status: 'PENDING',
        supplementalReviewStatus: 'PENDING', supplementalReviewReason: null,
        supplementalReviewedBy: null, supplementalReviewedAt: null };
}

// Mesma condição no UPDATE da aprovação de crédito e da contraproposta. Nunca concluir
// o crédito enquanto falta um documento ou enquanto um novo lote está em análise.
export const documentsCleared = {
    status: { in: ['PENDING', 'RETURNING_PENDING'] },
    OR: [{ supplementalRequestedAt: null, supplementalReviewStatus: null }, { supplementalReviewStatus: 'APPROVED' }],
};
export function canApproveDocuments(row: {status: string; supplementalRequestedAt?: Date | null; supplementalReviewStatus?: string | null}) {
    return documentsCleared.status.in.includes(row.status) &&
        ((!row.supplementalRequestedAt && !row.supplementalReviewStatus) || row.supplementalReviewStatus === 'APPROVED');
}

export async function reviewSupplemental(db: PrismaClient, admin: Pick<AuthUser,'role'|'id'|'name'>, id: string,
    input: { decision?: unknown; reason?: unknown; uploadedAt?: unknown }) {
    if (admin.role !== 'ADMIN') throw new DocumentError(403, 'Acesso exclusivo do administrador.');
    const { decision, uploadedAt } = input;
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if ((decision !== 'APPROVED' && decision !== 'REJECTED') || typeof uploadedAt !== 'string' || !Number.isFinite(Date.parse(uploadedAt))) {
        throw new DocumentError(400, 'Decisão ou versão do envio inválida.');
    }
    if (reason.length > 1000 || (decision === 'REJECTED' && !reason)) {
        throw new DocumentError(400, 'Informe o motivo da reprovação em até 1.000 caracteres.');
    }
    const approved = decision === 'APPROVED';
    const title = approved ? 'Documentos adicionais aprovados' : 'Reenvio de documentos necessário';
    const message = approved ? 'Os documentos foram aceitos. A solicitação continua em análise.' : 'Consulte o motivo no aplicativo e reenvie os documentos adicionais.';
    return db.$transaction(async tx => {
        const row = await tx.loanRequest.findUnique({ where:{id}, select:{status:true, supplementalDocUrl:true, supplementalReviewStatus:true,
            supplementalUploadedAt:true, supplementalRequestedAt:true, userId:true, customerId:true, email:true} });
        if (!row || row.status !== 'PENDING' || !row.supplementalRequestedAt || !row.supplementalUploadedAt ||
            row.supplementalUploadedAt < row.supplementalRequestedAt || row.supplementalUploadedAt.getTime() !== Date.parse(uploadedAt) ||
            (row.supplementalReviewStatus !== null && row.supplementalReviewStatus !== 'PENDING') || !files(row.supplementalDocUrl).length) throw conflict();
        const reviewedAt = new Date();
        const result = await tx.loanRequest.updateMany({
            where:{ id, status:'PENDING', supplementalReviewStatus:row.supplementalReviewStatus, supplementalUploadedAt:row.supplementalUploadedAt,
                supplementalRequestedAt:row.supplementalRequestedAt, supplementalDocUrl:row.supplementalDocUrl },
            data:{status:approved ? 'PENDING' : 'WAITING_DOCS', supplementalReviewStatus:decision, supplementalReviewReason:reason || null,
                supplementalReviewedBy:admin.id, supplementalReviewedAt:reviewedAt},
        });
        if (result.count !== 1) throw conflict();
        await tx.auditLog.create({data:{userId:admin.id,userName:admin.name,action:`SUPPLEMENTAL_${decision}`,entity:'LOAN_REQUEST',entityId:id,
            details:JSON.stringify({uploadedAt:row.supplementalUploadedAt, reviewedAt, reason:reason || null, files:files(row.supplementalDocUrl).length})}});
        if (row.email) await tx.notification.create({data:{customerId:row.customerId,customerEmail:row.email,requestId:id,title,message,type:approved?'INFO':'WARNING'}});
        return {userId:row.userId, email:row.email, title, message, reviewedAt};
    });
}
