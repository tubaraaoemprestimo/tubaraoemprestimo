import { prisma } from './prisma';

/**
 * Contas migradas podem ter a ficha ligada só pelo e-mail. Na entrada, liga ou cria, sem nunca tirar a ficha de outra pessoa:
 * ficha que já tem dono só muda para outro usuário quando os dois são a mesma caixa de e-mail (maiúsculas diferentes).
 */
export async function garantirFicha(user: { id: string; name: string; email: string; phone: string | null }): Promise<void> {
    if (await prisma.customer.findFirst({ where: { userId: user.id }, select: { id: true } })) return;
    const ficha = await prisma.customer.findFirst({ where: { email: user.email }, include: { user: { select: { email: true } } } });
    const mesmaCaixa = !ficha?.user || ficha.user.email.toLowerCase() === user.email.toLowerCase();
    if (ficha && mesmaCaixa) { await prisma.customer.updateMany({ where: { id: ficha.id, userId: ficha.userId }, data: { userId: user.id } }); return; }
    await prisma.customer.create({ data: { userId: user.id, name: user.name, email: user.email, phone: user.phone || '', cpf: `MIG_${user.id.substring(0, 8)}_${Date.now().toString().slice(-4)}`, status: 'ACTIVE', source: 'MANUAL' } });
}
