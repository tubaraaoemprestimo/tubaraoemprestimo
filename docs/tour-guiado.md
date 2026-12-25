# Ajuda guiada (tour)

Módulo isolado em `components/tour/`. Explica as telas do cliente e do administrador. Não navega, não clica,
não preenche campos e não consulta servidor.

## Como a pessoa usa

- **Administrador:** ícone de interrogação ao lado do sino, no topo (celular) ou no menu lateral (computador).
- **Cliente:** ícone de interrogação no topo de todas as telas. Em Ajuda, o último passo do guia mostra onde rever.
- **Antes de entrar:** botão "Ajuda desta tela" em Entrar, Cadastro, Nova senha e Ativação.

O painel oferece "Conhecer esta tela", "Retomar", "Visão geral" e "Todos os guias". Janelas como aprovação, pagamento,
assinatura e câmera são explicadas em "Janelas desta tela", nunca por cima delas.

## Peças

| Arquivo | Papel |
|---|---|
| `config.ts` | Interruptor e limites de tempo |
| `context.ts` | Rota → perfil e contexto |
| `catalog/*.ts` | Textos por perfil, carregados sob demanda |
| `engine.ts` | Máquina de estados pura |
| `store.ts` | Coordenador: sessão, permissão, espera, preferências |
| `dom.ts` / `position.ts` | Leitura da tela e geometria |
| `storage.ts` | Progresso neste aparelho, por conta e perfil |
| `accent.ts` | Usa a cor configurada só quando ela dá leitura |

A página informa onde está por dois atributos inertes:

- `data-tb-ctx="admin.financeiro.payments"`: aba, etapa ou estado atual. Vale o mais específico visível.
- `data-tb-tour="admin.financeiro.filtros"`: região que pode ser destacada.

Nunca coloque nome, CPF, telefone, id de contrato ou texto de cliente nesses atributos.

## Adicionar um guia a uma tela nova

1. Em `context.ts`, inclua a rota em `ROUTE_CONTEXT`.
2. Se a tela tiver abas ou etapas, coloque `data-tb-ctx` no elemento de fora, com o estado que já existe:
   ``data-tb-ctx={`admin.nova.${aba}`}``.
3. Marque com `data-tb-tour` só os blocos que o guia vai citar: filtros, cabeçalho, área de ações. Em listas, marque o bloco,
   não a primeira linha.
4. Crie o guia em `catalog/admin.ts` ou `catalog/cliente.ts`. Até 6 passos:
   - `must(região, …)`: a região sempre existe nessa tela;
   - `when(região, …)`: o passo só aparece quando a região está visível;
   - `step(…)`: explicação sem destaque;
   - `win(…)`: orientação de uma janela.
5. Tela sem cabeçalho compartilhado precisa de um `<TourHelpButton />`.
6. Campo que grava no `onBlur` precisa de `data-tb-blur=""`.
7. Rode os testes abaixo. Eles falham se houver rota, aba, etapa, janela ou região sem par.

Mudou os passos de um guia? Aumente a `version` dele: só o progresso daquele guia recomeça.

## Testar

```bash
node components/tour/__tests__/run.mjs
```

Não há dependência nova: usa o esbuild do Vite e o executor de testes do Node.

## Desligar

Em `components/tour/config.ts`, troque para `TOUR_ENABLED = false` e gere o build. Somem botão, convite, índice e efeitos.
Os atributos `data-tb-*` continuam na página sem função.

## Remover de vez

Reverta os commits do tour (`git revert`). Nada fora de `components/tour/` depende do módulo, e não há dado no servidor.
No aparelho sobram apenas chaves `tubarao:tour:v1:*` no armazenamento local, sem dado pessoal.
