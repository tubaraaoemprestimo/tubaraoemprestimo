import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, Calendar, DollarSign, CheckCircle2, Clock, AlertCircle, QrCode, FileText, X, Banknote, CreditCard, Copy, Mail, Loader2, Info, Hourglass } from 'lucide-react';
import { Button } from '../../components/Button';
import { PixModal } from '../../components/PixModal';
import { ReceiptModal } from '../../components/ReceiptModal';
import { apiService } from '../../services/apiService';
import { Loan, Installment } from '../../types';
import { useToast } from '../../components/Toast';
import { DisputeButton } from '../../components/DisputeButton';
import {
   getProfileType,
   getDisplayMode,
   countAmortizingPaid,
   getInterestState,
   INTEREST_STATE_LABEL,
} from '../../utils/modalityDisplay';

interface PaymentResult {
   type: string;
   amount: number;
   description: string;
   originalAmount: number;
   remainingAmount: number;
   interestAmount: number;
   lateFeeAmount?: number;
   baseChargeAmount?: number;
   daysOverdue?: number;
   interestRate: number;
   pixKey: string;
   pixKeyType: string;
   pixReceiver: string;
   contractId: string;
}

export const Contracts: React.FC = () => {
   const navigate = useNavigate();
   const { addToast } = useToast();
   const [loans, setLoans] = useState<Loan[]>([]);
   const [loading, setLoading] = useState(true);
   const [selectedLoanId, setSelectedLoanId] = useState<string | null>(null);

   // Modals
   const [paymentModalData, setPaymentModalData] = useState<{ amount: number, installmentId: string, loanId: string, baseAmount: number, lateFeeAmount: number, daysOverdue?: number } | null>(null);
   const [receiptData, setReceiptData] = useState<{ amount: number, date: string, description: string, id: string } | null>(null);

   // Payment type modal
   const [isPaymentChoiceOpen, setIsPaymentChoiceOpen] = useState(false);
   const [paymentGenerating, setPaymentGenerating] = useState(false);
   const [generatedPayment, setGeneratedPayment] = useState<PaymentResult | null>(null);
   const [pixCopied, setPixCopied] = useState(false);
   // Pagamento online só aparece se a InfinitePay estiver configurada no servidor.
   const [onlinePaymentEnabled, setOnlinePaymentEnabled] = useState(false);
   const [onlineRedirecting, setOnlineRedirecting] = useState(false);

   useEffect(() => {
      loadContracts();
      apiService.isOnlinePaymentEnabled().then(setOnlinePaymentEnabled).catch(() => setOnlinePaymentEnabled(false));
   }, []);

   const loadContracts = async () => {
      const data = await apiService.getClientLoans() as Loan[];
      setLoans(data);
      if (data.length > 0 && !selectedLoanId) setSelectedLoanId(data[0].id);
      setLoading(false);
   };

   const getInstallmentAmount = (inst: Installment) => inst.totalAmount ?? (Number(inst.amount || 0) + Number(inst.lateFeeAmount || 0));

   const handlePay = (inst: Installment) => {
      if (!selectedLoanId) return;
      // Pagamento online ativo: em vez do QR Code PIX + comprovante manual,
      // abre a escolha "Pagar Juros / Quitar Tudo", que gera o checkout da
      // InfinitePay. O servidor recalcula o valor e sempre cobra a parcela
      // em aberto mais antiga, então não há como pagar a parcela errada.
      if (onlinePaymentEnabled) {
         setIsPaymentChoiceOpen(true);
         return;
      }
      const amountToPay = getInstallmentAmount(inst);
      const baseAmount = Number(inst.baseAmount ?? inst.amount ?? 0);
      const lateFeeAmount = Number(inst.dynamicLateFeeAmount ?? inst.lateFeeAmount ?? 0);
      setPaymentModalData({
         amount: amountToPay,
         installmentId: inst.id,
         loanId: selectedLoanId,
         baseAmount,
         lateFeeAmount,
         daysOverdue: (inst as any).daysOverdue
      });
   };

   const handlePaymentSubmitted = async () => {
      addToast("Comprovante enviado! Aguarde confirmação do administrador.", 'success');
      // Reload to reflect changes
      setLoading(true);
      await loadContracts();
      setLoading(false);
   };

   const handleViewReceipt = (inst: Installment) => {
      setReceiptData({
         amount: getInstallmentAmount(inst),
         date: inst.paidAt || new Date().toISOString(),
         description: `Pagamento de Juros`,
         id: inst.id
      });
   };

   // Gerar pagamento (juros ou total)
   const handleGeneratePayment = async (type: 'interest_only' | 'full') => {
      if (!selectedLoanId) return;
      // Pagamento online ativo: vai direto para o checkout da InfinitePay
      // (Pix ou cartão, baixa automática). Não gera a cobrança PIX manual,
      // que mandaria ao cliente um e-mail com chave PIX e pedido de comprovante.
      if (onlinePaymentEnabled) {
         setIsPaymentChoiceOpen(false);
         await handlePayOnline(type);
         return;
      }
      setPaymentGenerating(true);
      try {
         const result = await apiService.generatePayment(selectedLoanId, type);
         setGeneratedPayment(result.payment);
         setIsPaymentChoiceOpen(false);
         addToast(
            type === 'interest_only'
               ? 'Cobrança de juros gerada! Verifique seu email.'
               : 'Cobrança de quitação total gerada! Verifique seu email.',
            'success'
         );
      } catch (err: any) {
         addToast(err.message || 'Erro ao gerar cobrança', 'error');
      } finally {
         setPaymentGenerating(false);
      }
   };

   // O servidor recalcula o valor (não confia no que está na tela), cria ou
   // reaproveita a cobrança e devolve o link do checkout da InfinitePay.
   const handlePayOnline = async (type: 'interest_only' | 'full') => {
      if (!selectedLoanId || onlineRedirecting) return;
      setOnlineRedirecting(true);
      try {
         const charge = await apiService.createOnlineCharge(selectedLoanId, type);
         if (!charge.checkoutUrl) throw new Error('Link de pagamento indisponível. Tente novamente.');
         window.location.href = charge.checkoutUrl;
      } catch (err: any) {
         addToast(err.message || 'Não foi possível gerar o pagamento', 'error');
         setOnlineRedirecting(false);
      }
   };

   const handleCopyPix = (pixKey: string) => {
      navigator.clipboard.writeText(pixKey);
      setPixCopied(true);
      addToast('Chave PIX copiada!', 'info');
      setTimeout(() => setPixCopied(false), 3000);
   };

   const selectedLoan = loans.find(l => l.id === selectedLoanId);

   return (
      <div data-tb-ctx={`cliente.contratos.${!loading && loans.length === 0 ? 'vazio' : 'carteira'}`} data-ui="contracts" className="min-h-screen bg-base-fundo text-tinta p-6 pb-24">
         <div className="max-w-xl mx-auto">
            <div data-ui="page-heading" className="flex items-center gap-4 mb-8">
               <button aria-label="Voltar ao início" onClick={() => navigate('/client/dashboard')} className="p-2 hover:bg-z-cartao rounded-full text-z-secundario hover:text-tinta transition-colors">
                  <ChevronLeft size={24} />
               </button>
               <h1 className="text-2xl font-bold text-acento-ouro">Meus Contratos</h1>
            </div>

            {loading ? (
               <div className="text-center text-z-apagado py-12">Carregando carteira...</div>
            ) : loans.length === 0 ? (
               <div data-tb-tour="cliente.contratos.sem-contrato" className="text-center py-12 bg-z-cartao border border-z-divisoria rounded-2xl">
                  <p className="text-z-secundario mb-4">Você não possui empréstimos ativos.</p>
                  <Button onClick={() => navigate('/wizard')}>Simular Agora</Button>
               </div>
            ) : (
               <div data-ui="contract-content" className="space-y-6">
                  {/* Loan Selector (if multiple) */}
                  {loans.length > 1 && (
                     <div data-tb-tour="cliente.contratos.seletor" data-ui="switcher" className="flex gap-2 overflow-x-auto pb-2">
                        {loans.map(loan => (
                           <button
                              key={loan.id}
                              onClick={() => setSelectedLoanId(loan.id)}
                              className={`px-4 py-2 rounded-full text-sm font-bold whitespace-nowrap transition-colors ${selectedLoanId === loan.id ? 'bg-acento text-base-sobre-destaque' : 'bg-z-cartao text-z-apagado hover:text-tinta'}`}
                           >
                              Contrato #{loan.id.slice(-4)}
                           </button>
                        ))}
                     </div>
                  )}

                  {/* Selected Loan Details */}
                  {selectedLoan && (
                     <div data-ui="contract-grid" className="animate-in fade-in slide-in-from-bottom-4">
                        <div data-tb-tour="cliente.contratos.resumo" data-ui="contract-summary" className="bg-gradient-to-br from-z-cartao to-base-fundo border border-z-divisoria rounded-3xl p-6 mb-6 shadow-2xl">
                           <div data-ui="contract-total" className="flex justify-between items-start mb-6">
                              <div>
                                 <p className="text-z-apagado text-xs uppercase tracking-widest mb-1">Valor Total</p>
                                 <h2 className="text-3xl font-bold text-tinta">R$ {selectedLoan.amount.toLocaleString()}</h2>
                              </div>
                              {selectedLoan.status === 'PAID' ? (
                                 <div className="px-3 py-1 bg-z-apoio border border-z-borda-forte text-z-tinta-300 rounded-full text-xs font-bold">
                                    QUITADO ✓
                                 </div>
                              ) : (
                                 <div className="px-3 py-1 bg-sinal-green-900/30 border border-sinal-green-800 text-sinal-green-400 rounded-full text-xs font-bold">
                                    ATIVO
                                 </div>
                              )}
                           </div>

                           <div data-ui="contract-data" className="grid grid-cols-2 gap-4 mb-6">
                              <div className="bg-z-poco-suave p-4 rounded-2xl border border-z-linha">
                                 <p className="text-z-apagado text-xs mb-1">Restante</p>
                                 <p className="text-xl font-bold text-acento-ouro">R$ {selectedLoan.remainingAmount.toLocaleString()}</p>
                              </div>
                              {(() => {
                                 const mode = getDisplayMode(getProfileType(selectedLoan as any));
                                 if (mode === 'PARCELAS') {
                                    const paid = countAmortizingPaid(selectedLoan.installments as any);
                                    return (
                                       <div className="bg-z-poco-suave p-4 rounded-2xl border border-z-linha">
                                          <p className="text-z-apagado text-xs mb-1">Recorrências pagas</p>
                                          <p className="text-xl font-bold text-tinta">{paid}/{selectedLoan.installmentsCount}</p>
                                       </div>
                                    );
                                 }
                                 if (mode === 'SALDO_JUROS') {
                                    const state = getInterestState(selectedLoan.installments as any);
                                    const color = state === 'ATRASADO' ? 'text-sinal-red-400' : state === 'EM_ABERTO' ? 'text-sinal-yellow-400' : 'text-sinal-green-400';
                                    return (
                                       <div className="bg-z-poco-suave p-4 rounded-2xl border border-z-linha">
                                          <p className="text-z-apagado text-xs mb-1">Juros do mês</p>
                                          <p className={`text-xl font-bold ${color}`}>{INTEREST_STATE_LABEL[state]}</p>
                                       </div>
                                    );
                                 }
                                 // AUTONOMO (diárias) e demais: mostrar quantidade de cobranças em aberto,
                                 // sem afirmar "N/N pagas" (invariante de UI).
                                 const openCount = (selectedLoan.installments || []).filter(i => i.status === 'OPEN' || i.status === 'LATE').length;
                                 return (
                                    <div className="bg-z-poco-suave p-4 rounded-2xl border border-z-linha">
                                       <p className="text-z-apagado text-xs mb-1">Cobranças em aberto</p>
                                       <p className="text-xl font-bold text-tinta">{openCount}</p>
                                    </div>
                                 );
                              })()}
                           </div>

                           <DisputeButton loanId={selectedLoan.id} />

                           {/* ===== BOTÕES DE PAGAMENTO: só para contratos ATIVOS ===== */}
                           {!['PAID', 'COMPLETED', 'CANCELLED'].includes(selectedLoan.status) && (
                              <div data-ui="payment-options" className="grid grid-cols-2 gap-3">
                                 <button
                                    onClick={() => setIsPaymentChoiceOpen(true)}
                                    className="flex items-center justify-center gap-2 p-3.5 bg-gradient-to-r from-sinal-amber-900/40 to-sinal-amber-800/20 border border-amber-600/50 rounded-2xl text-sinal-amber-400 font-bold text-sm hover:border-amber-400 hover:from-sinal-amber-900/60 transition-all active:scale-95"
                                 >
                                    <Banknote size={18} />
                                    <span>Pagar Juros</span>
                                 </button>
                                 <button
                                    onClick={() => {
                                       setIsPaymentChoiceOpen(false);
                                       handleGeneratePayment('full');
                                    }}
                                    className="flex items-center justify-center gap-2 p-3.5 bg-gradient-to-r from-sinal-green-900/40 to-sinal-green-800/20 border border-green-600/50 rounded-2xl text-sinal-green-400 font-bold text-sm hover:border-green-400 hover:from-sinal-green-900/60 transition-all active:scale-95"
                                 >
                                    <CreditCard size={18} />
                                    <span>Quitar Tudo</span>
                                 </button>
                              </div>
                           )}
                           {onlineRedirecting && (
                              <div className="flex items-center justify-center gap-2 mt-3 text-sinal-green-400 text-sm font-bold">
                                 <Loader2 size={16} className="animate-spin" /> Abrindo pagamento seguro...
                              </div>
                           )}
                           {selectedLoan.status === 'PAID' && (
                              <div className="flex items-center justify-center gap-2 p-3.5 bg-z-poco-suave border border-z-borda rounded-2xl text-z-secundario text-sm">
                                 <CheckCircle2 size={16} className="text-sinal-green-500" />
                                 <span>Empréstimo quitado — nenhuma cobrança pendente</span>
                              </div>
                           )}
                        </div>

                        <h3 className="font-bold text-lg mb-4 pl-2 text-tinta">Cobranças</h3>
                        <div data-tb-tour="cliente.contratos.cobrancas" data-ui="charges" className="space-y-3">
                           {selectedLoan.installments.map((inst, idx) => (
                              <div key={inst.id} className={`bg-z-cartao border rounded-2xl p-5 flex items-center justify-between group hover:border-acento-ouro/30 transition-colors ${inst.status === 'LATE' ? 'border-sinal-red-800/50' : inst.status === 'AWAITING_CONFIRMATION' ? 'border-sinal-amber-700/50 bg-sinal-amber-900/5' : 'border-z-divisoria'}`}>
                                 <div className="flex items-center gap-4">
                                    <div className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-sm ${inst.status === 'LATE' ? 'bg-sinal-red-900/20 border-sinal-red-800 text-sinal-red-400' : 'bg-base-poco border-z-divisoria text-z-apagado'}`}>
                                       {idx + 1}
                                    </div>
                                    <div>
                                       {Number(inst.lateFeeAmount || 0) > 0 ? (
                                          <>
                                             <div className="font-bold text-sinal-red-400">
                                                R$ {getInstallmentAmount(inst).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                             </div>
                                             <div className="text-xs text-z-apagado line-through">
                                                R$ {inst.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                             </div>
                                             <div className="text-xs text-sinal-red-400 mt-1">
                                                Atraso: R$ {Number(inst.lateFeeAmount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                             </div>
                                          </>
                                       ) : (
                                          <div className="font-bold text-tinta">
                                             R$ {getInstallmentAmount(inst).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                                          </div>
                                       )}
                                       <div className="text-xs text-z-apagado flex items-center gap-1">
                                          <Calendar size={12} /> {new Date(inst.dueDate).toLocaleDateString()}
                                       </div>
                                    </div>
                                 </div>

                                 <div>
                                    {inst.status === 'PAID' ? (
                                       <div className="flex flex-col items-end gap-2">
                                          <span className="text-sinal-green-500 flex items-center gap-1 text-sm font-bold"><CheckCircle2 size={16} /> Pago</span>
                                          <button onClick={() => handleViewReceipt(inst)} className="text-acento-ouro text-xs underline hover:text-tinta flex items-center gap-1">
                                             <FileText size={10} /> Comprovante
                                          </button>
                                       </div>
                                    ) : inst.status === 'AWAITING_CONFIRMATION' ? (
                                       <div className="flex flex-col items-end gap-2">
                                          <span className="text-sinal-amber-400 flex items-center gap-1 text-xs font-bold"><Hourglass size={14} /> Aguardando</span>
                                          <span className="text-z-apagado text-[10px] text-right">Comprovante enviado<br/>aguardando validação</span>
                                       </div>
                                    ) : inst.status === 'LATE' ? (
                                       <div className="flex flex-col items-end gap-2">
                                          <span className="text-sinal-red-500 flex items-center gap-1 text-xs font-bold"><AlertCircle size={14} /> Atrasado</span>
                                          <Button size="sm" variant="danger" onClick={() => handlePay(inst)} className="h-8 text-xs">
                                             {onlinePaymentEnabled ? 'Pagar agora' : 'Enviar Comprovante'}
                                          </Button>
                                       </div>
                                    ) : (
                                       <div className="flex flex-col items-end gap-2">
                                          <span className="text-sinal-yellow-500 flex items-center gap-1 text-xs font-bold"><Clock size={14} /> Aberto</span>
                                          <Button size="sm" variant="primary" onClick={() => handlePay(inst)} className="h-8 text-xs bg-shark">
                                             {onlinePaymentEnabled
                                                ? <><CreditCard size={14} className="mr-1" /> Pagar agora</>
                                                : <><QrCode size={14} className="mr-1" /> Enviar PIX</>}
                                          </Button>
                                       </div>
                                    )}
                                 </div>
                              </div>
                           ))}
                        </div>
                     </div>
                  )}
               </div>
            )}
         </div>

         {/* Payment Modal */}
         {paymentModalData && (
            <PixModal
               amount={paymentModalData.amount}
               installmentId={paymentModalData.installmentId}
               loanId={paymentModalData.loanId}
               baseAmount={paymentModalData.baseAmount}
               lateFeeAmount={paymentModalData.lateFeeAmount}
               daysOverdue={paymentModalData.daysOverdue}
               onClose={() => setPaymentModalData(null)}
               onPaymentSubmitted={handlePaymentSubmitted}
            />
         )}

         {/* Receipt Modal */}
         {receiptData && (
            <ReceiptModal data={receiptData} onClose={() => setReceiptData(null)} />
         )}

         {/* ===== MODAL: Escolha Tipo de Pagamento ===== */}
         {isPaymentChoiceOpen && selectedLoan && (
            <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4 animate-in fade-in duration-200">
               <div className="bg-z-cartao border border-z-divisoria rounded-3xl w-full max-w-md p-6 shadow-2xl animate-in zoom-in-95 duration-300">
                  <div className="flex justify-between items-center mb-6">
                     <h3 className="text-xl font-bold text-acento-ouro flex items-center gap-2">
                        <Banknote size={22} /> Tipo de Pagamento
                     </h3>
                     <button onClick={() => setIsPaymentChoiceOpen(false)} className="text-z-apagado hover:text-tinta transition-colors">
                        <X size={24} />
                     </button>
                  </div>

                  <div className="bg-base-rebaixo/50 border border-z-divisoria rounded-2xl p-4 mb-6">
                     <div className="flex justify-between items-center mb-2">
                        <span className="text-z-apagado text-xs uppercase">Contrato #{selectedLoan.id.slice(-4)}</span>
                        <span className={`text-xs font-bold ${selectedLoan.status === 'PAID' ? 'text-z-secundario' : 'text-sinal-green-400'}`}>
                           {selectedLoan.status === 'PAID' ? 'QUITADO' : 'ATIVO'}
                        </span>
                     </div>
                     <div className="grid grid-cols-2 gap-4 mt-3">
                        <div>
                           <p className="text-z-apagado text-[10px] uppercase">Emprestado</p>
                           <p className="text-tinta font-bold">R$ {selectedLoan.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                        </div>
                        <div>
                           <p className="text-z-apagado text-[10px] uppercase">Saldo Devedor</p>
                           <p className="text-acento-ouro font-bold">R$ {selectedLoan.remainingAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</p>
                        </div>
                     </div>
                  </div>

                  <p className="text-z-secundario text-sm mb-4 flex items-center gap-2">
                     <Info size={14} className="text-acento-marca shrink-0" />
                     Escolha como deseja realizar o pagamento:
                  </p>

                  <div className="space-y-3">
                     {/* Pagar Só Juros */}
                     <button
                        onClick={() => handleGeneratePayment('interest_only')}
                        disabled={paymentGenerating}
                        className="w-full text-left p-5 rounded-2xl border border-amber-600/30 bg-gradient-to-r from-sinal-amber-900/20 to-sinal-amber-900/5 hover:border-amber-400 hover:from-sinal-amber-900/40 transition-all group disabled:opacity-50"
                     >
                        <div className="flex items-center gap-3 mb-2">
                           <div className="w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center">
                              <Banknote size={20} className="text-sinal-amber-400" />
                           </div>
                           <div>
                              <h4 className="font-bold text-tinta group-hover:text-sinal-amber-300 transition-colors">Pagar Somente Juros</h4>
                              <p className="text-xs text-z-apagado">Juros mensal sobre o valor emprestado</p>
                           </div>
                        </div>
                        <p className="text-xs text-z-secundario mt-2 pl-[52px]">
                           Você quita apenas os juros do mês atual, mantendo o valor principal para o próximo ciclo.
                        </p>
                     </button>

                     {/* Quitar Tudo */}
                     <button
                        onClick={() => handleGeneratePayment('full')}
                        disabled={paymentGenerating}
                        className="w-full text-left p-5 rounded-2xl border border-green-600/30 bg-gradient-to-r from-sinal-green-900/20 to-sinal-green-900/5 hover:border-green-400 hover:from-sinal-green-900/40 transition-all group disabled:opacity-50"
                     >
                        <div className="flex items-center gap-3 mb-2">
                           <div className="w-10 h-10 rounded-full bg-green-500/20 flex items-center justify-center">
                              <CreditCard size={20} className="text-sinal-green-400" />
                           </div>
                           <div>
                              <h4 className="font-bold text-tinta group-hover:text-sinal-green-300 transition-colors">Quitação Total</h4>
                              <p className="text-xs text-z-apagado">Saldo devedor + juros do mês</p>
                           </div>
                        </div>
                        <p className="text-xs text-z-secundario mt-2 pl-[52px]">
                           Quite toda a sua dívida de uma vez: valor restante + juros proporcionais.
                        </p>
                     </button>
                  </div>

                  {paymentGenerating && (
                     <div className="flex items-center justify-center gap-2 mt-6 text-acento-ouro">
                        <Loader2 size={18} className="animate-spin" />
                        <span className="text-sm font-bold">Gerando cobrança...</span>
                     </div>
                  )}
               </div>
            </div>
         )}

         {/* ===== MODAL: Cobrança Gerada (PIX + Detalhes) ===== */}
         {generatedPayment && (
            <div className="fixed inset-0 bg-black/90 backdrop-blur-sm flex items-center justify-center z-[60] p-4 animate-in fade-in duration-200">
               <div className="bg-z-cartao border border-z-divisoria rounded-3xl w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-300 max-h-[90vh] overflow-y-auto">
                  {/* Header */}
                  <div className="sticky top-0 bg-z-cartao border-b border-z-divisoria p-5 rounded-t-3xl z-10">
                     <div className="flex justify-between items-center">
                        <h3 className="text-xl font-bold text-acento-ouro flex items-center gap-2">
                           {generatedPayment.type === 'interest_only' ? (
                              <><Banknote size={22} /> Pagamento de Juros</>
                           ) : (
                              <><CreditCard size={22} /> Quitação Total</>
                           )}
                        </h3>
                        <button onClick={() => setGeneratedPayment(null)} className="text-z-apagado hover:text-tinta transition-colors">
                           <X size={24} />
                        </button>
                     </div>
                  </div>

                  <div className="p-5 space-y-5">
                     {/* Resumo do Valor */}
                     <div className="bg-gradient-to-br from-acento-ouro/10 to-transparent border border-acento-ouro/30 rounded-2xl p-5 text-center">
                        <p className="text-z-secundario text-xs uppercase tracking-wider mb-2">Valor a Pagar</p>
                        <p className="text-4xl font-extrabold text-acento-ouro mb-1">
                           R$ {generatedPayment.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </p>
                        <p className="text-xs text-z-apagado">{generatedPayment.description}</p>
                     </div>

                     {/* Detalhamento */}
                     <div className="bg-base-rebaixo/50 border border-z-divisoria rounded-2xl p-4 space-y-3">
                        <div className="flex justify-between text-sm">
                           <span className="text-z-apagado">Contrato</span>
                           <span className="text-tinta font-bold">#{generatedPayment.contractId}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                           <span className="text-z-apagado">Valor Emprestado</span>
                           <span className="text-tinta">R$ {generatedPayment.originalAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                           <span className="text-z-apagado">Saldo Devedor</span>
                           <span className="text-tinta">R$ {generatedPayment.remainingAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="border-t border-z-divisoria pt-3 flex justify-between text-sm">
                           <span className="text-z-apagado">Valor Base</span>
                           <span className="text-tinta">R$ {Number(generatedPayment.baseChargeAmount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                           <span className="text-z-apagado">Juros ({generatedPayment.interestRate}% a.m.)</span>
                           <span className="text-sinal-amber-400 font-bold">R$ {generatedPayment.interestAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between text-sm">
                           <span className="text-z-apagado">Multas e Juros por Atraso{generatedPayment.daysOverdue ? ` (${generatedPayment.daysOverdue}d)` : ''}</span>
                           <span className="text-sinal-red-400 font-bold">R$ {Number(generatedPayment.lateFeeAmount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                        </div>
                        {generatedPayment.type === 'full' && (
                           <div className="border-t border-z-divisoria pt-3 flex justify-between text-sm">
                              <span className="text-z-apagado font-bold">Total (Saldo + Juros)</span>
                              <span className="text-sinal-green-400 font-bold">R$ {generatedPayment.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                           </div>
                        )}
                     </div>

                     {/* Pagamento online (InfinitePay): Pix ou cartão com baixa automática */}
                     {onlinePaymentEnabled && (
                        <div className="bg-gradient-to-br from-sinal-green-900/30 to-base-fundo border-2 border-green-600/50 rounded-2xl p-5">
                           <div className="text-center mb-4">
                              <div className="inline-flex items-center gap-2 bg-green-600/20 px-3 py-1 rounded-full mb-3">
                                 <CreditCard size={14} className="text-sinal-green-400" />
                                 <span className="text-xs font-bold text-sinal-green-400 uppercase tracking-wide">Pix ou Cartão</span>
                              </div>
                              <p className="text-z-secundario text-xs">Pague online e seu pagamento é confirmado automaticamente, sem enviar comprovante.</p>
                           </div>
                           <button
                              onClick={() => handlePayOnline(generatedPayment.type as 'interest_only' | 'full')}
                              disabled={onlineRedirecting}
                              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl font-bold text-sm transition-all active:scale-95 bg-sinal-green-600 hover:bg-sinal-green-500 text-white disabled:opacity-60"
                           >
                              {onlineRedirecting ? (
                                 <><Loader2 size={18} className="animate-spin" /> Gerando pagamento...</>
                              ) : (
                                 <><CreditCard size={18} /> Pagar agora</>
                              )}
                           </button>
                        </div>
                     )}

                     {/* PIX manual (chave + comprovante): só aparece se o pagamento
                         online estiver desligado no servidor. Com a InfinitePay ativa,
                         o cliente paga só pelo checkout, que confirma sozinho — sem
                         comprovante para o admin aprovar à mão. */}
                     {!onlinePaymentEnabled && (
                     <div className="bg-gradient-to-br from-aviso-pix to-base-fundo border-2 border-acento-ouro/50 rounded-2xl p-5">
                        <div className="text-center mb-4">
                           <div className="inline-flex items-center gap-2 bg-acento-ouro/20 px-3 py-1 rounded-full mb-3">
                              <QrCode size={14} className="text-acento-marca" />
                              <span className="text-xs font-bold text-acento-ouro uppercase tracking-wide">Pague via PIX</span>
                           </div>
                           <p className="text-z-secundario text-xs">Copie a chave e faça o pagamento</p>
                        </div>

                        <div className="bg-base-rebaixo/50 rounded-xl p-4 mb-4">
                           <p className="text-z-apagado text-[10px] uppercase mb-1">Chave PIX ({generatedPayment.pixKeyType})</p>
                           <p className="text-tinta font-bold text-lg break-all">{generatedPayment.pixKey}</p>
                           <p className="text-z-apagado text-xs mt-1">{generatedPayment.pixReceiver}</p>
                        </div>

                        <button
                           onClick={() => handleCopyPix(generatedPayment.pixKey)}
                           className={`w-full flex items-center justify-center gap-2 py-3.5 rounded-xl font-bold text-sm transition-all active:scale-95 ${pixCopied
                              ? 'bg-sinal-green-600 text-white'
                              : 'bg-acento hover:bg-acento-fdb931 text-base-sobre-destaque'
                              }`}
                        >
                           {pixCopied ? (
                              <><CheckCircle2 size={18} /> Copiado!</>
                           ) : (
                              <><Copy size={18} /> Copiar Chave PIX</>
                           )}
                        </button>
                     </div>
                     )}

                     {/* Email Sent Info */}
                     <div className="flex items-center gap-3 bg-sinal-blue-900/20 border border-sinal-blue-800/40 rounded-xl p-3">
                        <Mail size={18} className="text-sinal-blue-400 shrink-0" />
                        <p className="text-xs text-z-secundario">
                           {onlinePaymentEnabled
                              ? <>O pagamento é confirmado <strong className="text-tinta">automaticamente</strong> assim que for aprovado. Não é preciso enviar comprovante.</>
                              : <>Os detalhes desta cobrança foram enviados para seu <strong className="text-tinta">email cadastrado</strong>. Após o pagamento, envie o comprovante pelo app.</>}
                        </p>
                     </div>

                     <Button onClick={() => setGeneratedPayment(null)} variant="secondary" className="w-full">
                        Fechar
                     </Button>
                  </div>
               </div>
            </div>
         )}
      </div>
   );
};