-- Aplicar antes de publicar o backend. Não reescreve dados, decisões ou contratos anteriores.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE loan_requests
  ADD COLUMN IF NOT EXISTS supplemental_prompt text,
  ADD COLUMN IF NOT EXISTS supplemental_review_status text,
  ADD COLUMN IF NOT EXISTS supplemental_review_reason text,
  ADD COLUMN IF NOT EXISTS supplemental_reviewed_by text,
  ADD COLUMN IF NOT EXISTS supplemental_reviewed_at timestamp(3);
COMMIT;
