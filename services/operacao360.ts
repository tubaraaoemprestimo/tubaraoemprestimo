import { useEffect, useRef, useSyncExternalStore } from 'react';
import { api } from './apiClient';

/**
 * Operação 360 no painel: capacidades liberadas pelo servidor, chamadas e memória da sessão.
 * Nada aqui vai para localStorage, cache ou endereço: rascunhos e fichas vivem só na memória e somem ao sair.
 */
export type Capacidades = { whatsapp: boolean; cliente: boolean; promessas: boolean; central: boolean };
const NENHUMA: Capacidades = { whatsapp: false, cliente: false, promessas: false, central: false };
let capacidades = NENHUMA;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach(f => f());
const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

/** Recebe o que o servidor mandou na verificação de acesso que o painel já faz. Ausente = tudo desligado. */
export function definirCapacidades(c?: Partial<Capacidades> | null) {
  const n: Capacidades = c ? { whatsapp: c.whatsapp === true, cliente: c.cliente === true, promessas: c.promessas === true, central: c.central === true } : NENHUMA;
  if ((Object.keys(n) as (keyof Capacidades)[]).every(k => n[k] === capacidades[k])) return;
  capacidades = n; avisar();
}
export const useCapacidades = () => useSyncExternalStore(assinar, () => capacidades);
export const temCapacidade = (k: keyof Capacidades) => capacidades[k];

// ───────── Tipos ─────────
export type Credito = { tipo: string; id: string; valorCentavos: number; em: string; origem: string; vinculo: 'RECORRENCIA' | 'CONTRATO'; usadoEmOutra: boolean };
export type Promessa = {
  id: string; versao: number; clienteId: string; cliente: string | null; modalidade: 'LOAN' | 'PHONE'; contratoId: string; contratoRef: string; produto: string; parcelaId: string | null;
  obrigacao: { tipo: string; rotulo: string; vencimento: string | null; abertoCentavos: number | null; situacao: string | null };
  valorCentavos: number; data: string; hora: string | null; estado: 'OPEN' | 'FULFILLED' | 'BROKEN' | 'CANCELLED' | 'REPLACED'; prazo: 'AGENDADA' | 'PARA_HOJE' | 'PRAZO_PASSADO' | null;
  autor: { id: string; nome: string | null }; responsavel: { id: string; nome: string | null }; observacao: string | null; origem: string; conversaId: string | null; mensagemId: string | null;
  substitui: string | null; criadaEm: string; atualizadaEm: string;
  conferencia: { situacao: 'SEM_PAGAMENTO' | 'A_CONFERIR' | 'COMPATIVEL' | 'CONFIRMADA' | 'REVISAR'; motivo: string; creditos: Credito[]; comprovantesPendentes: number };
  historico?: { acao: string; por: string | null; motivo: string | null; mudancas: any; em: string }[];
};
export type Obrigacao = { id: string; vencimento: string; abertoCentavos: number; tipo: string; emConferencia: boolean };
export type Contrato = {
  id: string; modalidade: 'LOAN' | 'PHONE'; ref: string; produto: string; situacao: string; vivo: boolean; antigo: boolean; saldoConferido: boolean;
  principalCentavos: number | null; cobrancasCentavos: number | null; quitacaoCentavos: number | null; vencidoCentavos: number; diasAtraso: number;
  proxima: Obrigacao | null; parcelas: { pagas: number; abertas: number; vencidas: number }; elegiveis: Obrigacao[]; haMais: boolean; permiteSemParcela: boolean;
};
export type Secao<T> = { ok: true; origem: string; dados: T } | { ok: false; origem: string };
export type Ficha = {
  cliente: { id: string; nome: string; contato: string | null; situacao: string; score: number | null; antigo: boolean; contaNoApp: boolean; /** Versão da foto de perfil, só com a permissão de cliente. */ foto?: string | null }; geradaEm: string;
  atendimento: Secao<{ conversaId: string; em: string; modo: string; responsavel: string | null } | null>; contratos: Secao<Contrato[]>;
  pagamentos: Secao<{ id: string; contratoRef: string; tipo: string; valorCentavos: number | null; em: string }[]>;
  comprovantes: Secao<{ id: string; valorCentavos: number | null; em: string }[]>; promessas?: Secao<{ itens: Promessa[]; haMais: boolean }>;
  /** Situação de contrato, acesso, ativação e faltas, com a mesma regra da lista de clientes. */ cadastro?: Secao<any>;
};
export type Erro = { mensagem: string; codigo?: string; semResposta?: boolean; existente?: { id: string; data: string; valorCentavos: number }; abertoCentavos?: number };
/** O cliente de API devolve texto quando a rede falhou e objeto quando o servidor respondeu. */
export const lerErro = (e: any): Erro => (typeof e === 'string' || !e ? { mensagem: 'Sem resposta do servidor. Confira a conexão.', semResposta: true } : { ...e, mensagem: e.error || 'Não foi possível concluir.' });

