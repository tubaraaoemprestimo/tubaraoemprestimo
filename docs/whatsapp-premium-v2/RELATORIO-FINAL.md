# Central WhatsApp V2: relatório final

Data: 30/12/2026. Base: `9e70a2a` (o que estava em GitHub, Vercel e Oracle). Só o frontend mudou: nenhum arquivo de `backend/`, nenhuma migração e nenhuma dependência nova.

## 1. Diagnóstico inicial

Medido na versão publicada, com dados fictícios:

| Tela | Conversa (antes) | Conversa (depois) | Campo de texto (antes, px) | Campo de texto (depois, px) |
|---|---|---|---|---|
| 1920 × 1080 | 23% | 50% | 720 | 999 |
| 1440 × 900, detalhes abertos | 11% | 38% | 251 | 519 |
| 1366 × 768 | 7% | 50% | 190 | 765 |
| 1280 × 720 | 12% | 48% | 448 | 679 |
| 768 × 1024 | 28% | 39% | 296 | 191 (lista e conversa lado a lado) |
| 430 × 932 | 47% | 82% | 198 | 276 |
| 390 × 844 | 42% | 80% | 158 | 236 |
| 360 × 800 | 39% | 79% | 128 | 206 |

A porcentagem é a parte da tela ocupada pelas mensagens. Outros problemas: título, abas, quatro linhas de filtros e avisos ocupavam o alto da página; botões de ação saíam da largura; o aviso "envio é só de texto" no número de botões estava errado; o link de comprovantes levava a um endereço que não existe mais.

## 2. O que mudou

- **Área de trabalho:** altura útil inteira, menu lateral recolhível só na Central, tela cheia, colunas ajustáveis, gaveta em telas menores e conversa em tela inteira no celular.
- **Lista:** quatro filtros à mão (Todas, Não lidas, Aguardando, Meus) e os demais em uma janela: situação, número, etiqueta, responsável e período. A lista não pula quando chega mensagem.
- **Atendimento:** um botão principal e um menu. Bot de botões e IA continuam estados diferentes, e assumir continua pausando os dois no servidor.
- **Mensagens:** agrupadas por dia e por pessoa, marca de não lidas, mídia carregada só quando pedida, áudio com velocidade.
- **Campo de mensagem:** rascunho por conversa, anexo com prévia, colar e soltar arquivo, gravação com conferência antes do envio, respostas rápidas com a barra (só escreve; quem envia é a pessoa).
- **Detalhes do cliente:** abas Cliente e Atendimento, consultadas só com o painel aberto.
- **Áreas:** WhatsApp ao vivo, Fila, Meus atendimentos, Respostas rápidas, Indicadores, Configurações, Assistente de IA, Logs e Testar IA. Todos os endereços antigos continuam valendo.

Arquivos: `components/admin/central/` (novo, no lugar de `WhatsAppInbox.tsx`), `pages/admin/AIHub.tsx`, itens da Central de IA em `App.tsx`, `services/operacao360.ts` (rascunho, envio em andamento e arquivo por enviar, só na memória da aba) e textos do tour.

## 3. Preservado

Mesmas rotas e mesmos corpos de pedido ao servidor, controle de versão entre atendentes, uma só conexão em tempo real, idempotência do envio, importação do histórico, teste técnico, promessas e Cliente 360. Réguas, contratos, pagamentos, Evolution, instâncias e webhooks não foram tocados.

## 4. Testes

| Conjunto | Resultado |
|---|---|
| Cenários no navegador, com Operação 360 | 48 de 48 |
| Cenários no navegador, sem Operação 360 | 44 de 44 |
| Erros de tela nas duas rodadas | 0 |
| Testes de tela do repositório | 67 de 67 |
| Tipos (`tsc`) nos arquivos tocados | nenhum erro novo |
| Build | concluído |
| Capturas | 16 combinações de largura e tema, sem sobra horizontal |
| Acessibilidade (axe, WCAG 2.2 AA) na Central | nenhuma violação |

Os cenários usam o servidor real do projeto, banco local descartável e WhatsApp simulado, sem internet. Nenhuma mensagem real saiu. Duas revisões independentes do código apontaram defeitos (reenvio possível em rede lenta, "/texto" enviado por engano, conversa trocada pelo menu, nome não conferido na lista e outros); todos foram corrigidos e viraram cenários.

Carga: 16 consultas ao abrir (eram 18) e 4 por conversa (eram 5). O tempo até a lista aparecer ficou igual.

## 5. Capturas

Dados fictícios, em [`capturas/`](capturas): `antes-*` é a versão anterior; `depois-*`, a nova; `funcional-*`, tela cheia, desconectado, anexo e menu de áreas.

## 6. Voltar atrás

Só o frontend: no painel da Vercel, promover a publicação do commit `9e70a2a`; ou `git revert` dos commits `a4f12a7`, `1487bd1`, `dfe75b4` e `f8ce767` e novo envio para `main`. Servidor e banco não precisam de nada.

## 7. Pendências reais

- **Notas internas:** não existe onde gravá-las. Exige tabela e rota no servidor. Não foi simulado.
- **Citação em texto:** o servidor guarda, mas não transmite ao WhatsApp. A tela avisa.
- **Promessas em aberto:** a faixa no alto da conversa de cliente vinculado ainda lê a ficha inteira ao abrir a conversa. Separar exige rota nova.
- **Troca entre bot e IA** feita por outra pessoa sem mudar quem atende só aparece ao reler a conversa: o servidor não emite evento.
- **Aparelho real:** iPhone, Android, teclado e botão voltar foram testados em navegador emulado, não em aparelho físico.
- **Fora da Central:** o botão vermelho de "Testar IA" tem contraste 3,99 no tema preto (o mínimo é 4,5). É o botão comum do sistema e não foi alterado.
