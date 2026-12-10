BEGIN;

CREATE TABLE wa_pilot_configs (
  conversation_id text PRIMARY KEY REFERENCES wa_conversations(id),
  provider text NOT NULL CHECK (provider IN ('evolution','whaileys')),
  technical boolean NOT NULL CHECK (technical),
  instance text NOT NULL,
  features text[] NOT NULL DEFAULT '{}',
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (provider <> 'evolution' OR instance = 'tubarao-tecnico-v2'),
  CHECK (features <@ ARRAY['text','buttons','list','media','carousel']::text[])
);

CREATE TABLE wa_pilot_operations (
  client_request_id text PRIMARY KEY,
  conversation_id text NOT NULL REFERENCES wa_conversations(id),
  actor_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('text','buttons','list','media','carousel')),
  request_hash text NOT NULL CHECK (request_hash ~ '^[0-9a-f]{64}$'),
  provider text NOT NULL CHECK (provider = 'evolution'),
  instance text NOT NULL CHECK (instance = 'tubarao-tecnico-v2'),
  destination text NOT NULL CHECK (destination ~ '^[1-9][0-9]{7,14}$'),
  revision integer NOT NULL CHECK (revision > 0),
  status text NOT NULL CHECK (status IN ('reserved','dispatching','sent','unknown','failed','delivered','read')),
  external_id text,
  option_ids text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_pilot_operation_history ON wa_pilot_operations(conversation_id, created_at DESC);
CREATE UNIQUE INDEX wa_pilot_operation_receipt ON wa_pilot_operations(instance,external_id) WHERE external_id IS NOT NULL;

CREATE TABLE wa_pilot_events (
  instance text NOT NULL CHECK (instance = 'tubarao-tecnico-v2'),
  event_key text NOT NULL,
  event_type text NOT NULL,
  external_id text,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  PRIMARY KEY (instance,event_key)
);
CREATE INDEX wa_pilot_event_receipt ON wa_pilot_events(instance,external_id) WHERE external_id IS NOT NULL;
CREATE INDEX wa_pilot_event_pending ON wa_pilot_events(received_at) WHERE processed_at IS NULL;
-- Evidência humana por capacidade e cliente (Android, iPhone, retorno da seleção). Sem dados de cliente.
CREATE TABLE wa_pilot_evidence (
  capability text NOT NULL CHECK (capability IN ('text','buttons','list','url','copy','call','media','carousel')),
  client text NOT NULL CHECK (client IN ('android','iphone','callback')),
  result text NOT NULL CHECK (result IN ('pending','ok','fail')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 200),
  actor_id text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (capability,client)
);
COMMIT;