// ───────── Memória da sessão ─────────
export type EstadoInbox = { filter: string; line: string; tag: string; q: string; selId: string | null; view: 'list' | 'chat' | 'info'; panel: boolean; rolagem: number };
type Comprovante = { token: string; clienteId: string };
/** Envio sem resposta do servidor: guarda a chave para consultar antes de oferecer nova tentativa. */
export type EnvioIncerto = { clientRequestId: string; payload: any; emCurso?: boolean; naoRecebido?: boolean };
/** Anexo ou gravação ainda não enviada. Só na memória desta aba, como o rascunho. */
export type ArquivoPendente = { anexo?: File; audio?: Blob };
const memoria = { rascunhos: new Map<string, string>(), formularios: new Map<string, any>(), comprovantes: new Map<string, Comprovante>(), envios: new Map<string, EnvioIncerto>(), arquivos: new Map<string, ArquivoPendente>(), inbox: null as EstadoInbox | null, central: { busca: '', rolagem: 0 } };
export const rascunho = {
  // Vale para toda a equipe: só memória desta aba, apagada ao sair.
  ler: (conversaId: string) => memoria.rascunhos.get(conversaId) || '',
  guardar: (conversaId: string, texto: string) => { if (texto) memoria.rascunhos.set(conversaId, texto); else memoria.rascunhos.delete(conversaId); },
};
export const arquivoPendente = {
  ler: (conversaId: string) => memoria.arquivos.get(conversaId) || null,
  guardar: (conversaId: string, a: ArquivoPendente | null) => { if (a?.anexo || a?.audio) memoria.arquivos.set(conversaId, a); else memoria.arquivos.delete(conversaId); },
};
export const estadoInbox = { ler: () => (capacidades.whatsapp ? memoria.inbox : null), guardar: (e: EstadoInbox) => { if (capacidades.whatsapp) memoria.inbox = e; } };
export const formulario = { ler: (k: string) => memoria.formularios.get(k), guardar: (k: string, v: any) => { if (v) memoria.formularios.set(k, v); else memoria.formularios.delete(k); } };
/** Fica fora da tela da conversa: quem troca de conversa durante o envio, ao voltar, encontra o envio e não consegue repetir. Vale para toda a equipe, como o rascunho. */
export const envioIncerto = {
  ler: (conversaId: string) => memoria.envios.get(conversaId) || null,
  guardar: (conversaId: string, e: EnvioIncerto | null) => { if (e) memoria.envios.set(conversaId, e); else memoria.envios.delete(conversaId); avisar(); },
};
export const useEnvioIncerto = (conversaId: string) => useSyncExternalStore(assinar, () => envioIncerto.ler(conversaId));
export const memoriaCentral = memoria.central;
export const comprovanteDe = (conversaId: string) => memoria.comprovantes.get(conversaId);
export const useConferida = (conversaId: string) => useSyncExternalStore(assinar, () => memoria.comprovantes.has(conversaId));

