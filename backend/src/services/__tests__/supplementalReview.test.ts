import { describe, expect, it, vi } from 'vitest';
import { reviewSupplemental, supplementalUpload, readUpload, canApproveDocuments } from '../supplementalReview';
import { recurrenceText } from '../recurrence';

const admin = { id: 'admin1', name: 'Equipe', role: 'ADMIN' };
const uploadedAt = '2026-12-22T12:10:00.000Z';
const input = { decision: 'REJECTED', reason: '  Frente ilegível. Reenvie a foto.  ', uploadedAt };
function fixture() {
    const row: any = {id:'req1', userId:'u1', customerId:'c1', email:'a@example.test', status:'PENDING', supplementalReviewStatus:null,
        supplementalRequestedAt:new Date('2026-12-22T12:00:00Z'), supplementalUploadedAt:new Date(uploadedAt), supplementalDocUrl:'https://files.test/f.jpg'};
    const db: any = { loanRequest: {
        findUnique: async () => ({...row}),
        updateMany: vi.fn(async ({where,data}) => {
            if (!Object.entries(where).every(([k,v]) => v instanceof Date ? v.getTime() === row[k]?.getTime() : v===row[k])) return {count:0};
            Object.assign(row,data); return {count:1};
        }),
    }, auditLog:{ create:vi.fn(async()=>({})) }, notification:{create:vi.fn(async()=>({}))} };
    db.$transaction = (fn:any) => fn(db);
    return {row,db};
}

describe('decisão sobre o lote adicional', () => {
    it('reprova só os anexos, justifica, registra o autor e reabre o envio', async () => {
        const {db,row}=fixture();
        await reviewSupplemental(db,admin,row.id,input);
        expect(row).toMatchObject({status:'WAITING_DOCS',supplementalReviewStatus:'REJECTED', supplementalReviewReason:input.reason.trim(),supplementalReviewedBy:admin.id});
        expect(db.auditLog.create).toHaveBeenCalledOnce();
        expect(db.notification.create).toHaveBeenCalledOnce();
        expect(canApproveDocuments(row)).toBe(false);
        Object.assign(row,supplementalUpload('https://files.test/reenvio.png'));
        expect(row).toMatchObject({status:'PENDING',supplementalReviewStatus:'PENDING',supplementalReviewReason:null,supplementalReviewedBy:null,supplementalReviewedAt:null});
        expect(canApproveDocuments(row)).toBe(false);
        await expect(reviewSupplemental(db,admin,row.id,input)).rejects.toMatchObject({status:409});
    });
    it('aprovar o lote não aprova crédito, não muda o valor nem permite decisão repetida', async () => {
        const {db,row}=fixture();
        expect(canApproveDocuments(row)).toBe(false);
        await reviewSupplemental(db,admin,row.id,{decision:'APPROVED',uploadedAt});
        expect(row.status).toBe('PENDING');
        expect(canApproveDocuments(row)).toBe(true);
        expect(canApproveDocuments({status:'PENDING'})).toBe(true);
        await expect(reviewSupplemental(db,admin,row.id,input)).rejects.toMatchObject({status:409});
        expect(db.auditLog.create).toHaveBeenCalledOnce();
    });
    it('impede decisões concorrentes e não notifica duas vezes', async () => {
        const {db,row}=fixture();
        const r = await Promise.allSettled([reviewSupplemental(db,admin,row.id,input),reviewSupplemental(db,admin,row.id,{...input,decision:'APPROVED'})]);
        expect(r.filter(x=>x.status==='fulfilled')).toHaveLength(1);
        expect(db.notification.create).toHaveBeenCalledOnce();
    });
    it('recusa cliente, justificativa vazia, decisão inválida, envio anterior ao pedido e solicitação encerrada', async () => {
        const {db,row}=fixture();
        await expect(reviewSupplemental(db,{...admin,role:'CLIENT'},row.id,input)).rejects.toMatchObject({status:403});
        for (const change of [{reason:'  '},{reason:'x'.repeat(1001)},{decision:'X'},{uploadedAt:''}]) {
            await expect(reviewSupplemental(db,admin,row.id,{...input,...change})).rejects.toMatchObject({status:400});
        }
        for(const change of [{status:'APPROVED'},{status:'WAITING_DOCS'},{supplementalDocUrl:'[]'},{supplementalRequestedAt:new Date('2027-01-01')}]) {
            Object.assign(row,fixture().row,change);
            await expect(reviewSupplemental(db,admin,row.id,input)).rejects.toMatchObject({status:409});
        }
        expect(db.loanRequest.updateMany).not.toHaveBeenCalled();
    });
    it('só aceita URLs de arquivos do titular, individuais ou em lote',()=>{
        const a='https://files.test/solicitacoes/u1/file.jpg', b=a.replace('file.jpg','a.pdf');
        expect(readUpload(JSON.stringify([a,b]),'u1','https://files.test')).toBe(JSON.stringify([a,b]));
        for (const url of ['[]','', 'javascript:alert(1)',a.replace('u1','u2'),a.replace('files.test','outro.test'), JSON.stringify([a,null])]) {
            expect(()=>readUpload(url,'u1','https://files.test')).toThrow();
        }
    });
});

describe('recorrência nos modelos existentes',()=>{
    it('preserva links, chaves de substituição e quantidades',()=>{
        expect(recurrenceText('Parcela de R$ 600; PARCELAS: {parcelas} | 1x de R$ 50 | 12x de R$ 20')).toBe('Recorrência de R$ 600; RECORRÊNCIAS: {parcelas} | 1 recorrência de R$ 50 | 12x de R$ 20');
        expect(recurrenceText('https://exemplo.test/parcela/1x?x=1x {valor_parcela}')).toBe('https://exemplo.test/parcela/1x?x=1x {valor_parcela}');
    });
});
