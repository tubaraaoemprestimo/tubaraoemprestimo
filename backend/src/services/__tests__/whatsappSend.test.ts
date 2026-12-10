import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Todo envio do sistema sai pelo número de botões (Whaileys), numa fila com intervalo aleatório.
const sent: { to: string; card: any; at: number }[] = [];
vi.mock('../whaileys', () => ({
    whaileysEnabled: () => process.env.TEST_WHAILEYS !== 'off',
    whaileysInstanceKey: () => 'whaileys:teste',
    whaileysSend: vi.fn(async (to: string, card: any) => { sent.push({ to, card, at: Date.now() }); return { messageId: `m${sent.length}` }; }),
}));
vi.mock('../inbox', () => ({ ingestMessage: vi.fn(async () => {}) }));

import { sendWhatsAppMessage, sendWhatsAppMedia, normalizePhoneBR, __resetSendQueue } from '../whatsapp';

describe('envio de WhatsApp pelo número de botões', () => {
    beforeEach(() => {
        sent.length = 0; __resetSendQueue();
        process.env.WA_SEND_MIN_GAP_MS = '40'; process.env.WA_SEND_MAX_GAP_MS = '60';
        delete process.env.TEST_WHAILEYS;
    });
    afterEach(() => { delete process.env.WA_SEND_MIN_GAP_MS; delete process.env.WA_SEND_MAX_GAP_MS; });

    it('normaliza telefone BR e envia pelo Whaileys', async () => {
        expect(normalizePhoneBR('(11) 98757-7050')).toBe('5511987577050');
        expect(await sendWhatsAppMessage('(11) 98757-7050', 'oi')).toBe(true);
        expect(sent).toEqual([expect.objectContaining({ to: '5511987577050', card: { text: 'oi' } })]);
    });

    it('rajada vira fila espaçada (intervalo mínimo entre envios)', async () => {
        await Promise.all([1, 2, 3].map(i => sendWhatsAppMessage(`1198757705${i}`, `msg ${i}`)));
        expect(sent.map(s => s.card.text)).toEqual(['msg 1', 'msg 2', 'msg 3']);
        for (let i = 1; i < sent.length; i++) expect(sent[i].at - sent[i - 1].at).toBeGreaterThanOrEqual(35);
    });

    it('envia botões (até 3) junto com o texto', async () => {
        await sendWhatsAppMessage('11987577050', 'Escolha', { buttons: [1, 2, 3, 4].map(i => ({ id: `b${i}`, title: `Op ${i}` })) });
        expect(sent[0].card.buttons).toHaveLength(3);
    });

    it('sem Whaileys configurado ou número inválido: não envia e não lança', async () => {
        process.env.TEST_WHAILEYS = 'off';
        expect(await sendWhatsAppMessage('11987577050', 'oi')).toBe(false);
        delete process.env.TEST_WHAILEYS;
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