// ───────── Fichas ─────────
export type EstadoFicha = { carregando: boolean; erro: string | null; identidade: 'VINCULO' | 'CONFERENCIA' | 'CADASTRO' | 'PENDENTE' | null; ficha: Ficha | null };
type Entrada = EstadoFicha & { pedido: number; usos: number };
const fichas = new Map<string, Entrada>();
const VAZIA: EstadoFicha = { carregando: true, erro: null, identidade: null, ficha: null };
export type AlvoFicha = { conversaId: string } | { clienteId: string };
const chaveDe = (a: AlvoFicha) => ('conversaId' in a ? `v:${a.conversaId}` : `c:${a.clienteId}`);

/**
 * Uma leitura por alvo, dividida por quem estiver olhando (faixa da conversa, ficha, formulário).
 * A resposta grava no alvo que a pediu: uma resposta atrasada da conversa A nunca aparece na B.
 */
async function carregar(chave: string, zerar = false) {
  const e = fichas.get(chave); if (!e) return;
  const pedido = e.pedido + 1, id = chave.slice(2);
  fichas.set(chave, { ...e, ...(zerar ? VAZIA : {}), pedido, carregando: true, erro: null }); avisar();
  const { data, error } = chave[0] === 'v' ? await api.post<any>(`/operacao/conversas/${id}/ficha`, { comprovante: memoria.comprovantes.get(id)?.token }) : await api.post<any>(`/operacao/clientes/${id}/ficha`, {});
  const agora = fichas.get(chave); if (!agora || agora.pedido !== pedido) return;
  if (data?.identidade === 'PENDENTE') memoria.comprovantes.delete(id);
  fichas.set(chave, data ? { ...agora, carregando: false, identidade: data.identidade, ficha: data.ficha } : { ...agora, carregando: false, erro: lerErro(error).mensagem });
  avisar();
}
export function useFicha(alvo: AlvoFicha | null, versao?: unknown): EstadoFicha & { recarregar: () => void } {
  const chave = alvo ? chaveDe(alvo) : '';
  useEffect(() => {
    if (!chave) return;
    const e = fichas.get(chave);
    fichas.set(chave, e ? { ...e, usos: e.usos + 1 } : { ...VAZIA, pedido: 0, usos: 1 });
    if (!e || !e.usos) carregar(chave);
    return () => { const x = fichas.get(chave); if (!x) return; if (x.usos <= 1) fichas.delete(chave); else fichas.set(chave, { ...x, usos: x.usos - 1 }); };
  }, [chave]);
  // Vínculo mudou na conversa: some a ficha do cliente anterior antes de reler a identidade.
  const visto = useRef({ chave, versao });
  useEffect(() => {
    const antes = visto.current; visto.current = { chave, versao };
    if (chave && antes.chave === chave && antes.versao !== versao) carregar(chave, true);
  }, [chave, versao]);
  const estado = useSyncExternalStore(assinar, () => fichas.get(chave) || VAZIA);
  return { ...estado, recarregar: () => carregar(chave) };
}

/** Onde estão os contratos na lateral da conversa. 'fora': a ficha 360 falhou, não carregou ou veio sem contratos. */
export type Contratos360 = 'carregando' | 'mostrando' | 'fora';
/**
 * O bloco original "Contratos" só sai da lateral quando a ficha 360 os mostra no lugar. A chave de promessas não interfere.
 * mesmoCliente: o cadastro lido é o do vínculo atual da conversa.
 */
export const usaContratosOriginais = (com360: boolean, cliente: boolean, contratos360: Contratos360, mesmoCliente: boolean) => !com360 || (mesmoCliente && (!cliente || contratos360 === 'fora'));

const mudancas = new Set<() => void>();
export const aoMudarPromessa = (f: () => void) => { mudancas.add(f); return () => { mudancas.delete(f); }; };
/** Uma promessa mudou (aqui ou em outra sessão): relê só as fichas abertas daquele cliente e avisa a Central. */
export function promessaMudou(p: { customerId?: string | null; conversationId?: string | null }) {
  for (const [k, e] of fichas) if (k === `v:${p.conversationId}` || (p.customerId && (k === `c:${p.customerId}` || e.ficha?.cliente.id === p.customerId))) carregar(k);
  mudancas.forEach(f => f());
}

