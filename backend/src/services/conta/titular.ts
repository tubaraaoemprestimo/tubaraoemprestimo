import { ErroOperacao } from '../operacao360/erro';
import { prisma } from '../prisma';

/** Erro esperado das telas do cliente: vira resposta com código estável e mensagem que a pessoa entende. */
export class ErroConta extends ErroOperacao {}

export const cpfReal = (cpf: unknown) => /^\d{11}$/.test(String(cpf || '').replace(/[.\-\s]/g, '')) && !/^(REG|MIG|IMP|INV|LEG)_/i.test(String(cpf || ''));
export const mascararCpf = (cpf: string) => { const d = cpf.replace(/\D/g, ''); return `***.${d.slice(3, 6)}.***-${d.slice(9)}`; };

/**
 * De quem são os dados. A conta vem sempre da sessão e o cadastro, do vínculo gravado (customers.user_id), pela mesma consulta que
 * contratos e pagamento já usam. E-mail, telefone ou nome iguais não ligam ninguém a cadastro nenhum.
 */
export async function titular(userId: string) {
    const [conta, cliente] = await Promise.all([
        prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, email: true, phone: true, createdAt: true, password: true } }),
        prisma.customer.findFirst({ where: { userId } }),
    ]);
    if (!conta) throw new ErroConta(401, 'SEM_CONTA', 'Entre de novo para continuar.');
    return { conta, cliente };
}
export type Titular = Awaited<ReturnType<typeof titular>>;
