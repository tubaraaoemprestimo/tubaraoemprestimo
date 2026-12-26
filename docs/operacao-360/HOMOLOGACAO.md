# Operação 360 | Homologação

Só ambiente local, com dados fictícios. Este documento não autoriza publicar.

## 1. Abrir no computador

O laboratório fica fora do repositório, em `Documents/Projetos/tubarao-operacao-evidencias`. Ele usa PostgreSQL 15 local em `127.0.0.1:55432`,
Evolution simulada, rede externa bloqueada e nenhum agendador.

```bash
bash ~/Documents/Projetos/tubarao-operacao-evidencias/abrir-local.sh            # abre ou continua
bash ~/Documents/Projetos/tubarao-operacao-evidencias/abrir-local.sh recomecar  # zera os dados fictícios
```

A rota de checkout do curso fica de fora, porque exige credencial do Stripe.

Entrar em `http://localhost:4077/#/login` com `op-ana@exemplo.invalid` ou `op-beto@exemplo.invalid`, senha `teste123`.
Servidor e página simulam 10/03/2027, 14h, e o tempo corre a partir daí. Permita localização e notificações quando o navegador pedir.
Para ver a experiência antiga, abra com as chaves desligadas: acrescente `desligado` ao comando.

| Tela | Caminho |
|---|---|
| Conversas e Cliente 360 | `#/admin/ai-hub?tab=conversations` |
| Ficha no cadastro | `#/admin/customers`, botão da ficha de um cliente |
| Central do dia | `#/admin`, botão **Central do dia** |

## 2. Roteiro

1. Em Conversas, abra **Aurora Fictícia**. À direita aparecem dois contratos. Nada foi registrado ainda.
2. Na mensagem "consigo pagar 150 amanhã", toque no calendário.
3. Escolha **Financiamento de moto**, a recorrência, `150,00` e a data. Toque em **Conferir**.
4. Leia o resumo e confirme. A faixa dourada aparece no alto da conversa e a promessa entra na ficha.
5. Recarregue a página e abra de novo: ela continua lá.
6. Abra a Central do dia, escolha a data prometida e toque em **Promessas do dia**.
7. Abra a promessa. Reagende, troque o responsável e cancele. Confira a linha do tempo.
8. Em Conversas, abra a que diz "Oi, tudo bem?". O telefone é de duas pessoas: a tela pede para identificar. Escolha **Bruno Fictício** e digite `2233`.
9. Escreva um rascunho, abra a ficha completa e volte. O texto, o filtro e a conversa continuam.
10. Entre como `op-beto` em outra janela e repita uma alteração na mesma promessa: quem estava com a versão antiga é avisado.

## 3. Resultado dos testes

Código testado: o deste commit. "Integração" usa rotas reais e PostgreSQL descartável; "navegador" usa a interface compilada com essas mesmas rotas.

| Teste | Situação | Prova |
|---|---|---|
| T01 Desligado antes e depois da migração | Aprovado | Integração nos dois bancos; navegador: 140 telas simuladas e 39 com rotas reais, sem diferença funcional |
| T02 Chave geral, módulo isolado, tabela ausente | Aprovado | Integração e navegador, inclusive arquivo novo que não carrega |
| T03 Permissões | Aprovado | Integração: sem sessão, cliente e administrador fora do piloto |
| T04 Identidade e troca A → B | Aprovado | Integração e navegador, com respostas atrasadas de leitura, envio e registro |
| T05 Conversas | Aprovado | Integração: repetição, eco, fora de ordem, paginação e ouvintes. Eventos simulados |
| T06 Atendimento | Aprovado | Integração e navegador com Evolution simulada |
| T07 Jornada central | Aprovado | Integração e navegador, com virada do dia |
| T08 Duplicidade e concorrência | Aprovado | Integração e duas sessões no navegador |
| T09 Reagendar, responsável, cancelar, prazos | Aprovado | Integração e navegador |
| T10 Valores e vínculos | Aprovado | Integração, inclusive regras do próprio banco |
| T11 Conferência | Aprovado | Integração e navegador, com encargos, pagamento online e quitação total |
| T12 Nada financeiro muda | Aprovado | Integração: 21 tabelas idênticas antes e depois; zero envio e zero conexão externa |
| T13 Central | Aprovado | Integração: cartão igual à lista e ao painel atual |
| T14 Visual e navegação | Aprovado, com ressalva | Navegador em 360, 390, 768, 1024 e 1440. PWA instalado e câmera não foram exercitados |
| T15 Desempenho | Aprovado | 2.000 contratos, 6.000 parcelas, 20.000 mensagens e 2.000 promessas |
| T16 Reversão | Aprovado | Integração e navegador |

T15, com o volume acima, nesta máquina: Central em 37 consultas e cerca de 0,25 s; lista de 2.000 promessas em 12 consultas e cerca de 0,3 s, com
28 KB por página; ficha em 22 consultas. O painel atual, com o mesmo volume, faz cerca de 6.000 consultas a cada 30 s. Isso já era assim e não foi alterado.

Uma revisão independente do código apontou 12 defeitos (corridas na tela e conferência de pagamento). Todos foram corrigidos. Os de conferência ganharam
teste de integração (T11b); os da tela, teste de navegador (T04b).

**Falhas que já existiam na base:** 5 testes de `interestEngine.{bug,fix}` e 28 avisos de tipo em `utils/pdfBuilder.ts` e `utils/contractPdf.ts`. São os mesmos antes e depois.

Capturas com dados fictícios em [evidencias](evidencias/): conversa e Central em 1440 px; conversa, conferência e Central em 390 px.

**Não testado:** Evolution real, eventos reais do celular da empresa, PWA instalado, leitor de tela, Safari e Firefox, dados de produção e fuso do servidor atual.

## 4. Achados anteriores a esta entrega

Não foram corrigidos, por estarem fora do escopo.

- O service worker guarda em cache todo `GET` da API, inclusive cadastro e contratos. Recomenda-se excluir a API em uma entrega própria.
- `GET /auth/managed-access` responde sem exigir sessão e, no painel, recebe o id no lugar do e-mail. Na prática ele não confirma acesso; quem protege são as rotas.
- A lista de conversas mostra o nome do cadastro quando só um telefone coincide de forma exata, com "?" ao lado. Pode ser outra pessoa do mesmo aparelho.
- "Recebido Hoje" e "Cobrança Hoje" usam o relógio da máquina.

## 5. Liberação futura (não executada)

Cada passo depende de aprovação separada.

1. Conferir backup restaurável e a versão publicada contra a base `9964585`.
2. Revisar e aplicar a migração, com tudo desligado.
3. Publicar o backend com as chaves ausentes e validar a experiência antiga. Depois, o frontend.
4. Piloto: `OPERACAO_360_PILOTO` com um administrador, `OPERACAO_360=true` e `CLIENTE_360_PAINEL=true`.
5. Ligar `PROMESSAS_PAGAMENTO` e `CENTRAL_DO_DIA`.
6. Por último, `WHATSAPP_360`. Para liberar a equipe, esvaziar o piloto **e** ligar `OPERACAO_360_TODOS=true`. Esvaziar o piloto sozinho desliga para todos.

Acompanhar por números agregados: divergência entre a Central e o painel, vínculos conferidos, mensagens "a confirmar", respostas 409 e 503, tempo da Central.

## 6. Reversão

Desligar o módulo ou `OPERACAO_360` e reiniciar o processo do backend. A tela antiga volta na próxima navegação. As promessas ficam guardadas e reaparecem
ao religar. Nenhuma mensagem é reenviada. Não apagar tabelas nem restaurar backup sobre o banco ativo.
