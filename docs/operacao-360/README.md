# Operação 360

WhatsApp integrado, Cliente 360, promessas de pagamento e Central do dia. Extensões administrativas, **todas desligadas por padrão**.
Roteiro de teste e liberação futura: [HOMOLOGACAO.md](HOMOLOGACAO.md).

- Branch local: `feat/operacao-360`
- Base: `9964585` (ajuda guiada), que parte de `0da18d2`. Árvore limpa antes desta entrega.
- Dependências novas: nenhuma.

## 1. O que já existia e o que faltava

| Objetivo | Já existe | Lacuna real | Reutilizado | Efeito permitido | Prova |
|---|---|---|---|---|---|
| Ler e enviar WhatsApp | `WhatsAppInbox.tsx`, `/api/inbox`, `wa_conversations`, `wa_messages`, SSE com cursor, envio idempotente | Filtros por atraso e promessa, rascunho por conversa, resposta atrasada de A na B, resposta perdida no envio, três colunas em tablet | Mesma tela, mesmas rotas, mesmo canal de eventos | Mensagem só por gesto do atendente, no fluxo de antes | T04, T05, T06 |
| Assumir e devolver | `inboxHandoff.ts` com versão | Nenhuma | Sem mudança | O de antes | T06 |
| Ficha do cliente | `ContactPanel`, ficha de `Customers.tsx`, `CustomerOverview` | Identidade conferida, vários contratos, promessas, falha por seção; `?open=` não abria a ficha | Mesmos critérios de saldo (`getLoanPayoffBalance`) | Só leitura | T04, T10, T12 |
| Promessas | Nada persistente. `PAYMENT_PROMISE` só aparece em classificação e no texto de demonstração de `aiService.ts` | Tudo | Usuários, contratos e conversas atuais | Gravar só em `payment_promise*` | T07 a T12 |
| Fila do dia | "Operação de Hoje" (`/finance/today-summary`) | Outras filas, datas, equipe, lista por cartão | Mesmo critério de previsto, atraso e recebido | Só leitura | T13, T15 |
| Ajuda | `components/tour` | Guias das telas novas | Catálogo e teste de cobertura atuais | Nenhum | tour, T14 |
| Chaves | `phoneFinancing/flags.ts` | Chaves desta entrega | Mesmo padrão: variável do servidor, só `"true"` liga | Nenhum | T01, T02, T16 |

## 2. Mapa das quatro partes

```
Conversas (AIHub › Conversas) ─┐
Gestão de Clientes (ficha) ────┼─ /api/operacao ─ services/operacao360 ─┬─ leituras: contratos, parcelas, recibos, caixa, celulares, conversas
Dashboard › Central do dia ────┘                                        └─ gravações: payment_promises, _events, _credits
```

| Arquivo | Papel |
|---|---|
| `backend/src/routes/operacao.ts` | Rotas, autorização e erros |
| `services/operacao360/capacidades.ts` | Chaves e piloto |
| `services/operacao360/tempo.ts` | Datas em America/Sao_Paulo |
| `services/operacao360/identidade.ts` | De quem é a conversa |
| `services/operacao360/financeiro.ts`, `obrigacao.ts` | Leitura oficial e conferência de vínculo |
| `services/operacao360/promessas.ts`, `conferencia.ts` | Comandos e comparação com pagamentos |
| `services/operacao360/ficha.ts`, `central.ts` | Cliente 360 e filas |
| `services/operacao360.ts` (interface) | Capacidades, memória da sessão e chamadas |
| `components/admin/operacao/*` | Telas novas, em arquivos carregados só quando liberados |

### Arquivos antigos alterados

