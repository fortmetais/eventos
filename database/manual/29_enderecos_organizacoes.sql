-- Guarda o endereço atual e os anteriores no mesmo cadastro de organizações.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS organizacoes.enderecos (
  slug TEXT CONSTRAINT enderecos_pk PRIMARY KEY,
  organizacao_id UUID NOT NULL CONSTRAINT enderecos_organizacao_fk
    REFERENCES organizacoes.organizacoes (organizacao_id) ON DELETE RESTRICT ON UPDATE NO ACTION,
  atual BOOLEAN NOT NULL DEFAULT TRUE,
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT enderecos_slug_check CHECK (
    char_length(slug) BETWEEN 3 AND 80
    AND slug COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    AND slug COLLATE "C" !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS enderecos_organizacao_atual_uk
  ON organizacoes.enderecos (organizacao_id) WHERE atual;

CREATE INDEX IF NOT EXISTS enderecos_organizacao_idx
  ON organizacoes.enderecos (organizacao_id);

ALTER TABLE organizacoes.enderecos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE organizacoes.enderecos FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE organizacoes.enderecos FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE organizacoes.enderecos FROM authenticated;
  END IF;
END
$$;

COMMIT;
