# 7. Testes

Todos em computador local, com banco descartável, WhatsApp simulado, sem internet e com pessoas fictícias. Os tokens são assinados por chave de teste e conferidos pela biblioteca oficial do Google. **A conta Google real ainda não foi testada**: depende das origens no console.

| Conjunto | Resultado |
|---|---|
| Login com Google no servidor | 54 de 54 |
| Demais testes do servidor sem banco | 438 de 438 |
| Demais testes do servidor com banco | 374 de 374 (arquivos 17, autorização 69, envio manual 13, leituras 7, atendimento 84, indicadores 42, Operação 360 18, contratação 28, valor exato 96) |
| Navegador, com o servidor real | 17 de 17, sem erro de tela |
| Testes de tela do repositório | 67 de 67 |
| Capturas | 6 larguras em 2 temas, 6 telas cada, sem sobra horizontal |
| Acessibilidade nas partes do Google | nenhuma violação |

Operação 360 falhou em 2 testes na primeira passada porque o banco de teste foi criado sem a migração de promessas; com ela, 18 de 18. Os conjuntos com banco rodaram na revisão `bd98f42`; depois dela só mudou o cadastro com Google, que foi testado de novo por inteiro.

## Lista do pedido

| Nº | Item | Situação |
|---|---|---|
| 1 a 9 | Cadastro e login com Google e tradicionais, recuperação, vínculo, cliente antigo, convite, cadastro incompleto | Aprovado |
| 10 a 13 | CPF, telefone, e-mail e identidade repetidos | Aprovado |
| 14 a 21 | Token inválido, vencido, audience, issuer, nonce, repetição, outro site, e-mail não verificado | Aprovado |
| 22 a 26 | Bloqueado, administrador, vínculo e desvínculo indevidos, pedidos simultâneos | Aprovado |
| 27 a 29 | Cancelar, Google fora do ar, sair | Aprovado |
| 30 | Encerrar sessão à distância | Não existe no sistema; não foi criado |
| 31 a 34 | Contratos, pagamentos, clientes antigos e cobranças preservados | Aprovado, com comparação das tabelas inteiras |
| 35 e 36 | Evolution e Central WhatsApp | Aprovado com WhatsApp simulado; nada foi alterado nelas |
| 37 a 39 | Celular, tema claro e escuro | Aprovado em navegador emulado |
| 40 | PWA em aparelho físico | Pendente |

Falta em aparelho real: Safari no iPhone, aplicativo instalado no iPhone e no Android, e o navegador interno do WhatsApp.
