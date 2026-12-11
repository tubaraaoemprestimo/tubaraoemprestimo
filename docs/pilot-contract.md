# WhatsApp Evolution V2 — produção

Desde 11/12/2026 somente a Evolution V2 envia e recebe pelo Tubarão. Em Configurações > WhatsApp por botões, conecte o número oficial. Sem conexão não há envio por outro motor. O histórico do provedor anterior permanece com sua origem original. O webhook antigo retorna HTTP 410. O modo `normal` encerra o compositor técnico sem trocar de provedor.

# Piloto técnico da Central WhatsApp

Contrato de integração local. `:id` identifica `wa_conversations.id`, não um número. ADMIN, instalação single tenant. A linha principal não muda. A seleção e as capacidades são por conversa.

## Esquema PostgreSQL (nomes físicos, snake_case)

- `wa_pilot_configs`: `conversation_id text PRIMARY KEY`, `provider text` (`evolution` ou `whaileys`), `technical boolean` (true), `instance text`, `features text[]`, `revision integer` (primeira seleção = 1), `updated_at timestamptz`. Sem linha: fluxo legado; Evolution usa exclusivamente `tubarao-tecnico-v2`. Selecionar `whaileys` devolve a conversa ao compositor legado, sem apagar reservas.
- `wa_pilot_operations`: `client_request_id text PRIMARY KEY` global, `conversation_id text`, `actor_id text`, `kind text`, `request_hash text` (SHA-256 hexadecimal), `provider text`, `instance text`, `destination text`, `revision integer`, `status text`, `external_id text NULL`, `created_at`, `updated_at timestamptz`. O identificador, conteúdo e a rota são vinculados antes de qualquer chamada externa. Estados: `reserved`, `dispatching`, `sent`, `unknown`, `failed`, `delivered`, `read`. Apenas `reserved` pode ser reivindicado para despacho. Nunca reenviar `dispatching`/`unknown` por timeout.
- `wa_pilot_events`: `instance text`, `event_key text`, `event_type text`, `external_id text NULL`, `payload jsonb`, `received_at timestamptz DEFAULT now()`, `processed_at timestamptz NULL`; PK `(instance,event_key)`. O consumidor insere com `ON CONFLICT (instance,event_key) DO NOTHING`. Gerar chave estável por ocorrência (inclusive status); autenticar antes da inserção, remover segredos e minimizar dados pessoais. Reconciliar operações por `(instance,external_id)`; não inferir confirmação só pelo telefone.
- `wa_pilot_evidence`: matriz humana `(capability, client)` com `pending|ok|fail`, nota curta (números longos mascarados) e autor. Só o que o admin viu no aparelho.

## Webhook da instância técnica

`POST /api/webhooks/evolution-pilot`, cabeçalho `x-pilot-secret` (= `EVO_PILOT_WEBHOOK_SECRET`, ≥ 32 caracteres), verificado antes de ler o corpo; `instance` precisa ser `tubarao-tecnico-v2`. Eventos: `MESSAGES_UPSERT`, `MESSAGES_UPDATE`.

- ACK (`messages.update`, `fromMe`): grava o evento; se a operação ainda não tem `external_id` (ACK antes da resposta HTTP), fica `processed_at NULL` e é aplicado quando o envio grava o ID. Status só avança (`sent → delivered → read`).
- Recebida (`messages.upsert`): só para o telefone de uma única conversa técnica ativa. Seleção (`interaction` V2 ou campos nativos) é confirmada apenas se `selectedId ∈ option_ids` da operação citada. Espelha na Central como mensagem do cliente; não aciona bot, IA, cobrança nem financeiro.
- Webhook do Whaileys: para telefone com rota Evolution ativa, registra na Central e não aciona bot/IA/alerta.

## Controle pós-teste

`GET /api/inbox/pilot-admin` (matriz + conversas na rota, telefone mascarado), `POST /api/inbox/pilot-admin/evidence {capability,client,result,note?}`, `POST /api/inbox/pilot-admin/revert-all {confirm:"REVERTER"}`. Ampliar = selecionar Evolution em outra conversa técnica. Reverter = só próximas operações; as já feitas continuam vinculadas à Evolution e recebem ACKs tardios. Tudo auditado em `audit_logs` (`WA_PILOT_*`).

Manifesto sem segredos: `docs/integration.manifest.json`.

## HTTP

Base `/api/inbox/pilot/:id`. `GET` e `PUT` retornam `{provider,instance,state,features:string[],operations,revision}`; `operations` contém as operações recentes da conversa. `PUT {provider,technical:true,features}`; capacidades: `text`, `buttons`, `list`, `media`, `carousel`. `POST /send {clientRequestId,kind,payload}`: destino resolvido no servidor, sem `number`. `POST /connect` sem parâmetros: `{qr,state}`. Não guardar QR. Não fazer fallback automático. Manter a mesma chave após perda da resposta; 409 para conteúdo divergente ou canal incompatível.

Variáveis exclusivas do servidor: `EVO_PILOT_URL`, `EVO_PILOT_INSTANCE=tubarao-tecnico-v2`, `EVO_PILOT_TOKEN`, `EVO_PILOT_WEBHOOK_SECRET`. Nunca usar credenciais da instância principal.
