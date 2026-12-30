import { prisma } from './prisma';
import { mascararEmail, PROVEDOR, temSenha } from './googleIdentidade';

/** Como o cliente entra, para a ficha administrativa. Só situação e datas: nada de identificador do Google, token ou senha. */
export async function acessoDoCliente(c: { userId: string | null; name: string; cpf: string; phone: string; isLegacy: boolean; activationStatus: string | null }) {
    const semCpf = !/^\d{11}$/.test(c.cpf), faltam = [semCpf && 'CPF', (c.phone || '').replace(/\D/g, '').length < 10 && 'telefone', !c.name?.trim() && 'nome'].filter(Boolean) as string[];
    if (!c.userId) return { conta: false, metodo: c.isLegacy ? 'Cadastro feito pela equipe' : 'Sem conta no aplicativo', google: null, senha: false, ultimoAcesso: null, completo: !faltam.length, faltam };
    const [u, g, e] = await Promise.all([
        prisma.user.findUnique({ where: { id: c.userId }, select: { password: true, createdAt: true } }),
        prisma.externalIdentity.findUnique({ where: { userId_provider: { userId: c.userId, provider: PROVEDOR } } }),
        prisma.riskEvent.findFirst({ where: { userId: c.userId, eventType: { in: ['LOGIN_LOCATION', 'LOGIN_SUCCESS'] } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    // Digitado no cadastro com Google e ainda não conferido por ninguém.
    const cpfInformado = semCpf && g?.declaredCpf ? `***.${g.declaredCpf.slice(3, 6)}.***-${g.declaredCpf.slice(9)}` : null, restam = cpfInformado ? faltam.filter(x => x !== 'CPF') : faltam;
    // Vínculo criado junto com a conta: o cadastro nasceu com o Google.
    const nasceuComGoogle = !!g && !!u && Math.abs(+g.createdAt - +u.createdAt) < 60000;
    return {
        conta: true, metodo: `${c.isLegacy ? 'Ativação de cliente antigo' : 'Cadastro no aplicativo'}, ${nasceuComGoogle ? 'com Google' : 'com senha'}`,
        google: g ? { email: mascararEmail(g.providerEmail), emailVerificado: true, desde: g.createdAt, ultimaEntrada: g.lastLoginAt } : null,
        senha: !!u && temSenha(u.password), ultimoAcesso: e?.createdAt || null, completo: !restam.length, faltam: restam, cpfInformado,
    };
}
