import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';
import { conexao } from '../services/conexao';

/** Sem resposta do servidor: diz o que houve em vez de mostrar saldo zero ou lista vazia. */
export const SemConexao: React.FC<{ onTentar: () => void; onSair?: () => void }> = ({ onTentar, onSair }) => {
  useEffect(() => { window.addEventListener('online', onTentar); return () => window.removeEventListener('online', onTentar); }, [onTentar]);
  return (
    <div role="alert" className="flex min-h-[70vh] items-center justify-center bg-base-poco p-6 text-center text-tinta">
      <div className="w-full max-w-sm">
        <WifiOff size={40} aria-hidden="true" className="mx-auto mb-4 text-acento-marca" />
        <h1 className="mb-2 text-xl font-bold">Sem conexão com o servidor</h1>
        <p className="mb-6 text-sm text-z-secundario">Saldo, contratos, parcelas e documentos só aparecem com internet. Nada foi alterado na sua conta.</p>
        <button onClick={onTentar} className="min-h-[48px] w-full rounded-xl bg-acento px-4 font-bold text-base-sobre-destaque">Tentar de novo</button>
        {onSair && <button onClick={onSair} className="mt-2 min-h-[44px] w-full text-sm text-z-secundario hover:text-tinta">Sair e voltar ao login</button>}
      </div>
    </div>
  );
};

/**
 * Envolve a tela. `cobrir`: troca a tela inteira pelo aviso (telas do cliente que só mostram dados).
 * Sem `cobrir`: põe uma faixa e deixa a tela como está, para não perder o que a pessoa digitou.
 */
export const DadosDaTela: React.FC<{ cobrir?: boolean; children: React.ReactNode }> = ({ cobrir, children }) => {
  const falhou = useSyncExternalStore(conexao.ouvir, conexao.comFalha), [vez, setVez] = useState(0);
  useEffect(() => { conexao.limpar(); }, []);
  const tentar = React.useCallback(() => { conexao.limpar(); setVez(v => v + 1); }, []);
  if (falhou && cobrir) return <SemConexao onTentar={tentar} />;
  return (
    <>
      {falhou && (
        <div role="alert" className="sticky top-0 z-30 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-sinal-amber-950 px-4 py-2 text-center text-sm text-sinal-amber-100">
          <span>Uma consulta ficou sem resposta do servidor. Zero ou lista vazia aqui pode não ser verdade.</span>
          <button onClick={tentar} className="min-h-[44px] px-2 font-semibold underline">Recarregar a tela</button>
        </div>
      )}
      <React.Fragment key={vez}>{children}</React.Fragment>
    </>
  );
};
