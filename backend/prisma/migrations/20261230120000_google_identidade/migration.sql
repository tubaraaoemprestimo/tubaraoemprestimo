-- Entrar com Google (30/12/2026). SOMENTE ACRÉSCIMOS: três tabelas novas; nenhuma coluna ou linha antiga muda.
-- Pode ser aplicada com o servidor antigo no ar: ele não conhece estas tabelas. Com GOOGLE_AUTH_ENABLED desligada, nada aqui é usado.
-- A única ligação com tabela antiga é a chave estrangeira para users: excluir a conta apaga o vínculo dela.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS external_identities (
    id               TEXT PRIMARY KEY,
    user_id          TEXT NOT NULL,
    provider         TEXT NOT NULL DEFAULT 'GOOGLE',
    provider_subject TEXT NOT NULL,
    provider_email   TEXT NOT NULL,
    declared_cpf     TEXT, -- informado no cadastro e ainda não conferido: não entra em customers.cpf
    created_at       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    last_login_at    TIMESTAMP(3),
    CONSTRAINT external_identities_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
);
-- Uma conta Google em um só usuário; um usuário com uma só conta Google.
CREATE UNIQUE INDEX IF NOT EXISTS external_identities_provider_provider_subject_key ON external_identities (provider, provider_subject);
CREATE UNIQUE INDEX IF NOT EXISTS external_identities_user_id_provider_key ON external_identities (user_id, provider);

-- Desafio de uso único (nonce). Guarda só o resumo; expira em minutos.
CREATE TABLE IF NOT EXISTS external_auth_challenges (
    id            TEXT PRIMARY KEY,
    purpose       TEXT NOT NULL,
    user_id       TEXT,
    nonce_hash    TEXT NOT NULL,
    verifier_hash TEXT NOT NULL,
    expires_at    TIMESTAMP(3) NOT NULL,
    used_at       TIMESTAMP(3),
    created_at    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS external_auth_challenges_expires_at_idx ON external_auth_challenges (expires_at);

-- Cadastro começado com Google e ainda não terminado. Não é cliente: some ao concluir ou depois de 30 dias.
CREATE TABLE IF NOT EXISTS external_signups (
    id               TEXT PRIMARY KEY,
    provider         TEXT NOT NULL DEFAULT 'GOOGLE',
    provider_subject TEXT NOT NULL,
    provider_email   TEXT NOT NULL,
    name             TEXT,
    phone            TEXT,
    status           TEXT NOT NULL DEFAULT 'PENDENTE',
    attempts         INTEGER NOT NULL DEFAULT 0, -- vezes que os dados coincidiram com outro cadastro
    created_at       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT ck_external_signups_status CHECK (status IN ('PENDENTE','CONFERENCIA'))
);
CREATE UNIQUE INDEX IF NOT EXISTS external_signups_provider_provider_subject_key ON external_signups (provider, provider_subject);

COMMIT;
