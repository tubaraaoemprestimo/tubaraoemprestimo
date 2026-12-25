// Interruptor local da ajuda guiada. `false` remove botão, convite, índice e efeitos,
// sem alterar nenhuma tela. Os atributos data-tb-* que sobram nas páginas são inertes.
export const TOUR_ENABLED: boolean = true;

// Versão do conteúdo do convite por perfil. Aumentar só quando a visão geral mudar de verdade.
export const INVITE_VERSION = 1;

/** Espera máxima por conteúdo assíncrono antes de seguir com a alternativa segura. */
export const SETTLE_LIMIT_MS = 3000;

/** Tempo em que a camada continua absorvendo toques depois de fechar (evita toque duplo no fundo). */
export const CLOSE_SHIELD_MS = 350;
