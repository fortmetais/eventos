-- Estrutura aditiva: reuniões internas e chamada, sem modificar inscrições ou cargos.
-- Aplicar depois do SQL 23 e antes de habilitar MEETINGS_ENABLED.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS eventos.reunioes (
  reuniao_id UUID NOT NULL CONSTRAINT reunioes_pk PRIMARY KEY,
  organizacao_id UUID NOT NULL CONSTRAINT reunioes_organizacao_fk REFERENCES organizacoes.organizacoes(organizacao_id) ON DELETE RESTRICT,
  evento_id UUID NOT NULL CONSTRAINT reunioes_evento_fk REFERENCES eventos.eventos(evento_id) ON DELETE RESTRICT,
  tipo_grupo TEXT NOT NULL CHECK (tipo_grupo IN ('DEPARTMENT','CAMPER_TEAM','COORDINATORS')),
  departamento_id UUID CONSTRAINT reunioes_departamento_fk REFERENCES eventos.equipes(equipe_id) ON DELETE RESTRICT,
  equipe_campista_id UUID CONSTRAINT reunioes_equipe_campista_fk REFERENCES eventos.equipes_campistas(equipe_campista_id) ON DELETE RESTRICT,
  titulo TEXT NOT NULL CHECK (char_length(btrim(titulo)) BETWEEN 1 AND 180),
  inicio_em TIMESTAMPTZ(3) NOT NULL CHECK (isfinite(inicio_em)),
  fuso_horario TEXT NOT NULL DEFAULT 'America/Sao_Paulo' CHECK (fuso_horario='America/Sao_Paulo'),
  observacao TEXT NOT NULL DEFAULT '' CHECK (char_length(observacao)<=5000),
  situacao TEXT NOT NULL DEFAULT 'OPEN' CHECK (situacao IN ('OPEN','COMPLETED','CANCELLED')),
  revisao INTEGER NOT NULL DEFAULT 0 CHECK (revisao>=0),
  criado_por UUID NOT NULL CONSTRAINT reunioes_criador_fk REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  atualizado_por UUID NOT NULL CONSTRAINT reunioes_atualizador_fk REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT reunioes_tipo_destino CHECK (
    (tipo_grupo='DEPARTMENT' AND departamento_id IS NOT NULL AND equipe_campista_id IS NULL) OR
    (tipo_grupo='CAMPER_TEAM' AND departamento_id IS NULL AND equipe_campista_id IS NOT NULL) OR
    (tipo_grupo='COORDINATORS' AND departamento_id IS NULL AND equipe_campista_id IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS reunioes_organizacao_evento_data_idx ON eventos.reunioes(organizacao_id,evento_id,inicio_em);
CREATE INDEX IF NOT EXISTS reunioes_evento_situacao_data_idx ON eventos.reunioes(evento_id,situacao,inicio_em);
CREATE INDEX IF NOT EXISTS reunioes_departamento_data_idx ON eventos.reunioes(departamento_id,inicio_em);
CREATE INDEX IF NOT EXISTS reunioes_equipe_campista_data_idx ON eventos.reunioes(equipe_campista_id,inicio_em);
CREATE INDEX IF NOT EXISTS reunioes_criador_idx ON eventos.reunioes(criado_por);
CREATE INDEX IF NOT EXISTS reunioes_atualizador_idx ON eventos.reunioes(atualizado_por);

CREATE TABLE IF NOT EXISTS eventos.participantes_reuniao (
  participante_reuniao_id UUID NOT NULL CONSTRAINT participantes_reuniao_pk PRIMARY KEY,
  reuniao_id UUID NOT NULL CONSTRAINT participantes_reuniao_reuniao_fk REFERENCES eventos.reunioes(reuniao_id) ON DELETE RESTRICT,
  identidade_chave TEXT NOT NULL,
  pessoa_id UUID CONSTRAINT participantes_reuniao_pessoa_fk REFERENCES pessoas.pessoas(pessoa_id) ON DELETE RESTRICT,
  inscricao_id UUID CONSTRAINT participantes_reuniao_inscricao_fk REFERENCES inscricoes.inscricoes(inscricao_id) ON DELETE RESTRICT,
  conta_id UUID CONSTRAINT participantes_reuniao_conta_fk REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  nome_original TEXT NOT NULL CHECK (char_length(btrim(nome_original))>0),
  protocolo_original TEXT,
  grupo_original TEXT,
  presenca TEXT NOT NULL DEFAULT 'NOT_MARKED' CHECK (presenca IN ('NOT_MARKED','PRESENT','ABSENT')),
  observacao TEXT NOT NULL DEFAULT '' CHECK (char_length(observacao)<=5000),
  revisao INTEGER NOT NULL DEFAULT 0 CHECK (revisao>=0),
  marcado_por UUID CONSTRAINT participantes_reuniao_autor_fk REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  marcado_em TIMESTAMPTZ(3),
  retirado_em TIMESTAMPTZ(3),
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT participantes_reuniao_identidade_uk UNIQUE (reuniao_id,identidade_chave),
  CONSTRAINT participantes_reuniao_origem CHECK (pessoa_id IS NOT NULL OR conta_id IS NOT NULL),
  CONSTRAINT participantes_reuniao_identidade CHECK (
    (pessoa_id IS NOT NULL AND identidade_chave='person:'||pessoa_id::text) OR
    (pessoa_id IS NULL AND conta_id IS NOT NULL AND identidade_chave='account:'||conta_id::text)
  ),
  CONSTRAINT participantes_reuniao_marcacao CHECK (
    (presenca='NOT_MARKED' AND marcado_por IS NULL AND marcado_em IS NULL) OR
    (presenca<>'NOT_MARKED' AND marcado_por IS NOT NULL AND marcado_em IS NOT NULL)
  ),
  CONSTRAINT participantes_reuniao_preservar_evidencia CHECK (
    retirado_em IS NULL OR (presenca='NOT_MARKED' AND btrim(observacao,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')='')
  )
);
CREATE INDEX IF NOT EXISTS participantes_reuniao_chamada_idx ON eventos.participantes_reuniao(reuniao_id,retirado_em,presenca);
CREATE INDEX IF NOT EXISTS participantes_reuniao_pessoa_idx ON eventos.participantes_reuniao(pessoa_id);
CREATE INDEX IF NOT EXISTS participantes_reuniao_inscricao_idx ON eventos.participantes_reuniao(inscricao_id);
CREATE INDEX IF NOT EXISTS participantes_reuniao_conta_idx ON eventos.participantes_reuniao(conta_id);
CREATE INDEX IF NOT EXISTS participantes_reuniao_autor_idx ON eventos.participantes_reuniao(marcado_por);

CREATE OR REPLACE FUNCTION eventos.validar_escopo_reuniao()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP='UPDATE' AND (OLD.organizacao_id,OLD.evento_id,OLD.tipo_grupo,OLD.departamento_id,OLD.equipe_campista_id)
      IS DISTINCT FROM (NEW.organizacao_id,NEW.evento_id,NEW.tipo_grupo,NEW.departamento_id,NEW.equipe_campista_id) THEN
    RAISE EXCEPTION 'O grupo e o evento da reunião não podem ser alterados.' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM eventos.eventos e WHERE e.evento_id=NEW.evento_id AND e.organizacao_id=NEW.organizacao_id) THEN
    RAISE EXCEPTION 'Reunião e organização incompatíveis.' USING ERRCODE='23514';
  END IF;
  IF NEW.departamento_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM eventos.equipes d WHERE d.equipe_id=NEW.departamento_id AND d.evento_id=NEW.evento_id
  ) THEN
    RAISE EXCEPTION 'O departamento não pertence ao evento da reunião.' USING ERRCODE='23514';
  END IF;
  IF NEW.equipe_campista_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM eventos.equipes_campistas t JOIN eventos.campanhas c ON c.campanha_id=t.campanha_id
    WHERE t.equipe_campista_id=NEW.equipe_campista_id AND c.evento_id=NEW.evento_id AND c.publico='CAMPISTA'
  ) THEN
    RAISE EXCEPTION 'A equipe não pertence ao evento da reunião.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS reunioes_validar_escopo ON eventos.reunioes;
CREATE TRIGGER reunioes_validar_escopo BEFORE INSERT OR UPDATE OF organizacao_id,evento_id,tipo_grupo,departamento_id,equipe_campista_id
  ON eventos.reunioes FOR EACH ROW EXECUTE FUNCTION eventos.validar_escopo_reuniao();

CREATE OR REPLACE FUNCTION eventos.validar_participante_reuniao()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE org UUID; evento UUID;
BEGIN
  -- A fotografia histórica não passa a depender da equipe, conta ou situação futura da inscrição.
  IF TG_OP='UPDATE' AND (OLD.reuniao_id,OLD.identidade_chave,OLD.pessoa_id,OLD.inscricao_id,OLD.conta_id)
      IS NOT DISTINCT FROM (NEW.reuniao_id,NEW.identidade_chave,NEW.pessoa_id,NEW.inscricao_id,NEW.conta_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' THEN
    RAISE EXCEPTION 'A identidade histórica do participante não pode ser alterada.' USING ERRCODE='23514';
  END IF;
  SELECT r.organizacao_id,r.evento_id INTO org,evento FROM eventos.reunioes r WHERE r.reuniao_id=NEW.reuniao_id;
  IF NEW.pessoa_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM pessoas.pessoas p WHERE p.pessoa_id=NEW.pessoa_id AND p.organizacao_id=org
  ) THEN
    RAISE EXCEPTION 'O participante não pertence à organização da reunião.' USING ERRCODE='23514';
  END IF;
  IF NEW.inscricao_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM inscricoes.inscricoes i JOIN eventos.campanhas c ON c.campanha_id=i.campanha_id
    WHERE i.inscricao_id=NEW.inscricao_id AND i.pessoa_id=NEW.pessoa_id AND c.evento_id=evento
      AND (NEW.conta_id IS NULL OR i.conta_id=NEW.conta_id)
  ) THEN
    RAISE EXCEPTION 'A inscrição não pertence ao participante e ao evento da reunião.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS participantes_reuniao_validar_origem ON eventos.participantes_reuniao;
CREATE TRIGGER participantes_reuniao_validar_origem BEFORE INSERT OR UPDATE OF reuniao_id,identidade_chave,pessoa_id,inscricao_id,conta_id
  ON eventos.participantes_reuniao FOR EACH ROW EXECUTE FUNCTION eventos.validar_participante_reuniao();

ALTER TABLE eventos.reunioes ENABLE ROW LEVEL SECURITY;
ALTER TABLE eventos.participantes_reuniao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON eventos.reunioes,eventos.participantes_reuniao FROM PUBLIC;
REVOKE ALL ON FUNCTION eventos.validar_escopo_reuniao(),eventos.validar_participante_reuniao() FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON eventos.reunioes,eventos.participantes_reuniao FROM anon;
    REVOKE ALL ON FUNCTION eventos.validar_escopo_reuniao(),eventos.validar_participante_reuniao() FROM anon;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON eventos.reunioes,eventos.participantes_reuniao FROM authenticated;
    REVOKE ALL ON FUNCTION eventos.validar_escopo_reuniao(),eventos.validar_participante_reuniao() FROM authenticated;
  END IF;
END $$;
COMMENT ON TABLE eventos.reunioes IS 'Reuniões internas por evento e grupo. Acesso somente pela API autorizada; presença independente da inscrição e do convite do evento.';
COMMENT ON TABLE eventos.participantes_reuniao IS 'Fotografia histórica mínima e chamada. Conta ausente não impede presença nem concede acesso. Não armazenar saúde, tokens ou links pessoais.';
COMMIT;
