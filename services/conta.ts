import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { api } from './apiClient';

/**
 * Leituras e pedidos da própria conta (/minha-conta). O servidor resolve de quem são os dados; daqui não sai id de usuário nem de cadastro.
 * Valores chegam prontos em centavos: a tela só formata. Nada fica guardado no aparelho, fora a escolha de esconder valores.
 */
export type Tarefa = { id: string; tipo: string; grupo: 'AGIR' | 'EQUIPE' | 'INFO'; titulo: string; texto: string; motivo?: string | null; acao: { rotulo: string; destino: string } | null; prazo?: string | null; atrasada?: boolean; desde?: string | null; valorCentavos?: number | null; consultarValor?: boolean };
export type Obrigacao = { id: string; vencimento: string; situacao: 'PREVISTO' | 'VENCIDO' | 'CONFERENCIA' | 'PAGO'; valorCentavos: number | null; daVez: boolean; pagoEm: string | null; reciboId?: string | null };
export type ContratoConta = {
  id: string; modalidade: 'LOAN' | 'PHONE'; final: string; produto: string; situacao: 'ATIVO' | 'AGUARDANDO_LIBERACAO' | 'QUITADO' | 'CANCELADO' | 'OUTRO'; saldoConferido: boolean; saldoCentavos: number | null; vencidoCentavos: number | null; vencidas: number; natureza: 'JUROS' | 'PARCELA';
  obrigacoes?: Obrigacao[]; daVez: Obrigacao | null; proxima: Obrigacao | null; conferencia: { tipo: 'PAGAMENTO' | 'COMPROVANTE'; desde: string; divergente: boolean; comprovanteId: string | null; obrigacaoId: string | null } | null;
  pagamento: { podePagar: boolean; valorCentavos: number | null; quitacaoCentavos: number | null; motivo: string | null } | null; transferenciaUrl: string | null;
};
export type Vez = { contratoId: string; contratoFinal: string; modalidade: 'LOAN' | 'PHONE'; obrigacaoId: string; natureza: 'JUROS' | 'PARCELA'; vencimento: string; situacao: Obrigacao['situacao']; valorCentavos: number | null; podePagar: boolean };
export type Inicio = { geradaEm: string; nome: string; vinculado: boolean; destaque: Tarefa; outras: Tarefa[]; pendencias: Tarefa[]; quantidade: number; falhas: string[]; tudoEmDia: boolean; contratos: ContratoConta[] | null; resumo: { ativos: number; saldoCentavos: number | null; vencidoCentavos: number | null; vencidas: number; vez: Vez | null } | null };
export type Perfil = {
  vinculado: boolean; nome: string; email: string; telefone: string; clienteDesde: string | null; cpf: string | null; situacao: 'ATIVO' | 'BLOQUEADO' | 'OUTRA' | null; codigoIndicacao: string | null; temSenha: boolean;
  endereco: { rua: string; bairro: string; cidade: string; uf: string; cep: string; confirmadoEm: string | null } | null; faltas: { campo: string; rotulo: string }[]; emAnalise: { protocoloId: string; protocolo: string; campo: string; rotulo: string; novo: string; desde: string }[];
};
export type Pagamento = { id: string; em: string; dia: string; contratoFinal: string; produto: string; descricao: string; valorCentavos: number | null; situacao: string; reciboId: string | null };
export type Extrato = { de: string | null; ate: string | null; itens: Pagamento[]; totalCentavos: number; semValor: number; primeiroRegistro: string | null; existeForaDoPeriodo: boolean };
export type EventoHistorico = { id: string; tipo: 'CADASTRO' | 'CONTRATO' | 'QUITACAO' | 'PAGAMENTO'; dia: string; titulo: string; detalhe: string | null; valorCentavos: number | null; destino: string | null };
export type Historico = { clienteDesde: string; contaDesde: string; relacionamentoAnterior: boolean; concluidos: number; pagamentos: number; periodoIncompleto: boolean; primeiroPagamento: string | null; eventos: EventoHistorico[] };
export type ItemAgenda = { id: string; dia: string; contratoFinal: string; produto: string; natureza: 'JUROS' | 'PARCELA'; situacao: Obrigacao['situacao']; valorCentavos: number | null; pagoEm: string | null; destino: string };
export type Documento = { id: string; categoria: 'CONTRATO' | 'RECIBO' | 'QUITACAO' | 'COMPROVANTE' | 'TRANSFERENCIA' | 'ENVIADO'; titulo: string; contratoId: string | null; contratoFinal: string | null; em: string; situacao: string; motivo: string | null; valorCentavos: number | null; abrir: { tipo: 'HTML'; id: string } | { tipo: 'ARQUIVO'; url: string } | null; reenviar: string | null };
export type Aparelho = { id: string; origem: 'CONFIRMADO' | 'ACESSO_RAPIDO'; nome: string; plataforma: string | null; desde: string; ultimoUso: string | null; este: boolean; pedido: { id: string; protocolo: string; status: string } | null };
export type Acesso = { id: string; em: string; metodo: string; aparelho: string | null };
export type Preferencias = { pushDisponivel: boolean; aparelhosComPush: number; whatsappRecusado: boolean; semCadastro: boolean; opcoes: { categoria: 'OFERTAS' | 'ATENDIMENTO'; canal: 'APP' | 'PUSH' | 'WHATSAPP' | 'EMAIL'; ligado: boolean; bloqueado: boolean }[] };
export type Anexo = { url: string; nome: string };
export type Protocolo = { id: string; protocolo: string; tipo: string; tipoRotulo: string; assunto: string; status: string; statusRotulo: string; desfecho: string | null; contratoId: string | null; abertoEm: string; atualizadoEm: string; resolvidoEm: string | null; mensagens?: { id: string; de: 'CLIENTE' | 'EQUIPE' | 'SISTEMA'; texto: string; em: string; anexos: Anexo[] }[] };
export type Alteracao = { id: string; em: string; acao: string; origem: string; autor: string; protocolo: string | null; mudancas: { campo: string; antes: string | null; depois: string | null }[] };

