import { vinculoDaConta } from '../vinculo';
import { ErroOperacao } from '../operacao360/erro';
import { prisma } from '../prisma';

/** Erro esperado das telas do cliente: vira resposta com código estável e mensagem que a pessoa entende. */
export class ErroConta extends ErroOperacao {}

export const cpfReal = (cpf: unknown) => /^\d{11}$/.test(String(cpf || '').replace(/[.\-\s]/g, '')) && !/^(REG|MIG|IMP|INV|LEG)_/i.test(String(cpf || ''));
export const mascararCpf = (cpf: string) => { const d = cpf.replace(/\D/g, ''); return `***.${d.slice(3, 6)}.***-${d.slice(9)}`; };

/**
 * De quem são os dados. A conta vem sempre da sessão e o cadastro, da regra única em services/vinculo.ts, a mesma de contratos e pagamento.
 * E-mail, telefone ou nome iguais não ligam ninguém a cadastro nenhum.
 */
export async function titular(userId: string) {
    const [conta, vinculo] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, phone: true, createdAt: true, password: true } }),
        vinculoDaConta(userId),
    ]);
    if (!conta) throw new ErroConta(401, 'SEM_CONTA', 'Entre de novo para continuar.');
    return { conta, cliente: vinculo.principal as any, ids: vinculo.ids, aConferir: vinculo.aConferir.length };
}
export type Titular = Awaited<ReturnType<typeof titular>>;