| Arquivo | Motivo |
|---|---|
| `backend/src/server.ts` | Monta `/api/operacao` |
| `backend/src/routes/auth.ts` | `managed-access` leva as capacidades quando ligadas. O painel já fazia esse pedido, então desligado não há pedido novo |
| `backend/src/routes/inbox.ts` | Três filtros novos e envio sem resposta marcado como "a confirmar", só com a chave |
| `backend/src/services/evoButtons.ts` | Informa se o erro foi falta de resposta. A mensagem do erro é a mesma |
| `components/admin/WhatsAppInbox.tsx` | Encaixe da ficha, promessas, rascunho e colunas |
| `pages/admin/Customers.tsx`, `pages/admin/Dashboard.tsx` | Encaixe da ficha e da Central |
| `services/apiService.ts` | Recebe as capacidades e limpa a memória ao sair |
| `components/tour/catalog/admin.ts` e teste | Guias novos |

Três correções valem mesmo com tudo desligado, sem mudar tela nem pedido: resposta atrasada de uma conversa não aparece em outra,
a ficha lateral recomeça a cada conversa e o segundo clique em Enviar é ignorado antes de a tela atualizar.

## 3. Chaves

| Variável (servidor) | Libera |
|---|---|
| `OPERACAO_360` | Chave geral. Desligada, nada abaixo funciona |
| `WHATSAPP_360` | Rascunhos, retorno à mesma posição, filtros, destinatário à vista, envio a confirmar |
| `CLIENTE_360_PAINEL` | Ficha na conversa e no cadastro |
| `PROMESSAS_PAGAMENTO` | Registro e acompanhamento |
| `CENTRAL_DO_DIA` | Central do dia |
| `OPERACAO_360_PILOTO` | Ids dos administradores que usam, por vírgula. Vazio, ausente ou inválido: ninguém |
| `OPERACAO_360_TODOS` | `true` abre para todos os administradores. Só vale com o piloto vazio |

Só a string exata `true` liga. Mudar exige reiniciar o processo do backend. Desligado: as rotas respondem o 404 padrão, a tela fica como
antes, nenhum arquivo novo é baixado e nenhuma consulta toca as tabelas novas. O sistema funciona sem a migração enquanto a chave geral
estiver desligada. Endereço e armazenamento do navegador não liberam nada: cada rota confere sessão, perfil `ADMIN`, piloto e chave.

## 4. Rotas

Tudo é `POST /api/operacao/...`, com filtros no corpo. Motivo: o service worker atual guarda em cache todo `GET`, e busca, ficha e valores
não podem ficar no aparelho nem em endereço. As consultas não gravam nada.

| Rota | Chave | Função |
|---|---|---|
| `/clientes/busca` | cliente ou promessas | Até 10 candidatos mascarados |
| `/conversas/:id/conferir` | cliente ou promessas | Confere os 4 últimos números do CPF e devolve comprovante de 30 min |
| `/conversas/:id/ficha` | cliente ou promessas | Ficha, só com cliente confirmado |
| `/clientes/:id/ficha`, `/clientes/:id/promessas` | cliente ou promessas, promessas | Ficha pelo cadastro e páginas de promessas |
| `/equipe` | promessas ou central | Responsáveis possíveis |
| `/promessas` | promessas | Registrar |
| `/promessas/:id` | promessas | Consultar com linha do tempo |
| `/promessas/:id/{reagendar,corrigir,responsavel,cancelar,cumprir,nao-cumprida}` | promessas | Ações, sempre com `versao` e `chave` |
| `/promessas/indicadores` | promessas | Totais por data prometida |
| `/central`, `/central/:fila` | central | Cartões e listas paginadas (20) |

Erros: `{ error, codigo }`. `401` sem sessão, `403` sem acesso, `404` recurso ou chave desligada, `409` conflito (`VERSAO_ANTIGA`,
`PROMESSA_JA_EXISTE`, `CHAVE_REUTILIZADA`, `IDENTIDADE_NAO_CONFIRMADA`, `OBRIGACAO_ENCERRADA`), `422` dado recusado, `503` parte indisponível.

## 5. Regras