export type ErroConta = { mensagem: string; codigo?: string };
export const lerErroConta = (e: any): ErroConta => (typeof e === 'string' || !e ? { mensagem: 'Sem resposta do servidor. Confira sua conexão.' } : { mensagem: e.error || 'Não foi possível concluir agora.', codigo: e.codigo || e.code });
/** Uma chave por intenção: repetir o toque ou tentar de novo não cria outro pedido. */
export const novaChave = () => (crypto as any).randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

export type Consulta<T> = { dados: T | null; erro: ErroConta | null; carregando: boolean; recarregar: () => Promise<void> };
/** Resposta de um pedido antigo, de outra tela ou de outro filtro é descartada. Em falha, o que já estava na tela fica e o erro aparece junto. */
export function useConsulta<T>(caminho: string | null, corpo?: object): Consulta<T> {
  const [e, setE] = useState<{ de: string | null; dados: T | null; erro: ErroConta | null; carregando: boolean }>({ de: null, dados: null, erro: null, carregando: !!caminho }), pedido = useRef(0), alvo = caminho && `${caminho} ${corpo ? JSON.stringify(corpo) : ''}`;
  const ler = useCallback(async () => {
    const n = ++pedido.current; if (!caminho) return;
    setE(x => (x.de === alvo ? { ...x, carregando: true, erro: null } : { de: alvo, dados: null, erro: null, carregando: true }));
    const { data, error } = corpo ? await api.post<T>(`/minha-conta${caminho}`, corpo) : await api.get<T>(`/minha-conta${caminho}`);
    if (n !== pedido.current) return;
    setE(x => (data ? { de: alvo, dados: data, erro: null, carregando: false } : { ...x, de: alvo, erro: lerErroConta(error), carregando: false }));
  }, [alvo]);
  useEffect(() => { void ler(); return () => { pedido.current++; }; }, [ler]);
  const daVez = e.de === alvo;
  return { dados: daVez ? e.dados : null, erro: daVez ? e.erro : null, carregando: !!caminho && (!daVez || e.carregando), recarregar: ler };
}
export async function enviarConta<T = any>(caminho: string, corpo: object, metodo: 'post' | 'put' = 'post'): Promise<{ dados?: T; erro?: ErroConta }> {
  const { data, error } = await api[metodo]<T>(`/minha-conta${caminho}`, corpo);
  return data ? { dados: data } : { erro: lerErroConta(error) };
}

