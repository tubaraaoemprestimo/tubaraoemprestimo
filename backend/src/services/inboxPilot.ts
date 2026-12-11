import { Prisma } from '@prisma/client';
import axios from 'axios';
import { prisma } from './prisma';
import { whatsappAllowed } from './collectionRules';
import { parsePilotSend, PilotError, pilotInstance, Provider, selection, Kind } from './pilotDto';
import { pilotTransport } from './pilotTransport';

import { applyAcks, mirrorId } from './pilotInbound';
import { ingestMessage } from './inbox';

const kindLabel: Record<Kind,string> = {text:'Texto',buttons:'Botões',list:'Lista',media:'Mídia com botões',carousel:'Carrossel'};
async function mirrorOutgoing(externalId: string,actor: string,kind: Kind) {
    const op = (await prisma.$queryRaw<{conversationId:string}[]>`SELECT conversation_id AS "conversationId" FROM wa_pilot_operations WHERE external_id=${externalId} AND instance=${pilotInstance}`)[0];
    if (!op) return;
    const c = await prisma.waConversation.findUnique({where:{id:op.conversationId},select:{instance:true,remoteJid:true,phone:true}});
    if (!c) return;
    await ingestMessage({externalId:mirrorId(externalId),remoteJid:c.remoteJid,phone:c.phone,fromMe:true,pushName:null,type:'text',
        text:`[Teste técnico Evolution · ${kindLabel[kind]}]`,mediaMime:null,mediaName:null,quotedExternalId:null,timestamp:new Date(),source:'evolution-pilot',statusRaw:'SENT'},
        {instance:c.instance,origin:'HUMANO',senderUserId:actor});
}

