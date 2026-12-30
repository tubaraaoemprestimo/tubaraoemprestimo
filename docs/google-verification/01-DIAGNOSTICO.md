# 1. Diagnóstico

- Versão publicada antes: `1bdf207`, em GitHub `main` e Vercel. Trabalho feito a partir dela, no ramo `manutencao/paginas-legais`.
- `privacidade.html` e `termos.html` já existiam em versão curta desde o mesmo dia. Foram reescritas.
- A página inicial não dizia o que é o Tubarão Empréstimos.
- `robots.txt` e `sitemap.xml` não existiam: o endereço devolvia a página inicial.
- Os metadados da página inicial apontavam para `tubaraoemprestimo.vercel.app` e prometiam "aprovação rápida e taxas baixas". Foram trocados pelo domínio oficial e por uma descrição neutra.
- O domínio sem `www` redireciona uma vez para o `www`, com HTTPS.

## Identificação da empresa: há divergência

| Onde | Nome | CNPJ |
|---|---|---|
| Pedido do proprietário | Tubarão Empréstimos LTDA | não informado |
| Configuração em produção e contrato de investidor | BM SOLUCTION MARKETING LTDA | 57.241.795/0001-47 |
| Marca devolvida pela API pública | Tubarão Financeira S.A. | vazio |

As páginas usam Tubarão Empréstimos LTDA, como pedido, **sem CNPJ**, porque o único CNPJ encontrado é de outra razão social. O responsável precisa confirmar.

## Contato

- WhatsApp (11) 98757-7050: é o número conectado ao atendimento e já divulgado no site.
- `contato@tubaraoemprestimo.com.br` aparece em telas antigas, mas o domínio não recebe e-mail. Não foi publicado.
