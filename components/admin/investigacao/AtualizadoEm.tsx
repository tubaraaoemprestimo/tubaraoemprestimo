import React from 'react';
import { RefreshCw } from 'lucide-react';
import { hora } from './loja';

/** Quando os números foram lidos. Se a última leitura falhou, diz que o que está na tela é antigo. */
export const AtualizadoEm = ({ corte, erro, carregando, onAtualizar, className = '' }: { corte?: string | null; erro?: string; carregando?: boolean; onAtualizar: () => void; className?: string }) => (
  <div className={`flex flex-wrap items-center gap-x-3 text-xs ${className}`}>
    <span role="status" className={erro ? 'text-sinal-yellow-400' : 'text-z-secundario'}>{erro ? `Não atualizou agora.${corte ? ` Os números são das ${hora(corte)}.` : ''}` : corte ? `Atualizado às ${hora(corte)}, horário de Brasília` : 'Carregando'}</span>
    <button type="button" data-atualizar="" onClick={onAtualizar} className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-z-secundario hover:text-tinta"><RefreshCw size={14} className={carregando ? 'animate-spin motion-reduce:animate-none' : ''} aria-hidden="true" /> Atualizar</button>
  </div>
);
