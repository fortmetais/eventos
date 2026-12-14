BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS eventos.fluxos_medalha (
  fluxo_id uuid CONSTRAINT fluxos_medalha_pk PRIMARY KEY,
  evento_id uuid NOT NULL CONSTRAINT fluxos_medalha_evento_fk
    REFERENCES eventos.eventos(evento_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  publico eventos.publico_campanha NOT NULL,
  situacao text NOT NULL CHECK (situacao IN ('ADMIN_REVIEW', 'ORG_REVIEW', 'ORG_CHANGES', 'ADMIN_CHANGES', 'APPROVED')),
  tipo_pedido text NOT NULL CHECK (tipo_pedido IN ('SUBMIT', 'CREATE')),
  titulo text NOT NULL CHECK (char_length(btrim(titulo)) BETWEEN 1 AND 120),
  orientacoes text NOT NULL CHECK (char_length(btrim(orientacoes)) BETWEEN 1 AND 3000),
  retorno text CHECK (char_length(btrim(retorno)) BETWEEN 1 AND 1000),
  rodada integer NOT NULL DEFAULT 1 CHECK (rodada >= 1),
  revisao integer NOT NULL DEFAULT 0 CHECK (revisao >= 0),
  modelo_publicado_id uuid,
  criado_por uuid NOT NULL CONSTRAINT fluxos_medalha_criador_fk
    REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  criado_em timestamptz(3) NOT NULL DEFAULT now(),
  atualizado_em timestamptz(3) NOT NULL,
  CONSTRAINT fluxos_medalha_evento_publico_uk UNIQUE (evento_id, publico),
  CONSTRAINT fluxos_medalha_aprovacao_check CHECK (situacao <> 'APPROVED' OR modelo_publicado_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS fluxos_medalha_situacao_atualizado_idx
  ON eventos.fluxos_medalha(situacao, atualizado_em);

CREATE TABLE IF NOT EXISTS eventos.modelos_medalha (
  modelo_id uuid CONSTRAINT modelos_medalha_pk PRIMARY KEY,
  fluxo_id uuid NOT NULL CONSTRAINT modelos_medalha_fluxo_fk
    REFERENCES eventos.fluxos_medalha(fluxo_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  rodada integer NOT NULL CHECK (rodada >= 1),
  origem text NOT NULL CHECK (origem IN ('ORGANIZATION', 'ADMIN')),
  rotulo text NOT NULL CHECK (char_length(btrim(rotulo)) BETWEEN 1 AND 120),
  chave_arte text NOT NULL CONSTRAINT modelos_medalha_chave_uk UNIQUE,
  criado_por uuid NOT NULL CONSTRAINT modelos_medalha_criador_fk
    REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  criado_em timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT modelos_medalha_fluxo_modelo_uk UNIQUE (fluxo_id, modelo_id)
);
CREATE INDEX IF NOT EXISTS modelos_medalha_fluxo_rodada_idx
  ON eventos.modelos_medalha(fluxo_id, rodada);

ALTER TABLE eventos.conferencias_participantes ADD COLUMN IF NOT EXISTS modelo_medalha_id uuid;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'eventos.fluxos_medalha'::regclass AND conname = 'fluxos_medalha_publicacao_fk') THEN
    ALTER TABLE eventos.fluxos_medalha ADD CONSTRAINT fluxos_medalha_publicacao_fk
      FOREIGN KEY (fluxo_id, modelo_publicado_id) REFERENCES eventos.modelos_medalha(fluxo_id, modelo_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'eventos.conferencias_participantes'::regclass AND conname = 'conferencias_participantes_medalha_fk') THEN
    ALTER TABLE eventos.conferencias_participantes ADD CONSTRAINT conferencias_participantes_medalha_fk
      FOREIGN KEY (modelo_medalha_id) REFERENCES eventos.modelos_medalha(modelo_id) ON DELETE RESTRICT ON UPDATE CASCADE;
    ALTER TABLE eventos.conferencias_participantes ADD CONSTRAINT conferencias_participantes_modelo_liberado_check
      CHECK (modelo_medalha_id IS NULL OR liberado_em IS NOT NULL);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS conferencias_participantes_medalha_idx
  ON eventos.conferencias_participantes(modelo_medalha_id);

ALTER TABLE eventos.fluxos_medalha ENABLE ROW LEVEL SECURITY;
ALTER TABLE eventos.modelos_medalha ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON eventos.fluxos_medalha, eventos.modelos_medalha FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON eventos.fluxos_medalha, eventos.modelos_medalha FROM %I', role_name);
  END LOOP;
END $$;

COMMIT;
