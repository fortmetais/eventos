-- Aplicar após o SQL 24. As fotos usam o bucket privado já configurado.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS eventos.fotos_reuniao (
  foto_id uuid CONSTRAINT fotos_reuniao_pk PRIMARY KEY,
  reuniao_id uuid NOT NULL CONSTRAINT fotos_reuniao_reuniao_fk
    REFERENCES eventos.reunioes(reuniao_id) ON DELETE RESTRICT,
  chave_objeto text NOT NULL CONSTRAINT fotos_reuniao_chave_objeto_key UNIQUE,
  sha256 text NOT NULL,
  criado_por uuid NOT NULL CONSTRAINT fotos_reuniao_criador_fk
    REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  criado_em timestamptz(3) NOT NULL DEFAULT now(),
  removido_em timestamptz(3)
);

CREATE INDEX IF NOT EXISTS fotos_reuniao_ativas_data_idx
  ON eventos.fotos_reuniao (reuniao_id, removido_em, criado_em, foto_id);
CREATE INDEX IF NOT EXISTS fotos_reuniao_criador_idx
  ON eventos.fotos_reuniao (criado_por);

ALTER TABLE eventos.fotos_reuniao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE eventos.fotos_reuniao FROM PUBLIC;

DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE eventos.fotos_reuniao FROM %I', role_name);
    END IF;
  END LOOP;
END $$;

COMMIT;
