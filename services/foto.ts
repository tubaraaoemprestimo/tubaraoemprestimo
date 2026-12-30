import { useEffect, useState } from 'react';
import { api } from './apiClient';
import { AlvoFicha, comprovanteDe } from './operacao360';

/**
 * Foto de perfil. A imagem nunca tem endereço próprio: vem da API com a sessão da pessoa e fica só na memória desta página.
 * No aparelho guarda-se apenas a versão (um identificador), que diz se há foto e se ela mudou.
 */
export type Tamanho = 'p' | 'g';
type Resposta = { data: Blob | null; error: any };
/** De quem é a foto e por qual permissão ela é pedida. */
export type Fonte = { quem: string; pedir: (t: Tamanho, signal?: AbortSignal) => Promise<Resposta> };
const binario = (signal?: AbortSignal) => ({ responseType: 'blob' as const, timeout: 20000, signal });

export const minhaFoto = (userId: string): Fonte => ({ quem: `eu:${userId}`, pedir: (t, s) => api.get<Blob>('/auth/foto', { params: { t }, ...binario(s) }) });
export const fotoDoCliente = (id: string): Fonte => ({ quem: `cliente:${id}`, pedir: (t, s) => api.get<Blob>(`/customers/${id}/foto`, { params: { t }, ...binario(s) }) });
/** Na ficha 360: a mesma identidade confirmada que abriu a ficha. */
export const fotoDaFicha = (alvo: AlvoFicha, clienteId: string): Fonte => ({
  quem: `ficha:${'conversaId' in alvo ? alvo.conversaId : ''}:${clienteId}`,
  pedir: (t, s) => ('conversaId' in alvo
    ? api.post<Blob>(`/operacao/conversas/${alvo.conversaId}/foto`, { t, comprovante: comprovanteDe(alvo.conversaId)?.token }, binario(s))
    : api.post<Blob>(`/operacao/clientes/${alvo.clienteId}/foto`, { t }, binario(s))),
});

/** Recusa do servidor chega como arquivo quando o pedido é de imagem. */
export async function lerRecusa(e: any): Promise<{ error?: string; code?: string } | string> {
  if (!(e instanceof Blob)) return e;
  try { return JSON.parse(await e.text()); } catch { return {}; }
}
/** `ausente`: não há foto ou o acesso acabou. `falhou`: vale tentar de novo. */
export async function carregarFoto(f: Fonte, t: Tamanho, signal?: AbortSignal): Promise<{ url?: string; blob?: Blob; ausente?: boolean; falhou?: boolean }> {
  const { data, error } = await f.pedir(t, signal);
  if (data instanceof Blob && data.size) return { url: URL.createObjectURL(data), blob: data };
  const e = await lerRecusa(error);
  return typeof e === 'string' || e?.code === 'INDISPONIVEL' || e?.code === 'OCUPADO' ? { falhou: true } : { ausente: true };
}

// ───────── Miniaturas ─────────
const miniaturas = new Map<string, Promise<string | null>>();
const MAXIMO = 300;
const soltar = (p: Promise<string | null>) => { void p.then(u => { if (u) URL.revokeObjectURL(u); }); };
export function miniatura(f: Fonte, versao: string): Promise<string | null> {
  const k = `${f.quem}|${versao}`, ja = miniaturas.get(k);
  if (ja) return ja;
  const p = carregarFoto(f, 'p').then(r => { if (!r.url) miniaturas.delete(k); return r.url || null; });
  miniaturas.set(k, p);
  if (miniaturas.size > MAXIMO) { const [velha, u] = miniaturas.entries().next().value!; miniaturas.delete(velha); soltar(u); }
  return p;
}
/** Fim da sessão: nada da conta que saiu fica na memória. */
export function limparFotos() { miniaturas.forEach(soltar); miniaturas.clear(); }

// ───────── A minha ─────────
const CHAVE = 'tubarao_user', AVISO = 'tubarao:foto';
const conta = (): any => { try { return JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch { return null; } };
function aplicar(versao: string | null) {
  const u = conta();
  if (!u || ((u.foto ?? null) === versao && !u.avatarUrl)) return;
  const { avatarUrl: _antiga, ...resto } = u;
  try { localStorage.setItem(CHAVE, JSON.stringify({ ...resto, foto: versao })); } catch { /* sem espaço: vale até recarregar */ }
  window.dispatchEvent(new Event(AVISO));
}
/** O servidor respondeu quem é a pessoa: aproveita para saber se a foto mudou em outro aparelho. */
export const sincronizarFoto = (user: any) => { if (user?.id && user.id === conta()?.id && 'foto' in user) aplicar(user.foto ?? null); };
export function useMinhaFoto(): string | null {
  const [v, setV] = useState<string | null>(() => conta()?.foto ?? null);
  useEffect(() => {
    const ler = () => setV(conta()?.foto ?? null);
    ler(); window.addEventListener(AVISO, ler); window.addEventListener('storage', ler);
    return () => { window.removeEventListener(AVISO, ler); window.removeEventListener('storage', ler); };
  }, []);
  return v;
}

const OUTRA = 'A conta mudou durante o envio. A foto não foi alterada.';
/** Só muda a tela depois que o servidor confirmou, e só se ainda for a mesma pessoa. Devolve a mensagem de erro, ou null. */
async function gravar(userId: string, pedir: () => Promise<{ data: any; error: any }>): Promise<string | null> {
  if (conta()?.id !== userId) return OUTRA;
  const { data, error } = await pedir();
  if (conta()?.id !== userId) return OUTRA;
  if (!data) return typeof error === 'string' || !error ? 'Sem conexão com o servidor. A foto não foi alterada. Tente de novo.' : error.error || 'Não foi possível salvar a foto. Tente de novo.';
  aplicar(data.foto ?? null);
  return null;
}
export const enviarFoto = (foto: Blob, userId: string) => {
  const f = new FormData(); f.append('foto', foto, 'foto.jpg');
  return gravar(userId, () => api.post<any>('/auth/foto', f, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 30000 }));
};
export const removerMinhaFoto = (userId: string) => gravar(userId, () => api.delete<any>('/auth/foto'));
export const FOTO_NAO_SALVA = 'Cadastro concluído. Não foi possível salvar a foto. Tente novamente em Meu Perfil.';

// ───────── Arquivo escolhido ─────────
export const AVISO_EQUIPE = 'Opcional, só para personalizar seu perfil. Nossa equipe autorizada pode ver e ampliar a foto no atendimento.';
/** Confere pelo conteúdo, não pelo nome. O servidor confere de novo. */
export async function conferirArquivo(f: Blob): Promise<string | null> {
  if (f.size > 8 * 1024 * 1024) return 'A foto precisa ter até 8 MB. Escolha outra ou reduza o tamanho.';
  const b = new Uint8Array(await f.slice(0, 16).arrayBuffer()), t = String.fromCharCode(...b);
  if ((b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (b[0] === 0x89 && t.slice(1, 4) === 'PNG') || (t.startsWith('RIFF') && t.slice(8, 12) === 'WEBP')) return null;
  return /^ftyp(hei|hev|mif|msf)/.test(t.slice(4, 12)) ? 'Esta foto está no formato HEIC. Envie uma cópia em JPEG, PNG ou WebP.' : 'Use uma foto JPEG, PNG ou WebP.';
}
