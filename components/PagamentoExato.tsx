import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Banknote, CreditCard, Hourglass, Loader2, MessageCircle, RefreshCw, X } from 'lucide-react';
import { apiService, PaymentOption, PaymentOptions } from '../services/apiService';
import { Link } from 'react-router-dom';

/**
 * Escolha do que pagar, com o valor já fechado pelo servidor. Não existe campo
 * de quantia: cada botão é uma cobrança inteira. Se o preço mudar entre a tela
 * e o clique, o servidor recusa e a pessoa vê o valor novo antes de seguir.
 */
export const TEXTO_CONFIRMANDO = 'Estamos confirmando seu pagamento. Não pague novamente agora.';
export const TEXTO_DIVERGENTE = 'Recebemos um valor diferente do cobrado. O pagamento está em conferência. Não pague novamente. Acompanhe o atendimento.';
export const TEXTO_EM_CONFERENCIA = 'Seu pagamento está em conferência. Não pague novamente. Acompanhe o atendimento.';

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');
const dia = (d: string | null) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');

const TEXTOS: Record<PaymentOption['kind'], { botao: (v: string) => string; titulo: string; explica: string }> = {
   JUROS: { botao: v => `Pagar juros de ${v}`, titulo: 'Juros do mês', explica: 'Paga só os juros. O valor emprestado continua em aberto.' },
   PARCELA: { botao: v => `Pagar parcela de ${v}`, titulo: 'Parcela', explica: 'Paga esta parcela inteira. As outras continuam como estão.' },
   QUITACAO: { botao: v => `Quitar contrato por ${v}`, titulo: 'Quitação', explica: 'Paga tudo o que falta e encerra o contrato.' },
};

