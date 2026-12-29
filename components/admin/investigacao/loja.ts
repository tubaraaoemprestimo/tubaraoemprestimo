import type React from 'react';
import { useSyncExternalStore } from 'react';

/**
 * Investigação dos números do painel administrativo.
 * `cartao(chave, origem)` devolve as propriedades que tornam um card investigável; a janela única mora no layout do admin.
 * Só lê. O clique num botão, link ou campo dentro do card continua sendo dele.
 */
export type Familia = 'movimentos' | 'parcelas' | 'contratos' | 'pedidos' | 'clientes' | 'comprovantes' | 'cobrancas';
export interface Alvo { familia: Familia; id: string; titulo?: string }
export type Texto = string | number | null | undefined;
/** Linha que a tela já tem no navegador. `soma` é quanto ela acrescenta ao número do card, na mesma unidade dele. */
export interface Registro { id: string; titulo: string; detalhe?: string; quando?: string | null; situacao?: string; valor?: string; soma?: number; campos?: [string, Texto][]; evento?: Alvo }
export interface Filtro { periodo?: string; de?: string; ate?: string }
/** Número calculado no servidor: mesma seleção no card, na série e no detalhe. */
export interface DoServidor { indicador: string; filtro?: Filtro; /** Filtro já escolhido na lista, quando o card é uma parte do indicador. */ selecao?: { origem?: string; situacao?: string; modalidade?: string }; visto?: { valor: number | null; corte: string } }
/** Número que a tela calcula com registros que ela já carregou. */
export interface DaTela { titulo: string; valor: string; definicao: string; fonte: string; periodo?: string; inclui?: string[]; exclui?: string[]; /** O que falta ou não é confiável neste número. */ aviso?: string; registros?: Registro[]; /** Total esperado, quando `soma` existe. */ total?: number; formatar?: (n: number) => string; campos?: [string, Texto][]; rota?: { rotulo: string; para: string } }
export type Origem = DoServidor | { evento: Alvo } | DaTela;

interface Estado { pilha: { n: number; chave: string; origem: Origem }[]; foco: HTMLElement | null; centro: { x: number; y: number } | null; /** Saiu para uma ficha completa e pode voltar. */ guardada: boolean }
let estado: Estado = { pilha: [], foco: null, centro: null, guardada: false }, n = 0;
const ouvintes = new Set<() => void>();
const mudar = (e: Partial<Estado>) => { estado = { ...estado, ...e }; ouvintes.forEach(f => f()); };
export const useInvestigacao = () => useSyncExternalStore(f => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => estado);

export const investigacao = {
  abrir(chave: string, origem: Origem, el?: HTMLElement | null) {
    const r = el?.getBoundingClientRect();
    mudar({ pilha: [{ n: ++n, chave, origem }], foco: el || null, centro: r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null, guardada: false });
  },
  entrar(origem: Origem) { mudar({ pilha: [...estado.pilha, { n: ++n, chave: estado.pilha[0]?.chave || '', origem }] }); },
  voltar() { mudar({ pilha: estado.pilha.slice(0, -1) }); },
  /** Guarda a trilha enquanto a pessoa abre a ficha completa. */
  guardar() { mudar({ guardada: true, foco: null }); },
  retomar() { mudar({ guardada: false, centro: null }); },
  /** Sai e esquece os dados. */
  fechar() { mudar({ pilha: [], guardada: false, foco: null, centro: null }); },
};

const CONTROLE = 'button,a,input,select,textarea,label,summary,[role="button"],[role="switch"],[role="tab"],[contenteditable="true"]';
const resolver = (o: Origem | (() => Origem)) => (typeof o === 'function' ? o() : o);
function clicouNoCard(e: React.MouseEvent<HTMLElement>) {
  if (e.defaultPrevented || e.button !== 0) return false;
  const c = (e.target as Element).closest?.(CONTROLE);
  if (c && c !== e.currentTarget && e.currentTarget.contains(c)) return false;
  return !String(window.getSelection?.() || '').trim();
}
const doTeclado = (abrir: (el: HTMLElement) => void) => (e: React.KeyboardEvent<HTMLElement>) => {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault(); abrir(e.currentTarget);
};

