/** Erro esperado da Operação 360: vira resposta HTTP com código estável e mensagem para o operador. */
export class ErroOperacao extends Error {
    constructor(public status: number, public codigo: string, mensagem: string, public extra: Record<string, unknown> = {}) { super(mensagem); }
}
