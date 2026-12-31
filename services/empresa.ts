import { api } from './apiClient';

/** Empresa que assina um documento novo, na função dela. Vem do servidor; aqui não existe nome, CNPJ ou endereço de reserva. */
export type Empresa = { razaoSocial: string; cnpj: string; endereco?: string | null; conferida?: boolean };
export type Empresas = { credor: Empresa | null; operadora: Empresa | null; controladora: Empresa | null; beneficiario?: Empresa | null };
export const SEM_CREDOR = 'Falta a identificação do credor. Peça para a administração conferir em Configurações, Identidade Visual, Empresa por função. O documento não foi emitido.';

export const lerEmpresas = async (modalidade = ''): Promise<Empresas | null> => (await api.get<Empresas>(`/settings/empresa${modalidade ? `?modalidade=${encodeURIComponent(modalidade)}` : ''}`)).data;
/** Sem credor válido não há documento: melhor não emitir do que emitir com identidade errada. */
export async function credorDoDocumento(modalidade = ''): Promise<Empresa> {
  const e = await lerEmpresas(modalidade);
  if (!e?.credor) throw new Error(SEM_CREDOR);
  return e.credor;
}
/** Documento já emitido repete a identidade gravada nele. Os antigos, sem essa marca, continuam como eram mostrados. */
export const identidadeDoEmitido = (doc: { empresa?: Empresa } | null | undefined, marca: any): Empresa => doc?.empresa || { razaoSocial: marca?.companyName || 'BM SOLUCTION MARKETING LTDA', cnpj: marca?.cnpj || '57.241.795/0001-47', endereco: marca?.address || '' };
