# 5. Segurança

| Risco | Proteção |
|---|---|
| Token falso, vencido, de outro aplicativo ou emissor | `google-auth-library` confere assinatura, validade, audience e issuer |
| Repetição do mesmo token | Nonce de uso único; o segundo pedido é recusado, mesmo ao mesmo tempo |
| Token roubado | Só vale com o verificador que fica na memória da página que iniciou |
| Outro site iniciar a entrada (login CSRF) | Só aceita JSON com `Origin` do aplicativo; a sessão não usa cookie |
| Ligar conta de outra pessoa | E-mail, telefone ou CPF iguais nunca ligam sozinhos: exige a senha da conta ou o convite com a conferência de identidade |
| E-mail não verificado no Google | Recusado |
| Acesso administrativo | Só papel `CLIENT` entra; o papel vem do banco |
| Cliente bloqueado | Continua bloqueado |
| Descobrir quem tem cadastro | CPF e telefone repetidos recebem a mesma resposta, sem dizer qual |
| Tentativas em massa | Limite por pessoa e por endereço |
| Ficar sem forma de entrar | Desvincular exige ter senha e digitá-la |
| Vazamento | Token, nonce e verificador não vão para log, trilha, URL nem banco |

Mudanças ficam na trilha de auditoria: vínculo, desvínculo, cadastro, ativação, senha criada, recusa e conferência.

A sessão do aplicativo continua sem encerramento remoto: sair apaga a sessão do aparelho, mas não existe lista de sessões para encerrar as outras. É assim no login com senha também.
