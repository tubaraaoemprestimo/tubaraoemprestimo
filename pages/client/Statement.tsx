import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ArrowUpRight, ArrowDownLeft, FileText, Download } from 'lucide-react';
import { apiService } from '../../services/apiService';
import { Transaction } from '../../types';
import { Skeleton } from '../../components/Skeleton';
import { Button } from '../../components/Button';

export const Statement: React.FC = () => {
  const navigate = useNavigate();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiService.getTransactions().then(data => {
      setTransactions(data);
      setLoading(false);
    });
  }, []);

  return (
    <div data-ui="statement" className="min-h-screen bg-base-fundo text-tinta p-6 pb-24 font-sans">
      <div className="max-w-xl mx-auto">
        <div data-tb-tour="cliente.extrato.topo" data-ui="page-heading" className="flex items-center justify-between mb-8">
           <div className="flex items-center gap-4">
               <button aria-label="Voltar ao início" onClick={() => navigate('/client/dashboard')} className="p-2 hover:bg-z-cartao rounded-full text-z-secundario hover:text-tinta transition-colors">
                  <ChevronLeft size={24} />
               </button>
               <h1 className="text-2xl font-bold text-acento-ouro">Extrato</h1>
           </div>
           <Button size="sm" variant="secondary" className="h-10 w-10 p-0 rounded-full bg-z-cartao border-z-divisoria">
             <Download size={18} />
           </Button>
        </div>

        <div className="space-y-4 animate-in slide-in-from-bottom-4">
          {loading ? (
             <>
               <Skeleton className="h-20 w-full" />
               <Skeleton className="h-20 w-full" />
               <Skeleton className="h-20 w-full" />
             </>
          ) : transactions.length === 0 ? (
             <div data-tb-tour="cliente.extrato.vazio" className="text-center py-12 text-z-apagado">
               <FileText size={48} className="mx-auto mb-4 opacity-50" />
               <p>Nenhuma movimentação encontrada.</p>
             </div>
          ) : (
             transactions.map((tx) => (
                <div data-tb-tour="cliente.extrato.itens" key={tx.id} className="bg-z-cartao border border-z-divisoria rounded-2xl p-4 flex items-center justify-between hover:border-acento-ouro/30 transition-colors">
                   <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 rounded-full flex items-center justify-center border ${
                        tx.type === 'IN' 
                           ? 'bg-sinal-green-900/20 border-sinal-green-800 text-sinal-green-500' 
                           : 'bg-sinal-red-900/20 border-sinal-red-800 text-sinal-red-500'
                      }`}>
                         {tx.type === 'IN' ? <ArrowDownLeft size={20} /> : <ArrowUpRight size={20} />}
                      </div>
                      <div>
                         <p className="font-bold text-tinta text-sm">{tx.description}</p>
                         <p className="text-xs text-z-apagado">{new Date(tx.date).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' })}</p>
                      </div>
                   </div>
                   <div className={`font-mono font-bold ${tx.type === 'IN' ? 'text-sinal-green-500' : 'text-tinta'}`}>
                      {tx.type === 'IN' ? '+' : '-'} R$ {tx.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                   </div>
                </div>
             ))
          )}
        </div>
      </div>
    </div>
  );
};