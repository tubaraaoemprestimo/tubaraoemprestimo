
import React, { useState, useEffect } from 'react';
import { Bot, MessageSquare, Terminal } from 'lucide-react';
import { apiService } from '../../services/apiService';
import { InteractionLog } from '../../types';

export const Interactions: React.FC = () => {
  const [logs, setLogs] = useState<InteractionLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiService.getInteractionLogs().then(data => {
      setLogs(data);
      setLoading(false);
    });
  }, []);

  const getIntentColor = (intent: string) => {
    switch (intent) {
      case 'PAYMENT_PROMISE': return 'text-sinal-green-400';
      case 'REQUEST_BOLETO': return 'text-sinal-blue-400';
      case 'SUPPORT': return 'text-sinal-red-400';
      default: return 'text-z-secundario';
    }
  };

  return (
    <div className="p-8 bg-base-fundo min-h-screen text-tinta font-mono">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-bold text-acento-ouro flex items-center gap-3">
            <Terminal size={32} /> Monitoramento IA
          </h1>
          <p className="text-z-apagado mt-2">Logs de interação do WhatsApp e classificação de intenção.</p>
        </div>
      </div>

      <div className="bg-z-poco-suave border border-z-divisoria rounded-xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-base-poco text-z-secundario text-xs uppercase tracking-wider border-b border-z-divisoria">
              <tr>
                <th className="p-4">Timestamp</th>
                <th className="p-4">Usuário</th>
                <th className="p-4">Mensagem do Cliente</th>
                <th className="p-4">Intenção (IA)</th>
                <th className="p-4">Resposta Automática</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-z-linha text-sm">
              {loading ? (
                <tr><td colSpan={5} className="p-8 text-center text-z-apagado">Carregando logs...</td></tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-12 text-center text-z-apagado">
                    <div className="flex flex-col items-center justify-center gap-3">
                      <MessageSquare size={48} className="opacity-20" />
                      <p>Nenhuma interação registrada ainda.</p>
                      <p className="text-xs text-z-sutil">As conversas com o Chatbot aparecerão aqui.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-z-cartao/50 transition-colors">
                    <td className="p-4 text-z-apagado whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleString()}
                    </td>
                    <td className="p-4 font-bold text-tinta whitespace-nowrap">
                      {log.userName}
                    </td>
                    <td className="p-4 text-z-tinta-300 max-w-xs truncate" title={log.message}>
                      "{log.message}"
                    </td>
                    <td className={`p-4 font-bold ${getIntentColor(log.intent)}`}>
                      [{log.intent}]
                    </td>
                    <td className="p-4 text-z-secundario max-w-xs truncate flex items-center gap-2">
                      <Bot size={14} className="text-acento-marca" /> {log.reply || <span className="text-z-minimo italic">Sem resposta</span>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
