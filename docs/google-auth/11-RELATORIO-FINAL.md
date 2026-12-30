# 11. Relatório final

O login com Google está publicado e em modo piloto. **Ainda não está disponível para os clientes**: o Google recusa as origens do site até elas serem salvas no console, e nenhuma conta Google real foi testada.

| Item | Situação |
|---|---|
| Cadastro, entrada, vínculo, desvínculo e criação de senha com Google | IMPLEMENTADO, TESTADO, PUBLICADO |
| Ativação de cliente antigo com Google | IMPLEMENTADO, TESTADO, PUBLICADO |
| Bloco Acesso na ficha administrativa | IMPLEMENTADO, TESTADO, PUBLICADO |
| Política de privacidade e termos em endereço próprio | PUBLICADO, PENDENTE DE VALIDAÇÃO HUMANA |
| Ajuda e guias de tela | IMPLEMENTADO, TESTADO, PUBLICADO |
| Migração do banco | VALIDADO EM PRODUÇÃO |
| Servidor, saúde e login com senha respondendo | VALIDADO EM PRODUÇÃO |
| Botão oculto para clientes e visível no piloto | VALIDADO EM PRODUÇÃO |
| Entrada com conta Google real | BLOQUEADO: origens não salvas |
| Aplicativo OAuth para público externo | BLOQUEADO: ação do proprietário |
| `VITE_GOOGLE_CLIENT_ID` na Vercel | BLOQUEADO: sem acesso autenticado; não é necessária para funcionar |
| Aparelhos físicos | PENDENTE DE VALIDAÇÃO HUMANA |

Commits: `df570f0`, `bd98f42` e `1f53327`. Dependência nova: `google-auth-library` 10. Diagnóstico em [01](01-DIAGNOSTICO.md), testes em [07](07-TESTES.md), publicação em [08](08-DEPLOY.md), volta em [09](09-ROLLBACK.md), telas em [screenshots](screenshots). Nas capturas, o botão do Google é simulado.

## Também corrigido

"Alterar senha", no perfil, gravava a senha atual no lugar da nova e dizia que tinha dado certo. Agora confere a atual e grava a nova.

## Depende do proprietário

1. Salvar as origens e testar no endereço de piloto.
2. Publicar o aplicativo OAuth e concluir a verificação de marca, se o Google pedir.
3. Revisar juridicamente a política e os termos, e informar CNPJ e contato para dados pessoais.
4. Decidir se o login com senha e a biometria também devem recusar cliente bloqueado. Hoje não recusam.
5. Testar em iPhone e Android reais.

## Próxima correção recomendada

O pedido de empréstimo procura a ficha por CPF ou e-mail e pode passar a ficha de um usuário para outro. É anterior a este trabalho e não foi alterado.
