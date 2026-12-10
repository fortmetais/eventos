-- Departamentos adicionais e a seção da chamada de cada participante.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS eventos.departamentos_reuniao (
  reuniao_id UUID NOT NULL CONSTRAINT departamentos_reuniao_reuniao_fk
    REFERENCES eventos.reunioes(reuniao_id) ON DELETE RESTRICT,
  departamento_id UUID NOT NULL CONSTRAINT departamentos_reuniao_departamento_fk
    REFERENCES eventos.equipes(equipe_id) ON DELETE RESTRICT,
  CONSTRAINT departamentos_reuniao_pk PRIMARY KEY (reuniao_id, departamento_id)
);

CREATE INDEX IF NOT EXISTS departamentos_reuniao_departamento_idx
  ON eventos.departamentos_reuniao(departamento_id);

CREATE OR REPLACE FUNCTION eventos.validar_departamento_reuniao()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM eventos.reunioes r
    JOIN eventos.equipes d ON d.equipe_id = NEW.departamento_id
    WHERE r.reuniao_id = NEW.reuniao_id
      AND r.tipo_grupo = 'DEPARTMENT'
      AND r.evento_id = d.evento_id
      AND r.departamento_id <> d.equipe_id
  ) THEN
    RAISE EXCEPTION 'Departamento adicional incompatível com a reunião.' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'eventos.departamentos_reuniao'::regclass
      AND tgname = 'departamentos_reuniao_validar_escopo'
  ) THEN
    CREATE TRIGGER departamentos_reuniao_validar_escopo
    BEFORE INSERT OR UPDATE ON eventos.departamentos_reuniao
    FOR EACH ROW EXECUTE FUNCTION eventos.validar_departamento_reuniao();
  END IF;
END
$$;

ALTER TABLE eventos.participantes_reuniao ADD COLUMN IF NOT EXISTS departamento_id UUID;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'eventos.participantes_reuniao'::regclass
      AND conname = 'participantes_reuniao_departamento_fk'
  ) THEN
    ALTER TABLE eventos.participantes_reuniao ADD CONSTRAINT participantes_reuniao_departamento_fk
      FOREIGN KEY (departamento_id) REFERENCES eventos.equipes(equipe_id) ON DELETE RESTRICT;
  END IF;
END
$$;

UPDATE eventos.participantes_reuniao p
SET departamento_id = r.departamento_id
FROM eventos.reunioes r
WHERE r.reuniao_id = p.reuniao_id
  AND r.tipo_grupo = 'DEPARTMENT'
  AND p.departamento_id IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM eventos.departamentos_reuniao d WHERE d.reuniao_id = r.reuniao_id
  );

CREATE INDEX IF NOT EXISTS participantes_reuniao_chamada_departamento_idx
  ON eventos.participantes_reuniao(reuniao_id, departamento_id);

CREATE OR REPLACE FUNCTION eventos.validar_departamento_participante_reuniao()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  tipo TEXT;
  principal UUID;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.departamento_id IS NOT NULL
    AND OLD.departamento_id IS DISTINCT FROM NEW.departamento_id THEN
    RAISE EXCEPTION 'O departamento histórico da chamada não pode ser alterado.' USING ERRCODE = '23514';
  END IF;

  SELECT r.tipo_grupo, r.departamento_id INTO tipo, principal
    FROM eventos.reunioes r WHERE r.reuniao_id = NEW.reuniao_id;
  IF tipo <> 'DEPARTMENT' AND NEW.departamento_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF tipo = 'DEPARTMENT' THEN
    IF NEW.departamento_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM eventos.departamentos_reuniao d WHERE d.reuniao_id = NEW.reuniao_id
    ) THEN
      NEW.departamento_id := principal;
    END IF;
    IF NEW.departamento_id = principal OR EXISTS (
      SELECT 1 FROM eventos.departamentos_reuniao d
      WHERE d.reuniao_id = NEW.reuniao_id AND d.departamento_id = NEW.departamento_id
    ) THEN
      IF TG_OP = 'INSERT' AND NEW.inscricao_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM inscricoes.inscricoes i
        WHERE i.inscricao_id = NEW.inscricao_id AND i.equipe_id = NEW.departamento_id
      ) THEN
        RAISE EXCEPTION 'A inscrição não pertence ao departamento da chamada.' USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'O departamento da chamada deve pertencer à reunião.' USING ERRCODE = '23514';
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'eventos.participantes_reuniao'::regclass
      AND tgname = 'participantes_reuniao_validar_departamento'
  ) THEN
    CREATE TRIGGER participantes_reuniao_validar_departamento
    BEFORE INSERT OR UPDATE OF departamento_id, reuniao_id ON eventos.participantes_reuniao
    FOR EACH ROW EXECUTE FUNCTION eventos.validar_departamento_participante_reuniao();
  END IF;
END
$$;

ALTER TABLE eventos.departamentos_reuniao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON eventos.departamentos_reuniao FROM PUBLIC;
REVOKE ALL ON FUNCTION eventos.validar_departamento_reuniao(),
  eventos.validar_departamento_participante_reuniao() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON eventos.departamentos_reuniao FROM anon;
    REVOKE ALL ON FUNCTION eventos.validar_departamento_reuniao(),
      eventos.validar_departamento_participante_reuniao() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON eventos.departamentos_reuniao FROM authenticated;
    REVOKE ALL ON FUNCTION eventos.validar_departamento_reuniao(),
      eventos.validar_departamento_participante_reuniao() FROM authenticated;
  END IF;
END
$$;
COMMIT;