/** Card sem controles dentro: o card inteiro é o botão. */
export function cartao(chave: string, origem: Origem | (() => Origem)): React.HTMLAttributes<HTMLElement> & Record<string, unknown> {
  const abrir = (el: HTMLElement) => investigacao.abrir(chave, resolver(origem), el);
  return { role: 'button', tabIndex: 0, 'aria-haspopup': 'dialog', 'data-investigar': chave, onClick: e => { if (clicouNoCard(e)) abrir(e.currentTarget); }, onKeyDown: doTeclado(abrir) };
}
/** Card, linha de tabela ou bloco que tem botões próprios: o corpo livre abre, e o teclado usa o `VerDetalhes` colocado dentro dele. */
export function corpo(chave: string, origem: Origem | (() => Origem)): React.HTMLAttributes<HTMLElement> & Record<string, unknown> {
  return { 'data-investigar': chave, onClick: e => { if (clicouNoCard(e)) investigacao.abrir(chave, resolver(origem), e.currentTarget.querySelector<HTMLElement>('[data-ver-detalhes]') || e.currentTarget); } };
}
export const abrirDe = (chave: string, origem: Origem | (() => Origem)) => (e: React.MouseEvent<HTMLElement>) => { e.stopPropagation(); investigacao.abrir(chave, resolver(origem), e.currentTarget); };
export const evento = (familia: Familia, id: string, titulo?: string): Origem => ({ evento: { familia, id, titulo } });

export const reais = (centavos: number | null | undefined) => (centavos == null ? 'Indisponível' : (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
export const brl = (valor: number | null | undefined) => (valor == null || Number.isNaN(Number(valor)) ? 'Indisponível' : Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const FUSO = { timeZone: 'America/Sao_Paulo' } as const;
export const dataHora = (d?: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { ...FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Sem data');
export const dia = (d?: string | null) => { if (!d) return 'Sem data'; const c = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d); return c ? `${c[3]}/${c[2]}/${c[1]}` : new Date(d).toLocaleDateString('pt-BR', FUSO); };
export const hora = (d?: string | null) => (d ? new Date(d).toLocaleTimeString('pt-BR', { ...FUSO, hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
export const mostrar = (v: number | null | undefined, unidade: string) => (v == null ? 'Indisponível' : unidade === 'dinheiro' || unidade === 'media' ? reais(v) : unidade === 'percentual' ? `${v.toLocaleString('pt-BR')}%` : v.toLocaleString('pt-BR'));
const SITUACAO: Record<string, string> = { PENDING: 'Pendente', APPROVED: 'Aprovado', REJECTED: 'Recusado', ACTIVE: 'Ativo', COMPLETED: 'Concluído', PAID: 'Pago', CANCELLED: 'Cancelado', EXPIRED: 'Expirado', PAUSED: 'Pausado', DEFAULTED: 'Inadimplente', DEFAULT: 'Em atraso', WAITING_DOCS: 'Aguardando documento', PENDING_ACCEPTANCE: 'Aguardando aceite', RETURNING_PENDING: 'Pendente, cliente antigo', OPEN: 'Em aberto', LATE: 'Vencida', AWAITING_CONFIRMATION: 'Aguardando conferência', PAYMENT_LINK_CREATED: 'Link criado', NEEDS_REVIEW: 'Em conferência', CONFIRMING: 'Confirmando', FAILED: 'Falhou', BLOCKED: 'Bloqueado', INACTIVE: 'Inativo', INTEREST_ONLY: 'Juros', FULL: 'Quitação', INSTALLMENT: 'Parcela', AUTONOMO: 'Autônomo', LIMPA_NOME: 'Limpa Nome', GARANTIA: 'Garantia', GARANTIA_VEICULO: 'Garantia de veículo', MOTO: 'Moto', INVESTIDOR: 'Investidor', payment_confirmed: 'Pagamento confirmado', checkout_created: 'Link de pagamento criado', charge_created: 'Cobrança criada', payment_needs_review: 'Enviado para conferência', payment_duplicate: 'Aviso repetido, sem efeito', payment_quote_changed: 'Valor divergente', LOAN_SETTLE_ALL: 'Quitação pelo painel', LOAN_ADMIN_EDIT: 'Contrato editado' };
export const legivel = (s?: string | null) => (s ? SITUACAO[s] || s : '');
