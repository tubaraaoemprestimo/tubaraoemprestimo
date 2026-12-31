import React from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Skeleton } from '../Skeleton';
import type { Consulta } from '../../services/conta';

/** Peças das telas da conta, com as cores e formas que o aplicativo já usa. */
export const caixa = 'rounded-2xl border border-z-divisoria bg-z-cartao';
export const foco = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-acento-foco';
export const acaoTexto = `inline-flex min-h-[44px] items-center gap-1.5 rounded-lg text-sm font-semibold text-acento-ouro hover:underline ${foco}`;

export function Cabecalho({ titulo, acao, voltar = '/client/dashboard' }: { titulo: string; acao?: React.ReactNode; voltar?: string }) {
  const navigate = useNavigate();
  return (
    <div data-ui="page-heading" className="mb-6 flex items-center gap-4">
      <button type="button" aria-label="Voltar" onClick={() => navigate(voltar)} className={`rounded-full p-2 text-z-secundario transition-colors hover:bg-z-cartao hover:text-tinta ${foco}`}><ChevronLeft size={24} /></button>
      <h1 className="min-w-0 flex-1 text-2xl font-bold text-acento-ouro">{titulo}</h1>{acao}
    </div>
  );
}

const TOM = { ok: 'bg-sinal-green-900/30 text-sinal-green-400', atencao: 'bg-sinal-amber-900/40 text-sinal-amber-200', erro: 'bg-sinal-red-900/40 text-sinal-red-200', neutro: 'bg-z-apoio text-z-tinta-300' };
export type Tom = keyof typeof TOM;
export const Selo = ({ tom = 'neutro', children }: { tom?: Tom; children: React.ReactNode }) => <span className={`inline-block shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${TOM[tom]}`}>{children}</span>;

export function Falha({ texto, onTentar }: { texto: string; onTentar: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border border-sinal-amber-700/50 bg-sinal-amber-950/40 p-4 text-sm text-sinal-amber-200">
      <p>{texto}</p>
      <button type="button" onClick={onTentar} className={`mt-2 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-z-apoio px-4 font-semibold text-tinta ${foco}`}><RefreshCw size={16} aria-hidden="true" /> Tentar novamente</button>
    </div>
  );
}

/** Carregando, falha e vazio são estados diferentes. Vazio só depois de uma resposta válida. */
export function Estado<T>({ c, vazio, textoVazio, linhas = 3, children }: { c: Consulta<T>; vazio?: (d: T) => boolean; textoVazio?: React.ReactNode; linhas?: number; children: (d: T) => React.ReactNode }) {
  if (!c.dados && c.carregando) return <div role="status" aria-label="Carregando" className="space-y-3">{Array.from({ length: linhas }, (_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>;
  return (
    <>
      {c.erro && <Falha texto={`${c.erro.mensagem}${c.dados ? ' Abaixo está a última leitura.' : ''}`} onTentar={c.recarregar} />}
      {c.dados && (vazio?.(c.dados) ? <div className="py-10 text-center text-sm text-z-secundario">{textoVazio}</div> : children(c.dados))}
    </>
  );
}

export function Linha({ icone: Icone, titulo, texto, onClick, selo }: { icone: React.ComponentType<{ size?: number }>; titulo: string; texto: string; onClick: () => void; selo?: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`flex w-full items-center gap-4 rounded-xl border border-z-divisoria bg-z-cartao p-4 text-left transition-colors hover:border-acento-ouro/50 ${foco}`}>
      <span className="rounded-lg bg-base-poco p-2 text-z-secundario"><Icone size={20} /></span>
      <span className="min-w-0 flex-1"><span className="block font-medium text-tinta">{titulo}</span><span className="block text-xs text-z-secundario">{texto}</span></span>
      {selo}<ChevronRight size={16} className="shrink-0 text-z-sutil" aria-hidden="true" />
    </button>
  );
}

export function Abas<T extends string>({ rotulo, abas, atual, onTrocar }: { rotulo: string; abas: readonly (readonly [T, string])[]; atual: T; onTrocar: (a: T) => void }) {
  return (
    <div data-ui="tabs" role="group" aria-label={rotulo} className="mb-5 flex gap-2 overflow-x-auto pb-2">
      {abas.map(([id, nome]) => <button key={id} type="button" aria-pressed={atual === id} onClick={() => onTrocar(id)} className={`min-h-[44px] whitespace-nowrap rounded-lg px-4 text-sm font-bold transition-colors ${foco} ${atual === id ? 'bg-acento text-base-sobre-destaque' : 'bg-z-apoio text-z-secundario hover:text-tinta'}`}>{nome}</button>)}
    </div>
  );
}
