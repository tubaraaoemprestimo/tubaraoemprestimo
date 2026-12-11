import {describe,it,expect} from 'vitest';
import {parseIncoming,numbered} from '../waCard';
import {whaileysGone} from '../../routes/waButtons';
describe('Canal antigo desativado e cartões Evolution',()=>{
    it('webhook antigo retorna 410 sem ler o corpo',()=>{let status;whaileysGone(null as any,{status:(n:number)=>{status=n;return {json:()=>{}}}} as any);expect(status).toBe(410)});
    const opts = [{ id: 'svc:LOAN', title: '💰 Empréstimo' }, { id: 'svc:PHONE', title: '📱 Celular' }];

    it('clique, número e palavra levam à mesma opção', () => {
        expect(parseIncoming({ buttonsResponseMessage: { selectedButtonId: 'svc:PHONE' } }, opts)).toEqual({ kind: 'action', id: 'svc:PHONE' });
        expect(parseIncoming({ listResponseMessage: { singleSelectReply: { selectedRowId: 'svc:LOAN' } } }, opts)).toEqual({ kind: 'action', id: 'svc:LOAN' });
        expect(parseIncoming({ interactiveResponseMessage: { nativeFlowResponseMessage: { paramsJson: '{"id":"svc:LOAN"}' } } }, opts)).toEqual({ kind: 'action', id: 'svc:LOAN' });
        expect(parseIncoming({ conversation: '2' }, opts)).toEqual({ kind: 'action', id: 'svc:PHONE' });
        expect(parseIncoming({ conversation: 'emprestimo' }, opts)).toEqual({ kind: 'action', id: 'svc:LOAN' });
        expect(parseIncoming({ conversation: '9' }, opts)).toEqual({ kind: 'text', text: '9' });
    });

    it('mídia e mensagem vazia', () => {
        expect(parseIncoming({ imageMessage: { mimetype: 'image/jpeg' } })).toMatchObject({ kind: 'media', media: 'image' });
        expect(parseIncoming({ ephemeralMessage: { message: { videoMessage: { mimetype: 'video/mp4' } } } })).toMatchObject({ kind: 'media', media: 'video' });
        expect(parseIncoming({ conversation: '   ' })).toEqual({ kind: 'ignored' });
        expect(parseIncoming(null)).toEqual({ kind: 'ignored' });
    });

    it('texto numerado de reserva', () => {
        expect(numbered('Escolha:', opts)).toBe('Escolha:\n\n1. 💰 Empréstimo\n2. 📱 Celular');
    });
});
