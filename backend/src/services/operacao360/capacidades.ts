import jwt from 'jsonwebtoken';
import type { AuthUser } from '../../middleware/auth';
import { segredo } from '../segredos';

/**
 * Chaves da Operação 360, no mesmo padrão das chaves de celulares: variável do servidor e só a
 * string exata "true" liga. Tudo desligado por padrão. A chave geral desliga todas as extensões.
 * Quem usa (fechado por padrão):
 *  - OPERACAO_360_PILOTO: ids de administradores separados por vírgula. Só eles. Vazio, ausente ou id que não existe = ninguém.
 *  - OPERACAO_360_TODOS: "true" abre para todos os administradores. Só vale com o piloto vazio: enquanto houver lista, vale a lista.
 */
export interface Capacidades { whatsapp: boolean; cliente: boolean; promessas: boolean; central: boolean }
type Env = Record<string, string | undefined>;
const NENHUMA: Capacidades = { whatsapp: false, cliente: false, promessas: false, central: false };

export function chaves(env: Env = process.env): Capacidades {
    const on = (k: string) => env[k] === 'true';
    if (!on('OPERACAO_360')) return NENHUMA;
    return { whatsapp: on('WHATSAPP_360'), cliente: on('CLIENTE_360_PAINEL'), promessas: on('PROMESSAS_PAGAMENTO'), central: on('CENTRAL_DO_DIA') };
}

export const noPiloto = (id: string, env: Env = process.env) => {
    const ids = (env.OPERACAO_360_PILOTO || '').split(',').map(s => s.trim()).filter(Boolean);
    return ids.length ? ids.includes(id) : env.OPERACAO_360_TODOS === 'true';
};

export function capacidadesDe(user: Pick<AuthUser, 'id' | 'role'> | undefined, env: Env = process.env): Capacidades {
    return user?.role === 'ADMIN' && noPiloto(user.id, env) ? chaves(env) : NENHUMA;
}

export const algumaLigada = (c: Capacidades) => c.whatsapp || c.cliente || c.promessas || c.central;

/**
 * Campo extra para a verificação de acesso que o painel já faz. Desligado: objeto vazio (resposta idêntica à anterior).
 * Serve só para a tela saber o que mostrar; cada rota confere sessão, perfil e chave de novo.
 */
export function capacidadesDaSessao(authorization: string | undefined): { operacao360?: Capacidades } {
    if (!algumaLigada(chaves()) || !authorization?.startsWith('Bearer ')) return {};
    try {
        const c = capacidadesDe(jwt.verify(authorization.slice(7), segredo('JWT_SECRET')) as AuthUser);
        return algumaLigada(c) ? { operacao360: c } : {};
    } catch { return {}; }
}
