-- Aplicar depois do SQL 24. Estrutura aditiva; nenhum cadastro ou aceite é fabricado.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS inscricoes.convites_inscricao (
  convite_inscricao_id UUID NOT NULL CONSTRAINT convites_inscricao_pkey PRIMARY KEY,
  organizacao_id UUID NOT NULL REFERENCES organizacoes.organizacoes(organizacao_id) ON DELETE RESTRICT,
  campanha_id UUID NOT NULL REFERENCES eventos.campanhas(campanha_id) ON DELETE RESTRICT,
  rascunho_id UUID NOT NULL UNIQUE REFERENCES inscricoes.rascunhos(rascunho_id) ON DELETE RESTRICT,
  nome TEXT NOT NULL CHECK (char_length(btrim(nome)) BETWEEN 2 AND 180),
  telefone TEXT CHECK (telefone IS NULL OR telefone ~ '^[0-9]{10,13}$'),
  departamento_id UUID REFERENCES eventos.equipes(equipe_id) ON DELETE RESTRICT,
  equipe_campista_id UUID REFERENCES eventos.equipes_campistas(equipe_campista_id) ON DELETE RESTRICT,
  hash_token TEXT NOT NULL UNIQUE CHECK (hash_token ~ '^[0-9a-f]{64}$'),
  versao_link INTEGER NOT NULL DEFAULT 0 CHECK (versao_link>=0),
  expira_em TIMESTAMPTZ(3) NOT NULL CHECK (isfinite(expira_em)),
  aberto_em TIMESTAMPTZ(3),
  revogado_em TIMESTAMPTZ(3),
  concluido_em TIMESTAMPTZ(3),
  revisao INTEGER NOT NULL DEFAULT 0 CHECK (revisao>=0),
  criado_por UUID NOT NULL REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  inscricao_id UUID UNIQUE REFERENCES inscricoes.inscricoes(inscricao_id) ON DELETE RESTRICT,
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT convites_inscricao_destino_check CHECK ((departamento_id IS NOT NULL) <> (equipe_campista_id IS NOT NULL)),
  CONSTRAINT convites_inscricao_conclusao_check CHECK ((concluido_em IS NULL) = (inscricao_id IS NULL)),
  CONSTRAINT convites_inscricao_revogacao_check CHECK (revogado_em IS NULL OR concluido_em IS NULL)
);
CREATE INDEX IF NOT EXISTS convites_inscricao_destino_data_idx ON inscricoes.convites_inscricao(organizacao_id,campanha_id,criado_em);
CREATE INDEX IF NOT EXISTS convites_inscricao_departamento_idx ON inscricoes.convites_inscricao(departamento_id);
CREATE INDEX IF NOT EXISTS convites_inscricao_equipe_idx ON inscricoes.convites_inscricao(equipe_campista_id);
CREATE INDEX IF NOT EXISTS convites_inscricao_autor_idx ON inscricoes.convites_inscricao(criado_por);

-- Native forms still require a draft; imports still preserve their source evidence.
ALTER TABLE inscricoes.inscricoes DROP CONSTRAINT IF EXISTS inscricoes_origem_rascunho_check;
ALTER TABLE inscricoes.inscricoes ADD CONSTRAINT inscricoes_origem_rascunho_check CHECK (
  (origem IN ('PUBLIC_FORM','ADMIN_INVITE') AND rascunho_id IS NOT NULL)
  OR (origem='IMPORT' AND rascunho_id IS NULL AND dados_importacao IS NOT NULL)
);

CREATE OR REPLACE FUNCTION inscricoes.validar_convite_inscricao()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE destino RECORD;
BEGIN
  IF TG_OP='UPDATE' AND (OLD.organizacao_id,OLD.campanha_id,OLD.rascunho_id,OLD.criado_por,OLD.criado_em)
    IS DISTINCT FROM (NEW.organizacao_id,NEW.campanha_id,NEW.rascunho_id,NEW.criado_por,NEW.criado_em) THEN
    RAISE EXCEPTION 'A origem do convite de inscrição não pode ser alterada.' USING ERRCODE='23514';
  END IF;
  IF TG_OP='UPDATE' AND OLD.concluido_em IS NOT NULL AND
    (OLD.inscricao_id,OLD.concluido_em,OLD.departamento_id,OLD.equipe_campista_id,OLD.hash_token,OLD.expira_em,OLD.revogado_em)
    IS DISTINCT FROM (NEW.inscricao_id,NEW.concluido_em,NEW.departamento_id,NEW.equipe_campista_id,NEW.hash_token,NEW.expira_em,NEW.revogado_em) THEN
    RAISE EXCEPTION 'Um convite concluído deve ser corrigido pela inscrição.' USING ERRCODE='23514';
  END IF;
  SELECT c.publico,c.evento_id,e.organizacao_id INTO destino FROM eventos.campanhas c
    JOIN eventos.eventos e ON e.evento_id=c.evento_id WHERE c.campanha_id=NEW.campanha_id;
  IF destino.organizacao_id IS DISTINCT FROM NEW.organizacao_id OR NOT EXISTS (
    SELECT 1 FROM inscricoes.rascunhos r JOIN inscricoes.versoes_ficha f ON f.versao_ficha_id=r.versao_ficha_id
    WHERE r.rascunho_id=NEW.rascunho_id AND r.campanha_id=NEW.campanha_id AND f.campanha_id=NEW.campanha_id
      AND f.publicada_em IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Convite, rascunho e organização incompatíveis.' USING ERRCODE='23514';
  END IF;
  IF NOT ((destino.publico::text='SERVO' AND NEW.equipe_campista_id IS NULL AND EXISTS (
      SELECT 1 FROM eventos.equipes d WHERE d.equipe_id=NEW.departamento_id AND d.evento_id=destino.evento_id))
    OR (destino.publico::text='CAMPISTA' AND NEW.departamento_id IS NULL AND EXISTS (
      SELECT 1 FROM eventos.equipes_campistas t WHERE t.equipe_campista_id=NEW.equipe_campista_id AND t.campanha_id=NEW.campanha_id))) THEN
    RAISE EXCEPTION 'O destino do convite não pertence à campanha.' USING ERRCODE='23514';
  END IF;
  IF NEW.inscricao_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM inscricoes.inscricoes r WHERE r.inscricao_id=NEW.inscricao_id AND r.campanha_id=NEW.campanha_id
      AND r.rascunho_id=NEW.rascunho_id AND r.origem='ADMIN_INVITE'
  ) THEN
    RAISE EXCEPTION 'A inscrição não corresponde ao convite.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS convites_inscricao_validar_escopo ON inscricoes.convites_inscricao;
CREATE TRIGGER convites_inscricao_validar_escopo BEFORE INSERT OR UPDATE ON inscricoes.convites_inscricao
  FOR EACH ROW EXECUTE FUNCTION inscricoes.validar_convite_inscricao();

ALTER TABLE inscricoes.convites_inscricao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON inscricoes.convites_inscricao FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN
    REVOKE ALL ON inscricoes.convites_inscricao FROM anon;
  END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    REVOKE ALL ON inscricoes.convites_inscricao FROM authenticated;
  END IF;
END $$;
REVOKE ALL ON FUNCTION inscricoes.validar_convite_inscricao() FROM PUBLIC;
COMMIT;
