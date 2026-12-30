import { Request, Response } from 'express';
import { prisma } from './prisma';

/** O pedido traz uma posição utilizável? */
export function temLocalizacao(body: any): boolean {
    const lat = Number(body?.latitude), lng = Number(body?.longitude);
    return body?.latitude != null && body?.longitude != null && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}
export const exigeLocalizacao = () => process.env.LOGIN_REQUIRE_LOCATION !== 'false';

/**
 * 📍 Localização obrigatória no login de clientes.
 *
 * Cliente sem GPS válido não recebe sessão. Admin não é afetado.
 * Desligar só em emergência com LOGIN_REQUIRE_LOCATION=false no .env.
 *
 * Retorna true se pode seguir; se bloqueou, já respondeu 403 (code LOCATION_REQUIRED).
 * Quando passa, grava LOGIN_LOCATION com as coordenadas conferidas no servidor
 * (o app continua gravando LOGIN_SUCCESS; este evento garante o GPS mesmo se o app falhar).
 */
export async function enforceLoginLocation(
    req: Request,
    res: Response,
    user: { id: string; role?: string | null },
    method: 'PASSWORD' | 'BIOMETRIC' | 'GOOGLE',
): Promise<boolean> {
    const isClient = (user.role || '').toUpperCase() === 'CLIENT';
    if (!isClient) return true;

    const body = req.body || {};
    const lat = Number(body.latitude);
    const lng = Number(body.longitude);
    const accuracy = Number(body.accuracy);
    const valid = temLocalizacao(body);

    const ip = String(req.headers['cf-connecting-ip'] || req.ip || '');
    const userAgent = (req.headers['user-agent'] as string) || null;
    const required = exigeLocalizacao();

    if (!valid && required) {
        prisma.riskEvent.create({
            data: {
                userId: user.id,
                eventType: 'LOGIN_BLOCKED_NO_LOCATION',
                riskLevel: 'MEDIUM',
                details: { method, reason: typeof body.locationError === 'string' ? body.locationError.slice(0, 40) : 'missing_coordinates' },
                ipAddress: ip,
                userAgent,
            },
        }).catch(() => { /* não impede a resposta */ });

        res.status(403).json({
            error: 'Para entrar, ligue a Localização (GPS) do celular e permita a localização para o app.',
            code: 'LOCATION_REQUIRED',
        });
        return false;
    }

    if (valid) {
        prisma.riskEvent.create({
            data: {
                userId: user.id,
                eventType: 'LOGIN_LOCATION',
                details: { method, source: 'server', accuracy: Number.isFinite(accuracy) ? Math.round(accuracy) : null },
                ipAddress: ip,
                userAgent,
                latitude: lat,
                longitude: lng,
            },
        }).catch(() => { /* não impede o login */ });
    }
    return true;
}
