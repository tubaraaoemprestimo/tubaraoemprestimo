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
| Cliente bloqueado | Não entra nem ativa com Google |
| Usar o CPF de outra pessoa | O CPF informado fica a conferir e não serve para achar ficha nem contrato |
| Tomar a ficha de outra pessoa pelo e-mail | Ficha com dono não muda de dono na entrada, com senha ou com Google |
| Descobrir quem tem cadastro | CPF e telefone repetidos recebem a mesma resposta, sem dizer qual; depois de três coincidências a mesma conta Google espera 24 horas |
| Tentativas em massa | Limite por pessoa e por endereço |
| Ficar sem forma de entrar | Desvincular exige ter senha e digitá-la |
| Vazamento | Token, nonce e verificador não vão para log, trilha, URL nem banco |

Mudanças ficam na trilha de auditoria: vínculo, desvínculo, cadastro, ativação, senha criada, recusa e conferência.

## Anterior a este trabalho e não alterado

- O login com senha e a biometria não conferem se o cliente está bloqueado pela equipe. Hoje não há cliente bloqueado. Decisão do proprietário.
- O cadastro com senha liga uma ficha sem dono que tenha o mesmo e-mail, sem confirmar o e-mail. Hoje não há ficha nessa condição.
- O pedido de empréstimo procura a ficha por CPF ou e-mail e pode trocar o usuário dela.

A sessão do aplicativo continua sem encerramento remoto: sair apaga a sessão do aparelho, mas não existe lista de sessões para encerrar as outras. É assim no login com senha também.
