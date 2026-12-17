import { describe, it, expect, beforeEach } from 'vitest';
import { automatedSignal, directChatPhone, inboundVerdict, markReplied, __resetInboundGuard } from '../waInboundGuard';

const P = '5511900001111';
const T0 = 1_800_000_000_000;
const fakeDb = () => { const rows = new Map<string, string>(); return { rows, systemSetting: {
    findUnique: async ({ where }: any) => (rows.has(where.key) ? { value: rows.get(where.key) } : null),
    upsert: async ({ where, create }: any) => { rows.set(where.key, create.value); return create; },
} }; };

describe('Portão de entrada do robô', () => {
    beforeEach(() => __resetInboundGuard());

    it('só aceita chat individual; Status, grupo, canal e lista de transmissão ficam de fora', () => {
        expect(directChatPhone({ remoteJid: `${P}@s.whatsapp.net` })).toBe(P);
        expect(directChatPhone({ remoteJid: '123456789012345@lid', remoteJidAlt: `${P}@s.whatsapp.net` })).toBe(P);
        // Caso real de 16/12: Status de contato chega com remoteJidAlt do autor.
        expect(directChatPhone({ remoteJid: 'status@broadcast', remoteJidAlt: `${P}@s.whatsapp.net`, participant: '1@lid' })).toBeNull();
        expect(directChatPhone({ remoteJid: '1203630@g.us', participant: '1@lid', senderPn: `${P}@s.whatsapp.net` })).toBeNull();
        expect(directChatPhone({ remoteJid: '1203630@newsletter' })).toBeNull();
        expect(directChatPhone({ remoteJid: '1203630@broadcast', senderPn: `${P}@s.whatsapp.net` })).toBeNull();
        expect(directChatPhone({ remoteJid: '123@lid' })).toBeNull();
    });

    it('reconhece outro robô/IA pelo formato e pelo texto; mensagem comum passa', () => {
        expect(automatedSignal({ listMessage: { title: 'Menu' } })).toMatch(/listMessage/);
        expect(automatedSignal({ ephemeralMessage: { message: { buttonsMessage: {} } } })).toMatch(/buttonsMessage/);
        expect(automatedSignal({ conversation: 'Olá! Sou um assistente virtual da Loja X.' })).toBeTruthy();
        expect(automatedSignal({ conversation: 'Esta é uma mensagem automática.' })).toBeTruthy();
        expect(automatedSignal({ conversation: 'Opção inválida. Digite o número da opção desejada.' })).toBeTruthy();
        expect(automatedSignal({ conversation: '🍔 LANCHE\n1. Cardápio\n2. Pedidos\n3. Endereço' })).toBeTruthy();
        expect(automatedSignal({ conversation: 'Bom dia, quero um empréstimo de 1.500' })).toBeNull();
        expect(automatedSignal({ conversation: 'você é robô?' })).toBeNull();
    });

    it('robô detectado fica silenciado por 24 h, inclusive após reinício (banco)', async () => {
        const db = fakeDb();
        expect(await inboundVerdict(P, { listMessage: {} }, 'text', 'Menu', T0, db)).toBe('muted');
        __resetInboundGuard();
        expect(await inboundVerdict(P, { conversation: 'oi' }, 'text', 'oi', T0 + 3600_000, db)).toBe('muted');
        expect(await inboundVerdict(P, { conversation: 'oi' }, 'text', 'oi', T0 + 25 * 3600_000, db)).toBe('reply');
    });

    it('álbum/rajada recebe uma resposta só; toque em botão nunca é barrado', async () => {
        const db = fakeDb();
        expect(await inboundVerdict(P, { imageMessage: {} }, 'media', '', T0, db)).toBe('reply');
        markReplied(P, T0);
        expect(await inboundVerdict(P, { imageMessage: {} }, 'media', '', T0 + 800, db)).toBe('skip');
        expect(await inboundVerdict(P, { conversation: 'b' }, 'text', 'b', T0 + 900, db)).toBe('skip');
        expect(await inboundVerdict(P, {}, 'action', '', T0 + 1000, db)).toBe('reply');
        expect(await inboundVerdict(P, { conversation: 'meu nome é Ana' }, 'text', 'meu nome é Ana', T0 + 9000, db)).toBe('reply');
    });

    it('eco de máquina (resposta instantânea 3x seguidas) e texto longo repetido silenciam', async () => {
        const db = fakeDb();
        let t = T0;
        for (let i = 0; i < 2; i++) { markReplied(P, t); t += 2000; expect(await inboundVerdict(P, { conversation: `x${i}` }, 'text', `x${i}`, t, db)).toBe('reply'); }
        markReplied(P, t); t += 2000;
        expect(await inboundVerdict(P, { conversation: 'x9' }, 'text', 'x9', t, db)).toBe('muted');

        const Q = '5511900002222', msg = 'Promoção imperdível só hoje no nosso site';
        for (let i = 0; i < 2; i++) expect(await inboundVerdict(Q, { conversation: msg }, 'text', msg, T0 + i * 60_000, db)).toBe('reply');
        expect(await inboundVerdict(Q, { conversation: msg }, 'text', msg, T0 + 120_000, db)).toBe('muted');
        // "menu" repetido é de pessoa
        const R = '5511900003333';
        for (let i = 0; i < 4; i++) expect(await inboundVerdict(R, { conversation: 'menu' }, 'text', 'menu', T0 + i * 60_000, db)).toBe('reply');
    });
});
