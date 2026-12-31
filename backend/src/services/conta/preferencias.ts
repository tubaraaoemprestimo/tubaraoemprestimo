import { cadastroDaConta, idsDaConta } from '../vinculo';
import { prisma } from '../prisma';
import { ErroConta } from './titular';

/**
 * Avisos opcionais que a pessoa controla. Sem escolha gravada vale o que já valia. Cobrança, contrato, documento e segurança não entram:
 * a tela mostra que existem e que não são configuráveis aqui.
 * WhatsApp de ofertas continua em customers.promo_opt_out, o mesmo campo que a equipe e o disparo já usam.
 */
export type Canal = 'APP' | 'PUSH' | 'WHATSAPP' | 'EMAIL';
export type Categoria = 'OFERTAS' | 'ATENDIMENTO';
export const OPCOES: { categoria: Categoria; canal: Canal }[] = [{ categoria: 'OFERTAS', canal: 'APP' }, { categoria: 'OFERTAS', canal: 'PUSH' }, { categoria: 'OFERTAS', canal: 'WHATSAPP' }, { categoria: 'OFERTAS', canal: 'EMAIL' }, { categoria: 'ATENDIMENTO', canal: 'PUSH' }];

export async function lerPreferencias(userId: string) {
    const [escolhas, c, inscricoes] = await Promise.all([
        prisma.communicationChoice.findMany({ where: { userId } }),
        cadastroDaConta(userId),
        prisma.pushSubscription.count({ where: { userId } }),
    ]);
    const gravada = (canal: string, categoria: string) => escolhas.find((e: any) => e.channel === canal && e.category === categoria)?.enabled ?? true;
    return {
        pushDisponivel: !!process.env.VAPID_PUBLIC_KEY, aparelhosComPush: inscricoes, whatsappRecusado: !!c?.whatsappOptOut, semCadastro: !c,
        opcoes: OPCOES.map(o => ({ ...o, ligado: o.canal === 'WHATSAPP' ? !!c && !c.promoOptOut && !c.whatsappOptOut : gravada(o.canal, o.categoria), bloqueado: o.canal === 'WHATSAPP' && (!c || c.whatsappOptOut) })),
    };
}

export async function salvarPreferencia(userId: string, b: any) {
    const o = OPCOES.find(x => x.canal === b?.canal && x.categoria === b?.categoria);
    if (!o || typeof b?.ligado !== 'boolean') throw new ErroConta(422, 'PREFERENCIA_INVALIDA', 'Este aviso não pode ser alterado aqui.');
    if (o.canal === 'WHATSAPP') {
        const c = await cadastroDaConta(userId);
        if (!c || (c.whatsappOptOut && b.ligado)) throw new ErroConta(409, 'CANAL_RECUSADO', 'O WhatsApp está desligado para o seu cadastro. Fale com a equipe para voltar a receber.');
        // Vale para todos os cadastros da conta. A escolha também fica gravada como do titular: é ela que autoriza oferta.
        await prisma.customer.updateMany({ where: { id: { in: await idsDaConta(userId) } }, data: { promoOptOut: !b.ligado, commPrefsUpdatedAt: new Date() } });
    }
    await prisma.communicationChoice.upsert({ where: { userId_channel_category: { userId, channel: o.canal, category: o.categoria } }, create: { userId, channel: o.canal, category: o.categoria, enabled: b.ligado }, update: { enabled: b.ligado, updatedAt: new Date() } });
    return lerPreferencias(userId);
}

/** Consultada na hora do envio. Sem conta ou sem escolha: segue como antes. */
export async function podeEnviarOpcional(userId: string | null | undefined, canal: Exclude<Canal, 'WHATSAPP'>, categoria: Categoria): Promise<boolean> {
    if (!userId) return true;
    const e = await prisma.communicationChoice.findUnique({ where: { userId_channel_category: { userId, channel: canal, category: categoria } }, select: { enabled: true } });
    return e?.enabled ?? true;
}
