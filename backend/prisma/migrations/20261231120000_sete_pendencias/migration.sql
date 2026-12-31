-- Conferência de comprovantes, vínculo da conta, campanhas, rascunho da solicitação e teste de notificação (31/12/2026).
-- SOMENTE ACRÉSCIMOS: seis tabelas novas. Nenhuma tabela antiga é alterada e nada é preenchido. Pode rodar mais de uma vez.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Conferência documental de um comprovante. Não é baixa: só diz o que a equipe verificou.
CREATE TABLE IF NOT EXISTS receipt_checks (
    id                TEXT PRIMARY KEY,
    receipt_id        TEXT NOT NULL,
    result            TEXT NOT NULL,
    reason            TEXT NOT NULL,
    reference_tail    TEXT,
    author_id         TEXT NOT NULL,
    client_request_id TEXT NOT NULL,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_receipt_check_result CHECK (result IN ('CREDITO_LOCALIZADO','CREDITO_NAO_LOCALIZADO','AGUARDA_PROVA','VALOR_DIVERGENTE')),
    CONSTRAINT receipt_checks_receipt_id_fkey FOREIGN KEY (receipt_id) REFERENCES payment_receipts(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS receipt_checks_author_id_client_request_id_key ON receipt_checks (author_id, client_request_id);
CREATE INDEX IF NOT EXISTS receipt_checks_receipt_id_created_at_idx ON receipt_checks (receipt_id, created_at DESC);

-- Decisão da equipe sobre um cadastro ligado a uma conta que tem mais de um. Não muda o vínculo gravado; desfazer é revogar.
CREATE TABLE IF NOT EXISTS account_link_reviews (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL,
    customer_id       TEXT NOT NULL,
    decision          TEXT NOT NULL,
    is_primary        BOOLEAN NOT NULL DEFAULT false,
    reason            TEXT NOT NULL,
    evidence          JSONB NOT NULL,
    evidence_hash     TEXT NOT NULL,
    author_id         TEXT NOT NULL,
    client_request_id TEXT NOT NULL,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    revoked_at        TIMESTAMP(3),
    revoked_by        TEXT,
    revoke_reason     TEXT,
    CONSTRAINT ck_account_link_decision CHECK (decision IN ('CONFIRMADO','RECUSADO')),
    CONSTRAINT ck_account_link_primary CHECK (NOT is_primary OR decision = 'CONFIRMADO'),
    CONSTRAINT account_link_reviews_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT account_link_reviews_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS account_link_reviews_author_id_client_request_id_key ON account_link_reviews (author_id, client_request_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_account_link_active ON account_link_reviews (user_id, customer_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_account_link_primary ON account_link_reviews (user_id) WHERE revoked_at IS NULL AND is_primary;
CREATE INDEX IF NOT EXISTS account_link_reviews_user_id_idx ON account_link_reviews (user_id);

-- Rascunho da solicitação. O id nasce no aparelho e também identifica o envio final: um id, no máximo um pedido.
CREATE TABLE IF NOT EXISTS request_drafts (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL,
    kind            TEXT NOT NULL DEFAULT 'SOLICITACAO',
    profile_type    TEXT NOT NULL DEFAULT '',
    form_version    INTEGER NOT NULL DEFAULT 1,
    step            INTEGER NOT NULL DEFAULT 1,
    data            JSONB NOT NULL DEFAULT '{}',
    version         INTEGER NOT NULL DEFAULT 1,
    status          TEXT NOT NULL DEFAULT 'ATIVO',
    loan_request_id TEXT,
    created_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at      TIMESTAMP(3) NOT NULL,
    CONSTRAINT ck_request_draft_status CHECK (status IN ('ATIVO','ENVIADO','DESCARTADO','VENCIDO')),
    CONSTRAINT request_drafts_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_request_draft_active ON request_drafts (user_id, kind) WHERE status = 'ATIVO';
CREATE INDEX IF NOT EXISTS request_drafts_status_expires_at_idx ON request_drafts (status, expires_at);

-- Disparo de campanha ou cupom e o resultado por pessoa e canal. O destino fica só como resumo irreversível.
CREATE TABLE IF NOT EXISTS campaign_runs (
    id                TEXT PRIMARY KEY,
    kind              TEXT NOT NULL,
    target_id         TEXT NOT NULL,
    title             TEXT NOT NULL,
    audience          TEXT NOT NULL,
    content           JSONB NOT NULL,
    status            TEXT NOT NULL DEFAULT 'ACEITO',
    people            INTEGER NOT NULL DEFAULT 0,
    error_code        TEXT,
    created_by        TEXT NOT NULL,
    client_request_id TEXT NOT NULL,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    started_at        TIMESTAMP(3),
    finished_at       TIMESTAMP(3),
    updated_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_campaign_run_kind CHECK (kind IN ('campaign','coupon')),
    CONSTRAINT ck_campaign_run_status CHECK (status IN ('ACEITO','PROCESSANDO','CONCLUIDO','PARCIAL','SEM_PUBLICO','FALHOU','PARADO'))
);
CREATE UNIQUE INDEX IF NOT EXISTS campaign_runs_created_by_client_request_id_key ON campaign_runs (created_by, client_request_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_campaign_run_open ON campaign_runs (kind, target_id) WHERE status IN ('ACEITO','PROCESSANDO');
CREATE INDEX IF NOT EXISTS campaign_runs_created_at_idx ON campaign_runs (created_at DESC);

CREATE TABLE IF NOT EXISTS campaign_deliveries (
    id           TEXT PRIMARY KEY,
    run_id       TEXT NOT NULL,
    customer_id  TEXT NOT NULL,
    channel      TEXT NOT NULL,
    destination  TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'PENDENTE',
    reason       TEXT,
    attempted_at TIMESTAMP(3),
    created_at   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_campaign_delivery_channel CHECK (channel IN ('WHATSAPP','EMAIL','PUSH')),
    CONSTRAINT ck_campaign_delivery_status CHECK (status IN ('PENDENTE','ENVIANDO','ACEITO','FALHOU','IGNORADO','INDETERMINADO')),
    CONSTRAINT campaign_deliveries_run_id_fkey FOREIGN KEY (run_id) REFERENCES campaign_runs(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS campaign_deliveries_run_id_channel_destination_key ON campaign_deliveries (run_id, channel, destination);
CREATE INDEX IF NOT EXISTS campaign_deliveries_run_id_status_idx ON campaign_deliveries (run_id, status);

-- Teste de notificação de um administrador no próprio aparelho.
CREATE TABLE IF NOT EXISTS push_tests (
    id                TEXT PRIMARY KEY,
    user_id           TEXT NOT NULL,
    subscription_id   TEXT NOT NULL,
    device            TEXT,
    token_hash        TEXT NOT NULL,
    client_request_id TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'ENVIANDO',
    error_code        TEXT,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    accepted_at       TIMESTAMP(3),
    received_at       TIMESTAMP(3),
    shown_at          TIMESTAMP(3),
    opened_at         TIMESTAMP(3),
    CONSTRAINT ck_push_test_status CHECK (status IN ('ENVIANDO','ACEITO','FALHOU','INDETERMINADO')),
    CONSTRAINT push_tests_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS push_tests_user_id_client_request_id_key ON push_tests (user_id, client_request_id);
CREATE INDEX IF NOT EXISTS push_tests_user_id_created_at_idx ON push_tests (user_id, created_at DESC);

COMMIT;
