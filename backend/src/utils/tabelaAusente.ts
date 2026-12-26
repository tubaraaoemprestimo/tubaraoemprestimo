/** O banco respondeu que a tabela não existe (42P01). Qualquer outra falha não conta: ausência comprovada é diferente de erro. */
export const tabelaAusente = (e: any): boolean => e?.code === 'P2010' && String(e?.meta?.code ?? '') === '42P01';
