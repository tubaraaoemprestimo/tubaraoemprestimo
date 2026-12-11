import express, { Router, Request, Response } from 'express';
import { prisma } from '../services/prisma';
import { authenticate, requireAdmin } from '../middleware/auth';
import { signInfo, signSubmit, SignError } from '../services/waBot';
import { evoButtonsConnect, evoButtonsEnabled, evoButtonsInstance, evoButtonsLogout, evoButtonsStatus } from '../services/evoButtons';
export const whaileysGone = (_req: Request,res: Response) => { res.status(410).json({error:'Canal desativado. Use Evolution V2.'}); };
export const buttonsAdminRouter = Router();
buttonsAdminRouter.use(authenticate,requireAdmin);
buttonsAdminRouter.post('/engine',whaileysGone);
buttonsAdminRouter.use((req,res,next)=>{if(req.body?.engine && req.body.engine!=='evolution'){whaileysGone(req,res);return;} next();});
buttonsAdminRouter.get('/status',async (_req,res)=>{res.set('Cache-Control','no-store'); if(!evoButtonsEnabled()){res.json({enabled:false});return;}try {const s=await evoButtonsStatus();res.json({enabled:true,state:s.state,instance:evoButtonsInstance(),connected:s.me?.id?'***'+s.me.id.split('@')[0].split(':')[0].slice(-4):null});} catch {res.status(503).json({error:'Evolution indisponível'});}});
buttonsAdminRouter.post('/connect',async(req,res)=>{ const phone=req.body?.phone;if(typeof phone!=='string'||!/^55\d{10,11}$/.test(phone)){res.status(400).json({error:'Informe o número com 55 + DDD para gerar o código e o QR Code.'});return;}try{const s=await evoButtonsConnect(phone);res.set('Cache-Control','no-store').json({state:s.state,qr:s.qr,pairingCode:s.pairingCode});}catch(e:any){res.status(e?.message==='Pareamento em andamento'?409:503).json({error:'Pareamento indisponível'});}});
buttonsAdminRouter.post('/disconnect',async(_req,res)=>{try{await evoButtonsLogout();res.json({ok:true});}catch{res.sendStatus(503);}});

/**
 * Página pública de assinatura (link enviado no WhatsApp). O token de uso único é a única credencial.
 * ponytail: limite de tentativas em memória por IP (1 processo PM2); com cluster, mover para o banco.
 */
export const signRouter = Router();
const hits = new Map<string, { n: number; at: number }>();
function limited(ip: string, max = 30) {
    const now = Date.now(), h = hits.get(ip);
    if (!h || now - h.at > 10 * 60000) { hits.set(ip, { n: 1, at: now }); if (hits.size > 5000) hits.clear(); return false; }
    return ++h.n > max;
}
const ipOf = (req: Request) => String(req.get('cf-connecting-ip') || req.socket.remoteAddress || '');
const signFail = (res: Response, e: any) => {
    if (e instanceof SignError) { res.status(e.status).json({ error: e.message }); return; }
    console.error('[WaBot] assinatura:', e?.message);
    res.status(500).json({ error: 'Não foi possível concluir. Tente de novo.' });
};
signRouter.get('/:token', async (req, res) => {
    if (limited(ipOf(req))) { res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }); return; }
    try { res.json(await signInfo(req.params.token)); } catch (e) { signFail(res, e); }
});
signRouter.post('/:token', express.json({ limit: '15mb' }), async (req, res) => {
    if (limited(ipOf(req), 10)) { res.status(429).json({ error: 'Muitas tentativas. Aguarde alguns minutos.' }); return; }
    try { res.json(await signSubmit(req.params.token, req.body, { ip: ipOf(req), ua: String(req.get('user-agent') || '') })); } catch (e) { signFail(res, e); }
});

// ───────── Números autorizados como admin no WhatsApp de botões ─────────
const adminPhone = (v: unknown) => { const d = String(v || '').replace(/\D/g, ''); return /^55\d{10,11}$/.test(d) ? d : null; };
buttonsAdminRouter.get('/admins', async (_req, res) => {
    const rows = await prisma.waAdminPhone.findMany({ orderBy: { createdAt: 'asc' } });
    const users = await prisma.user.findMany({ where: { id: { in: rows.map(r => r.userId) } }, select: { id: true, name: true, email: true } });
    res.json({ items: rows.map(r => ({ phone: r.phone, label: r.label, active: r.active, hasPin: !!r.pinHash, locked: !!(r.lockedUntil && r.lockedUntil > new Date()), user: users.find(u => u.id === r.userId) || null, createdAt: r.createdAt })) });
});
buttonsAdminRouter.post('/admins', async (req, res) => {
    const phone = adminPhone(req.body?.phone);
    if (!phone) { res.status(400).json({ error: 'Número inválido: use 55 + DDD + número' }); return; }
    const userId = typeof req.body?.userId === 'string' ? req.body.userId : req.user!.id;
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
    if (u?.role !== 'ADMIN') { res.status(400).json({ error: 'O usuário vinculado precisa ser administrador' }); return; }
    const label = typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 60) : null;
    // Novo cadastro sempre sem PIN: o dono do número cria o PIN no primeiro acesso.
    await prisma.waAdminPhone.upsert({ where: { phone }, update: { userId, label, active: true, pinHash: null, pinTries: 0, lockedUntil: null, sessionUntil: null }, create: { phone, userId, label, createdBy: req.user!.id } });
    await prisma.auditLog.create({ data: { userId: req.user!.id, userName: req.user!.name, action: 'WA_ADMIN_PHONE_ADDED', entity: 'WA_ADMIN', entityId: phone.slice(-4), details: label || '' } }).catch(() => {});
    res.json({ ok: true });
});
buttonsAdminRouter.post('/admins/:phone/reset-pin', async (req, res) => {
    const phone = adminPhone(req.params.phone);
    if (!phone) { res.sendStatus(400); return; }
    await prisma.waAdminPhone.update({ where: { phone }, data: { pinHash: null, pinTries: 0, lockedUntil: null, sessionUntil: null } }).catch(() => null);
    await prisma.auditLog.create({ data: { userId: req.user!.id, userName: req.user!.name, action: 'WA_ADMIN_PIN_RESET', entity: 'WA_ADMIN', entityId: phone.slice(-4), details: '' } }).catch(() => {});
    res.json({ ok: true });
});
buttonsAdminRouter.delete('/admins/:phone', async (req, res) => {
    const phone = adminPhone(req.params.phone);
    if (!phone) { res.sendStatus(400); return; }
    await prisma.waAdminPhone.delete({ where: { phone } }).catch(() => null);
    await prisma.waBotSession.update({ where: { phone }, data: { step: 'MENU', data: {}, options: [] } }).catch(() => null);
    await prisma.auditLog.create({ data: { userId: req.user!.id, userName: req.user!.name, action: 'WA_ADMIN_PHONE_REMOVED', entity: 'WA_ADMIN', entityId: phone.slice(-4), details: '' } }).catch(() => {});
    res.json({ ok: true });
});
