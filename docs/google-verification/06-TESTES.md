# 6. Testes

| Conjunto | Prévia local | Produção |
|---|---|---|
| Página inicial, política e termos: 7 larguras em 2 temas, resposta 200, sem erro de console, sem sobra horizontal, acessibilidade | 42 de 42 | 42 de 42 |
| Links, recarregar, índice, tema, metadados, voltar, sem JavaScript, rodapé do cadastro | 19 de 19 | 19 de 19 |
| Entrada, cadastro, ativação, senha e Google no navegador, com servidor real e Google simulado | 17 de 17 | não executado: criaria dados |
| Testes de tela do repositório | 67 de 67 | não se aplica |

Domínio: com `www` responde 200 direto; sem `www` há um redirecionamento; HTTP vai para HTTPS.

Dois apontamentos de acessibilidade antigos foram desconsiderados na página inicial: contraste do botão vermelho no tema preto e nome do botão de ajuda.

Android e iPhone foram conferidos por largura de tela em navegador emulado. Falta em aparelho físico.
