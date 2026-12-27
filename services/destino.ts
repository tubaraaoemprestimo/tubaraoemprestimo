/** Para onde voltar depois de entrar. Só telas que as nossas mensagens citam: endereço de fora ou inventado não passa. */
const CHAVE = 'tubarao.destino', VALE_MS = 30 * 60 * 1000;
const DOCUMENTO = /^\/documento\/contrato\/[\w-]{1,64}$/, PAINEL = /^\/admin\/(requests|finance-hub\?tab=receipts)$/;

export const destino = {
    guardar(caminho: string) {
        if (!DOCUMENTO.test(caminho) && !PAINEL.test(caminho)) return;
        try { sessionStorage.setItem(CHAVE, `${Date.now()} ${caminho}`); } catch { /* modo privado: volta para o início */ }
    },
    esquecer() { try { sessionStorage.removeItem(CHAVE); } catch { /* modo privado */ } },
    /** Lê uma vez só. */
    tomar(papel: string): string | null {
        try {
            const [quando, caminho = ''] = (sessionStorage.getItem(CHAVE) || '').split(' ');
            this.esquecer();
            if (!(Date.now() - Number(quando) < VALE_MS)) return null;
            return DOCUMENTO.test(caminho) || (papel === 'ADMIN' && PAINEL.test(caminho)) ? caminho : null;
        } catch { return null; }
    },
};
