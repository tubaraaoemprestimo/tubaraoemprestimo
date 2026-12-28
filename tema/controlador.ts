import { useLayoutEffect, useSyncExternalStore } from 'react';
import { accountKey } from '../components/tour/storage';

// Aparência do aplicativo: branco ou preto. Só muda cores nesta tela e neste aparelho.
// Nunca chama o servidor, não lê papel nem permissão e não toca em chaves de outras partes.

export type Tema = 'branco' | 'preto';

/** Escolha feita sem conta aberta. A de cada conta usa a mesma chave com um resumo irreversível do identificador. */
export const CHAVE = 'tubarao:aparencia:v1';
/** Último tema mostrado, só para a primeira pintura (lido também pelo index.html). */
export const CHAVE_INICIO = `${CHAVE}:inicio`;
export const PADRAO: Tema = 'preto';

/** Páginas comerciais: não fazem parte do aplicativo e continuam com o desenho próprio. A mesma lista está no index.html. */
const COMERCIAIS = /^\/(site|qualificacao|funil|demo)(\/|$)/;
export const paginaComercial = (caminho: string) => COMERCIAIS.test(caminho);

const COR_DA_BARRA: Record<Tema, string> = { preto: '#D4AF37', branco: '#FFFFFF' };
const valido = (v: unknown): v is Tema => v === 'branco' || v === 'preto';
const memoria = new Map<string, Tema>(); // vale quando o navegador bloqueia o armazenamento
const ouvintes = new Set<() => void>();
let escolhido: Tema = PADRAO;
let comercial = false;

function ler(chave: string): Tema | null {
  try { const v = localStorage.getItem(chave); if (valido(v)) return v; } catch { /* bloqueado */ }
  return memoria.get(chave) ?? null;
}

function guardar(chave: string, tema: Tema) {
  memoria.set(chave, tema);
  try { localStorage.setItem(chave, tema); } catch { /* fica em memória */ }
}

function chaveAtual(): string {
  try {
    const conta = accountKey(JSON.parse(localStorage.getItem('tubarao_user') || 'null')?.id);
    return conta ? `${CHAVE}:${conta}` : CHAVE;
  } catch { return CHAVE; }
}

function pintar() {
  const tema = comercial ? PADRAO : escolhido, raiz = document.documentElement;
  if (raiz.getAttribute('data-tubarao-theme') !== tema) raiz.setAttribute('data-tubarao-theme', tema);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COR_DA_BARRA[tema]);
}

/** Relê a preferência da conta aberta. Sem escolha válida, vale a do aparelho; sem nenhuma, o preto. */
export function reavaliar() {
  const tema = ler(chaveAtual()) ?? ler(CHAVE) ?? PADRAO, mudou = tema !== escolhido;
  escolhido = tema;
  if (ler(CHAVE_INICIO) !== tema && (tema !== PADRAO || ler(CHAVE_INICIO))) guardar(CHAVE_INICIO, tema);
  pintar();
  if (mudou) ouvintes.forEach((avisar) => avisar());
}

export function escolherTema(tema: Tema) {
  if (!valido(tema)) return;
  guardar(chaveAtual(), tema);
  reavaliar();
}

export const temaEscolhido = () => escolhido;

const assinar = (avisar: () => void) => { ouvintes.add(avisar); return () => { ouvintes.delete(avisar); }; };
export const useTema = (): Tema => useSyncExternalStore(assinar, temaEscolhido);

/** Acompanha a tela aberta: página comercial fica fora do tema, e entrar ou sair da conta relê a preferência. */
export function useTemaDaTela(caminho: string) {
  useLayoutEffect(() => { comercial = paginaComercial(caminho); reavaliar(); }, [caminho]);
}

if (typeof window !== 'undefined') {
  comercial = paginaComercial(window.location.hash.replace(/^#/, '').split('?')[0]);
  // Outra aba do mesmo aparelho. Um ouvinte só, durante toda a vida da página.
  window.addEventListener('storage', (e) => {
    if (e.key && e.key !== 'tubarao_user' && !e.key.startsWith(CHAVE)) return;
    if (e.key && valido(e.newValue)) memoria.delete(e.key);
    reavaliar();
  });
  reavaliar();
}
