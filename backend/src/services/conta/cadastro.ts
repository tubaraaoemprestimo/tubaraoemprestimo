import bcrypt from 'bcryptjs';
import type { Request } from 'express';
import { prisma } from '../prisma';
import { mascararEmail, temSenha } from '../googleIdentidade';
import { ErroConta, cpfReal, mascararCpf, Titular } from './titular';
import type { Falta } from './inicio';

/** Dados do titular, o que falta e as correções. CPF, titularidade, vínculo com o Google e o endereço gravado em contratos não passam por aqui. */
const texto = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
export function telefoneBR(v: unknown): string | null { let d = digitos(v); if (d.length === 10 || d.length === 11) d = `55${d}`; return /^55[1-9]\d(9\d{8}|[2-8]\d{7})$/.test(d) ? d : null; }
const telefoneUsavel = (v: unknown) => { const d = digitos(v); return d.length >= 10 && d.length <= 13; };
export const CAMPOS: Record<string, string> = { nome: 'Nome', telefone: 'Telefone', email: 'E-mail', endereco: 'Endereço' };
const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

/** O cadastro da conta pede nome e telefone. CPF e documentos são pedidos por cada modalidade, na solicitação (faltasDoPedido). */
export function faltasDoCadastro(c: { name?: string | null; phone?: string | null }): Falta[] {
    return [!c.name?.trim() && { campo: 'nome', rotulo: 'nome' }, !telefoneUsavel(c.phone) && { campo: 'telefone', rotulo: 'telefone' }].filter(Boolean) as Falta[];
}
/** Mesmos documentos que o envio de cada modalidade exige (validateRequestByProfile). Só informa: não bloqueia nem reavalia o pedido. */
const EXIGE: Record<string, [string, string][]> = (() => {
    const base: [string, string][] = [['selfieUrl', 'selfie'], ['idCardUrl', 'documento (frente)'], ['idCardBackUrl', 'documento (verso)'], ['proofOfAddressUrl', 'comprovante de endereço'], ['signatureUrl', 'assinatura']];
    const video: [string, string] = ['videoSelfieUrl', 'vídeo de aceite'], casa: [string, string] = ['videoHouseUrl', 'vídeo do local'];
    return { CLT: [...base, video, casa, ['workCardUrl', 'carteira de trabalho']], AUTONOMO: [...base, video, casa], GARANTIA: [...base, video, casa], MOTO: base, LIMPA_NOME: [['signatureUrl', 'assinatura']] };
})();
const temArquivo = (v: unknown) => typeof v === 'string' && !!v.trim() && !/^\[\s*\]$/.test(v.trim());
export const CAMPOS_DO_PEDIDO = { cpf: true, profileType: true, status: true, selfieUrl: true, idCardUrl: true, idCardBackUrl: true, proofOfAddressUrl: true, signatureUrl: true, videoSelfieUrl: true, videoHouseUrl: true, workCardUrl: true } as const;
export function faltasDoPedido(p: any): Falta[] {
    const f = (EXIGE[p.profileType || ''] || []).filter(([k]) => !temArquivo(p[k])).map(([campo, rotulo]) => ({ campo, rotulo }));
    return p.profileType !== 'INVESTIDOR' && !cpfReal(p.cpf) ? [{ campo: 'cpf', rotulo: 'CPF' }, ...f] : f;
}

export async function lerPerfil(t: Titular) {
    const { conta, cliente } = t;
    const pedido = cliente && !cpfReal(cliente.cpf) ? await prisma.loanRequest.findFirst({ where: { customerId: cliente.id, userId: conta.id, cpf: { not: '' } }, orderBy: { createdAt: 'desc' }, select: { cpf: true } }) : null;
    const cpf = cliente && cpfReal(cliente.cpf) ? cliente.cpf : pedido && cpfReal(pedido.cpf) ? pedido.cpf : null;
    const abertas = await prisma.serviceTicket.findMany({ where: { userId: conta.id, kind: 'CADASTRO', status: { not: 'RESOLVIDO' } }, orderBy: { createdAt: 'desc' }, select: { id: true, protocol: true, payload: true, createdAt: true } });
    return {
        vinculado: !!cliente, nome: cliente?.name || conta.name, email: conta.email, telefone: cliente?.phone || conta.phone || '', clienteDesde: cliente?.joinedAt || null,
        // CPF provisório do sistema (REG_, MIG_...) nunca aparece como se fosse o CPF da pessoa.
        cpf: cpf ? mascararCpf(cpf) : null, situacao: !cliente ? null : cliente.status === 'ACTIVE' ? 'ATIVO' : cliente.status === 'BLOCKED' ? 'BLOQUEADO' : 'OUTRA', codigoIndicacao: cliente?.referralCode || null,
        endereco: cliente ? { rua: cliente.address || '', bairro: cliente.neighborhood || '', cidade: cliente.city || '', uf: UFS.includes((cliente.state || '').toUpperCase()) ? cliente.state!.toUpperCase() : '', cep: cliente.zipCode || '', confirmadoEm: cliente.addressConfirmedAt } : null,
        temSenha: temSenha(conta.password), faltas: cliente ? faltasDoCadastro(cliente) : [],
        emAnalise: abertas.map((a: any) => ({ protocoloId: a.id, protocolo: a.protocol, campo: a.payload?.campo, rotulo: CAMPOS[a.payload?.campo] || 'Cadastro', novo: a.payload?.novo, desde: a.createdAt })),
    };
}

