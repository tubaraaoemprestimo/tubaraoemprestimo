import { NextFunction, Request, Response, Router } from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth';
import { allowRequest } from '../services/passwordReset';
import { enviarImagem, FotoErro, lerFoto, LIMITE_BYTES, refDoUsuario, removerFoto, responderErro, salvarFoto, tamanhoDe } from '../services/fotoPerfil';

/** /api/auth/foto — a foto de quem está na sessão. O dono nunca vem do pedido. */
export const fotoPerfilRouter = Router();
fotoPerfilRouter.use(authenticate);

const receber = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_BYTES, files: 1, fields: 2 } }).single('foto');
const umaFoto = (req: Request, res: Response, next: NextFunction) => receber(req, res, (e: any) => { if (e) responderErro(res, new FotoErro(e.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'TAMANHO', e.code === 'LIMIT_FILE_SIZE' ? 'A foto precisa ter até 8 MB.' : 'Envio inválido.')); else next(); });
const limite = (req: Request, res: Response, next: NextFunction) => { if (allowRequest(`foto:${req.user!.id}`, 20)) next(); else responderErro(res, new FotoErro(429, 'MUITAS_TENTATIVAS', 'Muitas trocas de foto. Aguarde 15 minutos.')); };

fotoPerfilRouter.get('/', async (req, res) => { try { enviarImagem(res, await lerFoto(await refDoUsuario(req.user!.id), tamanhoDe(req.query.t))); } catch (e) { responderErro(res, e); } });
fotoPerfilRouter.post('/', limite, umaFoto, async (req, res) => {
    try { if (!req.file) throw new FotoErro(400, 'VAZIO', 'Escolha uma foto.'); res.json({ foto: await salvarFoto(req.user!.id, req.file.buffer) }); } catch (e) { responderErro(res, e); }
});
fotoPerfilRouter.delete('/', limite, async (req, res) => { try { await removerFoto(req.user!.id); res.json({ foto: null }); } catch (e) { responderErro(res, e); } });
