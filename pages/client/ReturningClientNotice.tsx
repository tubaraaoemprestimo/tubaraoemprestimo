import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserCheck, Send, ChevronLeft } from 'lucide-react';
import { api } from '../../services/apiClient';
import { TourHelpButton } from '../../components/tour';

// "Já sou cliente": substitui o formulário antigo de migração (quebrado; a tabela que ele usava não existe).
// Contratos antigos agora são registrados pela equipe e ligados à conta pelo convite seguro.
// Aqui o cliente só pede contato: nenhum valor informado por ele vira cobrança.
export function ReturningClientNotice() {
  const navigate = useNavigate();
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const { error: err } = await api.post<any>('/returning-clients/contact', { message });
    if (err) { setError(typeof err === 'string' ? err : err.error || 'Não foi possível enviar. Tente de novo.'); return; }
    setSent(true);
  };

  return (
    <main data-tb-ctx={`cliente.retorno.${sent ? 'enviado' : 'pedir'}`} className="min-h-screen bg-base-fundo text-tinta p-4 flex justify-center">
      <div className="w-full max-w-md space-y-5 pt-4">
        <button onClick={() => navigate(-1)} className="min-h-[44px] inline-flex items-center gap-1 text-z-secundario"><ChevronLeft size={18} /> Voltar</button>
        <div className="flex items-center gap-3"><UserCheck className="text-acento-marca" /><h1 className="text-2xl font-bold">Já sou cliente</h1><TourHelpButton className="ml-auto" /></div>
        <p data-tb-tour="cliente.retorno.explicacao" className="text-z-tinta-300">Se você já tinha contrato com a Tubarão Empréstimos antes do app, nossa equipe registra seus contratos e envia um <b>link seguro de ativação</b> pelo WhatsApp. Pelo link, seus contratos aparecem aqui no app, sem precisar contratar de novo.</p>
        {sent ? (
          <p role="status" className="rounded-xl bg-sinal-green-900/40 p-4 text-sinal-green-200">Pedido enviado! Nossa equipe vai conferir seus contratos e te mandar o link de ativação.</p>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-sm">Quer deixar um recado para a equipe? (opcional)
              <textarea rows={3} maxLength={500} value={message} onChange={e => setMessage(e.target.value)} className="mt-1 w-full rounded-lg border border-z-campo-700 bg-z-cartao p-3 text-base" placeholder="Ex.: tenho contrato de moto desde 2025" />
            </label>
            {error && <p role="alert" className="text-sm text-sinal-red-300">{error}</p>}
            <button className="w-full min-h-[48px] rounded-lg bg-acento font-bold text-base-sobre-destaque inline-flex items-center justify-center gap-2"><Send size={18} /> Pedir meu link de ativação</button>
          </form>
        )}
      </div>
    </main>
  );
}