/** Fim da sessão: apaga rascunhos, fichas, comprovantes e capacidades. */
export function limparOperacao360() {
  memoria.rascunhos.clear(); memoria.formularios.clear(); memoria.comprovantes.clear(); memoria.envios.clear(); memoria.arquivos.clear(); memoria.inbox = null; memoria.central.busca = ''; memoria.central.rolagem = 0; fichas.clear();
  capacidades = NENHUMA; avisar();
}

// ───────── Comandos ─────────
export type Candidato = { id: string; nome: string; cpf: string | null; telefone: string | null; contratos: number; podeConferir: boolean };
export const buscarCandidatos = (q: string) => api.post<{ itens: Candidato[] }>('/operacao/clientes/busca', { q });
export async function conferirIdentidade(conversaId: string, clienteId: string, cpfFinal: string): Promise<Erro | null> {
  const { data, error } = await api.post<any>(`/operacao/conversas/${conversaId}/conferir`, { clienteId, cpfFinal });
  if (!data) return lerErro(error);
  memoria.comprovantes.set(conversaId, { token: data.comprovante, clienteId });
  await carregar(`v:${conversaId}`);
  return null;
}
export const novaChave = () => (crypto as any).randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
async function comando(rota: string, corpo: object): Promise<{ promessa?: Promessa; erro?: Erro }> {
  const { data, error } = await api.post<any>(rota, corpo);
  if (!data) return { erro: lerErro(error) };
  promessaMudou({ customerId: data.promessa.clienteId, conversationId: data.promessa.conversaId });
  return { promessa: data.promessa };
}
export const criarPromessa = (corpo: any) => comando('/operacao/promessas', { ...corpo, ...(corpo.conversaId ? { verificacao: comprovanteDe(corpo.conversaId)?.token } : {}) });
export const agirPromessa = (id: string, acao: string, corpo: object) => comando(`/operacao/promessas/${id}/${acao}`, corpo);
export const lerPromessasDoCliente = (id: string, pagina: number) => api.post<{ itens: Promessa[]; haMais: boolean }>(`/operacao/clientes/${id}/promessas`, { pagina });
export const lerPromessa = (id: string) => api.post<{ promessa: Promessa }>(`/operacao/promessas/${id}`, {});
export const lerEquipe = () => api.post<{ itens: { id: string; nome: string }[] }>('/operacao/equipe', {});

// ───────── Formatos ─────────
const FUSO = 'America/Sao_Paulo';
export const reais = (c: number | null | undefined) => (typeof c === 'number' && Number.isFinite(c) ? (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : null);
export const diaBR = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).split('-').reverse().join('/') : '—');
export const momento = (s?: string | null) => { const d = s ? new Date(s) : null; return d && !Number.isNaN(+d) ? d.toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'; };
export const hojeSP = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(d);
export const somarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** "1.500,50", "150" ou "150,5" para "1500.50". Fora disso, null: o servidor confere de novo. */
export function valorCanonico(s: string): string | null {
  const t = s.replace(/^\s*R\$\s*/, '').trim();
  const m = t.match(/^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/);
  return m ? `${m[1].replace(/\./g, '')}.${(m[2] || '').padEnd(2, '0')}` : null;
}
export const PRAZO: Record<string, string> = { AGENDADA: 'Agendada', PARA_HOJE: 'Para hoje', PRAZO_PASSADO: 'Prazo passado' };
export const ESTADO: Record<string, string> = { OPEN: 'Em aberto', FULFILLED: 'Cumprida', BROKEN: 'Não cumprida', CANCELLED: 'Cancelada', REPLACED: 'Reagendada' };
export const situacaoDa = (p: Promessa) => (p.estado === 'OPEN' ? PRAZO[p.prazo || 'AGENDADA'] : ESTADO[p.estado]);
