import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronDown, MessageCircle, Phone, Mail } from 'lucide-react';
import { Button } from '../../components/Button';

export const HelpCenter: React.FC = () => {
  const navigate = useNavigate();
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const faqs = [
    { q: "Como aumentar meu limite?", a: "O aumento de limite é analisado automaticamente a cada 3 meses. Mantenha seus pagamentos em dia para aumentar suas chances." },
    { q: "Quais são as taxas de juros?", a: "As taxas variam de acordo com seu perfil e o pacote escolhido, começando em 3.2% a.m. Você pode ver a taxa exata na simulação." },
    { q: "Como realizar pagamento antecipado?", a: "Vá em 'Meus Contratos', selecione o pagamento desejado e realize o pagamento. O desconto de juros é calculado automaticamente." },
    { q: "O Pix não funcionou, e agora?", a: "O código Pix expira em 30 minutos. Gere um novo código na aba de contratos. Se o dinheiro saiu da sua conta, envie o comprovante no chat." },
    { q: "Como entrar com o Google?", a: "Na tela de entrada, toque no botão do Google e escolha sua conta. Se já existir um cadastro com o mesmo e-mail, o aplicativo pede a senha dele uma única vez para ligar os dois." },
    { q: "Como criar conta com o Google?", a: "Em Cadastre-se, toque no botão do Google e complete nome, WhatsApp e CPF. Se parar no meio, entre com o Google de novo para continuar. Criar a conta não pede crédito." },
    { q: "Já era cliente antes do aplicativo. Como ativo?", a: "Abra o link de ativação que a equipe enviou, confirme seus dados e escolha entre o Google e uma senha. Seus contratos e pagamentos aparecem como estavam. Sem o link, peça ao atendimento." },
    { q: "Como vincular ou desvincular o Google?", a: "Em Perfil, na parte de segurança. Para desvincular, sua conta precisa ter uma senha, para você não ficar sem forma de entrar." },
    { q: "Perdi o acesso à minha conta Google. E agora?", a: "Entre com e-mail e senha. Se não tem senha, use Esqueceu sua senha na tela de entrada: o link chega no e-mail do cadastro. Se também não abre esse e-mail, fale com o atendimento." },
  ];

  return (
    <div data-ui="help" className="min-h-screen bg-base-fundo text-tinta p-6 pb-24 font-sans">
      <div className="max-w-xl mx-auto">
        <div className="flex items-center gap-4 mb-8">
           <button onClick={() => navigate('/client/dashboard')} className="p-2 hover:bg-z-cartao rounded-full text-z-secundario hover:text-tinta transition-colors">
              <ChevronLeft size={24} />
           </button>
           <h1 className="text-2xl font-bold text-acento-ouro">Ajuda</h1>
        </div>

        <div className="space-y-6 animate-in slide-in-from-bottom-4">
           {/* Contact Channels */}
           <div data-tb-tour="cliente.ajuda.canais" className="grid grid-cols-2 gap-4">
              <button className="bg-z-cartao border border-z-divisoria p-4 rounded-2xl flex flex-col items-center gap-2 hover:border-acento-ouro transition-colors group">
                 <div className="w-10 h-10 bg-base-poco rounded-full flex items-center justify-center text-acento-ouro">
                    <MessageCircle size={20} />
                 </div>
                 <span className="text-sm font-bold group-hover:text-tinta text-z-tinta-300">Chat 24h</span>
              </button>
              <button className="bg-z-cartao border border-z-divisoria p-4 rounded-2xl flex flex-col items-center gap-2 hover:border-acento-ouro transition-colors group">
                 <div className="w-10 h-10 bg-base-poco rounded-full flex items-center justify-center text-acento-ouro">
                    <Mail size={20} />
                 </div>
                 <span className="text-sm font-bold group-hover:text-tinta text-z-tinta-300">Email</span>
              </button>
           </div>

           {/* FAQs */}
           <div data-tb-tour="cliente.ajuda.perguntas">
              <h2 className="text-lg font-bold mb-4 pl-2">Perguntas Frequentes</h2>
              <div className="space-y-3">
                 {faqs.map((faq, idx) => (
                    <div key={idx} className="bg-z-cartao border border-z-divisoria rounded-xl overflow-hidden">
                       <button 
                         onClick={() => setOpenIndex(openIndex === idx ? null : idx)}
                         className="w-full p-4 flex items-center justify-between text-left hover:bg-z-apoio/50 transition-colors"
                       >
                          <span className="font-medium text-sm text-z-tinta-200">{faq.q}</span>
                          <ChevronDown size={16} className={`text-z-apagado transition-transform ${openIndex === idx ? 'rotate-180' : ''}`} />
                       </button>
                       {openIndex === idx && (
                          <div className="p-4 pt-0 text-sm text-z-secundario border-t border-z-divisoria/50 bg-base-rebaixo/20">
                             {faq.a}
                          </div>
                       )}
                    </div>
                 ))}
              </div>
           </div>

           {/* Support Ticket */}
           <div className="bg-gradient-to-r from-z-cartao to-base-fundo border border-z-divisoria rounded-2xl p-6 mt-8">
              <h3 className="font-bold text-tinta mb-2">Ainda precisa de ajuda?</h3>
              <p className="text-z-apagado text-sm mb-4">Nossos especialistas respondem em até 1 hora.</p>
              <Button className="w-full">Abrir Chamado</Button>
           </div>
        </div>
      </div>
    </div>
  );
};