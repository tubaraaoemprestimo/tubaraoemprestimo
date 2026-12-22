import { expect, it, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { loanRequestsRouter } from '../../routes/loanRequests';
import { replaceVariables } from '../templateService';

const db = vi.hoisted(() => ({} as any));
vi.mock('../prisma', () => ({ prisma: db }));
vi.mock('../../middleware/auth', () => ({
    authenticate(req: any, _res: any, next: any) {
        const id = req.headers['x-test'];
        req.user = {id, name:'Teste', role:id === 'admin' ? 'ADMIN' : 'CLIENT'}; next();
    },
    requireAdmin(req: any,res: any,next: any) { if (req.user.role !== 'ADMIN') return res.sendStatus(403); next(); },
}));
vi.mock('../email', () => ({emailService:{send:vi.fn(async()=>true)}}));
vi.mock('../whatsapp', () => ({sendWhatsAppMessage:vi.fn(async()=>true)}));
vi.mock('../../routes/push', () => ({sendPushToRole:vi.fn(async()=>{}), sendPushToUser:vi.fn(async()=>{})}));

it('modelo antigo mantém as variáveis, os valores e o link sem mostrar 1x ou PARCELA', () => {
    expect(replaceVariables('Parcela: {parcelas}x de R$ {valor} · {tipo_cobranca} · {link}', {
        parcelas:1,valor:'600,00', tipo_cobranca:'PARCELA',link:'https://example.test/1x',
    })).toBe('Recorrência: 1 recorrência de R$ 600,00 · RECORRÊNCIA · https://example.test/1x');
});

it('rotas: solicitar, conferir titular, receber, reprovar, reenviar, aprovar lote sem conceder crédito', async () => {
    const extra = JSON.stringify({housePhotos:['foto anterior']});
    const row: any = {id:'req',userId:'titular',customerId:'c',email:'teste@example.test',status:'PENDING',supplementalDescription:extra};
    db.loanRequest = {
        findUnique: async () => ({...row}),
        update: async ({where,data}:any) => {
            if (where.id!==row.id || (typeof where.status==='string' && where.status!==row.status)) throw {code:'P2025'};
            if (data.status==='APPROVED') {
                expect(where.OR).toContainEqual({supplementalReviewStatus:'APPROVED'});
                throw {code:'P2025'};
            }
            return Object.assign(row,data);
        },
        updateMany: async ({data}:any) => { Object.assign(row,data); return {count:1}; },
    };
    db.$transaction = (fn:any) => fn(db);
    db.notification = db.auditLog = {create: async()=>({})};
    db.systemSetting = {findFirst:async()=>null};
    vi.stubEnv('R2_PUBLIC_URL','https://files.test');
    const app=express(); app.use(express.json(),loanRequestsRouter);
    const server=app.listen(0,'127.0.0.1');
    try {
        await once(server,'listening');
        const port=(server.address() as AddressInfo).port;
        async function put(route:string,user:string,payload:object) {
            const response=await fetch(`http://127.0.0.1:${port}/req/${route}`,{method:'PUT',headers:{'content-type':'application/json','x-test':user},body:JSON.stringify(payload)});
            await response.text(); return response.status;
        }
        const upload={docUrl:'https://files.test/solicitacoes/titular/foto.jpg'};
        expect(await put('supplemental','admin',{description:'Foto nova'})).toBe(200);
        expect(row.supplementalDescription).toBe(extra);
        expect(await put('supplemental-upload','outra',upload)).toBe(403);
        expect(await put('supplemental-upload','titular',upload)).toBe(200);
        expect(await put('supplemental-upload','titular',upload)).toBe(409);
        expect(await put('approve','admin',{})).toBe(409);
        expect(await put('approve-with-counteroffer','admin',{approvedAmount:500})).toBe(409);
        const rejected={decision:'REJECTED',reason:'Foto cortada',uploadedAt:row.supplementalUploadedAt};
        expect(await put('supplemental-review','titular', rejected)).toBe(403);
        expect(await put('supplemental-review','admin', rejected)).toBe(200);
        expect(row.status).toBe('WAITING_DOCS');
        expect(await put('supplemental-upload','titular',upload)).toBe(200);
        expect(await put('supplemental-review','admin',{decision:'APPROVED',uploadedAt:row.supplementalUploadedAt})).toBe(200);
        expect(row).toMatchObject({status:'PENDING',supplementalReviewStatus:'APPROVED',supplementalDescription:extra,supplementalReviewReason:null});
    } finally { server.close(); vi.unstubAllEnvs(); }
});
