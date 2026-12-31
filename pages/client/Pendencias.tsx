import React, { useEffect } from 'react';
import { ItemPendencia } from '../../components/conta/Destaque';
import { Cabecalho, Estado } from '../../components/conta/ui';
import { Inicio, Tarefa, useConsulta } from '../../services/conta';

const NOME: Record<string, string> = { contratos: 'contratos', pedidos: 'solicitações', recusados: 'comprovantes', protocolos: 'atendimentos', cadastro: 'cadastro' };
const Grupo = ({ titulo, vazio, itens }: { titulo: string; vazio: string; itens: Tarefa[] }) => (
  <section className="mb-8"><h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-tinta">{titulo} <span className="text-sm font-normal text-z-secundario">({itens.length})</span></h2>
    {itens.length ? <ul className="space-y-3">{itens.map(t => <ItemPendencia key={t.id} t={t} />)}</ul> : <p className="text-sm text-z-secundario">{vazio}</p>}
  </section>
);

/** Estado de agora de cada assunto, vindo da mesma decisão do início. Ler um aviso não tira nada daqui. */
export const Pendencias: React.FC = () => {
  const c = useConsulta<Inicio>('/inicio');
  // Voltou para o aplicativo: o que foi resolvido em outro lugar sai da lista.
  useEffect(() => { const f = () => { if (document.visibilityState === 'visible') void c.recarregar(); }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, [c.recarregar]);
  return (
    <div data-ui="pendencias" className="min-h-screen bg-base-fundo p-6 pb-24 text-tinta"><div className="mx-auto max-w-xl">
      <div data-tb-tour="cliente.pendencias.topo"><Cabecalho titulo="Minhas pendências" /></div>
      <Estado c={c}>{d => {
        const falhas = d.falhas.map(f => NOME[f]).join(', ');
        return <>
          {falhas && <p role="alert" className="mb-5 rounded-xl border border-sinal-amber-700/50 bg-sinal-amber-950/40 p-3 text-sm text-sinal-amber-200">Não foi possível conferir: {falhas}. A lista pode estar incompleta. <button type="button" onClick={c.recarregar} className="min-h-[44px] font-semibold underline">Tentar novamente</button></p>}
          <Grupo titulo="Preciso agir" vazio={falhas ? 'Nada confirmado nas partes que responderam.' : 'Nada para fazer agora.'} itens={d.pendencias.filter(t => t.grupo === 'AGIR')} />
          <Grupo titulo="Aguardando a equipe" vazio={falhas ? 'Nada confirmado nas partes que responderam.' : 'Nada em análise.'} itens={d.pendencias.filter(t => t.grupo === 'EQUIPE')} />
        </>;
      }}</Estado>
    </div></div>
  );
};
