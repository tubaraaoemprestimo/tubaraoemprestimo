import { prisma } from '../prisma';
import { chaveDe, existeArquivo, podeLer, referencia } from '../documentosPrivados';
import { ErroConta } from './titular';

/**
 * Rascunho da solicitação, guardado no servidor e lido só pela conta da sessão. Salvar não cria pedido, contrato, contato nem cobrança.
 * Só entram os campos desta lista. Ficam de fora: senha, código, aceite, assinatura, selfie, vídeo, foto, localização e arquivo bruto.
 * Um rascunho ativo por conta. O id nasce no aparelho: resposta atrasada não recria o que já foi enviado ou descartado.
 */
export const VERSAO_DO_FORMULARIO = 1, DIAS = 30;
const PERFIS = ['CLT', 'AUTONOMO', 'MOTO', 'GARANTIA', 'GARANTIA_VEICULO', 'LIMPA_NOME', 'INVESTIDOR'];
const TEXTO: Record<string, number> = {
    name: 120, cpf: 18, email: 160, phone: 20, birthDate: 12, whatsappPersonal: 20, contactTrust1: 20, contactTrust1Name: 120, contactTrust1Relationship: 60, contactTrust2: 20, contactTrust2Name: 120, contactTrust2Relationship: 60,
    instagram: 80, occupation: 120, companyName: 120, companyAddress: 200, workTime: 60, companyCep: 10, companyStreet: 160, companyNumber: 20, companyNeighborhood: 100, companyCity: 100, companyState: 30, referredByCode: 60,
    cnpj: 20, businessAddress: 200, cep: 10, address: 200, number: 20, income: 30, bankName: 80, pixKey: 120, pixKeyType: 20, accountHolderName: 120, accountHolderCpf: 18, motoColor: 30, autonomoPaymentDays: 4,
};
const INVESTIDOR: Record<string, number> = { fullName: 120, birthDate: 12, email: 160, phone: 20, preferredContactTime: 40, bankName: 80, pixKey: 120, pixKeyType: 20, accountHolderName: 120, customInvestmentAmount: 30, payoutMode: 20 };
const ITEM: Record<string, number> = { type: 40, description: 500, condition: 60, estimatedValue: 30 };
/** Documentos em PDF já enviados pelo formulário. Entra só a referência privada da própria pessoa. */
const ARQUIVOS = ['idCardFront', 'idCardBack', 'proofAddress', 'proofIncome', 'workCard', 'billInName', 'bankStatement', 'cnh', 'vehicleCRLV', 'proofPurchase'];

const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').slice(0, max) : undefined);
const escolher = (o: any, campos: Record<string, number>) => { const s: Record<string, string> = {}; for (const [k, max] of Object.entries(campos)) { const t = texto(o?.[k], max); if (t) s[k] = t; } return s; };
const numero = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined);
/** Referência guardada, sem o prazo do link. Só arquivo da pasta de envio da própria conta. */
const minhas = (v: unknown, userId: string) => (Array.isArray(v) ? v : []).slice(0, 10).map(chaveDe).filter((c): c is string => !!c && c.startsWith(`solicitacoes/${userId}/`)).map(referencia);

export function limpar(b: any, userId: string) {
    const d: any = { form: escolher(b?.form, TEXTO), investidor: escolher(b?.investidor, INVESTIDOR), garantia: escolher(b?.garantia, ITEM), arquivos: {} };
    if (typeof b?.form?.hasMoreThan3MonthsClt === 'boolean') d.form.hasMoreThan3MonthsClt = b.form.hasMoreThan3MonthsClt;
    d.itens = (Array.isArray(b?.itens) ? b.itens : []).slice(0, 10).map((i: any) => ({ ...escolher(i, ITEM), hasInvoice: i?.hasInvoice === true }));
    d.valor = { escolhido: numero(b?.valor?.escolhido, 1e7), digitado: texto(b?.valor?.digitado, 20) || '' }; d.clienteAntigo = ['sim', 'nao'].includes(b?.clienteAntigo) ? b.clienteAntigo : ''; d.notaClienteAntigo = texto(b?.notaClienteAntigo, 500) || '';
    for (const k of ARQUIVOS) { const l = minhas(b?.arquivos?.[k], userId); if (l.length) d.arquivos[k] = l; }
    return d;
}

