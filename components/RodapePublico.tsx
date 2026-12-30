import React from 'react';

/** Rodapé das telas públicas. */
export const RodapePublico: React.FC = () => (
  <footer data-ui="rodape-publico">
    <span>© {new Date().getFullYear()} Tubarão Empréstimos</span>
    <a href="/privacidade.html">Política de Privacidade</a>
    <a href="/termos.html">Termos de Uso</a>
  </footer>
);
