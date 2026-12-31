import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './apiClient';

/**
 * Rascunho da solicitação. Fica no servidor, na conta da sessão; no aparelho, só na memória desta tela.
 * Uma gravação por vez: resposta atrasada não apaga a mais nova. Selfie, vídeos, fotos, aceite, assinatura e localização não são enviados.
 */
export const FORMULARIO = 1;
const PAUSA_MS = 1500, REPETIR_MS = 15_000;
export type DadosDoRascunho = { form: Record<string, any>; investidor: Record<string, any>; garantia: Record<string, any>; itens: any[]; valor: { escolhido: number; digitado: string }; clienteAntigo: string; notaClienteAntigo: string; arquivos: Record<string, string[]> };
export type Rascunho = { id: string; perfil: string; etapa: number; versao: number; salvoEm: string; dados: DadosDoRascunho; arquivosIndisponiveis: number };
export type Situacao = 'lendo' | 'parado' | 'salvando' | 'salvo' | 'erro' | 'conflito' | 'encerrado' | 'fora';
type Tela = { perfil: string; etapa: number; dados: DadosDoRascunho };

const FORM = ['name', 'cpf', 'email', 'phone', 'birthDate', 'whatsappPersonal', 'contactTrust1', 'contactTrust1Name', 'contactTrust1Relationship', 'contactTrust2', 'contactTrust2Name', 'contactTrust2Relationship', 'instagram', 'occupation', 'companyName', 'companyAddress', 'workTime', 'companyCep', 'companyStreet', 'companyNumber', 'companyNeighborhood', 'companyCity', 'companyState', 'referredByCode', 'cnpj', 'businessAddress', 'cep', 'address', 'number', 'income', 'bankName', 'pixKey', 'pixKeyType', 'accountHolderName', 'accountHolderCpf', 'motoColor', 'autonomoPaymentDays', 'hasMoreThan3MonthsClt'];
const INVESTIDOR = ['fullName', 'birthDate', 'email', 'phone', 'preferredContactTime', 'bankName', 'pixKey', 'pixKeyType', 'accountHolderName', 'customInvestmentAmount', 'payoutMode'], ITEM = ['type', 'description', 'condition', 'estimatedValue'];
const ARQUIVOS = ['idCardFront', 'idCardBack', 'proofAddress', 'proofIncome', 'workCard', 'billInName', 'bankStatement', 'cnh', 'vehicleCRLV', 'proofPurchase'];
const pegar = (o: any, ks: string[]) => Object.fromEntries(ks.filter(k => o?.[k] !== undefined && o[k] !== '' && o[k] !== null).map(k => [k, o[k]]));
/** Lista fechada: campo novo no formulário só entra aqui de propósito. */
export function montarDados(e: { formData: any; investorData: any; guarantee: any; collateralItems: any[]; selectedAmount: number; customAmount: string; isReturningClient: string; returningClientNote: string }): DadosDoRascunho {
  const arquivos: Record<string, string[]> = {};
  // Só o PDF que já subiu, pela referência privada. O prazo do link muda a cada leitura e não conta como alteração.
  for (const k of ARQUIVOS) { const l = (Array.isArray(e.formData[k]) ? e.formData[k] : []).filter((u: any) => typeof u === 'string' && /^https?:\/\/[^?]*\/solicitacoes\//.test(u)); if (l.length) arquivos[k] = l; }
  return {
    form: pegar(e.formData, FORM), investidor: pegar(e.investorData, INVESTIDOR), garantia: pegar(e.guarantee, ITEM), itens: e.collateralItems.map(i => ({ ...pegar(i, ITEM), hasInvoice: i.hasInvoice === true })), arquivos,
    valor: { escolhido: e.selectedAmount, digitado: e.customAmount }, clienteAntigo: e.isReturningClient, notaClienteAntigo: e.returningClientNote,
  };
}
/** Aceite, assinatura, selfie, foto e vídeo não são guardados: a retomada volta, no máximo, à etapa dos termos. */
export function etapaDeRetomada(r: Pick<Rascunho, 'perfil' | 'etapa' | 'dados'>, precisaDeGarantia: boolean): number {
  if (!r.perfil) return 1;
  const comValor = ['CLT', 'AUTONOMO', 'GARANTIA'].includes(r.perfil);
  if (comValor && !r.dados.clienteAntigo) return 1;
  if (comValor && r.perfil === 'CLT' && precisaDeGarantia) return Math.min(r.etapa, 2);
  return Math.max(1, Math.min(r.etapa, comValor ? 3 : 2));
}
const assinatura = (t: Tela) => JSON.stringify([t.perfil, t.etapa, { ...t.dados, arquivos: Object.fromEntries(Object.entries(t.dados.arquivos).map(([k, l]) => [k, l.map(u => u.split('?')[0])])) }]);
/** Mesmo conteúdo, sem depender da ordem dos campos nem do prazo dos links. */
const ordenado = (v: any): any => (Array.isArray(v) ? v.map(ordenado) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => [k, ordenado(v[k])])) : typeof v === 'string' && /^https?:/.test(v) ? v.split('?')[0].split('/').slice(-1)[0] : v);
const mesmo = (a: Tela, b: Tela) => JSON.stringify(ordenado([a.perfil, a.etapa, a.dados])) === JSON.stringify(ordenado([b.perfil, b.etapa, b.dados]));
const uuid = () => crypto.randomUUID();