export const PagamentoExato: React.FC<{ loanId: string; destaque?: 'full' | null; onClose: () => void }> = ({ loanId, destaque, onClose }) => {
   const [dados, setDados] = useState<PaymentOptions | null>(null);
   const [erro, setErro] = useState<string | null>(null);
   const [aviso, setAviso] = useState<string | null>(null);
   const [abrindo, setAbrindo] = useState<string | null>(null);
   const caixa = useRef<HTMLDivElement>(null);
   const ocupado = useRef(false);

   const carregar = useCallback(async () => {
      setErro(null);
      try { setDados(await apiService.getPaymentOptions(loanId)); } catch (e: any) { setErro(e.message || 'Não foi possível consultar os valores agora.'); }
   }, [loanId]);

   useEffect(() => {
      const antes = document.activeElement as HTMLElement | null;
      caixa.current?.focus();
      carregar();
      return () => antes?.focus?.();
   }, [carregar]);

   const teclado = (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
      if (e.key !== 'Tab') return;
      const focaveis = [...(caixa.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]') || [])];
      const i = focaveis.indexOf(document.activeElement as HTMLElement), ultimo = focaveis.length - 1;
      if (e.shiftKey && i <= 0) { e.preventDefault(); focaveis[ultimo]?.focus(); } else if (!e.shiftKey && i === ultimo) { e.preventDefault(); focaveis[0]?.focus(); }
   };

   const pagar = async (o: PaymentOption) => {
      if (ocupado.current || o.amount == null) return;
      ocupado.current = true; setAbrindo(o.type); setAviso(null);
      try {
         const cobranca = await apiService.createOnlineCharge(loanId, o.type, { expectedAmount: o.amount, installmentId: o.installmentId || undefined });
         if (!cobranca.checkoutUrl) throw new Error('Link de pagamento indisponível. Tente novamente.');
         window.location.href = cobranca.checkoutUrl;
      } catch (e: any) {
         ocupado.current = false; setAbrindo(null);
         setAviso(e.code === 'PRICE_CHANGED' ? 'O valor foi atualizado. Confira antes de continuar.' : e.message || 'Não foi possível gerar o pagamento.');
         carregar();
      }
   };

   const opcoes = (dados?.options || []).filter(o => o.available && o.amount != null);
   const emConferencia = (dados?.options || []).some(o => o.reason === 'QUOTE_REVIEW');
   if (destaque === 'full') opcoes.sort((a, b) => Number(b.type === 'full') - Number(a.type === 'full'));

   return (
      <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4 animate-in fade-in duration-200" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
         <div ref={caixa} role="dialog" aria-modal="true" aria-labelledby="pagamento-titulo" tabIndex={-1} onKeyDown={teclado}
            className="bg-z-cartao border border-z-divisoria rounded-3xl w-full max-w-md max-h-[92vh] overflow-y-auto p-6 shadow-2xl outline-none">
            <div className="flex justify-between items-center mb-5">
               <h3 id="pagamento-titulo" className="text-xl font-bold text-acento-ouro flex items-center gap-2"><Banknote size={22} aria-hidden="true" /> Tipo de Pagamento</h3>
               <button aria-label="Fechar" onClick={onClose} className="p-2 -m-2 text-z-secundario hover:text-tinta rounded-lg focus-visible:ring-2 focus-visible:ring-acento-foco"><X size={24} /></button>
            </div>

            {!dados && !erro && <p role="status" className="flex items-center justify-center gap-2 py-8 text-z-secundario text-sm"><Loader2 size={18} className="animate-spin" aria-hidden="true" /> Consultando os valores...</p>}

            {erro && (
               <div role="alert" className="text-center py-4 space-y-4">
                  <p className="text-sm text-z-secundario">{erro}</p>
                  <button onClick={carregar} className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-z-borda text-tinta font-bold text-sm focus-visible:ring-2 focus-visible:ring-acento-foco"><RefreshCw size={16} aria-hidden="true" /> Tentar de novo</button>
               </div>
            )}

            {dados && !erro && (
               <>
                  <p className="text-z-secundario text-xs mb-4">Contrato #{loanId.slice(-4)}. O valor de cada opção é calculado pelo sistema e não muda no pagamento.</p>
                  {aviso && <p role="alert" className="mb-4 p-3 rounded-xl border border-sinal-amber-700/50 bg-sinal-amber-900/20 text-sinal-amber-400 text-sm">{aviso}</p>}

                  {dados.review ? (
                     <div role="status" className="p-4 rounded-2xl border border-sinal-amber-700/50 bg-sinal-amber-900/20 space-y-3">
                        <p className="flex gap-2 text-sm text-tinta"><Hourglass size={18} className="text-sinal-amber-400 shrink-0 mt-0.5" aria-hidden="true" /> {dados.review.divergent ? TEXTO_DIVERGENTE : TEXTO_EM_CONFERENCIA}</p>
                        <Atendimento />
                     </div>
                  ) : (
                     <div className="space-y-3">
                        {opcoes.map(o => {
                           const t = TEXTOS[o.kind], quitar = o.type === 'full';
                           return (
                              <div key={o.type} className={`p-4 rounded-2xl border ${quitar ? 'border-green-600/40 bg-sinal-green-900/10' : 'border-amber-600/40 bg-sinal-amber-900/10'}`}>
                                 <div className="flex justify-between gap-3 text-sm">
                                    <span className="font-bold text-tinta">{t.titulo}</span>
                                    {!quitar && o.dueDate && <span className="text-z-secundario whitespace-nowrap">Vence {dia(o.dueDate)}</span>}
                                 </div>
                                 <p className="text-xs text-z-secundario mt-1 mb-3">{t.explica}</p>
                                 <button onClick={() => pagar(o)} disabled={!!abrindo} aria-busy={abrindo === o.type}
                                    className={`w-full min-h-[48px] flex items-center justify-center gap-2 px-3 rounded-xl font-bold text-sm transition-colors disabled:opacity-60 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-acento-foco ${quitar ? 'bg-sinal-green-600 hover:bg-sinal-green-700 text-white' : 'bg-acento hover:bg-yellow-500 text-base-sobre-destaque'}`}>
                                    {abrindo === o.type ? <><Loader2 size={18} className="animate-spin" aria-hidden="true" /> Abrindo pagamento seguro...</> : <><CreditCard size={18} aria-hidden="true" /> {t.botao(brl(o.amount!))}</>}
                                 </button>
                              </div>
                           );
                        })}
                        {!opcoes.length && !emConferencia && <p className="text-sm text-z-secundario text-center py-6">Não há cobrança disponível para pagar agora.</p>}
                        {emConferencia && (
                           <div className="p-4 rounded-2xl border border-z-borda bg-z-poco-suave space-y-3">
                              <p className="flex gap-2 text-sm text-z-secundario"><AlertTriangle size={18} className="text-sinal-amber-400 shrink-0 mt-0.5" aria-hidden="true" /> {opcoes.length ? 'A quitação deste contrato precisa ser conferida pela equipe antes do pagamento.' : 'O valor desta cobrança precisa ser conferido pela equipe antes do pagamento.'}</p>
                              <Atendimento />
                           </div>
                        )}
                     </div>
                  )}
               </>
            )}
         </div>
      </div>
   );
};

export const Atendimento: React.FC = () => (
   <Link to="/client/help" className="inline-flex items-center gap-2 min-h-[44px] text-sm font-bold text-acento-ouro hover:underline focus-visible:ring-2 focus-visible:ring-acento-foco rounded">
      <MessageCircle size={16} aria-hidden="true" /> Falar com o atendimento
   </Link>
);
