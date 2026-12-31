import React, { useState } from 'react';
import { ChevronDown, LifeBuoy, MessageCircle } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '../../components/Button';
import { AbrirChamado, DetalheProtocolo, ListaProtocolos } from '../../components/conta/Protocolos';
import { Abas, Cabecalho, foco } from '../../components/conta/ui';

const FAQS = [
  { q: "Como aumentar meu limite?", a: "O aumento de limite é analisado pela equipe. Manter os pagamentos em dia ajuda na análise, mas não garante aumento." },
  { q: "Quais são as taxas de juros?", a: "As taxas variam de acordo com seu perfil e o serviço escolhido. A taxa do seu contrato aparece na simulação e no próprio contrato, antes de você aceitar." },
  { q: "Como realizar pagamento antecipado?", a: "Vá em Meus Contratos, escolha o contrato e toque na opção de pagamento. O valor de cada opção é calculado pelo sistema na hora." },
  { q: "Paguei e ainda aparece em aberto. E agora?", a: "A baixa acontece quando o pagamento é confirmado. Não pague de novo. Se demorar, abra um chamado aqui em Ajuda e escolha o contrato." },
  { q: "Como entrar com o Google?", a: "Na tela de entrada, toque no botão do Google e escolha sua conta. Se já existir um cadastro com o mesmo e-mail, o aplicativo pede a senha dele uma única vez para ligar os dois." },
  { q: "Como criar conta com o Google?", a: "Em Cadastre-se, toque no botão do Google e complete nome, WhatsApp e CPF. Se parar no meio, entre com o Google de novo para continuar. Criar a conta não pede crédito." },
  { q: "Já era cliente antes do aplicativo. Como ativo?", a: "Abra o link de ativação que a equipe enviou, confirme seus dados e escolha entre o Google e uma senha. Seus contratos e pagamentos aparecem como estavam. Sem o link, peça a ativação no atendimento." },
  { q: "Como vincular ou desvincular o Google?", a: "Em Perfil, na parte de segurança. Para desvincular, sua conta precisa ter uma senha, para você não ficar sem forma de entrar." },
  { q: "Perdi o acesso à minha conta Google. E agora?", a: "Entre com e-mail e senha. Se não tem senha, use Esqueceu sua senha na tela de entrada: o link chega no e-mail do cadastro. Se também não abre esse e-mail, fale com o atendimento." },
];
const ABAS = [['perguntas', 'Perguntas'], ['protocolos', 'Meus chamados']] as const;
const ASSUNTO: Record<string, string> = { ativacao: 'Ativar meu cadastro antigo' };

export const HelpCenter: React.FC = () => {
  const [params, setParams] = useSearchParams(), [aberta, setAberta] = useState<number | null>(null), [versao, setVersao] = useState(0);
  const protocolo = params.get('protocolo'), novo = params.get('novo') === '1', aba = params.get('aba') === 'protocolos' || protocolo ? 'protocolos' : 'perguntas';
  const ir = (p: Record<string, string>) => setParams(p, { replace: true }), abrirChat = () => window.dispatchEvent(new Event('tubarao:abrir-chat'));
  const canal = 'flex min-h-[96px] flex-col items-center justify-center gap-2 rounded-2xl border border-z-divisoria bg-z-cartao p-4 text-sm font-bold text-z-tinta-300 transition-colors hover:border-acento-ouro hover:text-tinta', bola = 'flex h-10 w-10 items-center justify-center rounded-full bg-base-poco text-acento-ouro';
  return (
    <div data-tb-ctx={`cliente.ajuda.${aba}`} data-ui="help" className="min-h-screen bg-base-fundo p-6 pb-24 font-sans text-tinta">
      <div className="mx-auto max-w-xl">
        <Cabecalho titulo="Ajuda" />
        <div className="space-y-6">
          <div data-tb-tour="cliente.ajuda.canais" className="grid grid-cols-2 gap-4">
            <button type="button" onClick={abrirChat} className={`${canal} ${foco}`}><span className={bola}><MessageCircle size={20} aria-hidden="true" /></span>Conversar no chat</button>
            <button type="button" onClick={() => ir({ aba: 'protocolos', novo: '1' })} className={`${canal} ${foco}`}><span className={bola}><LifeBuoy size={20} aria-hidden="true" /></span>Abrir chamado</button>
          </div>
          <div>
            <div data-tb-tour="cliente.ajuda.abas"><Abas rotulo="Ajuda" abas={ABAS} atual={aba} onTrocar={a => ir(a === 'protocolos' ? { aba: a } : {})} /></div>
            {aba === 'protocolos' ? <div data-tb-tour="cliente.ajuda.chamados"><ListaProtocolos versao={versao} onAbrir={id => ir({ aba: 'protocolos', protocolo: id })} /></div>
              : <div data-tb-tour="cliente.ajuda.perguntas" className="space-y-3">{FAQS.map((f, i) => (
                <div key={i} className="overflow-hidden rounded-xl border border-z-divisoria bg-z-cartao">
                  <button type="button" aria-expanded={aberta === i} onClick={() => setAberta(aberta === i ? null : i)} className={`flex min-h-[48px] w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-z-apoio/50 ${foco}`}><span className="text-sm font-medium text-z-tinta-200">{f.q}</span><ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-z-apagado transition-transform ${aberta === i ? 'rotate-180' : ''}`} /></button>
                  {aberta === i && <div className="border-t border-z-divisoria/50 bg-base-rebaixo/20 p-4 text-sm text-z-secundario">{f.a}</div>}
                </div>))}</div>}
          </div>
          <div className="rounded-2xl border border-z-divisoria bg-gradient-to-r from-z-cartao to-base-fundo p-6">
            <h3 className="mb-2 font-bold text-tinta">Ainda precisa de ajuda?</h3>
            <p className="mb-4 text-sm text-z-secundario">Abra um chamado e acompanhe pelo número de protocolo. A resposta da equipe aparece aqui e nos avisos.</p>
            <Button className="w-full" onClick={() => ir({ aba: 'protocolos', novo: '1' })}>Abrir Chamado</Button>
          </div>
        </div>
      </div>
      {novo && <AbrirChamado assuntoInicial={ASSUNTO[params.get('assunto') || ''] || ''} onFechar={() => ir({ aba: 'protocolos' })} onAberto={p => { setVersao(v => v + 1); ir({ aba: 'protocolos', protocolo: p.id }); }} />}
      {protocolo && <DetalheProtocolo key={protocolo} id={protocolo} onFechar={() => ir({ aba: 'protocolos' })} onMudou={() => setVersao(v => v + 1)} />}
    </div>
  );
};
