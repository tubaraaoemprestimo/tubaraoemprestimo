# 4. Banco de dados

Migração `20261230120000_google_identidade`: três tabelas novas, nenhuma coluna ou linha antiga alterada. Roda em transação, com espera máxima de 5 segundos por trava, e pode ser aplicada duas vezes sem erro.

| Tabela | Guarda | Regras |
|---|---|---|
| `external_identities` | Usuário, provedor, `sub` do Google, e-mail, CPF informado (a conferir), datas | Um `sub` em um só usuário; um usuário com um só Google; some junto com a conta |
| `external_auth_challenges` | Resumos do nonce e do verificador, finalidade, validade | Uso único, 10 minutos; apagado depois de um dia |
| `external_signups` | Cadastro começado: `sub`, e-mail, nome, telefone | Some ao concluir ou em 30 dias; não guarda CPF |

O identificador permanente é o `sub`. O e-mail da conta Google pode mudar sem trocar o vínculo.

Cadastro, ativação e vínculo acontecem em transação. Dois pedidos ao mesmo tempo resultam em um cadastro só.

## Por que o CPF informado não vai para `customers.cpf`

O pedido de empréstimo procura a ficha pelo CPF. Se um CPF só digitado entrasse ali, alguém poderia se cadastrar com o CPF de outra pessoa e atrair o contrato dela. Por isso a ficha recebe o identificador provisório `REG_…`, como no cadastro com senha, e o CPF informado fica separado, visível para a equipe como "a conferir".

O servidor antigo não conhece essas tabelas e funciona com elas no banco.
