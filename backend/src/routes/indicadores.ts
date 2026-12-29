import { Router, type Request, type Response } from 'express';
import { authenticate, requireAdmin } from '../middleware/auth';
import { detalhar, evento, Pedido, ranking, resumos, serie } from '../services/indicadores/consulta';
import { PeriodoInvalido } from '../services/indicadores/periodo';

/** Indicadores do painel. Só leitura e só administração; nenhuma rota aqui muda dado. */
export const indicadoresRouter = Router();
indicadoresRouter.use(authenticate, requireAdmin, (_q, r, n) => { r.set('Cache-Control', 'private, no-store'); n(); });

const responder = (f: (q: Request) => Promise<unknown>) => async (q: Request, r: Response) => {
    try { r.json(await f(q)); }
    catch (e: any) {
        if (e instanceof Pedido || e instanceof PeriodoInvalido) { r.status((e as Pedido).status || 400).json({ error: e.message }); return; }
        console.error('[Indicadores]', e?.code || '', String(e?.message || '').split('\n').pop());
        r.status(503).json({ error: 'Não foi possível calcular agora. O número não foi zerado: tente de novo.' });
    }
};
indicadoresRouter.get('/', responder(q => resumos(q.query.ids, q.query)));
indicadoresRouter.get('/serie', responder(q => serie(q.query.ids, q.query)));
indicadoresRouter.get('/ranking', responder(q => ranking(q.query.tipo)));
indicadoresRouter.get('/evento/:familia/:id', responder(q => evento(q.params.familia, String(q.params.id))));
indicadoresRouter.get('/:id', responder(q => detalhar(String(q.params.id), q.query)));
