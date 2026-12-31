-- Conta do cliente, protocolos e atendimento (30/12/2026). SOMENTE ACRÉSCIMOS: tabelas novas, uma coluna opcional e um índice.
-- Nenhuma linha antiga muda e nenhuma tabela financeira é tocada. Pode ser aplicada com o servidor antigo no ar: ele não conhece nada daqui.
-- Excluir a conta ou o cadastro apaga o que é da pessoa (chaves estrangeiras em cascata).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Endereço conferido pelo titular ou pela equipe. Com data, a localização do aparelho não o substitui mais.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS address_confirmed_at TIMESTAMP(3);

-- Entradas concluídas. Sem IP e sem localização. Renovar a sessão não gera linha.
CREATE TABLE IF NOT EXISTS access_log (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL,
    method     TEXT NOT NULL,
    device     TEXT,
    created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_access_log_method CHECK (method IN ('SENHA','GOOGLE','APARELHO')),
    CONSTRAINT access_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS access_log_user_id_created_at_idx ON access_log (user_id, created_at DESC);

-- Escolhas do cliente para avisos opcionais. Sem linha = vale o que já valia.
CREATE TABLE IF NOT EXISTS communication_choices (
    user_id    TEXT NOT NULL,
    channel    TEXT NOT NULL,
    category   TEXT NOT NULL,
    enabled    BOOLEAN NOT NULL,
    updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT communication_choices_pkey PRIMARY KEY (user_id, channel, category),
    CONSTRAINT communication_choices_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Protocolos abertos pelo cliente: ajuda, correção de cadastro, remoção de aparelho e acesso não reconhecido.
CREATE TABLE IF NOT EXISTS service_tickets (
    id                TEXT PRIMARY KEY,
    protocol          TEXT NOT NULL,
    kind              TEXT NOT NULL DEFAULT 'AJUDA',
    user_id           TEXT NOT NULL,
    customer_id       TEXT,
    subject           TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'ABERTO',
    loan_id           TEXT,
    payload           JSONB, -- o que foi pedido (campo e valor novo, aparelho, acesso). Só a equipe lê por inteiro.
    outcome           TEXT,  -- ATENDIDO | RECUSADO, em pedidos que mudam cadastro ou aparelho
    assigned_to       TEXT,
    conversation_id   TEXT,
    client_request_id TEXT NOT NULL,
    version           INTEGER NOT NULL DEFAULT 1,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at       TIMESTAMP(3),
    CONSTRAINT ck_service_tickets_kind CHECK (kind IN ('AJUDA','CADASTRO','APARELHO','SEGURANCA')),
    CONSTRAINT ck_service_tickets_status CHECK (status IN ('ABERTO','EM_ATENDIMENTO','AGUARDANDO_CLIENTE','RESOLVIDO')),
    CONSTRAINT service_tickets_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT service_tickets_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS service_tickets_protocol_key ON service_tickets (protocol);
CREATE UNIQUE INDEX IF NOT EXISTS service_tickets_user_id_client_request_id_key ON service_tickets (user_id, client_request_id);
CREATE INDEX IF NOT EXISTS service_tickets_customer_id_created_at_idx ON service_tickets (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS service_tickets_status_created_at_idx ON service_tickets (status, created_at);

-- Só o que o cliente pode ver. Nota da equipe fica em customer_notes, outra tabela.
CREATE TABLE IF NOT EXISTS service_ticket_messages (
    id                TEXT PRIMARY KEY,
    ticket_id         TEXT NOT NULL,
    author_id         TEXT,
    author_role       TEXT NOT NULL,
    body              TEXT NOT NULL,
    attachments       JSONB,
    client_request_id TEXT NOT NULL,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_service_ticket_messages_role CHECK (author_role IN ('CLIENTE','EQUIPE','SISTEMA')),
    CONSTRAINT service_ticket_messages_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES service_tickets(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS service_ticket_messages_ticket_id_client_request_id_key ON service_ticket_messages (ticket_id, client_request_id);
CREATE INDEX IF NOT EXISTS service_ticket_messages_ticket_id_created_at_idx ON service_ticket_messages (ticket_id, created_at);

-- Anotações "Somente equipe". Nenhuma rota do cliente, mensagem, PDF ou IA lê esta tabela.
CREATE TABLE IF NOT EXISTS customer_notes (
    id                TEXT PRIMARY KEY,
    customer_id       TEXT NOT NULL,
    ticket_id         TEXT,
    author_id         TEXT NOT NULL,
    body              TEXT NOT NULL,
    revisions         JSONB, -- textos anteriores, com quem editou e quando
    version           INTEGER NOT NULL DEFAULT 1,
    client_request_id TEXT NOT NULL,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT customer_notes_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_notes_author_id_client_request_id_key ON customer_notes (author_id, client_request_id);
CREATE INDEX IF NOT EXISTS customer_notes_customer_id_created_at_idx ON customer_notes (customer_id, created_at DESC);

-- Retorno de atendimento. Não é promessa de pagamento, não cobra e não envia mensagem.
CREATE TABLE IF NOT EXISTS follow_ups (
    id                TEXT PRIMARY KEY,
    customer_id       TEXT NOT NULL,
    ticket_id         TEXT,
    subject           TEXT NOT NULL,
    priority          TEXT NOT NULL DEFAULT 'NORMAL',
    due_date          DATE NOT NULL,
    due_time          TEXT,
    due_at            TIMESTAMP(3) NOT NULL,
    owner_id          TEXT NOT NULL,
    created_by        TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'ABERTO',
    history           JSONB,
    version           INTEGER NOT NULL DEFAULT 1,
    client_request_id TEXT NOT NULL,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at         TIMESTAMP(3),
    CONSTRAINT ck_follow_ups_priority CHECK (priority IN ('ALTA','NORMAL','BAIXA')),
    CONSTRAINT ck_follow_ups_status CHECK (status IN ('ABERTO','CONCLUIDO','CANCELADO')),
    CONSTRAINT follow_ups_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS follow_ups_created_by_client_request_id_key ON follow_ups (created_by, client_request_id);
CREATE INDEX IF NOT EXISTS follow_ups_status_due_at_idx ON follow_ups (status, due_at);
CREATE INDEX IF NOT EXISTS follow_ups_customer_id_idx ON follow_ups (customer_id);

-- Decisão humana sobre um par parecido. evidence_hash muda quando os dados mudam, e o par volta para análise.
CREATE TABLE IF NOT EXISTS duplicate_reviews (
    customer_a    TEXT NOT NULL,
    customer_b    TEXT NOT NULL,
    evidence_hash TEXT NOT NULL,
    decision      TEXT NOT NULL,
    reason        TEXT NOT NULL,
    reviewed_by   TEXT NOT NULL,
    reviewed_at   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT duplicate_reviews_pkey PRIMARY KEY (customer_a, customer_b),
    CONSTRAINT ck_duplicate_reviews_par CHECK (customer_a < customer_b),
    CONSTRAINT ck_duplicate_reviews_decision CHECK (decision IN ('EM_ANALISE','FALSO_POSITIVO')),
    CONSTRAINT duplicate_reviews_customer_a_fkey FOREIGN KEY (customer_a) REFERENCES customers(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT duplicate_reviews_customer_b_fkey FOREIGN KEY (customer_b) REFERENCES customers(id) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Histórico de alterações por cadastro sem varrer a trilha inteira.
CREATE INDEX IF NOT EXISTS audit_logs_entity_id_timestamp_idx ON audit_logs (entity_id, "timestamp" DESC);

COMMIT;