/** Mudança sensível: a senha de agora ou, em conta só com Google, uma entrada feita há pouco. */
export async function confirmarConta(conta: { id: string; password: string }, senha: unknown) {
    if (temSenha(conta.password)) {
        if (typeof senha !== 'string' || !senha) throw new ErroConta(401, 'CONFIRME_A_CONTA', 'Digite sua senha para confirmar que é você.');
        if (!(await bcrypt.compare(senha, conta.password))) throw new ErroConta(401, 'SENHA_INCORRETA', 'Senha incorreta. Nada mudou.');
        return;
    }
    if (!(await prisma.accessLog.count({ where: { userId: conta.id, createdAt: { gte: new Date(Date.now() - 15 * 60_000) } } }))) throw new ErroConta(401, 'ENTRE_DE_NOVO', 'Para confirmar que é você, saia e entre de novo com o Google. Depois volte aqui em até 15 minutos.');
}

export function lerNovoValor(campo: unknown, valor: unknown): { campo: 'nome' | 'telefone' | 'email'; novo: string } {
    if (campo === 'nome') { const n = texto(valor, 120); if (n.length < 5 || !/\S\s+\S/.test(n) || /\d/.test(n)) throw new ErroConta(422, 'NOME_INVALIDO', 'Escreva o nome completo, sem números.'); return { campo, novo: n }; }
    if (campo === 'telefone') { const n = telefoneBR(valor); if (!n) throw new ErroConta(422, 'TELEFONE_INVALIDO', 'Informe um telefone com DDD.'); return { campo, novo: n }; }
    if (campo === 'email') { const n = texto(valor, 160).toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(n)) throw new ErroConta(422, 'EMAIL_INVALIDO', 'Informe um e-mail válido.'); return { campo, novo: n }; }
    throw new ErroConta(422, 'CAMPO_INVALIDO', 'Este dado não pode ser alterado por aqui.');
}

type Linha = { campo: string; antes: string | null; depois: string | null };
/** Trilha legível sem expor o dado: telefone pelo final, e-mail encoberto, endereço só "alterado". */
export function mudancasProtegidas(antes: Record<string, any>, depois: Record<string, any>): Linha[] {
    const v = (k: string, x: any): string | null => x === null || x === undefined || x === '' ? null
        : /^phone$/.test(k) ? `final ${digitos(x).slice(-4)}` : k === 'email' ? mascararEmail(String(x)) : k === 'cpf' ? (cpfReal(x) ? mascararCpf(String(x)) : 'provisório') : /^(address|neighborhood|zipCode)$/.test(k) ? '[protegido]' : /^(latitude|longitude|profilePic|installmentOffer)$/.test(k) ? '[protegido]' : String(x).slice(0, 80);
    const igual = (a: any, b: any) => String(a ?? '') === String(b ?? '');
    return Object.keys(depois).filter(k => depois[k] !== undefined && !(depois[k] instanceof Date) && !igual(antes[k], depois[k])).map(campo => ({ campo, antes: v(campo, antes[campo]), depois: v(campo, depois[campo]) }));
}
/** Mesma transação da mudança: ou ficam os dois, ou nenhum. */
export function registrarCadastro(db: any, req: Request, clienteId: string, origem: 'TITULAR' | 'EQUIPE', mudancas: Linha[], extra: object = {}) {
    if (!mudancas.length) return null;
    (req as any).trilhaDetalhada = true;
    return db.auditLog.create({ data: { userId: req.user!.id, userName: req.user!.name, action: 'CADASTRO_ALTERADO', entity: 'CUSTOMER', entityId: clienteId, details: JSON.stringify({ origem, mudancas, ...extra }) } });
}

