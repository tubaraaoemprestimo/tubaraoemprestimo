import { api } from './apiClient';

/**
 * Abre um arquivo privado. O link que veio na tela vale 5 minutos: na hora de abrir pedimos outro, e o servidor confere de novo se é da pessoa.
 * A janela é aberta no toque (senão o celular bloqueia) e recebe o endereço depois.
 */
export async function linkNovo(url: string): Promise<string | null> {
  if (!url.includes('/api/arquivos/')) return url;
  const { data } = await api.post<{ url: string }>('/arquivos/-/renovar', { url });
  return data?.url || null;
}
export async function abrirPrivado(url: string): Promise<boolean> {
  const janela = window.open('', '_blank'); if (janela) janela.opener = null;
  const novo = await linkNovo(url);
  if (!novo) { janela?.close(); return false; }
  if (janela) janela.location.replace(novo); else window.location.assign(novo);
  return true;
}
