import test from 'node:test';
import assert from 'node:assert/strict';
import { contrast, FALLBACK, pickAccent } from '../accent';
import { allowedArea, pickContext, ROUTE_CONTEXT } from '../context';
import { eligibleSteps, IDLE, visitReducer, type VisitState } from '../engine';
import { isNarrow, layoutStep, MARGIN, type Box } from '../position';
import { accountKey, parsePrefs, storageKey } from '../storage';
import type { TourGuide } from '../types';

const steps = ['a', 'b', 'c'].map(id => ({ id, title: id, text: id }));
const begin = (from?: string, list = steps): VisitState =>
  visitReducer(visitReducer(IDLE, { type: 'PREPARE', guideId: 'g', context: 'x' }), { type: 'START', steps: list, from });

test('visita percorre, volta e só conclui no último passo', () => {
  let s = begin();
  assert.equal(s.phase, 'active');
  assert.equal(visitReducer(s, { type: 'BACK' }), s, 'voltar no primeiro não faz nada');
  assert.equal(visitReducer(s, { type: 'FINISH' }).phase, 'active', 'concluir antes do fim é ignorado');
  s = visitReducer(visitReducer(s, { type: 'NEXT' }), { type: 'NEXT' });
  assert.equal(s.index, 2);
  assert.equal(visitReducer(s, { type: 'NEXT' }), s, 'próximo no fim não conclui sozinho');
  assert.equal(visitReducer(s, { type: 'BACK' }).index, 1);
  assert.equal(visitReducer(s, { type: 'FINISH' }).phase, 'done');
});

test('pausar, pular e reiniciar são estados distintos', () => {
  const s = visitReducer(begin(), { type: 'NEXT' });
  assert.equal(visitReducer(s, { type: 'PAUSE' }).phase, 'paused');
  assert.equal(visitReducer(s, { type: 'SKIP' }).phase, 'skipped');
  assert.equal(visitReducer(visitReducer(s, { type: 'SKIP' }), { type: 'NEXT' }).phase, 'skipped', 'ação depois do fim é ignorada');
  assert.deepEqual(visitReducer(s, { type: 'RESET' }), IDLE);
});

test('retomar usa o passo salvo e cai no início quando ele não existe mais', () => {
  assert.equal(begin('b').index, 1);
  assert.equal(begin('sumiu').index, 0);
});

test('guia de passo único e guia sem passo elegível', () => {
  const one = begin(undefined, [steps[0]]);
  assert.equal(visitReducer(one, { type: 'FINISH' }).phase, 'done');
  assert.equal(begin(undefined, []).phase, 'unavailable');
  assert.equal(visitReducer(IDLE, { type: 'START', steps }).phase, 'idle', 'não inicia sem preparo');
});

test('alvo opcional ausente sai da sequência e o obrigatório vira explicação', () => {
  const guide = { steps: [
    { id: '1', title: '', text: '', target: 'tem', missing: 'omit' }, { id: '2', title: '', text: '', target: 'falta', missing: 'omit' },
    { id: '3', title: '', text: '', target: 'falta', required: true }, { id: '4', title: '', text: '' },
  ] } as unknown as TourGuide;
  assert.deepEqual(eligibleSteps(guide, t => t === 'tem').map(s => s.id), ['1', '3', '4']);
});

test('papel vem da sessão: cliente nunca recebe a área de administrador', () => {
  assert.equal(allowedArea('/admin/customers', 'CLIENT'), null);
  assert.equal(allowedArea('/admin/customers', undefined), null);
  assert.equal(allowedArea('/admin/customers', 'ADMIN'), 'admin');
  assert.equal(allowedArea('/client/dashboard', null), null);
  assert.equal(allowedArea('/client/dashboard', 'CLIENT'), 'cliente');
  assert.equal(allowedArea('/login', null), 'acesso');
  assert.equal(allowedArea('/funil', 'ADMIN'), null);
  for (const [route, r] of Object.entries(ROUTE_CONTEXT)) assert.equal(r.base.split('.')[0], r.area, route);
});

