BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS acesso.conquistas_plataforma (
  conquista_id uuid CONSTRAINT conquistas_plataforma_pk PRIMARY KEY,
  chave text NOT NULL CONSTRAINT conquistas_plataforma_chave_uk UNIQUE CHECK (btrim(chave) <> ''),
  titulo text NOT NULL CHECK (char_length(btrim(titulo)) BETWEEN 3 AND 100),
  descricao text NOT NULL CHECK (char_length(btrim(descricao)) BETWEEN 3 AND 1000),
  criterio text NOT NULL CHECK (criterio IN ('ACCOUNT_CREATED','VOLUNTEER_EVENTS','CAMPER_EVENTS')),
  data_inicial date CHECK (isfinite(data_inicial)),
  data_final date CHECK (isfinite(data_final)),
  metas integer[] NOT NULL DEFAULT '{}',
  ativa boolean NOT NULL DEFAULT true,
  chave_arte text CHECK (btrim(chave_arte) <> ''),
  revisao integer NOT NULL DEFAULT 0 CHECK (revisao >= 0),
  criada_em timestamptz(3) NOT NULL DEFAULT now(),
  atualizada_em timestamptz(3) NOT NULL,
  CONSTRAINT conquistas_plataforma_regra_check CHECK (
    (criterio = 'ACCOUNT_CREATED' AND coalesce(data_inicial, data_final) IS NOT NULL
      AND (data_inicial IS NULL OR data_final IS NULL OR data_inicial <= data_final)
      AND cardinality(metas) = 0)
    OR (criterio IN ('VOLUNTEER_EVENTS','CAMPER_EVENTS') AND data_inicial IS NULL AND data_final IS NULL
      AND cardinality(metas) BETWEEN 1 AND 10 AND array_position(metas, NULL) IS NULL
      AND 1 <= ALL(metas) AND 10000 >= ALL(metas))
  )
);

INSERT INTO acesso.conquistas_plataforma
  (conquista_id, chave, titulo, descricao, criterio, data_inicial, data_final, metas, atualizada_em)
VALUES
  ('6ba4c72a-7bb5-4fa3-92f7-93382d37a785', 'pioneer', 'Pioneiro', 'Para quem criou sua conta em 2026', 'ACCOUNT_CREATED', '2026-01-01', '2026-12-31', '{}', now()),
  ('2a350b49-812d-4b8a-963a-1e8431a3ed82', 'volunteer', 'Servo', 'Reconhece o serviço prestado em eventos com participação validada.', 'VOLUNTEER_EVENTS', NULL, NULL, '{1,3,5,10,25}', now()),
  ('519685c2-d6a1-481a-b946-f8f3a985baa7', 'camper', 'Campista', 'Reconhece a participação validada como campista nos eventos.', 'CAMPER_EVENTS', NULL, NULL, '{1,3,5,10,25}', now())
ON CONFLICT (chave) DO NOTHING;

ALTER TABLE acesso.conquistas_plataforma ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON acesso.conquistas_plataforma FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON acesso.conquistas_plataforma FROM %I', role_name);
  END LOOP;
END $$;

COMMIT;
