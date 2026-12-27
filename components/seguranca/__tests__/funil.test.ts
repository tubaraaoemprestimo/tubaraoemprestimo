// Os eventos do funil iam para o endereço do WhatsApp, que responde 404. Agora vão para a API do sistema, e clique não vira receita.
import test from 'node:test';
import assert from 'node:assert/strict';

test('evento do funil vai para a API do sistema; clique em comprar conta como interesse, não como compra', () => {
    const idas: [string, any][] = []; Object.assign(globalThis, { window: { location: { hostname: 'www.tubaraoemprestimo.com.br' } }, fetch: async (u: string, o: any) => { idas.push([u, JSON.parse(o.body)]); return {}; } });
    const { track, trackPurchase } = require('../../../pages/funil/funnelTracker');
    track({ sessionId: 's', step: 1, eventType: 'STEP_VIEW' }); trackPurchase({ sessionId: 's', step: 1, productName: 'x', amount: 497 });
    assert.deepEqual(idas, [['https://app-api.tubaraoemprestimo.com.br/api/funil/track', { sessionId: 's', step: 1, eventType: 'STEP_VIEW' }], ['https://app-api.tubaraoemprestimo.com.br/api/funil/track', { sessionId: 's', step: 1, eventType: 'CLICK_YES', metadata: { productName: 'x', amount: 497 } }]]);
});
