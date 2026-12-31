import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

const httpCalls: { method: string; url: string; data?: any }[] = [];
import { stepsFor, buildPayload } from '../waBotSteps';
import { submitLoanRequest, validateRequestByProfile } from '../../routes/loanRequests';
import { createHash } from 'node:crypto';
vi.mock('../email', () => ({ emailService: { send: vi.fn(async () => true) } }));
import { prisma } from '../prisma';
import { saveBufferToStorage } from '../storageService';
vi.mock('../storageService', () => ({ saveBufferToStorage: vi.fn(async (b: Buffer, _mime: string, folder: string, name: string) => `https://r2.test/${folder}/${name}-${b[3]}`) }));
const ingested: any[] = [];
const botInbound = new Set<string>();
const sessions = new Map<string, any>();
let settingValue: string | null = null;
let convMode = 'AI_ACTIVE';
let stateResp = 'open';
let connectResp: any = {};

vi.mock('axios', () => {
    const instance = {
        post: vi.fn(async (url: string, data: any) => {
            httpCalls.push({ method: 'POST', url, data });
            if (url.includes('getBase64FromMediaMessage')) {
                const image = data.message.message?.imageMessage;
                if (!image?.mediaKey || !image.directPath) throw { response: { status: 400 } };
                const bytes = Buffer.from([255,216,255,Number(data.message.key.id.slice(-1)),255,217]);
                return { data: { mimetype: 'image/jpeg', base64: bytes.toString('base64') } };
            }
            return { data: { key: { id: `evo-msg-${httpCalls.length}` } } };
        }),
        get: vi.fn(async (url: string) => {
            httpCalls.push({ method: 'GET', url });
            if (url.includes('/connectionState/')) return { data: { instance: { state: stateResp } } };
            if (url.includes('/fetchInstances')) return { data: [{ name: 'tubarao-tecnico-v2', ownerJid: '5511999995271@s.whatsapp.net' }] };
            if (url.includes('/connect/')) return { data: connectResp };
            return { data: {} };
        }),
        delete: vi.fn(async (url: string) => {
            httpCalls.push({ method: 'DELETE', url });
            return { data: { ok: true } };
        }),
    };
    return {
        default: {
            create: vi.fn(() => instance),
            post: instance.post,
            get: instance.get,
            request: vi.fn(async (cfg: any) => {
                httpCalls.push({ method: String(cfg.method).toUpperCase(), url: cfg.url, data: cfg.data });
                return { data: { messageId: `wh-msg-${httpCalls.length}` } };
            }),
        },
    };
});

vi.mock('../prisma', async () => { const m: any = ({
    prisma: {
        $executeRaw: vi.fn(async () => 0), $transaction: vi.fn(async (f: any) => f(m.prisma)),
        systemSetting: {
            findUnique: vi.fn(async ({ where }: any) => {
                if (where.key === 'wa_buttons_engine') return settingValue ? { value: settingValue } : null;
                return null;
            }),
            upsert: vi.fn(async ({ create, update }: any) => {
                settingValue = update?.value ?? create?.value ?? null;
                return { value: settingValue };
            }),
        },
        auditLog: { create: vi.fn(async () => ({})) },
        waBotInbound: {
            create: vi.fn(async ({ data }: any) => {
                if (botInbound.has(data.id)) throw new Error('P2002');
                botInbound.add(data.id);
                return data;
            }),
            deleteMany: vi.fn(async () => ({})),
        },
        waBotSession: {
            findUnique: vi.fn(async ({ where }: any) => sessions.get(where.phone) || null),
            upsert: vi.fn(async ({ where }: any) => {
                const cur = sessions.get(where.phone) || { phone: where.phone, userId: null, step: 'MENU', data: {}, options: [], verified: false, otpHash: null, otpTries: 0, otpExpires: null };
                sessions.set(where.phone, cur);
                return cur;
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const cur = { ...(sessions.get(where.phone) || { phone: where.phone }), ...data };
                sessions.set(where.phone, cur);
                return cur;
            }),
        },
        user: { findUnique: vi.fn(async () => ({ id: 'test-user', role: 'CLIENT', phone: '5511900001234' })), findMany: vi.fn(async () => []) },
        requestDraft: { updateMany: vi.fn(async () => ({ count: 0 })), findUnique: vi.fn(async () => null) },
        customer: { findFirst: vi.fn(async () => null), findMany: vi.fn(async () => [{id:'client-1',userId:'test-user'}]), findUnique: vi.fn(async () => null), update: vi.fn(async () => ({})) },
        notification: { create: vi.fn(async () => ({})) },
        loanRequest: { findFirst: vi.fn(async () => null), create: vi.fn(async ({data}: any) => ({id:'request-1', ...data})) },
        waAdminPhone: { findUnique: vi.fn(async () => null) },
    },
}); return m; });