const lerId = (v: unknown) => { const id = String(v || '').toLowerCase(); if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) throw new ErroConta(400, 'CHAVE_OBRIGATORIA', 'Atualize a tela e tente de novo.'); return id; };
const vencido = (r: any) => +r.expiresAt <= Date.now() || r.formVersion !== VERSAO_DO_FORMULARIO;
async function mostrar(r: any, userId: string) {
    const dados: any = r.data || {}, arquivos: any = {}; let sumiram = 0;
    // Arquivo que não é mais da pessoa ou saiu do sistema não volta: a pessoa anexa de novo.
    for (const [k, l] of Object.entries(dados.arquivos || {})) { const ok: string[] = []; for (const u of l as string[]) { const c = chaveDe(u); if (c && await podeLer({ id: userId, role: 'CLIENT' }, c).catch(() => false) && (await existeArquivo(c)) !== false) ok.push(u); else sumiram++; } if (ok.length) arquivos[k] = ok; }
    return { id: r.id, perfil: r.profileType, etapa: r.step, versao: r.version, salvoEm: r.updatedAt, venceEm: r.expiresAt, dados: { ...dados, arquivos }, arquivosIndisponiveis: sumiram };
}
const ativo = (userId: string, db: any = prisma) => db.requestDraft.findFirst({ where: { userId, kind: 'SOLICITACAO', status: 'ATIVO' } });

export async function lerRascunho(userId: string) { const r = await ativo(userId); return r && !vencido(r) ? mostrar(r, userId) : null; }
/** Para o início: existe algo a continuar? Sem o conteúdo. */
export async function resumoDoRascunho(userId: string) { const r = await ativo(userId); return r && !vencido(r) ? { perfil: r.profileType as string, etapa: r.step as number, em: r.updatedAt as Date } : null; }

export async function salvarRascunho(userId: string, b: any) {
    const id = lerId(b?.id), base = Number(b?.versao) || 0, perfil = PERFIS.includes(b?.perfil) ? b.perfil : '', etapa = Math.min(8, Math.max(1, Math.trunc(Number(b?.etapa)) || 1)), data = limpar(b?.dados, userId);
    if (Number(b?.formulario) !== VERSAO_DO_FORMULARIO) throw new ErroConta(409, 'FORMULARIO_MUDOU', 'O formulário foi atualizado. Recarregue o aplicativo para continuar.');
    return prisma.$transaction(async (tx: any) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rascunho:${userId}`}))`;
        const agora = new Date(), expiresAt = new Date(+agora + DIAS * 864e5), r = await tx.requestDraft.findUnique({ where: { id } });
        if (r && r.userId !== userId) throw new ErroConta(404, 'RASCUNHO_NAO_ENCONTRADO', 'Rascunho não encontrado.');
        if (r && r.status !== 'ATIVO') throw new ErroConta(410, 'RASCUNHO_ENCERRADO', r.status === 'ENVIADO' ? 'Esta solicitação já foi enviada.' : 'Este rascunho foi encerrado.');
        if (!r) {
            const outro = await ativo(userId, tx);
            if (outro && !vencido(outro)) throw new ErroConta(409, 'RASCUNHO_MUDOU', 'Há um rascunho salvo em outra tela.', { rascunho: await mostrar(outro, userId) });
            if (outro) await tx.requestDraft.update({ where: { id: outro.id }, data: { status: 'VENCIDO', data: {}, updatedAt: agora } });
            const n = await tx.requestDraft.create({ data: { id, userId, profileType: perfil, formVersion: VERSAO_DO_FORMULARIO, step: etapa, data, createdAt: agora, updatedAt: agora, expiresAt } });
            return { id, versao: n.version, salvoEm: n.updatedAt };
        }
        // Outra aba ou outro aparelho salvou depois desta tela: nada é sobrescrito; a tela mostra a versão mais nova.
        if (r.version !== base) throw new ErroConta(409, 'RASCUNHO_MUDOU', 'Este rascunho mudou em outra tela.', { rascunho: await mostrar(r, userId) });
        const n = await tx.requestDraft.update({ where: { id }, data: { profileType: perfil, step: etapa, data, version: { increment: 1 }, updatedAt: agora, expiresAt } });
        return { id, versao: n.version, salvoEm: n.updatedAt };
    });
}

/** Apaga o conteúdo e encerra. Documento já enviado ao sistema não é apagado aqui. */
export async function descartarRascunho(userId: string, idBruto: unknown) {
    const id = lerId(idBruto), agora = new Date();
    await prisma.$transaction(async (tx: any) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`rascunho:${userId}`}))`;
        const r = await tx.requestDraft.findUnique({ where: { id }, select: { userId: true, status: true } });
        if (r && r.userId !== userId) throw new ErroConta(404, 'RASCUNHO_NAO_ENCONTRADO', 'Rascunho não encontrado.');
        // Ainda não salvo: a marca impede que um salvamento atrasado o crie depois.
        if (!r) await tx.requestDraft.create({ data: { id, userId, status: 'DESCARTADO', data: {}, expiresAt: agora } });
        else if (r.status === 'ATIVO') await tx.requestDraft.update({ where: { id }, data: { status: 'DESCARTADO', data: {}, version: { increment: 1 }, updatedAt: agora } });
    });
    return { descartado: true };
}

/** Uma vez por dia: apaga o conteúdo do que passou do prazo. */
export async function limparRascunhosVencidos(agora = new Date()): Promise<number> {
    return (await prisma.requestDraft.updateMany({ where: { status: 'ATIVO', expiresAt: { lte: agora } }, data: { status: 'VENCIDO', data: {}, updatedAt: agora } })).count;
}
