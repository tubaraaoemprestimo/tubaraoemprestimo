# 2. Google Cloud

Projeto `tubarao-emprestimo`, cliente do tipo Aplicativo da Web:

`473035787766-levuepa7s8o6enh0p8nam7o3si1lpila.apps.googleusercontent.com`

O fluxo usa só o Client ID, que é público. O Client Secret não é usado, e o arquivo JSON baixado não foi copiado para o projeto.

## O que preencher no console

**Clientes, Origens JavaScript autorizadas:**

1. `https://www.tubaraoemprestimo.com.br`
2. `https://tubaraoemprestimo.com.br`
3. `http://localhost:5173`
4. `http://localhost`

**URIs de redirecionamento autorizados:** nenhuma. A resposta volta por JavaScript na própria página.

**Marca:** nome Tubarão Empréstimos; logotipo oficial; e-mail de suporte; página inicial `https://www.tubaraoemprestimo.com.br`; política `https://www.tubaraoemprestimo.com.br/privacidade.html`; termos `https://www.tubaraoemprestimo.com.br/termos.html`; domínio autorizado `tubaraoemprestimo.com.br`.

**Público-alvo:** externo. Enquanto estiver "Em teste", só entram os usuários de teste cadastrados. Para todos, clicar em **Publicar aplicativo**.

**Escopos:** `openid`, `email` e `profile`. Nenhum outro.

Enviar logotipo pode fazer o Google pedir verificação da marca. Sem o logotipo, os escopos básicos costumam ser publicados na hora. Só o proprietário consegue concluir essa etapa.

## Como conferir se a origem já vale

Se a origem ainda não vale, o próprio Google responde 403 em `/gsi/button` e escreve no console do navegador "The given origin is not allowed for the given client ID".
