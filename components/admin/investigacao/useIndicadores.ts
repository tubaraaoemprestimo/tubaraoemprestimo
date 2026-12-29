import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../services/apiClient';
import type { DoServidor, Filtro } from './loja';

export interface Indicador { id: string; titulo: string; definicao: string; unidade: string; valor: number | null; quantidade: number; clientes: number; disponibilidade: 'completa' | 'parcial' | 'indisponivel'; aviso: string | null; versao: string; comparacao?: { periodo: string; valor: number | null; variacao: number | null }; partes?: { numerador: Indicador; denominador: Indicador } }
export interface Quadro { corte: string; periodo: { preset: string; rotulo: string; de: string | null; ate: string }; indicadores: Record<string, Indicador> }
export const consulta = (o: Record<string, unknown>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)])).toString();

const RITMO = 30000;
/**
 * Consulta que se mantém em dia: ao abrir, ao mudar o pedido, ao voltar para a aba, ao recuperar a internet e a cada 30 s com a tela à vista.
 * Falhou: mantém o último valor, diz que não atualizou e espaça as tentativas. Resposta de pedido antigo é descartada.
 */
export function useVivo<T>(url: string | null) {
  const [dados, setDados] = useState<T | null>(null), [erro, setErro] = useState(''), [carregando, setCarregando] = useState(true);
  const vez = useRef(0), falhas = useRef(0), corta = useRef<AbortController | null>(null);
  const buscar = useCallback(async () => {
    if (!url) return;
    const minha = ++vez.current; corta.current?.abort(); const c = (corta.current = new AbortController());
    setCarregando(true);
    const { data, error } = await api.get<T>(url, { signal: c.signal });
    if (minha !== vez.current) return;
    setCarregando(false);
    if (error || !data) { falhas.current++; setErro(typeof error?.error === 'string' ? error.error : 'Não foi possível atualizar agora.'); } else { falhas.current = 0; setErro(''); setDados(data); }
  }, [url]);
  // Pedido novo: o número do pedido anterior sai da tela, para não ser lido como se fosse deste.
  useEffect(() => { setDados(null); setErro(''); falhas.current = 0; void buscar(); return () => { vez.current++; corta.current?.abort(); }; }, [buscar]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const agendar = () => { t = setTimeout(async () => { if (document.visibilityState === 'visible' && navigator.onLine !== false) await buscar(); agendar(); }, RITMO * 2 ** Math.min(falhas.current, 4)); };
    const voltou = () => { if (document.visibilityState === 'visible') void buscar(); };
    agendar(); document.addEventListener('visibilitychange', voltou); window.addEventListener('focus', voltou); window.addEventListener('online', voltou); window.addEventListener('tb:dinheiro', voltou);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', voltou); window.removeEventListener('focus', voltou); window.removeEventListener('online', voltou); window.removeEventListener('tb:dinheiro', voltou); };
  }, [buscar]);
  return { dados, erro, carregando, atualizar: buscar };
}
/** Avisa os painéis abertos nesta aba que um lançamento acabou de ser gravado. */
export const avisarDinheiro = () => window.dispatchEvent(new Event('tb:dinheiro'));

export function useIndicadores(ids: string[], filtro: Filtro & { comparar?: string } = {}) {
  const v = useVivo<Quadro>(`/indicadores?${consulta({ ids: ids.join(','), ...filtro })}`);
  const { comparar: _c, ...recorte } = filtro;
  return { ...v, i: (id: string) => v.dados?.indicadores[id], /** O que o clique no card abre. */ origem: (id: string): DoServidor => ({ indicador: id, filtro: recorte, visto: v.dados?.indicadores[id] && { valor: v.dados.indicadores[id].valor, corte: v.dados.corte } }) };
}
