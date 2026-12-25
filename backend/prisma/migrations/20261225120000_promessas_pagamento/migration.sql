-- Promessas de pagamento (25/12/2026). SOMENTE ACRÉSCIMOS: três tabelas novas; nenhuma tabela antiga é alterada.
-- Sem backfill, sem gatilho e sem chave estrangeira para tabelas antigas (não toma trava nelas nem muda exclusões).
-- Aplicar só depois de revisão, com OPERACAO_360 desligada. O sistema funciona igual sem esta migração enquanto a chave estiver desligada.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS payment_promises (
    id                   TEXT PRIMARY KEY,
    modality             TEXT NOT NULL,
    obligation_kind      TEXT NOT NULL,
    customer_id          TEXT NOT NULL,
    loan_id              TEXT,
    installment_id       TEXT,
    phone_sale_id        TEXT,
    phone_installment_id TEXT,
    conversation_id      TEXT,
    message_id           TEXT,
    origin               TEXT NOT NULL,
    amount_cents         INTEGER NOT NULL,
    currency             TEXT NOT NULL DEFAULT 'BRL',
    promised_date        DATE NOT NULL,
    promised_time        TEXT,
    timezone             TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    due_at               TIMESTAMP(3) NOT NULL,
    author_id            TEXT NOT NULL,
    owner_id             TEXT NOT NULL,
    note                 TEXT,
    status               TEXT NOT NULL DEFAULT 'OPEN',
    version              INTEGER NOT NULL DEFAULT 1,
    replaces_id          TEXT,
    closed_at            TIMESTAMP(3),
    created_at           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_promise_amount CHECK (amount_cents > 0),
    CONSTRAINT ck_promise_currency CHECK (currency = 'BRL'),
    CONSTRAINT ck_promise_status CHECK (status IN ('OPEN','FULFILLED','BROKEN','CANCELLED','REPLACED')),
    CONSTRAINT ck_promise_origin CHECK (origin IN ('CONVERSA','FICHA','CENTRAL')),
    CONSTRAINT ck_promise_time CHECK (promised_time IS NULL OR promised_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    CONSTRAINT ck_promise_note CHECK (note IS NULL OR char_length(note) <= 500),
    CONSTRAINT ck_promise_message CHECK (message_id IS NULL OR conversation_id IS NOT NULL),
    -- Exatamente uma modalidade por promessa, com a obrigação do tipo certo.
    CONSTRAINT ck_promise_reference CHECK (
        (modality = 'LOAN' AND loan_id IS NOT NULL AND phone_sale_id IS NULL AND phone_installment_id IS NULL
            AND ((obligation_kind IN ('INSTALLMENT','INTEREST') AND installment_id IS NOT NULL) OR (obligation_kind = 'CONTRACT' AND installment_id IS NULL)))
        OR (modality = 'PHONE' AND phone_sale_id IS NOT NULL AND phone_installment_id IS NOT NULL AND loan_id IS NULL AND installment_id IS NULL AND obligation_kind = 'INSTALLMENT'))
);
-- Uma única promessa em aberto por obrigação (vale também com dois operadores ao mesmo tempo).
CREATE UNIQUE INDEX IF NOT EXISTS uq_promise_open_installment ON payment_promises (installment_id) WHERE status = 'OPEN' AND installment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_promise_open_phone ON payment_promises (phone_installment_id) WHERE status = 'OPEN' AND phone_installment_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_promise_open_contract ON payment_promises (loan_id) WHERE status = 'OPEN' AND obligation_kind = 'CONTRACT';
CREATE INDEX IF NOT EXISTS idx_promise_customer ON payment_promises (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_promise_loan ON payment_promises (loan_id);
CREATE INDEX IF NOT EXISTS idx_promise_phone_sale ON payment_promises (phone_sale_id);
CREATE INDEX IF NOT EXISTS idx_promise_status_due ON payment_promises (status, due_at, id);
CREATE INDEX IF NOT EXISTS idx_promise_date ON payment_promises (promised_date, status);
CREATE INDEX IF NOT EXISTS idx_promise_owner ON payment_promises (owner_id, status, due_at);

CREATE TABLE IF NOT EXISTS payment_promise_events (
    id                TEXT PRIMARY KEY,
    promise_id        TEXT NOT NULL REFERENCES payment_promises(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    action            TEXT NOT NULL,
    actor_id          TEXT NOT NULL,
    reason            TEXT,
    changes           JSONB,
    idempotency_key   TEXT,
    request_hash      TEXT,
    result_promise_id TEXT NOT NULL,
    created_at        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_promise_event_action CHECK (action IN ('CREATE','RESCHEDULE','CORRECT','CHANGE_OWNER','CANCEL','FULFILL','BREAK')),
    CONSTRAINT ck_promise_event_hash CHECK ((idempotency_key IS NULL) = (request_hash IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_promise_event_key ON payment_promise_events (actor_id, idempotency_key);
CREATE INDEX IF NOT EXISTS idx_promise_event_promise ON payment_promise_events (promise_id, created_at);

CREATE TABLE IF NOT EXISTS payment_promise_credits (
    id           TEXT PRIMARY KEY,
    promise_id   TEXT NOT NULL REFERENCES payment_promises(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    kind         TEXT NOT NULL,
    credit_id    TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    active       BOOLEAN NOT NULL DEFAULT true,
    created_at   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_promise_credit_kind CHECK (kind IN ('RECEIPT','INSTALLMENT','TRANSACTION','PHONE_ALLOCATION')),
    CONSTRAINT ck_promise_credit_amount CHECK (amount_cents > 0)
);
-- O mesmo recebimento não cumpre duas promessas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_promise_credit_active ON payment_promise_credits (kind, credit_id) WHERE active;
CREATE INDEX IF NOT EXISTS idx_promise_credit_promise ON payment_promise_credits (promise_id);

COMMIT;