type Tx = Prisma.TransactionClient;
type Config = {provider: Provider; instance: string; features: Kind[]; revision: number};
type Operation = {clientRequestId: string; kind: Kind; status: string; externalId: string|null; createdAt: Date; updatedAt: Date};
type Stored = Operation & { conversationId: string; actorId: string; requestHash: string; instance: string; revision: number; destination: string };
const projection = Prisma.sql`client_request_id AS "clientRequestId", kind,status, external_id AS "externalId", created_at AS "createdAt", updated_at AS "updatedAt"`;
const conflict = (msg: string): never => { throw new PilotError(409,msg); };
const publicOperation = ({clientRequestId,kind,status,externalId,createdAt,updatedAt}: Operation): Operation => ({clientRequestId,kind,status,externalId,createdAt,updatedAt});
const fallback = (): Config => ({provider:'normal',instance:pilotInstance,features:[],revision:0});
const config = async (db: Tx,id: string): Promise<Config> => (await db.$queryRaw<Config[]>`SELECT CASE WHEN provider='evolution' THEN 'evolution' ELSE 'normal' END AS provider,instance,features,revision FROM wa_pilot_configs WHERE conversation_id=${id}`)[0] || fallback();
const operation = async (db: Tx,key: string) => (await db.$queryRaw<Stored[]>`SELECT ${projection}, conversation_id AS "conversationId",actor_id AS "actorId", request_hash AS "requestHash",instance,revision,destination FROM wa_pilot_operations WHERE client_request_id=${key}`)[0];
async function lockConversation(db: Tx,id: string) {
    if (!(await db.$queryRaw<unknown[]>`SELECT id FROM wa_conversations WHERE id=${id} FOR UPDATE`).length) throw new PilotError(404,'Conversa não encontrada');
}
// Ordem única de locks em ambos os compositores. Abrange inclusive chaves usadas em conversas distintas.
async function lockDispatch(db: Tx,id: string,key: string) {
    await lockConversation(db,id);
    await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key},2389))`;
}
export async function guardNormal(db: Tx,id: string,key: string) {
    await lockDispatch(db,id,key);
    if ((await config(db,id)).provider === 'evolution') conflict('Conversa no piloto: use o compositor técnico');
    if (await operation(db,key)) conflict('Chave reservada no piloto; não repetir pelo canal normal');
}
export async function readPilot(id: string) {
    const [c,operations] = await Promise.all([config(prisma,id),prisma.$queryRaw<Operation[]>`SELECT ${projection} FROM wa_pilot_operations WHERE conversation_id=${id} ORDER BY created_at DESC,client_request_id LIMIT 50`]);
    let state: string = 'disabled';
    if (c.provider === 'evolution') { try { state = await pilotTransport().state(); } catch { state = 'unavailable'; } }
    return {...c,state,operations};
}
export async function configurePilot(id: string,input: unknown) {
    const {provider,features} = selection(input);
    const instance = pilotInstance;
    const opts = provider === 'evolution' ? features : [];
    await prisma.$transaction(async tx => {
        await lockConversation(tx,id);
        if(provider==='normal'){await tx.$executeRaw`UPDATE wa_pilot_configs SET features='{}', revision=revision+1,provider='whaileys' WHERE conversation_id=${id} AND provider='evolution'`;return;}
        await tx.$executeRaw`INSERT INTO wa_pilot_configs(conversation_id,provider,technical,instance,features) VALUES (${id},${provider},true,${instance},${opts}::text[]) ON CONFLICT(conversation_id) DO UPDATE SET provider=EXCLUDED.provider,instance=EXCLUDED.instance,features=EXCLUDED.features,revision=wa_pilot_configs.revision+1,updated_at=now() WHERE (wa_pilot_configs.provider,wa_pilot_configs.instance,wa_pilot_configs.features) IS DISTINCT FROM (EXCLUDED.provider,EXCLUDED.instance,EXCLUDED.features)`;
    });
    return readPilot(id);
}
export async function connectPilot(id: string) {
    if ((await config(prisma,id)).provider !== 'evolution') conflict('Selecione o piloto antes de conectar');
    return pilotTransport().connect();
}
async function checkTakeover(tx: Tx,id: string,actor: string) {
    const c = await tx.waConversation.findUniqueOrThrow({where:{id},select:{mode:true,assignedTo:true,archived:true,phone:true,customerId:true}});
    if (c.archived || c.mode !== 'HUMAN_ACTIVE' || c.assignedTo !== actor) conflict('Assuma a conversa antes de enviar pelo piloto');
    if (!c.phone || !/^[1-9]\d{7,14}$/.test(c.phone)) conflict('Conversa sem telefone explícito');
    if (c.customerId) {
        const customer = await tx.customer.findUnique({where:{id:c.customerId}});
        if (!customer || !whatsappAllowed({...customer,phone:customer.phone || c.phone})) conflict('Comunicação WhatsApp não permitida');
    }
    return c.phone;
}
// O commit de reserved precede qualquer I/O remoto. Um retry só pode assumir uma reserva ainda não despachada.
export async function sendPilot(id: string,actor: string,input: unknown) {
    const dto = parsePilotSend(input); const key = dto.clientRequestId;
    const reserved = await prisma.$transaction(async tx => {
        await lockDispatch(tx,id,key);
        const old = await operation(tx,key);
        if (old) {
            if (old.conversationId !== id || old.actorId !== actor || old.requestHash !== dto.hash) conflict('Chave usada em outra operação');
            return old;
        }
        if (await tx.waMessage.count({where:{clientRequestId:key}})) conflict('Chave já usada pelo compositor normal');
        const cfg = await config(tx,id);
        if (cfg.provider !== 'evolution' || dto.required.some(k => !cfg.features.includes(k))) conflict('Rota ou recurso do piloto inativo');
        const phone = await checkTakeover(tx,id,actor);
        await tx.$executeRaw`INSERT INTO wa_pilot_operations(client_request_id,conversation_id,actor_id,kind,request_hash,provider,instance,destination,revision,status,option_ids) VALUES (${key},${id},${actor},${dto.kind},${dto.hash},'evolution',${cfg.instance},${phone},${cfg.revision},'reserved',${dto.optionIds}::text[])`;
        return operation(tx,key);
    });
    if (reserved.status !== 'reserved') return {operation:publicOperation(reserved),duplicate:true};
    const transport = pilotTransport();
    if (await transport.state() !== 'open') conflict('Instância do piloto desconectada');
    const claimed = await prisma.$transaction(async tx => {
        await lockDispatch(tx,id,key);
        const current = await operation(tx,key);
        if (current.status !== 'reserved') return false;
        const cfg = await config(tx,id);
        if (cfg.provider !== 'evolution' || cfg.revision !== current.revision || cfg.instance !== current.instance || (await checkTakeover(tx,id,actor)) !== current.destination) conflict('A rota ou destino reservado mudou');
        return (await tx.$executeRaw`UPDATE wa_pilot_operations SET status='dispatching',updated_at=now() WHERE client_request_id=${key} AND status='reserved'`) === 1;
    });
    if (!claimed) return {operation:publicOperation(await operation(prisma,key)),duplicate:true};
    let status = 'sent'; let externalId: string|null = null;
    try { externalId = await transport.send(reserved.instance,reserved.destination,reserved.kind,dto.payload); }
    catch (e) { status = axios.isAxiosError(e) && [400,401,403,404,413,422].includes(e.response?.status || 0) ? 'failed' : 'unknown'; }
    // Se o processo cair aqui, dispatching permanece ambíguo: nunca liberar para nova tentativa.
    await prisma.$executeRaw`UPDATE wa_pilot_operations SET status=${status},external_id=${externalId},updated_at=now() WHERE client_request_id=${key} AND status='dispatching'`;
    if (externalId) {
        const id = externalId;
        // Espelho na Central (somente registro; não passa pelo envio normal) e ACKs que chegaram antes desta resposta.
        await mirrorOutgoing(id,actor,reserved.kind).catch((e: any) => console.error('[Piloto] espelho do envio:', e?.message));
        await prisma.$transaction(tx => applyAcks(tx,id)).catch((e: any) => console.error('[Piloto] ACK pendente:', e?.message));
    }
    return {operation:publicOperation(await operation(prisma,key)),duplicate:false};
}

// ───────── Controle pós-teste: evidências humanas e abrangência ─────────
const evidenceCaps = ['text','buttons','list','url','copy','call','media','carousel'] as const;
const evidenceClients = ['android','iphone','callback'] as const;
type Evidence = {capability:string;client:string;result:string;note:string;recordedAt:Date};
/** Matriz de capacidades + conversas que usam a rota Evolution (para ampliar ou reverter sem redeploy). */
export async function pilotOverview() {
    const [evidence,routes] = await Promise.all([
        prisma.$queryRaw<Evidence[]>`SELECT capability,client,result,note,recorded_at AS "recordedAt" FROM wa_pilot_evidence ORDER BY capability,client`,
        prisma.$queryRaw<{conversationId:string;name:string|null;phone:string|null;features:string[];revision:number;updatedAt:Date}[]>`SELECT p.conversation_id AS "conversationId",c.name,c.phone,p.features,p.revision,p.updated_at AS "updatedAt" FROM wa_pilot_configs p JOIN wa_conversations c ON c.id=p.conversation_id WHERE p.provider='evolution' ORDER BY p.updated_at DESC LIMIT 200`,
    ]);
    // Telefone mascarado: o painel só precisa reconhecer a conversa.
    return {evidence,routes:routes.map(r => ({...r,phone:r.phone ? `***${r.phone.slice(-4)}` : null})),capabilities:evidenceCaps,clients:evidenceClients};
}
export async function recordEvidence(actor: string,input: unknown) {
    const b = (input && typeof input === 'object' && !Array.isArray(input) ? input : {}) as Record<string,unknown>;
    if (Object.keys(b).some(k => !['capability','client','result','note'].includes(k)) || !evidenceCaps.includes(b.capability as any) || !evidenceClients.includes(b.client as any) || !['pending','ok','fail'].includes(b.result as any)) throw new PilotError(400,'Evidência inválida');
    const note = typeof b.note === 'string' ? b.note.replace(/\d{8,}/g,'[número]').slice(0,200) : '';
    await prisma.$executeRaw`INSERT INTO wa_pilot_evidence(capability,client,result,note,actor_id) VALUES (${b.capability},${b.client},${b.result},${note},${actor}) ON CONFLICT(capability,client) DO UPDATE SET result=EXCLUDED.result,note=EXCLUDED.note,actor_id=EXCLUDED.actor_id,recorded_at=now()`;
    return pilotOverview();
}
/** Reversão em massa: só as próximas operações voltam ao Whaileys. Operações já feitas continuam vinculadas à Evolution. */
export async function revertAllPilots() {
    const n = await prisma.$executeRaw`UPDATE wa_pilot_configs SET provider='whaileys',instance=${pilotInstance},features='{}',revision=revision+1,updated_at=now() WHERE provider='evolution'`;
    return {reverted:n,...await pilotOverview()};
}
