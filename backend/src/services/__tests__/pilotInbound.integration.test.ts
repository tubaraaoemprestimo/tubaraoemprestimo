// Webhook da instância técnica com PostgreSQL efêmero (PGlite). Sem rede, WhatsApp ou banco persistente.
// PILOT_TEST_PGLITE = caminho do pacote @electric-sql/pglite instalado localmente.
import {beforeAll,beforeEach,afterAll,describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {Prisma} from '@prisma/client';
const fake = vi.hoisted(()=>({db:{} as any,state:vi.fn(),send:vi.fn(),ingest:vi.fn()}));
vi.mock('../prisma',()=>({prisma:fake.db}));
vi.mock('../inbox',()=>({ingestMessage:fake.ingest}));
vi.mock('../pilotTransport',()=>({pilotTransport:()=>({state:fake.state,send:fake.send})}));
import {configurePilot,sendPilot,recordEvidence,revertAllPilots,pilotOverview} from '../inboxPilot';
import {handlePilotEvent,selectionOf} from '../pilotInbound';
import {authorized,ownedByPilot} from '../../routes/pilotEvents';
const runtime = createRequire(resolve(process.cwd(),'package.json'));
let pgModule: string|undefined = process.env.PILOT_TEST_PGLITE;
if (!pgModule) try { pgModule = runtime.resolve('@electric-sql/pglite'); } catch { /* opcional */ }
const INST='tubarao-tecnico-v2', PHONE='5511999999999', JID=PHONE+'@s.whatsapp.net';
const buttons={clientRequestId:'op1',kind:'buttons',payload:{title:'Menu',buttons:[{type:'reply',displayText:'Ver',id:'ver'}]}};
const ack=(keyId:string,status:string)=>({event:'messages.update',instance:INST,data:{keyId,remoteJid:JID,fromMe:true,status}});
const upsert=(id:string,data:any={})=>({event:'messages.upsert',instance:INST,data:{key:{id,remoteJid:JID,fromMe:false},message:{conversation:'oi'},...data}});

describe('autenticação do webhook (sem banco)',()=>{
    const secret='s'.repeat(32);
    it('exige segredo >= 32 e comparação exata',()=>{
        expect(authorized(secret,secret)).toBe(true);
        expect(authorized(secret+'x',secret)).toBe(false);
        expect(authorized(undefined,secret)).toBe(false);
        expect(authorized('curto','curto')).toBe(false);
        expect(authorized('',undefined)).toBe(false);
    });
    it('lê seleção do metadado V2 e dos campos nativos',()=>{
        expect(selectionOf({interaction:{selectedId:'ver',quotedMessageId:'w1',displayText:'Ver'}})).toEqual({id:'ver',quoted:'w1',label:'Ver'});
        expect(selectionOf({message:{listResponseMessage:{title:'Op',singleSelectReply:{selectedRowId:'r1'},contextInfo:{stanzaId:'w2'}}}})).toEqual({id:'r1',quoted:'w2',label:'Op'});
        expect(selectionOf({message:{interactiveResponseMessage:{nativeFlowResponseMessage:{paramsJson:'{"id":"b2"}'},contextInfo:{stanzaId:'w3'}}}})).toMatchObject({id:'b2',quoted:'w3'});
        expect(selectionOf({message:{conversation:'texto'}})).toBeNull();
    });
});

describe.skipIf(!pgModule)('webhook técnico — PostgreSQL efêmero',()=>{
    let pg: any;
    function adapter(db: any) {
        const query=(l:any,...v:any[])=>{const s=Prisma.sql(l,...v); return db.query(s.text,s.values);};
        return {
            $queryRaw:async(l:any,...v:any[])=>(await query(l,...v)).rows,
            $executeRaw:async(l:any,...v:any[])=>(await query(l,...v)).affectedRows,
            waConversation:{
                findUniqueOrThrow:async({where}:any)=>(await db.query('SELECT mode,assigned_to AS "assignedTo",phone,customer_id AS "customerId",archived FROM wa_conversations WHERE id=$1',[where.id])).rows[0],
                findUnique:async({where}:any)=>(await db.query('SELECT instance,remote_jid AS "remoteJid",phone FROM wa_conversations WHERE id=$1',[where.id])).rows[0],
            },
            waMessage:{count:async({where}:any)=>(await db.query('SELECT 1 FROM wa_messages WHERE client_request_id=$1',[where.clientRequestId])).rows.length},
            customer:{findUnique:async()=>null},
        };
    }
    const opStatus=async()=>(await pg.query("SELECT status FROM wa_pilot_operations WHERE client_request_id='op1'")).rows[0]?.status;
    beforeAll(async()=>{
        const {PGlite}=runtime(pgModule!); pg=new PGlite();
        await pg.exec(`CREATE TABLE wa_conversations(id text primary key,instance text,remote_jid text,name text,mode text,assigned_to text,phone text,customer_id text,archived boolean default false);
            CREATE TABLE wa_messages(client_request_id text,instance text,external_id text,status text,status_rank int);`);
        await pg.exec(readFileSync(resolve(__dirname,'../../../prisma/migrations/20261210010000_inbox_pilot/migration.sql'),'utf8'));
        Object.assign(fake.db,adapter(pg),{$transaction:(fn:any)=>pg.transaction((t:any)=>fn(adapter(t)))});
    },30000);
    beforeEach(async()=>{
        fake.state.mockReset().mockResolvedValue('open'); fake.send.mockReset().mockResolvedValue('w1'); fake.ingest.mockReset().mockResolvedValue({});
        await pg.exec(`TRUNCATE wa_pilot_operations,wa_pilot_configs,wa_pilot_events,wa_pilot_evidence,wa_conversations,wa_messages;
            INSERT INTO wa_conversations(id,instance,remote_jid,mode,assigned_to,phone) VALUES ('c','tubarao-botoes','${JID}','HUMAN_ACTIVE','admin','${PHONE}')`);
        await configurePilot('c',{provider:'evolution',technical:true,features:['text','buttons']});
    });
    afterAll(async()=>pg?.close());

    it('ACK antes da resposta HTTP fica pendente e é aplicado quando o ID é gravado',async()=>{
        expect(await handlePilotEvent(ack('w1','DELIVERY_ACK'))).toBe('pending');
        expect((await pg.query("SELECT processed_at FROM wa_pilot_events")).rows[0].processed_at).toBeNull();
        await sendPilot('c','admin',buttons);
        expect(await opStatus()).toBe('delivered');
        expect((await pg.query("SELECT count(*)::int n FROM wa_pilot_events WHERE processed_at IS NULL")).rows[0].n).toBe(0);
        expect(fake.ingest).toHaveBeenCalledWith(expect.objectContaining({externalId:'evo-pilot:w1',fromMe:true}),expect.objectContaining({instance:'tubarao-botoes'}));
    });
    it('ACK duplicado não reprocessa e status nunca regride',async()=>{
        await sendPilot('c','admin',buttons);
        expect(await handlePilotEvent(ack('w1','READ'))).toBe('applied');
        expect(await handlePilotEvent(ack('w1','READ'))).toBe('duplicate');
        expect(await handlePilotEvent(ack('w1','DELIVERY_ACK'))).toBe('applied');
        expect(await opStatus()).toBe('read');
        expect(await handlePilotEvent({...ack('w1','READ'),data:{...ack('w1','READ').data,fromMe:false}})).toBe('ignored');
    });
    it('seleção válida é confirmada uma vez; opção ou mensagem estranha não confirma',async()=>{
        await sendPilot('c','admin',buttons);
        expect(await handlePilotEvent(upsert('in1',{interaction:{selectedId:'ver',quotedMessageId:'w1',displayText:'Ver'}}))).toBe('applied');
        expect(await handlePilotEvent(upsert('in1',{interaction:{selectedId:'ver',quotedMessageId:'w1'}}))).toBe('duplicate');
        await handlePilotEvent(upsert('in2',{interaction:{selectedId:'outro',quotedMessageId:'w1'}}));
        await handlePilotEvent(upsert('in3',{interaction:{selectedId:'ver',quotedMessageId:'w-desconhecido'}}));
        const rows=(await pg.query("SELECT external_id,payload->>'correlation' c,payload->>'summary' s FROM wa_pilot_events WHERE event_type='messages.upsert' ORDER BY external_id")).rows;
        expect(rows.map((r:any)=>r.c)).toEqual(['matched','unmatched','unmatched']);
        expect(rows[0].s).toBe('Opção confirmada: Ver');
        expect(fake.ingest).toHaveBeenCalledTimes(1+3);
        expect(fake.send).toHaveBeenCalledTimes(1);
    });
    it('contato sem conversa técnica: evento marcado sem conteúdo e sem espelho',async()=>{
        await configurePilot('c',{provider:'whaileys',technical:true,features:[]});
        expect(await handlePilotEvent(upsert('x1'))).toBe('pending');
        expect((await pg.query("SELECT payload FROM wa_pilot_events")).rows[0].payload).toEqual({});
        expect(fake.ingest).not.toHaveBeenCalled();
        expect(await ownedByPilot(PHONE)).toBe(false);
    });
    it('posse pela rota Evolution silencia o bot do Whaileys para aquele telefone',async()=>{
        expect(await ownedByPilot(PHONE)).toBe(true);
        expect(await ownedByPilot('5511000000000')).toBe(false);
    });
    it('evidência humana valida entrada e reversão geral só afeta próximas operações',async()=>{
        await sendPilot('c','admin',buttons);
        await expect(recordEvidence('admin',{capability:'buttons',client:'web',result:'ok'})).rejects.toMatchObject({status:400});
        const r=await recordEvidence('admin',{capability:'buttons',client:'android',result:'ok',note:'ok no 5511999999999'});
        expect(r.evidence[0]).toMatchObject({capability:'buttons',client:'android',result:'ok',note:'ok no [número]'});
        expect((await pilotOverview()).routes[0].phone).toBe('***9999');
        expect((await revertAllPilots()).reverted).toBe(1);
        expect(await ownedByPilot(PHONE)).toBe(false);
        expect(await opStatus()).toBe('sent');
        await expect(sendPilot('c','admin',{...buttons,clientRequestId:'op2'})).rejects.toMatchObject({status:409});
    });
});
