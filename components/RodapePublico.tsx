import React from 'react';

/** Rodapé das telas públicas. `descricao`: a frase que diz para que serve o aplicativo, só na entrada. */
export const RodapePublico: React.FC<{ descricao?: boolean }> = ({ descricao }) => (
  <footer data-ui="rodape-publico">
    {descricao && <p>Consulte seus contratos, acompanhe parcelas e gerencie seus pagamentos pelo aplicativo Tubarão Empréstimos.</p>}
    <span>© {new Date().getFullYear()} Tubarão Empréstimos</span>
    <a href="/privacidade.html">Política de Privacidade</a>
    <a href="/termos.html">Termos de Uso</a>
  </footer>
);
