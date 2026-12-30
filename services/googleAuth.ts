import { api } from './apiClient';

/**
 * Entrar com Google (Google Identity Services). O navegador só recebe o comprovante do Google e o entrega ao servidor:
 * nada do Google é guardado aqui, e quem decide se entra é o servidor.
 */
export type Finalidade = 'ENTRAR' | 'ATIVAR' | 'VINCULAR' | 'CONFIRMAR';
/** Vale para um único pedido, por poucos minutos, e fica só na memória. */
export type Prova = { credential: string; desafio: string; verificador: string };
export type Local = { latitude: number; longitude: number; accuracy: number } | null;
type Desafio = { desafio: string; nonce: string; verificador: string; validoPorMs: number };

const SCRIPT = 'https://accounts.google.com/gsi/client';
const PILOTO = 'tubarao.google.piloto';

/** Endereço de homologação: #/login?google=piloto. Só tem efeito quando o servidor está em modo piloto. */
function emPiloto(): boolean {
  try { if (/[?&]google=piloto\b/.test(location.hash)) sessionStorage.setItem(PILOTO, '1'); return sessionStorage.getItem(PILOTO) === '1'; } catch { return /[?&]google=piloto\b/.test(location.hash); }
}

let consulta: Promise<{ modo?: string; clientId?: string | null; exigeLocalizacao?: boolean } | null> | null = null;
/** Client ID quando a entrada com Google está liberada para esta pessoa; null esconde o botão. */
export async function clienteGoogle(): Promise<string | null> {
  consulta ??= api.get<any>('/auth/google/config').then(({ data }) => { if (!data?.modo) consulta = null; return data; });
  const c = await consulta;
  if (c?.modo !== 'ligado' && !(c?.modo === 'piloto' && emPiloto())) return null;
  const local = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  // O servidor só aceita comprovante do Client ID dele. Se a publicação tiver outro, o botão não aparece em vez de falhar no fim.
  return c.clientId && (!local || local === c.clientId) ? c.clientId : null;
}

/** A equipe pode dispensar a localização em emergência; a tela segue o que o servidor exige. */
export const exigeLocal = async () => (await consulta)?.exigeLocalizacao !== false;

let carga: Promise<any> | null = null;
export function carregarGoogle(): Promise<any> {
  const g = () => (window as any).google?.accounts?.id;
  if (g()) return Promise.resolve(g());
  carga ??= new Promise((ok, falha) => {
    const s = document.createElement('script'), fim = setTimeout(() => erro(), 12000);
    const erro = () => { clearTimeout(fim); s.remove(); carga = null; falha(new Error('indisponivel')); };
    s.src = SCRIPT; s.async = true; s.onload = () => { clearTimeout(fim); g() ? ok(g()) : erro(); }; s.onerror = erro;
    document.head.appendChild(s);
  });
  return carga;
}

/** Navegador aberto dentro de outro aplicativo (WhatsApp, Instagram, Facebook): o Google recusa a entrada nele. */
export const navegadorInterno = (ua = navigator.userAgent) => /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|TikTok|musical_ly|; wv\)/i.test(ua);
export const appInstalado = () => { try { return window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true; } catch { return false; } };

export const pedirDesafio = async (finalidade: Finalidade): Promise<Desafio | null> => (await api.post<Desafio>('/auth/google/desafio', { finalidade })).data;

/** O cliente de API devolve texto quando não houve resposta e objeto quando o servidor recusou. */
export const mensagemDe = (e: any, padrao = 'Não foi possível concluir agora. Tente de novo.') => (typeof e === 'string' ? 'Sem conexão com o servidor. Confira a internet e tente de novo.' : e?.error || padrao);

export const google = {
  entrar: (p: Prova, l: Local) => api.post<any>('/auth/google/entrar', { ...p, ...l }),
  vincularExistente: (pendente: string, password: string, l: Local) => api.post<any>('/auth/google/vincular-existente', { pendente, password, confirmo: true, ...l }),
  salvar: (pendente: string, d: { name: string; phone: string }) => api.post<any>('/auth/google/cadastro/salvar', { pendente, name: d.name, phone: d.phone }),
  concluir: (pendente: string, d: { name: string; phone: string; cpf: string; acceptTerms: boolean; referralCode?: string }, l: Local) => api.post<any>('/auth/google/cadastro/concluir', { pendente, ...d, ...l }),
  /** Foto da conta Google que acabou de ser conferida, só para mostrar. */
  fotoDoCadastro: (pendente: string) => api.post<Blob>('/auth/google/cadastro/foto', { pendente }, { responseType: 'blob', timeout: 15000 }),
  foto: (p: Prova) => api.post<Blob>('/auth/google/foto', p, { responseType: 'blob', timeout: 20000 }),
  minhaConta: () => api.get<{ disponivel: boolean; vinculado: boolean; email: string | null; desde: string | null; temSenha: boolean }>('/auth/google/minha-conta'),
  vincular: (p: Prova, password: string) => api.post<any>('/auth/google/vincular', { ...p, password }),
  desvincular: (password: string) => api.post<any>('/auth/google/desvincular', { password }),
  criarSenha: (p: Prova, newPassword: string) => api.post<any>('/auth/google/senha', { ...p, newPassword }),
};
