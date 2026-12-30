# 8. Publicação

30/12/2026, horário de Brasília.

| Etapa | Resultado |
|---|---|
| Cópia do banco | `~/backups/google-20261230-165706/banco.dump`, 52 MB, lida inteira de volta, 103 de 103 tabelas, com soma SHA-256 |
| Migração | `20261230120000_google_identidade`; contagens de clientes, contratos, parcelas e pagamentos iguais antes e depois |
| Servidor | `1f53327` às 14h05; só o processo `tubarao-backend` foi reiniciado (de 62 para 64, contando a ligação do piloto) |
| Variáveis | `GOOGLE_CLIENT_ID` e `GOOGLE_AUTH_ENABLED` acrescentadas; as 73 anteriores mantidas |
| Frontend | `1f53327` em `main`, publicado pela Vercel |
| Chave | `GOOGLE_AUTH_ENABLED=piloto` |

Na primeira execução, o roteiro parou depois da migração e antes de trocar o programa. O servidor antigo seguiu no ar. O roteiro foi corrigido e executado de novo; a migração aceita ser repetida.

`VITE_GOOGLE_CLIENT_ID` não foi gravada na Vercel, porque não há acesso autenticado a ela neste computador. O botão não depende dela: o servidor informa o Client ID. Se for gravada, precisa ser igual à do servidor.

## Ligar para todos

1. Salvar as origens no console (ver `02-GOOGLE-CLOUD.md`).
2. Testar em `https://www.tubaraoemprestimo.com.br/#/login?google=piloto` com uma conta de teste.
3. Publicar o aplicativo OAuth para usuários externos.
4. Na VM, trocar para `GOOGLE_AUTH_ENABLED=true` e rodar `pm2 restart tubarao-backend --update-env`.
