/**
 * Segredos de sessão. Sem eles, ou com o texto de exemplo, qualquer pessoa assinaria um login de administração.
 * Por isso não existe valor padrão: o servidor recusa subir e nenhuma sessão é aceita. O valor nunca é escrito em log.
 */
const OBRIGATORIOS = ['JWT_SECRET', 'JWT_REFRESH_SECRET'] as const;
type Nome = typeof OBRIGATORIOS[number];

// Valores que já estiveram no código ou nos exemplos deste projeto, e os que se costuma esquecer.
const CONHECIDOS = new Set(['default-secret', 'default-refresh-secret', 'trocar-por-chave-secreta-longa-e-aleatoria', 'trocar-por-outra-chave-secreta-diferente', 'secret', 'jwt-secret', 'jwt_secret', 'changeme', 'change-me', 'your-secret-key', 'sua-chave-secreta', 'undefined', 'null']);

export type Situacao = 'ok' | 'ausente' | 'vazio' | 'valor de exemplo';
export function situacaoDoSegredo(valor: string | undefined): Situacao {
    if (valor === undefined) return 'ausente';
    const v = valor.trim();
    return !v ? 'vazio' : CONHECIDOS.has(v.toLowerCase()) ? 'valor de exemplo' : 'ok';
}

/** Lê o segredo na hora do uso. Lança se não servir: quem assina ou confere uma sessão falha fechado. */
export function segredo(nome: Nome): string {
    const s = situacaoDoSegredo(process.env[nome]);
    if (s !== 'ok') throw new Error(`${nome}: ${s}`);
    return process.env[nome]!;
}

/** Problemas que impedem subir, só com o nome da variável e o motivo. */
export const problemasDosSegredos = (env: NodeJS.ProcessEnv = process.env): string[] =>
    OBRIGATORIOS.map(n => [n, situacaoDoSegredo(env[n])] as const).filter(([, s]) => s !== 'ok').map(([n, s]) => `${n}: ${s}`);

/** Chamada no arranque, antes de abrir a porta e de iniciar as tarefas agendadas. */
export function exigirSegredos(): void {
    const p = problemasDosSegredos();
    if (p.length) {
        console.error(`[Segurança] O servidor não subiu. Defina no .env um valor próprio, longo e aleatório para: ${p.join('; ')}.`);
        process.exit(1);
    }
    if (process.env.JWT_SECRET === process.env.JWT_REFRESH_SECRET) console.warn('[Segurança] JWT_SECRET e JWT_REFRESH_SECRET são iguais. Use valores diferentes na próxima troca planejada.');
    if (OBRIGATORIOS.some(n => process.env[n]!.length < 32)) console.warn('[Segurança] Há segredo de sessão com menos de 32 caracteres. Planeje a troca.');
}