test('contexto usa o marcador mais específico da rota e ignora os de outra tela', () => {
  assert.equal(pickContext('/admin/ai-hub', ['admin.ia.conversations', 'admin.ia.conversations.lista']), 'admin.ia.conversations.lista');
  assert.equal(pickContext('/admin/ai-hub', ['admin.financeiro.overview']), 'admin.ia');
  assert.equal(pickContext('/client/contracts', ['cliente.contratos-falso']), 'cliente.contratos');
  assert.equal(pickContext('/funil', ['admin.ia']), null);
});

test('preferências corrompidas ou estranhas são descartadas sem erro', () => {
  assert.deepEqual(parsePrefs(null), { guides: {} });
  assert.deepEqual(parsePrefs('{oops'), { guides: {} });
  assert.deepEqual(parsePrefs('"texto"'), { guides: {} });
  assert.deepEqual(parsePrefs(JSON.stringify({ invite: { status: 'x', version: 1 }, guides: {
    ok: { status: 'paused', version: 1, step: 'a' }, ruim: { status: 'admin', version: 1 }, '<script>': { status: 'done', version: 1 },
    semversao: { status: 'done' }, passo: { status: 'paused', version: 2, step: 'usuario@exemplo.test' },
  } })), { guides: { ok: { status: 'paused', version: 1, step: 'a' }, passo: { status: 'paused', version: 2 } } });
});

test('chave de armazenamento separa contas e perfis sem expor o identificador', () => {
  const a = accountKey('conta-1')!, b = accountKey('conta-2')!;
  assert.notEqual(a, b);
  assert.equal(a, accountKey('conta-1'));
  assert.ok(!storageKey('cliente', a).includes('conta-1'));
  assert.notEqual(storageKey('cliente', a), storageKey('admin', a));
  assert.equal(accountKey(undefined), null);
  assert.equal(accountKey(''), null);
});

const inside = (view: Box, box: Box) => box.x >= view.x - 0.5 && box.y >= view.y - 0.5 && box.x + box.w <= view.x + view.w + 0.5 && box.y + box.h <= view.y + view.h + 0.5;
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('cartão fica na área visível e nunca cobre o destaque', () => {
  const sizes = [[320, 568], [360, 640], [390, 844], [430, 932], [768, 1024], [820, 390], [1024, 768], [1366, 768], [1440, 900]];
  let checked = 0;
  for (const [w, h] of sizes) {
    const view = { x: 0, y: 0, w, h };
    const card = isNarrow(view) ? { w, h: Math.min(260, h * 0.62) } : { w: 360, h: 240 };
    for (let x = -80; x < w; x += 90) for (let y = -80; y < h; y += 70) for (const [tw, th] of [[60, 44], [300, 120], [w, 90], [w - 40, h * 1.4]]) {
      const l = layoutStep({ x, y, w: tw, h: th }, card, view);
      const box = { x: l.card.x, y: l.card.y, ...card };
      assert.ok(inside(view, box), `cartão fora: ${w}x${h} ${l.placement}`);
      if (l.hole) {
        assert.ok(inside(view, l.hole), `destaque fora: ${w}x${h} ${l.placement}`);
        assert.ok(!overlap(box, l.hole), `sobreposição: ${w}x${h} ${l.placement} ${JSON.stringify(l)}`);
      }
      checked++;
    }
  }
  assert.ok(checked > 3000);
});

test('sem alvo, a explicação é central no desktop e painel inferior no celular', () => {
  assert.equal(layoutStep(null, { w: 360, h: 240 }, { x: 0, y: 0, w: 1366, h: 768 }).placement, 'center');
  const phone = layoutStep(null, { w: 390, h: 240 }, { x: 0, y: 0, w: 390, h: 844 });
  assert.deepEqual([phone.placement, phone.card.y, phone.hole], ['sheet-bottom', 604, null]);
  assert.ok(MARGIN >= 12);
});

test('cor configurada só é usada quando dá leitura no cartão', () => {
  assert.equal(pickAccent('#D4AF37').color, '#D4AF37');
  assert.equal(pickAccent('#64D6EE').color, '#64D6EE');
  for (const bad of ['#1a1a1a', '#000', '', 'inválida', '#2b0000']) assert.equal(pickAccent(bad).color, FALLBACK, bad);
  for (const c of ['#D4AF37', '#64D6EE', '#ffffff', '#1a1a1a']) {
    const a = pickAccent(c);
    assert.ok(contrast(a.color, a.ink) >= 4.5, c);
  }
});