**Identidade.** Vale o vínculo já confirmado na Central. Sem ele, o atendente escolhe o cadastro e confere o CPF com o cliente. O comprovante
serve só para aquele atendente, conversa e cliente, por 30 minutos, e não grava vínculo. Telefone igual só sugere.

**Promessa.** Valor em centavos inteiros, BRL, data civil e hora opcional. Contrato e recorrência são conferidos no servidor na hora de gravar.
Uma promessa em aberto por obrigação, garantida por índice no banco. Contrato sem recorrência em aberto aceita promessa ligada ao saldo.

| Estado | Como chega | Pode ir para |
|---|---|---|
| `OPEN` | Registro ou reagendamento | Todos |
| `REPLACED` | Reagendada. A nova aponta para ela | — |
| `CANCELLED` | Cancelamento com motivo | — |
| `FULFILLED` | Pagamento oficial que cobre o valor, com revisão marcada | `BROKEN`, com motivo |
| `BROKEN` | Marcada pela equipe depois do prazo | `FULFILLED`, com pagamento oficial |

`Agendada`, `Para hoje` e `Prazo passado` são calculados na leitura. Sem hora, o prazo termina no fim do dia; com hora, no fim do minuto.
Não há rotina agendada e ninguém é marcado sozinho.

**Conferência.** Servem comprovante aprovado (o pagamento online também gera um), baixa da recorrência com os encargos, pagamento parcial
lançado no contrato e baixa de celular, sempre posteriores ao registro. Um pagamento confirma uma promessa só. Estorno ou renegociação depois disso vira "Revisar".

**Dinheiro.** A promessa nunca entra em previsto, recebido, saldo ou caixa.

**Datas.** Vencimento gravado como meia-noite UTC exata é lido como a data escrita; os demais, no fuso de Brasília.

## 6. Migração

`backend/prisma/migrations/20261225120000_promessas_pagamento/migration.sql`: três tabelas (`payment_promises`, `payment_promise_events`,
`payment_promise_credits`), índices e conferências. Nenhuma tabela antiga muda e não há carga de dados. Não há chave estrangeira para tabelas
antigas: ela tomaria trava nelas e passaria a impedir exclusões que hoje funcionam. A integridade é conferida pelo servidor em cada gravação.

**Não aplicada em nenhum ambiente ativo.** Testada só em PostgreSQL 15 descartável, inclusive reaplicada.

## 7. Limites conhecidos

- **Renegociações pendentes** não têm fonte no servidor: as propostas ficam no navegador de quem criou. O cartão diz isso, sem zero.
- **"Revisar possível promessa" automático** não aparece: as mensagens da Central não guardam intenção. O registro parte do atendente, pela mensagem ou pela ficha.
- **Mensagens enviadas pelo celular da empresa** dependem de a Evolution mandar o evento. Nada foi simulado como sincronizado.
- **Envio sem resposta do provedor** fica "a confirmar". Se depois chegar o eco, ele entra como outra mensagem, como já ocorria no número principal.
- **Dia do painel antigo** usa o relógio da máquina. Com servidor em UTC, "Recebido Hoje" vira às 21h de Brasília; a Central usa sempre Brasília.
- Contratos e filas financeiras não têm responsável no cadastro. Em "Minha fila" elas aparecem como fila da equipe.
- **Contrato sem recorrência quitado de uma vez:** a quitação total não identifica o contrato no caixa. A promessa vira "Revisar" e a equipe a encerra à mão.
- Leitura de até 5.000 itens por fila. Acima disso o cartão mostra `+`.

## 8. Testes

```bash
# Backend. A segunda linha exige PostgreSQL local com banco de nome teste_* já com o schema e a migração
cd backend && npx vitest --run
OPERACAO_TESTE_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/teste_depois npx vitest --run operacao360

# Ajuda guiada
node components/tour/__tests__/run.mjs
```

O teste de integração recusa banco que não seja local e `teste_*`, bloqueia conexão externa, simula a Evolution e não importa `server.ts`,
então nenhum agendador inicia. Sem a variável ele é pulado.