export function useRascunho(tela: Tela) {
  const [situacao, setSituacao] = useState<Situacao>('lendo'), [salvoEm, setSalvoEm] = useState<string | null>(null), [mensagem, setMensagem] = useState(''), [oferta, setOferta] = useState<Rascunho | null>(null);
  const id = useRef(uuid()), versao = useRef(0), gravado = useRef(''), enviado = useRef<Tela | null>(null), atual = useRef(tela), ocupado = useRef(false), pausado = useRef(true), vivo = useRef(true), relogio = useRef(0), corte = useRef(new AbortController());
  atual.current = tela;
  const ir = (s: Situacao, m = '') => { if (vivo.current) { setSituacao(s); setMensagem(m); } };
  const agendar = useCallback((ms: number) => { clearTimeout(relogio.current); relogio.current = window.setTimeout(() => { salvar(); }, ms); }, []);
  const pendente = () => !pausado.current && !!atual.current.perfil && assinatura(atual.current) !== gravado.current;

  const salvar = useCallback(async (): Promise<void> => {
    clearTimeout(relogio.current);
    if (!vivo.current || ocupado.current || !pendente()) return;
    ocupado.current = true; const t = atual.current, marca = assinatura(t), anterior = enviado.current; enviado.current = t; ir('salvando');
    const { data, error } = await api.put<{ versao: number; salvoEm: string }>('/minha-conta/rascunho', { id: id.current, versao: versao.current, formulario: FORMULARIO, perfil: t.perfil, etapa: t.etapa, dados: t.dados }, { signal: corte.current.signal, timeout: 20_000 });
    ocupado.current = false; if (!vivo.current || pausado.current) return;
    if (data) {
      versao.current = data.versao; gravado.current = marca; setSalvoEm(data.salvoEm); ir('salvo');
      if (pendente()) agendar(PAUSA_MS); return;
    }
    // A gravação anterior desta tela entrou, só a resposta se perdeu: não houve outra tela.
    const r: Rascunho | undefined = error?.codigo === 'RASCUNHO_MUDOU' ? error.rascunho : undefined;
    if (r && r.id === id.current && anterior && r.versao === versao.current + 1 && mesmo(r, anterior)) { versao.current = r.versao; setSalvoEm(r.salvoEm); agendar(0); return; }
    if (error?.codigo === 'RASCUNHO_MUDOU') { pausado.current = true; setOferta(error.rascunho); ir('conflito'); return; }
    if (error?.codigo === 'RASCUNHO_ENCERRADO') { pausado.current = true; ir('encerrado', error.error); return; }
    if (error?.codigo === 'FORMULARIO_MUDOU') { pausado.current = true; ir('erro', error.error); return; }
    ir('erro'); agendar(REPETIR_MS);
  }, []);

  const ler = useCallback(async (primeira = false) => {
    ir(primeira ? 'lendo' : 'salvando'); const { data, error } = await api.get<{ rascunho: Rascunho | null }>('/minha-conta/rascunho', { signal: corte.current.signal, timeout: 20_000 });
    if (!vivo.current) return;
    // Sem saber se já existe um, não grava por cima. O formulário continua funcionando.
    if (!data) { ir('erro', typeof error === 'object' && error?.codigo === 'NAO_AUTORIZADO' ? error.error : ''); return; }
    // Já começou a preencher sem conexão e havia um rascunho no servidor: a pessoa escolhe, nada é trocado sozinho.
    if (data.rascunho) { setOferta(data.rascunho); ir(atual.current.perfil ? 'conflito' : 'fora'); return; }
    pausado.current = false; ir('parado'); if (pendente()) agendar(0);
  }, []);
  useEffect(() => { vivo.current = true; corte.current = new AbortController(); ler(true); return () => { vivo.current = false; pausado.current = true; clearTimeout(relogio.current); corte.current.abort(); }; }, [ler]);

  // Pausa de digitação; ao mudar de etapa, grava logo.
  const marcaAtual = assinatura(tela), etapaVista = useRef(tela.etapa);
  useEffect(() => { const mudou = etapaVista.current !== tela.etapa; etapaVista.current = tela.etapa; if (pendente()) { if (situacao !== 'erro' || mudou) agendar(mudou ? 0 : PAUSA_MS); } }, [marcaAtual]);
  const tentar = useCallback(() => { if (pausado.current && versao.current === 0 && !gravado.current) ler(); else salvar(); }, [ler, salvar]);
  const comErro = useRef(false); comErro.current = situacao === 'erro';
  useEffect(() => {
    const voltou = () => { if (comErro.current) tentar(); }, saiu = () => { if (document.visibilityState === 'hidden') salvar(); };
    const fechar = (e: BeforeUnloadEvent) => { if (comErro.current && pendente()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('online', voltou); document.addEventListener('visibilitychange', saiu); window.addEventListener('beforeunload', fechar);
    return () => { window.removeEventListener('online', voltou); document.removeEventListener('visibilitychange', saiu); window.removeEventListener('beforeunload', fechar); };
  }, [tentar, salvar]);

  /** Depois de a tela receber os dados do rascunho. */
  const adotar = (r: Rascunho) => { id.current = r.id; versao.current = r.versao; gravado.current = ''; pausado.current = false; setOferta(null); setSalvoEm(r.salvoEm); ir('salvo'); };
  /** Conflito resolvido a favor desta tela: grava por cima da versão mais nova, de propósito. */
  const manterEstaTela = () => { if (!oferta) return; id.current = oferta.id; versao.current = oferta.versao; gravado.current = ''; pausado.current = false; setOferta(null); salvar(); };
  const descartar = async (): Promise<boolean> => {
    const alvo = oferta?.id || id.current, { data, error } = await api.delete<any>(`/minha-conta/rascunho?id=${alvo}`); if (!vivo.current) return false;
    if (!data) { setMensagem(typeof error === 'object' && error?.error ? error.error : 'Não foi possível descartar agora. Tente de novo.'); return false; }
    recomecar(); return true;
  };
  const recomecar = () => { id.current = uuid(); versao.current = 0; gravado.current = ''; pausado.current = false; setOferta(null); setSalvoEm(null); ir('parado'); };
  /** Envio final: para de gravar e devolve o identificador que impede pedido em dobro. `retomar` volta a gravar se o envio falhar. */
  const antesDeEnviar = () => { clearTimeout(relogio.current); pausado.current = true; return { chaveEnvio: id.current, retomar: () => { if (vivo.current) { pausado.current = false; salvar(); } } }; };
  return { situacao, salvoEm, mensagem, oferta, tentar, adotar, manterEstaTela, descartar, recomecar, antesDeEnviar };
}
