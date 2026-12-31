import { podeUsarCadastro } from '../services/vinculo';
import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { prisma } from '../services/prisma';
import { assinar, chaveDe, conferirLink, leituraPrivada, lerArquivo, podeLer } from '../services/documentosPrivados';

export const arquivosRouter = Router();
arquivosRouter.use((_req, res, next) => { if (!leituraPrivada()) { res.status(404).json({ error: 'Rota não encontrada' }); return; } res.set({ 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' }); next(); });

/** A tela ficou aberta e o link venceu: confere o acesso de novo e devolve outro. */
arquivosRouter.post('/-/renovar', authenticate, async (req, res) => {
    const chave = chaveDe(req.body?.url);
    if (!chave || !(await podeLer(req.user!, chave))) { res.status(404).json({ error: 'Arquivo não encontrado' }); return; }
    res.json({ url: assinar(chave, req.user!.id) });
});

/** Contrato aberto pelo link estável da mensagem. */
arquivosRouter.get('/-/contrato/:id', authenticate, async (req, res) => {
    const p = await prisma.loanRequest.findUnique({ where: { id: String(req.params.id) }, select: { userId: true, contractPdfUrl: true, customerId: true } });
    const meu = p && (req.user!.role === 'ADMIN' || p.userId === req.user!.id || await podeUsarCadastro(req, p.customerId)), chave = meu ? chaveDe(p.contractPdfUrl) : null;
    if (!chave || !(await podeLer(req.user!, chave))) { res.status(404).json({ error: 'Contrato não encontrado nesta conta' }); return; }
    res.json({ url: assinar(chave, req.user!.id) });
});

const SEGURO = /^(image\/(jpeg|png|gif|webp|heic|heif)|video\/(mp4|webm|quicktime|3gpp)|application\/pdf)$/;
arquivosRouter.get(/^\/([\w./-]+)$/, async (req, res) => {
    const chave = String((req.params as any)[0]), u = String(req.query.u || ''), link = conferirLink(chave, u, String(req.query.e || ''), String(req.query.s || ''));
    if (link !== 'ok') { res.status(link === 'vencido' ? 410 : 403).type('text/plain; charset=utf-8').send(link === 'vencido' ? 'Este link venceu. Volte ao aplicativo e abra o documento de novo.' : 'Acesso negado.'); return; }
    try {
        const user = await prisma.user.findUnique({ where: { id: u }, select: { id: true, role: true } }); // a pessoa pode ter perdido o acesso depois do link
        if (!user || !(await podeLer(user, chave))) { res.status(403).type('text/plain; charset=utf-8').send('Acesso negado.'); return; }
        const a = await lerArquivo(chave, req.headers.range); if (!a) { res.status(404).type('text/plain; charset=utf-8').send('Arquivo não encontrado.'); return; }
        const seguro = SEGURO.test(a.tipo);
        res.status(a.faixa ? 206 : 200).set({ 'Content-Type': seguro ? a.tipo : 'application/octet-stream', 'Content-Disposition': `${seguro ? 'inline' : 'attachment'}; filename="${chave.split('/').pop()}"`, 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', ...(a.tamanho != null ? { 'Content-Length': String(a.tamanho) } : {}), ...(a.faixa ? { 'Content-Range': a.faixa } : {}) });
        a.corpo.on('error', () => res.destroy()); res.on('close', () => a.corpo.destroy()); a.corpo.pipe(res);
    } catch (e: any) { console.error('[Arquivos] falha ao ler:', e?.name || 'erro'); if (!res.headersSent) res.status(502).type('text/plain; charset=utf-8').send('Não foi possível abrir agora.'); }
});