vi.mock('../inbox', () => ({
    ingestMessage: vi.fn(async (msg: any, opts: any) => {
        ingested.push({ msg, opts });
        return { created: true, conversation: { id: 'conv-evo-1', mode: convMode, instance: opts.instance } };
    }),
    applyStatusUpdate: vi.fn(async () => {}),
    publish: vi.fn(),
    preview: vi.fn(() => ''),
}));

import {
    evoButtonsConnect,
    evoButtonsEnabled,
    evoButtonsInstanceKey,
    evoButtonsSend,
    evoButtonsStatus,
    splitInteractiveBody,
} from '../evoButtons';
import { sendWhatsAppMessage, __resetSendQueue } from '../whatsapp';
import { dispatchEvoButtonsInbound } from '../../routes/pilotEvents';
import { __resetInboundGuard } from '../waInboundGuard';

const VALID_ENV = {
    EVO_PILOT_URL: 'http://127.0.0.1:8080',
    EVO_PILOT_INSTANCE: 'tubarao-tecnico-v2',
    EVO_PILOT_TOKEN: 'TOKEN-DEDICADO',
    EVO_PILOT_WEBHOOK_SECRET: 's'.repeat(40),
    WHAILEYS_API_URL: 'http://127.0.0.1:8790',
    WHAILEYS_INSTANCE: 'tubarao-botoes',
    WHAILEYS_TOKEN: 'wh-token',
    WHAILEYS_WEBHOOK_SECRET: 'w'.repeat(40),
    WA_SEND_MIN_GAP_MS: '0',
    WA_SEND_MAX_GAP_MS: '0',
};

