import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { prisma } from './prisma';
import { aparelhoDoNavegador } from './conta/acessos';
import { ErroOperacao } from './operacao360/erro';
import { lerChave } from './operacao360/notas';
import { enviarWebPush, inscricoesDe, pushLigado } from './webPush';

/**
 * Teste interno: uma notificação neutra para o próprio aparelho do administrador que tocou no botão. O destino sai da inscrição que este
 * navegador apresentou, conferida contra a conta da sessão no instante do envio. Não há lista, grupo nem segunda tentativa.
 */
export const INTERVALO_MIN = 10;
export const TEXTO = { title: 'Tubarão • Teste de notificação', body: 'Teste interno do sistema. Nenhuma ação é necessária.' };
const resumo = (s: string) => createHash('sha256').update(s).digest('hex'), recusar = (s: number, c: string, m: string, extra?: any) => new ErroOperacao(s, c, m, extra);
const mostrar = (t: any) => ({ id: t.id, aparelho: t.device, status: t.status, codigo: t.errorCode, pedidoEm: t.createdAt, aceitoEm: t.acceptedAt, recebidoEm: t.receivedAt, exibidoEm: t.shownAt, abertoEm: t.openedAt });

export async function ultimosTestes(userId: string) {
    const t = await prisma.pushTest.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 5 }), livre = t[0] ? +t[0].createdAt + INTERVALO_MIN * 60_000 : 0;
    return { disponivel: pushLigado(), itens: t.map(mostrar), liberaEm: livre > Date.now() ? new Date(livre) : null };
}

export async function testarNesteAparelho(userId: string, b: any, retorno: string) {
    const chave = lerChave(b?.chave), endpoint = String(b?.endpoint || '');
    if (b?.confirmo !== true) throw recusar(422, 'CONFIRMACAO_OBRIGATORIA', 'Confirme que este é o aparelho do teste.');
    if (!pushLigado()) throw recusar(409, 'PUSH_DESLIGADO', 'As notificações não estão configuradas no servidor.');
    const antes = await prisma.pushTest.findUnique({ where: { userId_clientRequestId: { userId, clientRequestId: chave } } });
    if (antes) return { teste: mostrar(antes), repetido: true };
    const segredo = randomBytes(24).toString('base64url'), id = randomUUID();
    const alvo = await prisma.$transaction(async (tx: any) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`teste-push:${userId}`}))`;
        const eu = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
        if (eu?.role !== 'ADMIN') throw recusar(403, 'SO_ADMIN', 'Só a administração faz este teste.');
        const recente = await tx.pushTest.findFirst({ where: { userId, createdAt: { gt: new Date(Date.now() - INTERVALO_MIN * 60_000) } }, orderBy: { createdAt: 'desc' } });
        if (recente) throw recusar(429, 'AGUARDE', `Já houve um teste agora há pouco. Um novo só depois de ${INTERVALO_MIN} minutos.`, { teste: mostrar(recente) });
        const minhas = endpoint ? await inscricoesDe({ userId, endpoint }, tx) : [];
        if (minhas.length !== 1) throw recusar(409, 'APARELHO_NAO_CONFERE', 'Este aparelho não está inscrito nesta conta. Ative as notificações aqui e tente de novo.');
        const s = await tx.pushSubscription.findUnique({ where: { id: minhas[0].id }, select: { userAgent: true } });
        await tx.pushTest.create({ data: { id, userId, subscriptionId: minhas[0].id, createdAt: new Date(), device: aparelhoDoNavegador(s?.userAgent), tokenHash: resumo(segredo), clientRequestId: chave } });
        return minhas[0];
    }).catch((e: any) => { if (e?.code === 'P2002') return null; throw e; });
    if (!alvo) return { teste: mostrar(await prisma.pushTest.findUniqueOrThrow({ where: { userId_clientRequestId: { userId, clientRequestId: chave } } })), repetido: true };
    // Só depois de gravado. Um envio, sem repetir em caso de dúvida.
    const r = await enviarWebPush(alvo, { ...TEXTO, data: { link: '/#/admin/settings?teste-push=1', teste: { id, segredo, retorno } } }, { ttl: 600 });
    if (r.resultado === 'EXPIRADA') await prisma.pushSubscription.deleteMany({ where: { id: alvo.id, userId } });
    const t = await prisma.pushTest.update({ where: { id }, data: { status: r.resultado === 'ACEITO' ? 'ACEITO' : r.resultado === 'INDETERMINADO' ? 'INDETERMINADO' : 'FALHOU', errorCode: r.codigo, acceptedAt: r.resultado === 'ACEITO' ? new Date() : null } });
    return { teste: mostrar(t), repetido: false };
}

const COLUNA: Record<string, string> = { RECEBIDO: 'receivedAt', EXIBIDO: 'shownAt', ABERTO: 'openedAt' };
/** Chamada pelo Service Worker, que não tem sessão: vale o segredo que só foi dentro da notificação cifrada. */
export async function registrarEvento(id: string, b: any): Promise<boolean> {
    const coluna = COLUNA[String(b?.evento || '')], segredo = String(b?.segredo || '');
    if (!coluna || !/^[0-9a-f-]{36}$/.test(id) || !segredo || segredo.length > 100) return false;
    const t = await prisma.pushTest.findUnique({ where: { id }, select: { tokenHash: true, createdAt: true } });
    if (!t || +t.createdAt < Date.now() - 864e5 || !timingSafeEqual(Buffer.from(t.tokenHash), Buffer.from(resumo(segredo)))) return false;
    await prisma.pushTest.updateMany({ where: { id, [coluna]: null }, data: { [coluna]: new Date() } });
    return true;
}
