import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { prisma } from '../services/prisma';
import { acompanharAcao, registrarRecusa } from '../services/trilhaAdministrativa';

export interface AuthUser {
    id: string;
    email: string;
    name: string;
    role: string;
    isAdmin?: boolean;
}

// Extend Express Request
declare global {
    namespace Express {
        interface Request {
            user?: AuthUser;
        }
    }
}

/**
 * Middleware de autenticação JWT
 * Verifica o token no header Authorization: Bearer <token>
 */
export const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const authHeader = req.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            res.status(401).json({ error: 'Token não fornecido' });
            return;
        }

        const token = authHeader.split(' ')[1];
        const secret = process.env.JWT_SECRET || 'default-secret';

        const decoded = jwt.verify(token, secret) as AuthUser;

        // Verifica se o usuário ainda existe
        const user = await prisma.user.findUnique({
            where: { id: decoded.id },
            select: { id: true, email: true, name: true, role: true }
        });

        if (!user) {
            res.status(401).json({ error: 'Usuário não encontrado' });
            return;
        }

        req.user = { ...user, isAdmin: user.role === 'ADMIN' };
        next();
    } catch (error: any) {
        if (error.name === 'TokenExpiredError') {
            res.status(401).json({ error: 'Token expirado', code: 'TOKEN_EXPIRED' });
            return;
        }
        res.status(401).json({ error: 'Token inválido' });
    }
};

/**
 * Middleware que exige role de ADMIN
 */
export const requireAdmin = (req: Request, res: Response, next: NextFunction): void => {
    console.log('[Auth] requireAdmin - user:', req.user ? `${req.user.id} (${req.user.role})` : 'null');
    if (!req.user || req.user.role !== 'ADMIN') {
        console.log('[Auth] Acesso negado - user não é ADMIN');
        registrarRecusa(req, 'exige administrador');
        res.status(403).json({ error: 'Acesso negado. Apenas administradores.' });
        return;
    }
    acompanharAcao(req, res);
    next();
};

/** Dono do dado ou administração. A identidade vem da sessão; o que vier no pedido só diz de quem é o dado. */
export const podeUsar = (req: Request, userId: unknown): boolean => !!req.user && (req.user.role === 'ADMIN' || (typeof userId === 'string' && !!userId && userId === req.user.id));

export const negar = (req: Request, res: Response, motivo = 'dado de outra pessoa'): void => { registrarRecusa(req, motivo); res.status(403).json({ error: 'Acesso negado.' }); };

/**
 * Middleware opcional de autenticação (não bloqueia se não tiver token)
 */
export const optionalAuth = async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
        const authHeader = req.headers.authorization;
        if (authHeader && authHeader.startsWith('Bearer ')) {
            const token = authHeader.split(' ')[1];
            const secret = process.env.JWT_SECRET || 'default-secret';
            const decoded = jwt.verify(token, secret) as AuthUser;
            const user = await prisma.user.findUnique({
                where: { id: decoded.id },
                select: { id: true, email: true, name: true, role: true }
            });
            if (user) req.user = user;
        }
    } catch {
        // Ignora erro — auth é opcional
    }
    next();
};

/**
 * Gera Access Token JWT
 */
export function generateAccessToken(user: AuthUser): string {
    return jwt.sign(
        { id: user.id, email: user.email, name: user.name, role: user.role },
        process.env.JWT_SECRET || 'default-secret',
        { expiresIn: (process.env.JWT_EXPIRES_IN || '7d') as any }
    );
}

/**
 * Gera Refresh Token JWT
 */
export function generateRefreshToken(user: AuthUser): string {
    return jwt.sign(
        { id: user.id },
        process.env.JWT_REFRESH_SECRET || 'default-refresh-secret',
        { expiresIn: (process.env.JWT_REFRESH_EXPIRES_IN || '30d') as any }
    );
}