/** Endereço de contato: o titular corrige direto. Os endereços gravados em solicitações e contratos continuam como foram assinados. */
export async function salvarEndereco(req: Request, t: Titular, b: any) {
    if (!t.cliente) throw new ErroConta(409, 'SEM_VINCULO', 'Sua conta ainda não está ligada a um cadastro. Fale com a equipe.');
    const n = { address: texto(b?.rua, 160), neighborhood: texto(b?.bairro, 80), city: texto(b?.cidade, 80), state: texto(b?.uf, 2).toUpperCase(), zipCode: digitos(b?.cep) };
    if (n.address.length < 5) throw new ErroConta(422, 'RUA_INVALIDA', 'Informe rua e número.');
    if (n.city.length < 2 || !UFS.includes(n.state)) throw new ErroConta(422, 'CIDADE_INVALIDA', 'Informe a cidade e o estado.');
    if (n.zipCode.length !== 8) throw new ErroConta(422, 'CEP_INVALIDO', 'O CEP tem 8 números.');
    const mudou = mudancasProtegidas(t.cliente as any, n);
    await prisma.$transaction(async (tx: any) => {
        await tx.customer.update({ where: { id: t.cliente!.id }, data: { ...n, addressConfirmedAt: new Date() } });
        await registrarCadastro(tx, req, t.cliente!.id, 'TITULAR', mudou);
    });
}

const ACAO: Record<string, string> = { CADASTRO_ALTERADO: 'Cadastro alterado', COMMUNICATION_PREFS_UPDATED: 'Preferências de contato', LEGACY_INVITE_CREATED: 'Convite de ativação gerado', LEGACY_INVITE_REVOKED: 'Convite de ativação revogado', CADASTRO_RECUSADO: 'Pedido de alteração recusado', APARELHO_REMOVIDO: 'Aparelho removido', GOOGLE_ATIVACAO: 'Conta ativada com Google' };
const CAMPO: Record<string, string> = { name: 'Nome', phone: 'Telefone', email: 'E-mail', cpf: 'CPF', address: 'Endereço', neighborhood: 'Bairro', city: 'Cidade', state: 'Estado', zipCode: 'CEP', status: 'Situação', monthlyIncome: 'Renda', birthDate: 'Nascimento', instagram: 'Instagram', whatsappOptOut: 'Não receber WhatsApp', promoOptOut: 'Não receber ofertas', inviteOptOut: 'Não receber convite', phoneConfirmed: 'Telefone confirmado' };
/** O titular vê só os próprios dados: pontuação, taxas e marcações internas ficam com a equipe. */
const DO_TITULAR = ['name', 'phone', 'email', 'cpf', 'address', 'neighborhood', 'city', 'state', 'zipCode', 'birthDate'];
/** Só o que o sistema registrou. Mudança anterior a este registro não é deduzida. */
export async function historicoCadastral(clienteId: string, paraTitular: boolean, pagina = 1, TAM = 20) {
    const p = Math.max(1, Math.trunc(pagina) || 1);
    const rows = await prisma.auditLog.findMany({ where: { entityId: clienteId, entity: 'CUSTOMER', action: { in: paraTitular ? ['CADASTRO_ALTERADO', 'CADASTRO_RECUSADO', 'APARELHO_REMOVIDO'] : Object.keys(ACAO) } }, orderBy: [{ timestamp: 'desc' }, { id: 'asc' }], skip: (p - 1) * TAM, take: TAM + 1 });
    const ler = (s: string | null) => { try { return JSON.parse(s || '{}'); } catch { return {}; } };
    return { haMais: rows.length > TAM, itens: rows.slice(0, TAM).flatMap((r: any) => {
        const d = ler(r.details), todas: Linha[] = Array.isArray(d.mudancas) ? d.mudancas : d.before && d.after ? Object.keys(d.after).filter(k => CAMPO[k] && JSON.stringify(d.before[k]) !== JSON.stringify(d.after[k])).map(campo => ({ campo, antes: d.before[campo] === null ? null : String(d.before[campo]), depois: d.after[campo] === null ? null : String(d.after[campo]) })) : [];
        const origem = d.origem || 'EQUIPE', mud = paraTitular ? todas.filter(m => DO_TITULAR.includes(m.campo)) : todas;
        if (paraTitular && r.action === 'CADASTRO_ALTERADO' && !mud.length) return [];
        return { id: r.id, em: r.timestamp, acao: ACAO[r.action] || r.action, origem: origem === 'TITULAR' ? 'Titular, no aplicativo' : origem === 'SOLICITACAO' ? 'Pedido do titular, aprovado pela equipe' : 'Equipe, no painel', autor: paraTitular && origem !== 'TITULAR' ? 'Equipe' : r.userName, protocolo: d.protocolo || null, mudancas: mud.map(m => ({ campo: CAMPO[m.campo] || m.campo, antes: m.antes, depois: m.depois })) };
    }) };
}
