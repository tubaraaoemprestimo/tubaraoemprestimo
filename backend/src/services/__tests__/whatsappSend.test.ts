import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Todo envio do sistema sai pelo número de botões (Whaileys), numa fila com intervalo aleatório.
const sent: { to: string; card: any; at: number }[] = [];
vi.mock('../evoButtons', () => ({
    evoButtonsEnabled: () => process.env.TEST_EVOLUTION !== 'off',
    evoButtonsInstanceKey: () => 'evo:teste',
    evoButtonsSend: vi.fn(async (to: string, card: any) => { sent.push({ to, card, at: Date.now() }); return { messageId: `m${sent.length}` }; }),
}));
const recorded: any[] = [];
const posts: any[] = [];
vi.mock('../inbox', () => ({ ingestMessage: vi.fn(async () => {}), recordOutgoing: vi.fn(async (p: any) => { recorded.push(p); }) }));
vi.mock('axios', () => ({ default: { post: vi.fn(async (url: string, body: any) => { posts.push({ url, body }); if (body.text === 'falha') throw new Error('timeout'); return { data: { key: { id: 'e1' } } }; }) } }));

import { sendWhatsAppMessage, sendWhatsAppMedia, sendViaEvolution, normalizePhoneBR, __resetSendQueue } from '../whatsapp';

describe('envio de WhatsApp pelo número de botões', () => {
    beforeEach(() => {
        sent.length = 0; __resetSendQueue();
        process.env.WA_SEND_MIN_GAP_MS = '40'; process.env.WA_SEND_MAX_GAP_MS = '60';
        delete process.env.TEST_EVOLUTION;
    });
    afterEach(() => { delete process.env.WA_SEND_MIN_GAP_MS; delete process.env.WA_SEND_MAX_GAP_MS; });

    it('normaliza telefone BR e envia pela Evolution', async () => {
        expect(normalizePhoneBR('(11) 98757-7050')).toBe('5511987577050');
        expect(await sendWhatsAppMessage('(11) 98757-7050', 'oi')).toBe(true);
        expect(sent).toEqual([expect.objectContaining({ to: '5511987577050', card: { text: 'oi' } })]);
    });

    it('rajada vira fila espaçada (intervalo mínimo entre envios)', async () => {
        await Promise.all([1, 2, 3].map(i => sendWhatsAppMessage(`1198757705${i}`, `msg ${i}`)));
        expect(sent.map(s => s.card.text)).toEqual(['msg 1', 'msg 2', 'msg 3']);
        for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(35);
    });

    it('relógio que volta um dia não prende a fila', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86400000 });
        try { await sendWhatsAppMessage('11987577050', 'antes'); } finally { vi.useRealTimers(); }
        const t = Date.now(); await sendWhatsAppMessage('11987577050', 'depois'); expect(Date.now() - t).toBeLessThan(2000);
    }, 5000);

    it('envia botões (até 3) junto com o texto', async () => {
        await sendWhatsAppMessage('11987577050', 'Escolha', { buttons: [1, 2, 3, 4].map(i => ({ id: `b${i}`, title: `Op ${i}` })) });
        expect(sent[0].card.buttons).toHaveLength(3);
    });

    it('sem Evolution configurada ou número inválido: não envia e não lança', async () => {
        process.env.TEST_EVOLUTION = 'off';
        expect(await sendWhatsAppMessage('11987577050', 'oi')).toBe(false);
        delete process.env.TEST_EVOLUTION;
        expect(await sendWhatsAppMessage('123', 'oi')).toBe(false);
        expect(sent).toHaveLength(0);
    });

    it('mídia vira legenda + link; arquivo sem URL pública não é enviado', async () => {
        expect(await sendWhatsAppMedia('11987577050', 'https://x.com/comprovante.pdf', 'Seu comprovante')).toBe(true);
        expect(sent[0].card.text).toBe('Seu comprovante\n\n📄 Documento: https://x.com/comprovante.pdf');
        expect(await sendWhatsAppMedia('11987577050', 'data:image/png;base64,AAAA', 'x')).toBe(false);
        expect(sent).toHaveLength(1);
    });
});

describe('resposta pelo número principal (Evolution)', () => {
    const cfg = { apiUrl: 'http://evo.local/', apiKey: 'k', instanceName: 'Tubarao' };
    beforeEach(() => { sent.length = 0; posts.length = 0; recorded.length = 0; __resetSendQueue(); process.env.WA_SEND_MIN_GAP_MS = '0'; process.env.WA_SEND_MAX_GAP_MS = '0'; });
    it('envia pela instância principal e grava na Central', async () => {
        expect(await sendViaEvolution(cfg, '11961626897', 'olá')).toBe(true);
        expect(posts).toEqual([expect.objectContaining({ url: 'http://evo.local/message/sendText/Tubarao', body: expect.objectContaining({ number: '5511961626897', text: 'olá' }) })]);
        expect(recorded[0]).toMatchObject({ to: '5511961626897', origin: 'IA', response: { key: { id: 'e1' } } });
        expect(sent).toEqual([]);
    });
    it('falha não cai no Whaileys nem tenta de novo', async () => {
        expect(await sendViaEvolution(cfg, '11961626897', 'falha')).toBe(false);
        expect(posts).toHaveLength(1); expect(sent).toEqual([]); expect(recorded).toEqual([]);
    });
    it('rejeita configuração ou número inválido sem enviar', async () => {
        expect(await sendViaEvolution({ ...cfg, apiKey: '' }, '11961626897', 'x')).toBe(false);
        expect(await sendViaEvolution(cfg, '123', 'x')).toBe(false);
        expect(posts).toEqual([]);
    });
});
