export type TourArea = 'acesso' | 'cliente' | 'admin';

/** Parte da Operação 360 que o servidor precisa ter liberado para esta pessoa. */
export type Recurso = 'cliente' | 'promessas' | 'central';

export interface TourStep {
  /** Identificador estável dentro do guia. Não reutilizar para outro assunto. */
  id: string;
  title: string;
  text: string;
  /** Região semântica (`data-tb-tour`). Sem alvo, o passo é uma explicação central. */
  target?: string;
  /** `omit`: passo só existe se a região estiver na tela. `center`: explica sem destaque. */
  missing?: 'center' | 'omit';
  /** Região que deveria existir sempre neste contexto. A ausência é sinalizada para os testes. */
  required?: boolean;
  /** Não deslocar a página até a região (listas com leitura ou carregamento próprio). */
  keepScroll?: boolean;
  /** Só existe para quem tem uma destas partes liberada, inclusive na leitura e na busca. */
  recurso?: Recurso[];
}

/** Orientação de uma janela da tela, lida fora dela para não cobrir confirmação, câmera ou assinatura. */
export interface TourWindow {
  id: string;
  title: string;
  text: string;
  recurso?: Recurso[];
}

export interface TourGuide {
  id: string;
  /** Aumentar quando os passos mudarem. Progresso de versão anterior é descartado só neste guia. */
  version: number;
  area: TourArea;
  module: string;
  name: string;
  /** Caminho de menu em linguagem natural. */
  path: string;
  /** Contextos de tela atendidos. Vazio apenas na visão geral. */
  contexts: string[];
  steps: TourStep[];
  windows?: TourWindow[];
  /** Trilha de visão geral do perfil: funciona em qualquer tela da área. */
  overview?: boolean;
  /** Só aparece no índice depois que a própria tela confirmou o acesso da pessoa. */
  onlyInContext?: boolean;
  recurso?: Recurso[];
  /** Nome quando só uma das partes está liberada. */
  nomeCom?: Partial<Record<Recurso, string>>;
}

export type GuideStatus = 'paused' | 'skipped' | 'done';
export type InviteStatus = 'accepted' | 'later' | 'never';

export interface GuideProgress {
  status: GuideStatus;
  version: number;
  step?: string;
}

export interface TourPrefs {
  invite?: { status: InviteStatus; version: number };
  guides: Record<string, GuideProgress>;
}
