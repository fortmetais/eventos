-- Vincula a chamada à pré-inscrição sem criar pessoa ou inscrição definitiva.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE eventos.participantes_reuniao ADD COLUMN IF NOT EXISTS convite_inscricao_id UUID;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'eventos.participantes_reuniao'::regclass
      AND conname = 'participantes_reuniao_convite_inscricao_fk'
  ) THEN
    ALTER TABLE eventos.participantes_reuniao ADD CONSTRAINT participantes_reuniao_convite_inscricao_fk
      FOREIGN KEY (convite_inscricao_id) REFERENCES inscricoes.convites_inscricao(convite_inscricao_id)
      ON DELETE RESTRICT;
  END IF;
END
$$;

ALTER TABLE eventos.participantes_reuniao DROP CONSTRAINT IF EXISTS participantes_reuniao_origem;
ALTER TABLE eventos.participantes_reuniao ADD CONSTRAINT participantes_reuniao_origem CHECK (
  (convite_inscricao_id IS NULL AND (pessoa_id IS NOT NULL OR conta_id IS NOT NULL))
  OR (convite_inscricao_id IS NOT NULL AND pessoa_id IS NULL AND conta_id IS NULL AND inscricao_id IS NULL)
);
ALTER TABLE eventos.participantes_reuniao DROP CONSTRAINT IF EXISTS participantes_reuniao_identidade;
ALTER TABLE eventos.participantes_reuniao ADD CONSTRAINT participantes_reuniao_identidade CHECK (
  (pessoa_id IS NOT NULL AND identidade_chave = 'person:' || pessoa_id::text)
  OR (pessoa_id IS NULL AND conta_id IS NOT NULL AND identidade_chave = 'account:' || conta_id::text)
  OR (convite_inscricao_id IS NOT NULL AND identidade_chave = 'invitation:' || convite_inscricao_id::text)
);

CREATE INDEX IF NOT EXISTS participantes_reuniao_convite_inscricao_idx
  ON eventos.participantes_reuniao(convite_inscricao_id);

CREATE OR REPLACE FUNCTION eventos.validar_convite_participante_reuniao()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.convite_inscricao_id IS DISTINCT FROM NEW.convite_inscricao_id THEN
      RAISE EXCEPTION 'O convite histórico da chamada não pode ser alterado.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.convite_inscricao_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM inscricoes.convites_inscricao i
    JOIN eventos.campanhas c ON c.campanha_id = i.campanha_id
    JOIN eventos.reunioes r ON r.reuniao_id = NEW.reuniao_id
    WHERE i.convite_inscricao_id = NEW.convite_inscricao_id
      AND i.organizacao_id = r.organizacao_id
      AND c.evento_id = r.evento_id
      AND i.revogado_em IS NULL AND i.concluido_em IS NULL
      AND (
        (r.tipo_grupo = 'DEPARTMENT' AND c.publico::text = 'SERVO'
          AND i.departamento_id = NEW.departamento_id)
        OR (r.tipo_grupo = 'CAMPER_TEAM' AND c.publico::text = 'CAMPISTA'
          AND i.equipe_campista_id = r.equipe_campista_id AND NEW.departamento_id IS NULL)
      )
  ) THEN
    RAISE EXCEPTION 'A inscrição avulsa não pertence ao grupo da reunião.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = 'eventos.participantes_reuniao'::regclass
      AND tgname = 'participantes_reuniao_validar_convite'
  ) THEN
    CREATE TRIGGER participantes_reuniao_validar_convite
    BEFORE INSERT OR UPDATE OF convite_inscricao_id ON eventos.participantes_reuniao
    FOR EACH ROW EXECUTE FUNCTION eventos.validar_convite_participante_reuniao();
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION eventos.incluir_avulsas_na_chamada(convite UUID)
RETURNS bigint LANGUAGE sql SET search_path = pg_catalog AS $$
  WITH inserted AS (
    INSERT INTO eventos.participantes_reuniao (
      participante_reuniao_id, reuniao_id, departamento_id, identidade_chave,
      convite_inscricao_id, nome_original, grupo_original
    )
    SELECT
      overlay(overlay(md5('avulsa-chamada:' || r.reuniao_id::text || ':' || i.convite_inscricao_id::text)
        placing '3' from 13 for 1) placing '8' from 17 for 1)::uuid,
      r.reuniao_id, i.departamento_id, 'invitation:' || i.convite_inscricao_id::text,
      i.convite_inscricao_id, i.nome, COALESCE(d.nome, t.nome)
    FROM inscricoes.convites_inscricao i
    JOIN eventos.campanhas c ON c.campanha_id = i.campanha_id
    JOIN eventos.reunioes r ON r.organizacao_id = i.organizacao_id AND r.evento_id = c.evento_id
    LEFT JOIN eventos.equipes d ON d.equipe_id = i.departamento_id
    LEFT JOIN eventos.equipes_campistas t ON t.equipe_campista_id = i.equipe_campista_id
    WHERE (convite IS NULL OR i.convite_inscricao_id = convite)
      AND i.concluido_em IS NULL AND i.revogado_em IS NULL AND r.situacao = 'OPEN'
      AND (
        (r.tipo_grupo = 'DEPARTMENT' AND c.publico::text = 'SERVO' AND (
          r.departamento_id = i.departamento_id OR EXISTS (
            SELECT 1 FROM eventos.departamentos_reuniao rd
            WHERE rd.reuniao_id = r.reuniao_id AND rd.departamento_id = i.departamento_id
          )))
        OR (r.tipo_grupo = 'CAMPER_TEAM' AND c.publico::text = 'CAMPISTA'
          AND r.equipe_campista_id = i.equipe_campista_id)
      )
    ON CONFLICT (reuniao_id, identidade_chave) DO NOTHING
    RETURNING reuniao_id
  ), updated AS (
    UPDATE eventos.reunioes r
    SET revisao = r.revisao + 1, atualizado_em = clock_timestamp()
    WHERE EXISTS (SELECT 1 FROM inserted i WHERE i.reuniao_id = r.reuniao_id)
    RETURNING r.reuniao_id
  )
  SELECT count(*) FROM updated;
$$;

REVOKE ALL ON FUNCTION eventos.validar_convite_participante_reuniao(),
  eventos.incluir_avulsas_na_chamada(UUID) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION eventos.validar_convite_participante_reuniao(),
      eventos.incluir_avulsas_na_chamada(UUID) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION eventos.validar_convite_participante_reuniao(),
      eventos.incluir_avulsas_na_chamada(UUID) FROM authenticated;
  END IF;
  PERFORM eventos.incluir_avulsas_na_chamada(NULL);
END
$$;
COMMIT;