// ───────── Esconder valores ─────────
const CHAVE = 'tubarao_esconder_valores', ouvintes = new Set<() => void>();
let escondido = (() => { try { return localStorage.getItem(CHAVE) === '1'; } catch { return false; } })();
export function esconderValores(v: boolean) { escondido = v; try { localStorage.setItem(CHAVE, v ? '1' : '0'); } catch { /* modo privado */ } ouvintes.forEach(f => f()); }
export const useEscondido = () => useSyncExternalStore(f => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, () => escondido);

// ───────── Formatos ─────────
const FUSO = 'America/Sao_Paulo';
export const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const OCULTO = 'R$ ••••';
/** null é "sem valor", nunca zero. */
export const dinheiro = (c: number | null | undefined, oculto: boolean, semValor = 'Valor não registrado') => (c === null || c === undefined ? semValor : oculto ? OCULTO : brl(c));
/** Data civil "AAAA-MM-DD", sem passar por fuso. */
export const dataBR = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).split('-').reverse().join('/') : '');
/** Vencimento gravado como instante: meia-noite UTC exata é uma data sem hora e não recua um dia. */
export const vencimentoBR = (s: string) => { const d = new Date(s); return +d % 864e5 === 0 ? dataBR(d.toISOString()) : quando(s, false); };
export const quando = (s: string | null | undefined, hora = true) => { const d = s ? new Date(s) : null; return d && !Number.isNaN(+d) ? d.toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', ...(hora && { hour: '2-digit', minute: '2-digit' }) }) : ''; };
export const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date());
export const telefoneVisivel = (t: string) => { const d = t.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : t; };
export const mascaraTelefone = (t: string) => { const d = t.replace(/\D/g, '').slice(0, 11); return d.length <= 2 ? d : d.length <= 6 ? `(${d.slice(0, 2)}) ${d.slice(2)}` : `(${d.slice(0, 2)}) ${d.slice(2, d.length - 4)}-${d.slice(-4)}`; };
export const mascaraCep = (t: string) => { const d = t.replace(/\D/g, '').slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };

// ───────── Avisos ─────────
/** Só rotas desta lista. O texto do aviso escolhe o assunto; endereço que venha dentro dele nunca é seguido. */
export function destinoDoAviso(a: { title?: string; message?: string; type?: string }): string | null {
  const t = `${a.title || ''} ${a.message || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (/protocolo|equipe pediu|resposta da equipe/.test(t)) return '/client/help?aba=protocolos';
  if (/comprovante/.test(t)) return '/client/documents?aba=comprovantes';
  if (/contraproposta|proposta|aceite|aceitar/.test(t)) return '/client/dashboard?ver=proposta';
  if (/documento/.test(t) && /reprovad|recusad|solicit|pendent|envi/.test(t)) return '/client/dashboard?abrir=documento';
  if (/recibo|quitacao|quitado|declaracao/.test(t)) return '/client/documents';
  if (/pagamento|parcela|recorrencia|vencimento|vence|atraso|juros|cobranca/.test(t)) return '/client/contracts';
  if (/solicitacao|analise|aprovad/.test(t)) return '/client/dashboard?ver=pedido';
  return null;
}
/** Com os valores escondidos, texto livre vira prévia neutra: ele pode trazer número por extenso, em qualquer formato. */
export const previaDoAviso = (a: { title?: string; message?: string }, oculto: boolean) => (oculto ? { titulo: 'Aviso da sua conta', texto: 'Mostre os valores para ler o aviso completo.' } : { titulo: a.title || 'Aviso', texto: a.message || '' });
