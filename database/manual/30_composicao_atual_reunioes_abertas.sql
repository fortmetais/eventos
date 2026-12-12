-- Aplicar depois dos SQLs 24, 26 e 27, antes da versão que sincroniza a chamada.
-- Não transfere presenças nem altera reuniões existentes durante a aplicação.
BEGIN;

CREATE OR REPLACE FUNCTION eventos.validar_departamento_atual_participante_reuniao()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  tipo TEXT;
  principal UUID;
  estado TEXT;
  atual UUID;
BEGIN
  SELECT r.tipo_grupo, r.departamento_id, r.situacao
    INTO tipo, principal, estado
    FROM eventos.reunioes r WHERE r.reuniao_id = NEW.reuniao_id;

  IF TG_OP = 'UPDATE' AND OLD.reuniao_id IS DISTINCT FROM NEW.reuniao_id THEN
    RAISE EXCEPTION 'O vínculo histórico da reunião não pode ser alterado.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.departamento_id IS DISTINCT FROM NEW.departamento_id
    AND estado IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'O departamento da chamada encerrada não pode ser alterado.' USING ERRCODE = '23514';
  END IF;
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
      IF (TG_OP = 'INSERT' OR OLD.departamento_id IS DISTINCT FROM NEW.departamento_id)
        AND (NEW.inscricao_id IS NOT NULL OR NEW.convite_inscricao_id IS NOT NULL) THEN
        IF NEW.inscricao_id IS NOT NULL THEN
          SELECT i.equipe_id INTO atual FROM inscricoes.inscricoes i
            WHERE i.inscricao_id = NEW.inscricao_id;
        ELSIF NEW.convite_inscricao_id IS NOT NULL THEN
          SELECT CASE WHEN c.inscricao_id IS NOT NULL THEN i.equipe_id ELSE c.departamento_id END
            INTO atual FROM inscricoes.convites_inscricao c
            LEFT JOIN inscricoes.inscricoes i ON i.inscricao_id = c.inscricao_id
            WHERE c.convite_inscricao_id = NEW.convite_inscricao_id;
        END IF;
        IF atual IS DISTINCT FROM NEW.departamento_id THEN
          RAISE EXCEPTION 'A inscrição não pertence ao departamento da chamada.' USING ERRCODE = '23514';
        END IF;
      END IF;
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'O departamento da chamada deve pertencer à reunião.' USING ERRCODE = '23514';
END
$$;

DROP TRIGGER IF EXISTS participantes_reuniao_validar_departamento ON eventos.participantes_reuniao;
CREATE TRIGGER participantes_reuniao_validar_departamento
  BEFORE INSERT OR UPDATE OF departamento_id, reuniao_id ON eventos.participantes_reuniao
  FOR EACH ROW EXECUTE FUNCTION eventos.validar_departamento_atual_participante_reuniao();

REVOKE ALL ON FUNCTION eventos.validar_departamento_atual_participante_reuniao() FROM PUBLIC;

-- A saída da composição vigente não apaga a presença nem a observação.
-- Somente a sincronização auditada pode arquivar uma linha que contém evidências.
CREATE OR REPLACE FUNCTION eventos.preservar_evidencia_chamada()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE referencia TEXT;
BEGIN
  IF NEW.retirado_em IS NULL OR (NEW.presenca = 'NOT_MARKED' AND btrim(NEW.observacao,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') = '') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.presenca, NEW.observacao, NEW.marcado_em, NEW.marcado_por)
      IS NOT DISTINCT FROM (OLD.presenca, OLD.observacao, OLD.marcado_em, OLD.marcado_por) THEN
    IF NEW.retirado_em IS NOT DISTINCT FROM OLD.retirado_em THEN RETURN NEW; END IF;
    referencia := current_setting('fac.meeting_roster_sync', true);
    IF OLD.retirado_em IS NULL AND EXISTS (
      SELECT 1 FROM organizacoes.auditoria a
      JOIN eventos.reunioes r ON r.reuniao_id::text = a.entidade_id AND r.organizacao_id = a.organizacao_id
      WHERE a.auditoria_id::text = referencia AND a.entidade_id = NEW.reuniao_id::text
        AND a.acao = 'MEETING_ROSTER_SYNCHRONIZED' AND r.situacao = 'OPEN'
        AND a.detalhes->'excluded' @> jsonb_build_array(NEW.participante_reuniao_id::text)
    ) THEN RETURN NEW; END IF;
  END IF;
  RAISE EXCEPTION 'Presenças e observações registradas devem ser preservadas.' USING ERRCODE = '23514';
END
$$;
ALTER TABLE eventos.participantes_reuniao DROP CONSTRAINT IF EXISTS participantes_reuniao_preservar_evidencia;
DROP TRIGGER IF EXISTS participantes_reuniao_preservar_evidencia ON eventos.participantes_reuniao;
CREATE TRIGGER participantes_reuniao_preservar_evidencia BEFORE INSERT OR UPDATE ON eventos.participantes_reuniao
  FOR EACH ROW EXECUTE FUNCTION eventos.preservar_evidencia_chamada();
REVOKE ALL ON FUNCTION eventos.preservar_evidencia_chamada() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION eventos.validar_departamento_atual_participante_reuniao() FROM anon;
    REVOKE ALL ON FUNCTION eventos.preservar_evidencia_chamada() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION eventos.validar_departamento_atual_participante_reuniao() FROM authenticated;
    REVOKE ALL ON FUNCTION eventos.preservar_evidencia_chamada() FROM authenticated;
  END IF;
END
$$;
COMMIT;
