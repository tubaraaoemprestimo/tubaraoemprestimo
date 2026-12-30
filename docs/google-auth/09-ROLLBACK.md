# 9. Voltar atrás

Do mais leve ao mais completo. Nenhum apaga clientes ou vínculos.

1. **Desligar só o Google.** Na VM, `GOOGLE_AUTH_ENABLED=false` em `~/backend/backend/.env` e `pm2 restart tubarao-backend --update-env`. O botão some sem publicar nada; login com senha e biometria continuam. Quem só tem Google usa "Esqueceu sua senha?".
2. **Voltar o frontend.** No painel da Vercel, promover a publicação anterior, ou `git revert` e envio para `main`.
3. **Voltar o servidor.** `bash ~/releases/antes-<data>/voltar.sh` na VM restaura programa, bibliotecas e variáveis anteriores.

O banco não precisa voltar: as tabelas novas ficam sem uso. Não restaurar a cópia do banco por cima de dados novos, porque apagaria pagamentos feitos depois dela.

Se o servidor voltar e o frontend ficar, o botão não aparece, porque a consulta de configuração não responde. A troca de senha no perfil continua funcionando: a rota já existia.
