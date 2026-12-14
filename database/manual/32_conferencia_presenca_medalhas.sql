-- Conferência por dia e publicação revisada, com registros separados para o piloto.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS eventos.conferencias_presenca (
  conferencia_id uuid CONSTRAINT conferencias_presenca_pk PRIMARY KEY,
  evento_id uuid NOT NULL CONSTRAINT conferencias_presenca_evento_fk
    REFERENCES eventos.eventos(evento_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  modo text NOT NULL CHECK (modo IN ('TEST', 'LIVE')),
  revisao integer NOT NULL DEFAULT 0 CHECK (revisao >= 0),
  CONSTRAINT conferencias_presenca_evento_modo_uk UNIQUE (evento_id, modo)
);

CREATE TABLE IF NOT EXISTS eventos.conferencias_participantes (
  conferencia_id uuid NOT NULL CONSTRAINT conferencias_participantes_conferencia_fk
    REFERENCES eventos.conferencias_presenca(conferencia_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  inscricao_id uuid NOT NULL CONSTRAINT conferencias_participantes_inscricao_fk
    REFERENCES inscricoes.inscricoes(inscricao_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  decisao text CHECK (decisao IN ('APPROVED', 'DENIED')),
  motivo_revisao text CHECK (char_length(btrim(motivo_revisao)) BETWEEN 1 AND 500),
  revisado_por uuid CONSTRAINT conferencias_participantes_revisor_fk
    REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  revisado_em timestamptz(3),
  liberado_por uuid CONSTRAINT conferencias_participantes_liberador_fk
    REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  liberado_em timestamptz(3),
  CONSTRAINT conferencias_participantes_pk PRIMARY KEY (conferencia_id, inscricao_id),
  CONSTRAINT conferencias_participantes_revisao_check CHECK (
    (decisao IS NULL AND revisado_por IS NULL AND revisado_em IS NULL AND motivo_revisao IS NULL)
    OR (decisao IS NOT NULL AND revisado_por IS NOT NULL AND revisado_em IS NOT NULL
      AND (decisao <> 'DENIED' OR motivo_revisao IS NOT NULL))
  ),
  CONSTRAINT conferencias_participantes_liberacao_check CHECK (
    (liberado_em IS NULL AND liberado_por IS NULL)
    OR (liberado_em IS NOT NULL AND liberado_por IS NOT NULL AND decisao IS NOT DISTINCT FROM 'APPROVED')
  )
);
CREATE INDEX IF NOT EXISTS conferencias_participantes_inscricao_idx
  ON eventos.conferencias_participantes(inscricao_id);

CREATE TABLE IF NOT EXISTS eventos.conferencias_dias (
  conferencia_id uuid NOT NULL,
  inscricao_id uuid NOT NULL,
  dia date NOT NULL CHECK (isfinite(dia)),
  chegada boolean NOT NULL DEFAULT false,
  participacao boolean NOT NULL DEFAULT false,
  ausente boolean NOT NULL DEFAULT false,
  evidencia text CHECK (char_length(btrim(evidencia)) BETWEEN 1 AND 500),
  marcado_por uuid NOT NULL CONSTRAINT conferencias_dias_marcador_fk
    REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  marcado_em timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT conferencias_dias_pk PRIMARY KEY (conferencia_id, inscricao_id, dia),
  CONSTRAINT conferencias_dias_participante_fk FOREIGN KEY (conferencia_id, inscricao_id)
    REFERENCES eventos.conferencias_participantes(conferencia_id, inscricao_id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT conferencias_dias_ausencia_check CHECK (NOT (ausente AND (chegada OR participacao)))
);

ALTER TABLE eventos.conferencias_presenca ENABLE ROW LEVEL SECURITY;
ALTER TABLE eventos.conferencias_participantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE eventos.conferencias_dias ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON eventos.conferencias_presenca, eventos.conferencias_participantes, eventos.conferencias_dias FROM PUBLIC;
DO $$
DECLARE role_name text;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON eventos.conferencias_presenca, eventos.conferencias_participantes, eventos.conferencias_dias FROM %I', role_name);
  END LOOP;
END $$;

COMMIT;
