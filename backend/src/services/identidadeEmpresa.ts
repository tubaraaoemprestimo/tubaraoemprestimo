import { prisma as padrao } from './prisma';
import { documentoValido } from './recebedorPix';

/**
 * Quem é a empresa em cada papel. Marca, operadora da plataforma, controladora dos dados, credor e beneficiário do Pix podem ser empresas
 * diferentes: um papel nunca é deduzido de outro. Vale só para documento novo; documento já emitido ou assinado não é relido daqui.
 */
export type Papel = 'credor' | 'operadora' | 'controladora' | 'beneficiario';
export type Empresa = { razaoSocial: string; cnpj: string; conferida: boolean; endereco?: string | null };
export const MODALIDADES = ['padrao', 'CLT', 'AUTONOMO', 'MOTO', 'GARANTIA', 'LIMPA_NOME', 'INVESTIDOR'];
/** Nome completo no registro da Receita Federal, por CNPJ. Só corrige a grafia do mesmo CNPJ; não troca uma empresa por outra. */
const REGISTRO: Record<string, { razaoSocial: string; conferidoEm: string }> = { '57241795000147': { razaoSocial: 'BM SOLUCTION MARKETING E GERENCIAMENTO LTDA', conferidoEm: '2026-12-30' } };
/** Confirmadas pelo titular do negócio em 30/12/2026 para as páginas legais. */
const CONFIRMADAS: Partial<Record<Papel, string>> = { controladora: '57241795000147', operadora: '57241795000147' };

export class IdentidadeAusente extends Error { constructor(public papel: Papel) { super(`Identificação da empresa (${papel}) sem configuração válida`); } }
export const formatarCnpj = (d: string) => d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const montar = (nome: unknown, cnpj: unknown, endereco?: unknown): Empresa | null => {
    const d = String(cnpj ?? '').replace(/\D/g, ''), n = String(nome ?? '').trim(); if (d.length !== 14 || !documentoValido(d)) return null;
    const r = REGISTRO[d]; if (!r && n.length < 5) return null;
    return { razaoSocial: r?.razaoSocial || n, cnpj: formatarCnpj(d), conferida: !!r, endereco: String(endereco ?? '').trim() || null };
};

/**
 * Credor: empresa_por_papel.credor[modalidade] ou .credor.padrao; sem isso, a razão social e o CNPJ do cadastro da empresa (companyName, cnpj).
 * Beneficiário do Pix: só o que estiver em empresa_por_papel. Ausente ou inválido devolve null: ninguém preenche com outro papel.
 */
export async function empresaNoPapel(papel: Papel, modalidade?: string | null, db: any = padrao): Promise<Empresa | null> {
    const m: Record<string, string> = Object.fromEntries((await db.systemSetting.findMany({ where: { key: { in: ['companyName', 'cnpj', 'empresa_por_papel'] } } })).map((s: any) => [s.key, s.value]));
    let porPapel: any = {}; try { porPapel = JSON.parse(m.empresa_por_papel || '{}')?.[papel] || {}; } catch { if (papel === 'credor') return null; }
    const m2 = modalidade === 'GARANTIA_VEICULO' ? 'GARANTIA' : modalidade, e = (m2 && porPapel[m2]) || porPapel.padrao; if (e) return montar(e.razaoSocial, e.cnpj, e.endereco);
    if (papel === 'credor') return montar(m.companyName, m.cnpj);
    return CONFIRMADAS[papel] ? montar('', CONFIRMADAS[papel]) : null;
}
export async function credorOuErro(modalidade?: string | null, db: any = padrao): Promise<Empresa> { const e = await empresaNoPapel('credor', modalidade, db); if (!e) throw new IdentidadeAusente('credor'); return e; }

/** Aviso só no painel, um por dia. */
export async function avisarIdentidade(db: any = padrao): Promise<void> {
    try {
        const title = 'Documento não emitido: confira os dados da empresa';
        if (await db.notification.findFirst({ where: { title, customerEmail: null, createdAt: { gte: new Date(Date.now() - 864e5) } }, select: { id: true } })) return;
        await db.notification.create({ data: { title, message: 'Falta razão social ou CNPJ válido do credor. Abra Configurações, Identidade Visual, Empresa por função.', type: 'WARNING', createdAt: new Date() } });
    } catch { /* complemento */ }
}

const PAPEIS: Papel[] = ['credor', 'operadora', 'controladora', 'beneficiario'];
/** Visão da administração: quem responde por cada função e o que falta. Endereço só aparece se foi informado aqui. */
export async function funcoesDaEmpresa(db: any = padrao) {
    let gravado: any = {}; try { gravado = JSON.parse((await db.systemSetting.findUnique({ where: { key: 'empresa_por_papel' } }))?.value || '{}') || {}; } catch { /* aparece como falta */ }
    const itens = [];
    for (const papel of PAPEIS) for (const modalidade of papel === 'credor' ? MODALIDADES : ['padrao']) {
        const propria = !!gravado?.[papel]?.[modalidade]; if (modalidade !== 'padrao' && !propria) continue;
        itens.push({ papel, modalidade, propria, empresa: await empresaNoPapel(papel, modalidade === 'padrao' ? null : modalidade, db) });
    }
    return itens;
}
export class EmpresaInvalida extends Error {}
/** Vale para documentos emitidos daqui em diante. Os já emitidos guardam o próprio texto e não são relidos. */
export async function definirEmpresa(b: any, db: any = padrao): Promise<{ antes: any; depois: any; papel: Papel; modalidade: string }> {
    const papel = b?.papel as Papel, modalidade = papel === 'credor' ? String(b?.modalidade || 'padrao') : 'padrao', nome = String(b?.razaoSocial || '').trim().slice(0, 200), d = String(b?.cnpj || '').replace(/\D/g, ''), endereco = String(b?.endereco || '').trim().slice(0, 300);
    if (!PAPEIS.includes(papel) || !MODALIDADES.includes(modalidade)) throw new EmpresaInvalida('Escolha a função e a modalidade.');
    if (nome.length < 5) throw new EmpresaInvalida('Informe a razão social completa, como está na Receita Federal.');
    if (d.length !== 14 || !documentoValido(d)) throw new EmpresaInvalida('O CNPJ não é válido.');
    if (REGISTRO[d] && REGISTRO[d].razaoSocial.toUpperCase() !== nome.toUpperCase()) throw new EmpresaInvalida(`Para este CNPJ, a razão social registrada é ${REGISTRO[d].razaoSocial}.`);
    const linha = await db.systemSetting.findUnique({ where: { key: 'empresa_por_papel' } }); let atual: any = {}; try { atual = JSON.parse(linha?.value || '{}') || {}; } catch { atual = {}; }
    const antes = atual?.[papel]?.[modalidade] || null, depois = { razaoSocial: nome, cnpj: formatarCnpj(d), ...(endereco ? { endereco } : {}) }, value = JSON.stringify({ ...atual, [papel]: { ...(atual[papel] || {}), [modalidade]: depois } });
    await db.systemSetting.upsert({ where: { key: 'empresa_por_papel' }, create: { key: 'empresa_por_papel', value }, update: { value } });
    return { antes, depois, papel, modalidade };
}