describe('Motor de botões Evolution V2 + coexistência com Whaileys', () => {
    const prevEnv = { ...process.env };
    beforeEach(() => {
        Object.assign(process.env, VALID_ENV);
        httpCalls.length = 0;
        ingested.length = 0;
        botInbound.clear();
        sessions.clear();
        settingValue = null;
        convMode = 'AI_ACTIVE';
        stateResp = 'open';
        connectResp = {};
        __resetSendQueue();
        __resetInboundGuard();
    });
    afterEach(() => {
        process.env = { ...prevEnv };
    });

    it('envia texto, botões nativos (<=3) e listas SINGLE_SELECT compatíveis com schema V2', async () => {
        expect(evoButtonsEnabled()).toBe(true);
        expect(evoButtonsInstanceKey()).toBe('evo:tubarao-tecnico-v2');

        await evoButtonsSend('11961626897', { text: 'Olá!' });
        expect(httpCalls[0]).toMatchObject({ url: '/message/sendText/tubarao-tecnico-v2', data: { number: '5511961626897', text: 'Olá!' } });

        await evoButtonsSend('5511961626897', {
            text: 'Confirma?',
            buttons: [{ id: 'ok', title: '✅ Enviar' }, { id: 'no', title: '❌ Cancelar' }],
        });
        expect(httpCalls[1]).toMatchObject({
            url: '/message/sendButtons/tubarao-tecnico-v2',
            data: {
                number: '5511961626897',
                description: 'Confirma?',
                buttons: [
                    { type: 'reply', id: 'ok', displayText: '✅ Enviar' },
                    { type: 'reply', id: 'no', displayText: '❌ Cancelar' },
                ],
            },
        });

        await evoButtonsSend('5511961626897', {
            text: 'Escolha uma opção:',
            buttonText: 'Ver opções',
            sections: [{ title: 'Menu', rows: [{ id: 'a', title: 'Empréstimo', description: '' }, { id: 'b', title: 'Quanto devo?', description: 'Saldo e juros' }] }],
        });
        const listCall = httpCalls[2];
        expect(listCall.url).toBe('/message/sendList/tubarao-tecnico-v2');
        expect(listCall.data).toMatchObject({
            number: '5511961626897',
            title: 'Tubarão Empréstimos',
            footerText: 'Toque para escolher ou envie o número',
            buttonText: 'Ver opções',
        });
        // Row sem descrição não envia string vazia (respeita isNotEmpty do JSONSchema da Evolution)
        expect(listCall.data.sections[0].rows[0]).not.toHaveProperty('description');
        expect(listCall.data.sections[0].rows[1].description).toBe('Saldo e juros');
    });

    it('divide texto acima de 980 caracteres antes de enviar botões para não exceder 1024 na Evolution V2', async () => {
        const longText = `${'Resumo do contrato linha longa.\n'.repeat(35)}\nPosso enviar para análise?`;
        const [head, tail] = splitInteractiveBody(longText);
        expect(head).toBeTruthy();
        expect(tail.length).toBeLessThanOrEqual(980);

        await evoButtonsSend('5511961626897', { text: longText, buttons: [{ id: 'confirm', title: '✅ Enviar' }] });
        expect(httpCalls).toHaveLength(2);
        expect(httpCalls[0].url).toBe('/message/sendText/tubarao-tecnico-v2');
        expect(httpCalls[1].url).toBe('/message/sendButtons/tubarao-tecnico-v2');
    });

    it('alterna motor oficial entre Whaileys e Evolution V2 para disparos do sistema e lê status conectado', async () => {
        await sendWhatsAppMessage('11961626897','Aviso',{buttons:[{id:'b1',title:'Ver'}]});
        expect(httpCalls).toHaveLength(1);expect(httpCalls[0].url).toBe('/message/sendButtons/tubarao-tecnico-v2');
        const st = await evoButtonsStatus();
        expect(st.state).toBe('open');
        expect(st.me?.id).toContain('5271');
    });

    it('webhook Evolution V2 abre menu oficial do waBot no "Oi", deduplica retry, processa clique e respeita takeover humano', async () => {
        const payload = {
            event: 'messages.upsert',
            instance: 'tubarao-tecnico-v2',
            data: { messageTimestamp: Math.floor(Date.now()/1000), key: { id: 'MSG-OI-1', remoteJid: '5511961626897@s.whatsapp.net', fromMe: false }, pushName: 'Jefferson', message: { conversation: 'Oi' } },
        };
        for(const stamp of [undefined, Math.floor(Date.now()/1000)-70448, Math.floor(Date.now()/1000)+86400]) {
            await dispatchEvoButtonsInbound({...payload,data:{...payload.data,messageTimestamp:stamp}});
        }
        // Sem horário ou no futuro: descartada. Atrasada (fila da reconexão): só registro na Central, com o horário original, sem robô.
        expect(httpCalls).toHaveLength(0);
        expect(ingested).toHaveLength(1);
        expect(ingested[0].msg.fromMe).toBe(false);
        expect(Date.now() - new Date(ingested[0].msg.timestamp).getTime()).toBeGreaterThan(70_000_000);
        ingested.length = 0; botInbound.clear();
        await dispatchEvoButtonsInbound(payload);
        // Menu principal tem 7 opções → sai como lista SINGLE_SELECT pela Evolution V2
        expect(httpCalls).toHaveLength(1);
        expect(httpCalls[0].url).toBe('/message/sendList/tubarao-tecnico-v2');
        expect(ingested.map(i => i.opts.instance)).toEqual(['evo:tubarao-tecnico-v2', 'evo:tubarao-tecnico-v2']);

        // Retry do mesmo key.id é ignorado
        await dispatchEvoButtonsInbound(payload);
        expect(httpCalls).toHaveLength(1);

        // Clique em opção V2 ("Outros assuntos") avança o robô
        await dispatchEvoButtonsInbound({
            event: 'messages.upsert',
            instance: 'tubarao-tecnico-v2',
            data: {
                messageTimestamp: Math.floor(Date.now()/1000), key: { id: 'MSG-CLICK-2', remoteJid: '5511961626897@s.whatsapp.net', fromMe: false },
                message: {},
                interaction: { selectedId: 'help:topics', displayText: 'Outros assuntos' },
            },
        });
        expect(httpCalls).toHaveLength(2);
        expect(httpCalls[1].url).toBe('/message/sendList/tubarao-tecnico-v2');

        // Conversa assumida por humano na Central: grava mensagem, mas o robô fica quieto
        convMode = 'HUMAN_ACTIVE';
        await dispatchEvoButtonsInbound({
            event: 'messages.upsert',
            instance: 'tubarao-tecnico-v2',
            data: { messageTimestamp: Math.floor(Date.now()/1000), key: { id: 'MSG-HUM-3', remoteJid: '5511961626897@s.whatsapp.net', fromMe: false }, message: { conversation: 'Oi' } },
        });
        expect(httpCalls).toHaveLength(2);
    });

    it('nunca responde Status, grupo ou outro robô: só quem chamou no privado', async () => {
        const now = Math.floor(Date.now() / 1000), base = { event: 'messages.upsert', instance: 'tubarao-tecnico-v2' };
        // Status de contato (caso real 16/12): remoteJid status@broadcast + remoteJidAlt do autor
        await dispatchEvoButtonsInbound({ ...base, data: { messageTimestamp: now, key: { id: 'ST-1', remoteJid: 'status@broadcast', remoteJidAlt: '5511977770001@s.whatsapp.net', participant: '1@lid', fromMe: false }, message: { conversation: 'Amanhã vou atrás' } } });
        // Grupo com senderPn
        await dispatchEvoButtonsInbound({ ...base, data: { messageTimestamp: now, key: { id: 'GR-1', remoteJid: '1203630@g.us', participant: '1@lid', senderPn: '5511977770002@s.whatsapp.net', fromMe: false }, message: { conversation: 'Oi pessoal' } } });
        expect(httpCalls).toHaveLength(0);
        expect(ingested).toHaveLength(0);
        // Outro robô no privado: registra na Central, não responde
        await dispatchEvoButtonsInbound({ ...base, data: { messageTimestamp: now, key: { id: 'BOT-1', remoteJid: '5511977770003@s.whatsapp.net', fromMe: false }, message: { conversation: 'Olá! Sou o assistente virtual da Loja. Digite o número da opção:' } } });
        expect(httpCalls).toHaveLength(0);
        expect(ingested).toHaveLength(1);
        // Álbum de 3 fotos no privado: um menu só
        for (const i of [1, 2, 3]) await dispatchEvoButtonsInbound({ ...base, data: { messageTimestamp: now, key: { id: `ALB-${i}`, remoteJid: '5511977770004@s.whatsapp.net', fromMe: false }, message: { imageMessage: { mimetype: 'image/jpeg' } } } });
        expect(httpCalls.filter(c => c.data?.number === '5511977770004').length).toBe(1);
    });

    const phone = '5511900001234';
    function draft(until = 'selfie') {
        vi.mocked(saveBufferToStorage).mockClear();
        const data: any = { profile: 'CLT', phone, __verifiedAt: new Date().toISOString() };
        for (const step of stepsFor('CLT', data)) {
            if (step.key === until) break;
            data[step.key] = step.kind === 'file' ? ['https://r2.test/anterior'] : 'teste';
        }
        sessions.set(phone, { phone, userId: 'test-user', verified: true, step: 'FLOW', data, options: [] });
    }
    function photo(n: number, message: any = { imageMessage: { mimetype: 'image/jpeg', mediaKey: Buffer.alloc(32,1).toString('base64'), directPath: '/fake' } }) {
        return dispatchEvoButtonsInbound({ event:'messages.upsert', instance: VALID_ENV.EVO_PILOT_INSTANCE, data: {
            key:{ id:`foto-${n}`, remoteJid:`${phone}@s.whatsapp.net`, fromMe:false }, messageTimestamp:Math.floor(Date.now()/1000), message,
        } });
    }
    it('usa a mensagem do webhook sem histórico; guarda selfie, frente e verso em ordem e ignora repetição', async () => {
        draft();
        await Promise.all([photo(1),photo(2),photo(3),photo(3)]);
        const data = sessions.get(phone).data;
        const payload = buildPayload('CLT', data, {email:'a@example.test',acceptedAt:'now',messageId:'end'});
        expect(saveBufferToStorage).toHaveBeenCalledTimes(3);
        expect(payload).toMatchObject({selfieUrl:['https://r2.test/solicitacoes/test-user/whatsapp-selfie-1'],idCardUrl:['https://r2.test/solicitacoes/test-user/whatsapp-idFront-2'],idCardBackUrl:['https://r2.test/solicitacoes/test-user/whatsapp-idBack-3']});
        expect(JSON.stringify(data)).not.toContain('mediaKey');
    });
    it('leva os links das três fotos ao registro do titular e recusa campos obrigatórios vazios', async () => {
        draft();
        await photo(1); await photo(2); await photo(3);
        const data = sessions.get(phone).data;
        for (const k of ['proofAddress','proofIncome','workCard','videoSelfie','videoHouse']) data[k]=['https://r2.test/'+k];
        data.signature={url:'https://r2.test/assinatura'};
        const body = buildPayload('CLT',data,{email:'a@example.test',acceptedAt:'now',messageId:'end'});
        const result = await submitLoanRequest(body,{id:'test-user',email:'a@example.test',name:'Teste'});
        expect(result.status).toBe(201);
        expect(prisma.loanRequest.create).toHaveBeenCalledWith({data:expect.objectContaining({userId:'test-user',customerId:'client-1',selfieUrl:data.selfie[0],idCardUrl:data.idFront[0],idCardBackUrl:data.idBack[0]})});
        expect(validateRequestByProfile({...body,selfieUrl:[]})).toMatch(/Selfie/);
        expect(validateRequestByProfile({...body,idCardUrl:[' ']})).toMatch(/frente/);
        expect(validateRequestByProfile({...body,idCardBackUrl:'[]'})).toMatch(/verso/);
    });
    it('valida hash do conteúdo e aceita mediaKey serializado como objeto numérico', async () => {
        draft();
        const image = { mimetype:'image/jpeg', mediaKey:{...new Uint8Array(32)},directPath:'/fake',fileLength:'6', fileSha256:{...createHash('sha256').update(Buffer.from([255,216,255,1,255,217])).digest()} };
        await photo(1,{imageMessage:image});
        await photo(2,{imageMessage:image});
        expect(saveBufferToStorage).toHaveBeenCalledTimes(1);
        expect(sessions.get(phone).data.idFront).toBeUndefined();
    });
    it('guarda álbum inteiro antes de Pronto, sem silenciar por eco', async () => {
        draft('housePhotos');
        await Promise.all([photo(1),photo(2),photo(3),photo(4),photo(5,{buttonsResponseMessage:{selectedButtonId:'done'}})]);
        expect(sessions.get(phone).data.housePhotos).toEqual([1,2,3,4].map(i=>`https://r2.test/solicitacoes/test-user/whatsapp-housePhotos-${i}`));
    });
    it('aceita base64 inline e não baixa novamente nem persiste a foto bruta', async () => {
        draft();
        const base64='data:image/jpeg;base64,'+Buffer.from([255,216,255,7,255,217]).toString('base64');
        await photo(7,{imageMessage:{mimetype:'image/jpeg'},base64});
        expect(httpCalls.some(c=>c.url.includes('getBase64'))).toBe(false);
        expect(sessions.get(phone).data.selfie).toEqual(['https://r2.test/solicitacoes/test-user/whatsapp-selfie-7']);
        expect(JSON.stringify(ingested)).not.toContain(base64);
    });
    it('exige novo token para retomar um rascunho sem data de validação e não associa a foto antes da confirmação', async () => {
        draft();
        delete sessions.get(phone).data.__verifiedAt;
        await photo(1);
        expect(saveBufferToStorage).not.toHaveBeenCalled();
        expect(sessions.get(phone).step).toBe('ID_ASK');
        expect(sessions.get(phone).data.profile).toBe('CLT');
    });
    it('não avança ao falhar a gravação do objeto ou do rascunho', async () => {
        draft();
        vi.mocked(saveBufferToStorage).mockRejectedValueOnce(new Error('R2'));
        await photo(1);
        expect(sessions.get(phone).data.selfie).toBeUndefined();
        expect(ingested.at(-1).msg.text).toMatch(/salvar/i);
        vi.mocked(prisma.waBotSession.update).mockRejectedValueOnce(new Error('db'));
        await photo(2);
        expect(sessions.get(phone).data.selfie).toBeUndefined();
        expect(ingested.at(-1).msg.text).toMatch(/salvar/i);
    });
    it('não salva conteúdo inválido nem processa mídia de atendimento humano', async () => {
        draft();
        await photo(1,{imageMessage:{mimetype:'image/jpeg'},base64:Buffer.from('html').toString('base64')});
        expect(saveBufferToStorage).not.toHaveBeenCalled();
        convMode = 'HUMAN_ACTIVE';
        await photo(2);
        expect(httpCalls.filter(c=>c.url.includes('getBase64'))).toHaveLength(0);
    });

    it('gera código e QR juntos a partir de close, rejeita código de outro número em connecting e nunca faz logout', async () => {
        stateResp = 'close';
        connectResp = { qrcode: { base64: 'data:image/png;base64,iVBORw0KGgo=', pairingCode: 'A1B2C3D4' } };
        const first = await evoButtonsConnect('5511987577050');
        expect(first).toEqual({ state: 'connecting', qr: 'data:image/png;base64,iVBORw0KGgo=', pairingCode: 'A1B2C3D4', me: null });

        stateResp = 'connecting';
        const mismatched = await evoButtonsConnect('5511999999999');
        expect(mismatched.qr).toBe('data:image/png;base64,iVBORw0KGgo=');
        expect(mismatched.pairingCode).toBeNull();
        expect(httpCalls.some(c => c.method === 'DELETE')).toBe(false);

        stateResp = 'open';
        const opened = await evoButtonsConnect('5511987577050');
        expect(opened.state).toBe('open');
        expect(httpCalls.filter(c => c.url.includes('/connect/'))).toHaveLength(2);
    });
});
