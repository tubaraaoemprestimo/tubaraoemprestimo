import React from 'react';

/** Apresentação pública da plataforma, ao lado ou abaixo do acesso. O mesmo texto, sem script, está no index.html. */
export const SobreOTubarao: React.FC = () => (
  <section data-ui="sobre" aria-labelledby="sobre-titulo">
    <h1 id="sobre-titulo">Tubarão Empréstimos</h1>
    <p>Plataforma digital que facilita o acesso e o acompanhamento de serviços financeiros e de crédito.</p>
    <p>Pelo aplicativo, os clientes fazem solicitações, acompanham análises, consultam contratos, parcelas e vencimentos, acompanham pagamentos, enviam comprovantes e falam com o atendimento. Quem já contratou serviços antes também acompanha tudo por aqui, de maneira prática e segura.</p>
    <p>O acesso é feito por e-mail e senha ou, quando disponível, pela conta Google, de forma opcional. A autenticação Google identifica a conta e facilita a entrada. Ela não representa aprovação de crédito, validação documental ou contratação de serviços.</p>
  </section>
);

export const RodapePublico: React.FC = () => (
  <footer data-ui="rodape-publico">
    <span>© {new Date().getFullYear()} Tubarão Empréstimos</span>
    <a href="/privacidade.html">Política de Privacidade</a>
    <a href="/termos.html">Termos de Uso</a>
  </footer>
);
