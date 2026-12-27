// Banco PostgreSQL efêmero em memória. PILOT_TEST_PGLITE = caminho do pacote @electric-sql/pglite instalado localmente.
// Sem DATABASE_URL, rede, WhatsApp ou migration aplicada a banco persistente.
import {beforeAll,beforeEach,afterAll,afterEach,describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {Prisma} from '@prisma/client';
const fake = vi.hoisted(()=>({db:{} as any,state:vi.fn(),send:vi.fn(),espelho:vi.fn()}));
vi.mock('../prisma',()=>({prisma:fake.db}));
vi.mock('../pilotTransport',()=>({pilotTransport:()=>({state:fake.state,send:fake.send})}));
vi.mock('../inbox',async o=>({...(await o() as any),ingestMessage:fake.espelho}));
import {configurePilot,guardNormal,readPilot,sendPilot} from '../inboxPilot';
const runtime = createRequire(resolve(process.cwd(),'package.json'));
let pgModule: string|undefined = process.env.PILOT_TEST_PGLITE;
if (!pgModule) try { pgModule = runtime.resolve('@electric-sql/pglite'); } catch { /* opcional no backend */ }
const msg = {clientRequestId:'a1',kind:'text',payload:{text:'Oi'}};
describe.skipIf(!pgModule)('Reserva e takeover — PostgreSQL efêmero',()=>{
    let pg: any, erros: any;
    function adapter(db: any) {
        const query = (l:any,...v:any[])=>{const s=Prisma.sql(l,...v); return db.query(s.text,s.values);};
        return {
            $queryRaw:async(l:any,...v:any[])=>(await query(l,...v)).rows,
            $executeRaw:async(l:any,...v:any[])=>(await query(l,...v)).affectedRows,
            waConversation:{findUnique:async({where}:any)=>(await db.query('SELECT instance,remote_jid AS "remoteJid",phone FROM wa_conversations WHERE id=$1',[where.id])).rows[0]||null,findUniqueOrThrow:async({where}:any)=>(await db.query('SELECT mode,assigned_to AS "assignedTo",phone,customer_id AS "customerId",archived FROM wa_conversations WHERE id=$1',[where.id])).rows[0]},
            waMessage:{count:async({where}:any)=>(await db.query('SELECT 1 FROM wa_messages WHERE client_request_id=$1',[where.clientRequestId])).rows.length},
            customer:{findUnique:async()=>({whatsappOptOut:true,phone:'5511999999999'})},
        };
    }
    beforeAll(async()=>{
        const {PGlite}=runtime(pgModule!); pg=new PGlite();
        await pg.exec(`CREATE TABLE wa_conversations(id text primary key,mode text,assigned_to text,phone text,customer_id text,archived boolean default false,instance text default 'principal',remote_jid text default '5511999999999@s.whatsapp.net'); CREATE TABLE wa_messages(client_request_id text primary key,instance text,external_id text,status text,status_rank int default 0);`);
        await pg.exec(readFileSync(resolve(__dirname,'../../../prisma/migrations/20261210010000_inbox_pilot/migration.sql'),'utf8'));
        Object.assign(fake.db,adapter(pg),{$transaction:(fn:any)=>pg.transaction((t:any)=>fn(adapter(t)))});
    },30000);
    beforeEach(async()=>{
        fake.espelho.mockReset(); erros=vi.spyOn(console,'error').mockImplementation(()=>{}); fake.state.mockReset().mockResolvedValue('open'); fake.send.mockReset().mockResolvedValue('wa-id');
        await pg.exec(`TRUNCATE wa_pilot_operations,wa_pilot_configs,wa_pilot_events,wa_conversations,wa_messages; INSERT INTO wa_conversations(id,mode,assigned_to,phone) VALUES ('c','HUMAN_ACTIVE','admin','5511999999999')`);
        await configurePilot('c',{provider:'evolution',technical:true,features:['text','buttons']});
    });
    afterEach(()=>{ expect(erros.mock.calls,'nenhum aviso escondido no espelho ou na confirmação').toEqual([]); erros.mockRestore(); });
    afterAll(async()=>pg?.close());
    it('duas chamadas concorrentes despacham uma vez; replay, conteúdo distinto e troca de canal',async()=>{
        const r=await Promise.all([sendPilot('c','admin',msg),sendPilot('c','admin',msg)]);
        expect(fake.send).toHaveBeenCalledTimes(1); expect(r.some(o=>!o.duplicate)).toBe(true);
        expect(await sendPilot('c','admin',msg)).toMatchObject({duplicate:true,operation:{status:'sent'}});
        await expect(sendPilot('c','admin',{...msg,payload:{text:'Outro'}})).rejects.toMatchObject({status:409});
        await configurePilot('c',{provider:'normal',technical:true,features:[]});
        await expect(fake.db.$transaction((tx:any)=>guardNormal(tx,'c','a1'))).rejects.toMatchObject({status:409});
        expect((await readPilot('c')).operations[0]).not.toHaveProperty('destination');
    });
    it('bloqueia normal no piloto e não entrega ID pré-existente do normal',async()=>{
        await expect(fake.db.$transaction((tx:any)=>guardNormal(tx,'c','nova'))).rejects.toMatchObject({status:409});
        await pg.exec("INSERT INTO wa_messages VALUES ('a1')");
        await expect(sendPilot('c','admin',msg)).rejects.toMatchObject({status:409}); expect(fake.send).not.toHaveBeenCalled();
    });
    it('exige takeover, consentimento, feature e telefone explícito antes de despachar',async()=>{
        await expect(sendPilot('c','outro',msg)).rejects.toMatchObject({status:409});
        await pg.exec("UPDATE wa_conversations SET customer_id='cliente'");
        await expect(sendPilot('c','admin',msg)).rejects.toMatchObject({status:409});
        await pg.exec('UPDATE wa_conversations SET phone=null,customer_id=null');
        await expect(sendPilot('c','admin',msg)).rejects.toMatchObject({status:409});
        expect(fake.send).not.toHaveBeenCalled();
    });
    it('retoma reserva pré-despacho, sem trocar destino/revisão; ambiguidade não permite outro despacho',async()=>{
        fake.state.mockResolvedValueOnce('close');
        await expect(sendPilot('c','admin',msg)).rejects.toMatchObject({status:409});
        await pg.exec("UPDATE wa_conversations SET phone='5511888888888'");
        await expect(sendPilot('c','admin',msg)).rejects.toMatchObject({status:409});
        await pg.exec("UPDATE wa_conversations SET phone='5511999999999'");
        fake.send.mockRejectedValueOnce(new Error('timeout'));
        expect(await sendPilot('c','admin',msg)).toMatchObject({operation:{status:'unknown'}});
        expect(await sendPilot('c','admin',msg)).toMatchObject({duplicate:true,operation:{status:'unknown'}});
        expect(fake.send).toHaveBeenCalledTimes(1);
    });
    it('desativar e reativar impede retomada de reserva antiga; persistência de option_ids',async()=>{
        fake.state.mockResolvedValueOnce('close');
        await expect(sendPilot('c','admin',msg)).rejects.toMatchObject({status:409});
        await configurePilot('c',{provider:'normal',technical:true,features:[]});
        await configurePilot('c',{provider:'evolution',technical:true,features:['buttons']});
        await expect(sendPilot('c','admin',msg)).rejects.toMatchObject({status:409});
        await expect(sendPilot('c','admin',{...msg,clientRequestId:'fresh'})).rejects.toMatchObject({status:409});
        await pg.query(`INSERT INTO wa_pilot_events(instance,event_key,event_type,external_id,payload) VALUES ('tubarao-tecnico-v2','ack-wa','messages.update','wa-id','{"state":"delivered"}')`);
        await sendPilot('c','admin',{clientRequestId:'b',kind:'buttons',payload:{title:'Menu',buttons:[{type:'reply',displayText:'Ver',id:'ver'}]}});
        expect((await pg.query("SELECT option_ids,destination FROM wa_pilot_operations WHERE client_request_id='b'")).rows[0]).toEqual({option_ids:['ver'],destination:'5511999999999'});
        expect(fake.espelho).toHaveBeenCalledTimes(1); expect(fake.espelho.mock.calls[0]).toMatchObject([{remoteJid:'5511999999999@s.whatsapp.net',fromMe:true},{instance:'principal',origin:'HUMANO',senderUserId:'admin'}]);
        expect((await pg.query("SELECT status FROM wa_pilot_operations WHERE client_request_id='b'")).rows[0].status).toBe('delivered');
        expect((await pg.query('SELECT processed_at IS NOT NULL AS ok FROM wa_pilot_events')).rows).toEqual([{ok:true}]);
    });
});
