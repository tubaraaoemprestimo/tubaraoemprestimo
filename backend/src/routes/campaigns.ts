import { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { publicar } from '../services/documentosPrivados';
import { ErroOperacao } from '../services/operacao360/erro';
import { detalhar, disparar, listarEnvios, parar, previa } from '../services/campanhas';

export const campaignsRouter = Router();
campaignsRouter.use(authenticate);

// ============ ROUTES ============

// GET /api/campaigns - Listar
campaignsRouter.get('/', requireAdmin, async (_req: Request, res: Response) => {
    try {
        const campaigns = await prisma.campaign.findMany({ orderBy: { priority: 'desc' } });
        res.json(campaigns);
    } catch { res.status(500).json({ error: 'Erro' }); }
});

// GET /api/campaigns/active - Listar ativas (para o Cliente)
// IMPORTANTE: Esta rota deve vir ANTES de /:id para não conflitar
campaignsRouter.get('/active', async (_req: Request, res: Response) => {
    try {
        const now = new Date();
        const campaigns = await prisma.campaign.findMany({
            where: {
                active: true,
                startDate: { lte: now },
                endDate: { gte: now }
            },
            orderBy: { priority: 'desc' },
            take: 3
        });
        res.json(campaigns);
    } catch { res.status(500).json({ error: 'Erro' }); }
});

// POST /api/campaigns - Criar. Com id no corpo, ou em PUT /:id, atualiza.
const lerData = (v: unknown, rotulo: string) => { const d = new Date(String(v || '')); if (isNaN(+d)) throw new ErroOperacao(422, 'DATA_INVALIDA', `Informe a data de ${rotulo}.`); return d; };
const lerCampanha = async (b: any) => {
    const title = String(b?.title || '').trim(), link = String(b?.link || '').trim(), startDate = lerData(b?.startDate, 'início'), endDate = lerData(b?.endDate, 'término');
    if (!title || title.length > 160) throw new ErroOperacao(422, 'TITULO_INVALIDO', 'Informe o título da campanha.');
    if (link && !/^(https:\/\/|\/)/i.test(link)) throw new ErroOperacao(422, 'LINK_INVALIDO', 'O link precisa começar com https:// ou com uma rota do aplicativo.');
    if (+endDate < +startDate) throw new ErroOperacao(422, 'DATA_INVALIDA', 'O término não pode ser antes do início.');
    return { title, description: String(b?.description || '').slice(0, 3000), imageUrl: (await publicar(b?.imageUrl)) || null, link: link || null, frequency: b?.frequency || 'ONCE', priority: Math.trunc(Number(b?.priority)) || 0, startDate, endDate, ...(typeof b?.active === 'boolean' ? { active: b.active } : {}) };
};
const responde = (f: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
    try { const r = await f(req); res.set('Cache-Control', 'private, no-store'); res.status(status).json(r); }
    catch (e: any) {
        if (e instanceof ErroOperacao) { res.status(e.status).json({ error: e.message, codigo: e.codigo, ...e.extra }); return; }
        if (e?.code === 'P2025') { res.status(404).json({ error: 'Campanha não encontrada', codigo: 'ITEM_NAO_ENCONTRADO' }); return; }
        console.error('[Campanhas]', req.method, req.route?.path, e?.code || e?.name);
        res.status(500).json({ error: 'Não foi possível concluir agora. Confira os envios antes de tentar de novo.', codigo: 'INDISPONIVEL' });
    }
};
campaignsRouter.post('/', requireAdmin, responde(async req => {
    const id = req.body?.id ? String(req.body.id) : null, dados = await lerCampanha(req.body), c = id ? await prisma.campaign.update({ where: { id }, data: dados }) : await prisma.campaign.create({ data: { active: true, ...dados } });
    return { success: true, id: c.id };
}));
campaignsRouter.put('/:id', requireAdmin, responde(async req => ({ success: true, id: (await prisma.campaign.update({ where: { id: String(req.params.id) }, data: await lerCampanha(req.body) })).id })));

// DELETE /api/campaigns/:id - Deletar
campaignsRouter.delete('/:id', requireAdmin, async (req: Request, res: Response) => {
    try {
        await prisma.campaign.delete({ where: { id: req.params.id as string } });
        res.json({ success: true });
    } catch { res.status(500).json({ error: 'Erro' }); }
});

// ============ DISPARO ============
// Regras, público, canais e retomada em services/campanhas. A prévia só consulta; o envio exige confirmação e uma chave por toque.
campaignsRouter.post('/previa', requireAdmin, responde(req => previa(req.body)));
campaignsRouter.post('/send', requireAdmin, responde(req => disparar(req.user!, req.body), 202));
campaignsRouter.get('/envios', requireAdmin, responde(async () => ({ itens: await listarEnvios() })));
campaignsRouter.get('/envios/:id', requireAdmin, responde(async req => ({ envio: await detalhar(String(req.params.id)) })));
campaignsRouter.post('/envios/:id/parar', requireAdmin, responde(async req => ({ envio: await parar(req.user!, String(req.params.id)) })));
