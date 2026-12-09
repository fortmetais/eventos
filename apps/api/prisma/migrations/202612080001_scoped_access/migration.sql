-- Estrutura aditiva. Não cria contas, concede cargos ou modifica campanhas.
-- Aplicar após a etapa 22 e antes de habilitar SCOPED_ACCESS_ENABLED.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS acesso.revisoes_permissoes_conta (
  conta_id UUID NOT NULL CONSTRAINT revisoes_permissoes_conta_pk PRIMARY KEY REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  revisao INTEGER NOT NULL DEFAULT 0 CHECK(revisao >= 0)
);
CREATE TABLE IF NOT EXISTS organizacoes.configuracoes_acesso_evento (
  evento_id UUID NOT NULL CONSTRAINT configuracoes_acesso_evento_pk PRIMARY KEY REFERENCES eventos.eventos(evento_id) ON DELETE RESTRICT,
  departamento_anjos_id UUID REFERENCES eventos.equipes(equipe_id) ON DELETE RESTRICT,
  revisao INTEGER NOT NULL DEFAULT 0 CHECK(revisao >= 0),
  atualizado_por UUID REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  atualizado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
ALTER TABLE organizacoes.configuracoes_acesso_evento ADD COLUMN IF NOT EXISTS revisao INTEGER NOT NULL DEFAULT 0 CHECK(revisao >= 0);
CREATE INDEX IF NOT EXISTS configuracoes_acesso_evento_anjos_idx ON organizacoes.configuracoes_acesso_evento(departamento_anjos_id);
CREATE INDEX IF NOT EXISTS configuracoes_acesso_evento_autor_idx ON organizacoes.configuracoes_acesso_evento(atualizado_por);

CREATE TABLE IF NOT EXISTS organizacoes.concessoes_evento (
  concessao_id UUID NOT NULL CONSTRAINT concessoes_evento_pk PRIMARY KEY,
  organizacao_id UUID NOT NULL REFERENCES organizacoes.organizacoes(organizacao_id) ON DELETE RESTRICT,
  evento_id UUID NOT NULL REFERENCES eventos.eventos(evento_id) ON DELETE RESTRICT,
  conta_id UUID REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  inscricao_origem_id UUID REFERENCES inscricoes.inscricoes(inscricao_id) ON DELETE RESTRICT,
  cargo TEXT NOT NULL CHECK (cargo IN ('GENERAL_COORDINATOR','DEPARTMENT_COORDINATOR','TEAM_COORDINATOR')),
  situacao TEXT NOT NULL DEFAULT 'PENDING_ACCOUNT' CHECK (situacao IN ('PENDING_ACCOUNT','ACTIVE','SUSPENDED','REVOKED')),
  departamento_id UUID REFERENCES eventos.equipes(equipe_id) ON DELETE RESTRICT,
  equipe_campista_id UUID REFERENCES eventos.equipes_campistas(equipe_campista_id) ON DELETE RESTRICT,
  sujeito_chave TEXT NOT NULL,
  escopo_chave TEXT NOT NULL,
  revisao INTEGER NOT NULL DEFAULT 0 CHECK (revisao >= 0),
  criado_por UUID NOT NULL REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  atualizado_por UUID NOT NULL REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  revogado_em TIMESTAMPTZ(3),
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT concessoes_evento_sujeito_escopo_uk UNIQUE (sujeito_chave, evento_id, escopo_chave),
  CONSTRAINT concessoes_evento_destino CHECK (conta_id IS NOT NULL OR inscricao_origem_id IS NOT NULL),
  CONSTRAINT concessoes_evento_ativa_conta CHECK (situacao <> 'ACTIVE' OR conta_id IS NOT NULL),
  CONSTRAINT concessoes_evento_pendente_conta CHECK (situacao <> 'PENDING_ACCOUNT' OR conta_id IS NULL),
  CONSTRAINT concessoes_evento_tipo_escopo CHECK (
    (cargo='GENERAL_COORDINATOR' AND departamento_id IS NULL AND equipe_campista_id IS NULL) OR
    (cargo='DEPARTMENT_COORDINATOR' AND departamento_id IS NOT NULL AND equipe_campista_id IS NULL AND inscricao_origem_id IS NOT NULL) OR
    (cargo='TEAM_COORDINATOR' AND departamento_id IS NULL AND equipe_campista_id IS NOT NULL AND inscricao_origem_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS concessoes_evento_conta_situacao_idx ON organizacoes.concessoes_evento(conta_id,situacao);
CREATE INDEX IF NOT EXISTS concessoes_evento_organizacao_evento_idx ON organizacoes.concessoes_evento(organizacao_id,evento_id,situacao);
CREATE INDEX IF NOT EXISTS concessoes_evento_inscricao_origem_idx ON organizacoes.concessoes_evento(inscricao_origem_id);
CREATE INDEX IF NOT EXISTS concessoes_evento_departamento_idx ON organizacoes.concessoes_evento(departamento_id);
CREATE INDEX IF NOT EXISTS concessoes_evento_equipe_campista_idx ON organizacoes.concessoes_evento(equipe_campista_id);
CREATE INDEX IF NOT EXISTS concessoes_evento_evento_idx ON organizacoes.concessoes_evento(evento_id);
CREATE INDEX IF NOT EXISTS concessoes_evento_criador_idx ON organizacoes.concessoes_evento(criado_por);
CREATE INDEX IF NOT EXISTS concessoes_evento_atualizador_idx ON organizacoes.concessoes_evento(atualizado_por);

CREATE TABLE IF NOT EXISTS acesso.historico_permissoes (
  historico_id UUID NOT NULL CONSTRAINT historico_permissoes_pk PRIMARY KEY,
  organizacao_id UUID REFERENCES organizacoes.organizacoes(organizacao_id) ON DELETE RESTRICT,
  evento_id UUID REFERENCES eventos.eventos(evento_id) ON DELETE RESTRICT,
  concessao_id UUID REFERENCES organizacoes.concessoes_evento(concessao_id) ON DELETE RESTRICT,
  autor_id UUID REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  conta_destino_id UUID REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  inscricao_origem_id UUID REFERENCES inscricoes.inscricoes(inscricao_id) ON DELETE RESTRICT,
  acao TEXT NOT NULL,
  origem TEXT NOT NULL DEFAULT 'USER' CHECK (origem IN ('USER','SYSTEM')),
  antes JSONB,
  depois JSONB,
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT historico_permissoes_autor CHECK (origem='SYSTEM' OR autor_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS historico_permissoes_escopo_data_idx ON acesso.historico_permissoes(organizacao_id,evento_id,criado_em);
CREATE INDEX IF NOT EXISTS historico_permissoes_concessao_data_idx ON acesso.historico_permissoes(concessao_id,criado_em);
CREATE INDEX IF NOT EXISTS historico_permissoes_conta_data_idx ON acesso.historico_permissoes(conta_destino_id,criado_em);
CREATE INDEX IF NOT EXISTS historico_permissoes_evento_idx ON acesso.historico_permissoes(evento_id);
CREATE INDEX IF NOT EXISTS historico_permissoes_autor_idx ON acesso.historico_permissoes(autor_id);
CREATE INDEX IF NOT EXISTS historico_permissoes_inscricao_idx ON acesso.historico_permissoes(inscricao_origem_id);

CREATE OR REPLACE FUNCTION organizacoes.validar_concessao_evento()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE org UUID; origem RECORD; anjos UUID; chave TEXT;
BEGIN
  SELECT e.organizacao_id,s.departamento_anjos_id INTO org,anjos FROM eventos.eventos e
    LEFT JOIN organizacoes.configuracoes_acesso_evento s ON s.evento_id=e.evento_id WHERE e.evento_id=NEW.evento_id;
  IF org IS DISTINCT FROM NEW.organizacao_id THEN RAISE EXCEPTION 'Evento e organização incompatíveis.' USING ERRCODE='23514'; END IF;
  chave := CASE NEW.cargo WHEN 'GENERAL_COORDINATOR' THEN 'GENERAL:'||NEW.evento_id::text
    WHEN 'DEPARTMENT_COORDINATOR' THEN 'DEPARTMENT:'||NEW.departamento_id::text
    ELSE 'TEAM:'||NEW.equipe_campista_id::text END;
  IF NEW.escopo_chave IS DISTINCT FROM chave OR NEW.sujeito_chave IS DISTINCT FROM
    (CASE WHEN NEW.conta_id IS NOT NULL THEN 'account:'||NEW.conta_id::text ELSE 'registration:'||NEW.inscricao_origem_id::text END) THEN
    RAISE EXCEPTION 'Chave de concessão incompatível.' USING ERRCODE='23514';
  END IF;
  IF NEW.departamento_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM eventos.equipes d WHERE d.equipe_id=NEW.departamento_id AND d.evento_id=NEW.evento_id) THEN
    RAISE EXCEPTION 'Departamento de outro evento.' USING ERRCODE='23514';
  END IF;
  IF NEW.equipe_campista_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM eventos.equipes_campistas t JOIN eventos.campanhas c ON c.campanha_id=t.campanha_id WHERE t.equipe_campista_id=NEW.equipe_campista_id AND c.evento_id=NEW.evento_id AND c.publico::text='CAMPISTA') THEN
    RAISE EXCEPTION 'Equipe de outro evento.' USING ERRCODE='23514';
  END IF;
  IF NEW.inscricao_origem_id IS NOT NULL THEN
    SELECT r.conta_id,r.equipe_id,r.situacao,c.evento_id,c.publico INTO origem
      FROM inscricoes.inscricoes r JOIN eventos.campanhas c ON c.campanha_id=r.campanha_id WHERE r.inscricao_id=NEW.inscricao_origem_id;
    IF NEW.situacao IN ('ACTIVE','PENDING_ACCOUNT') THEN
      IF origem.evento_id IS DISTINCT FROM NEW.evento_id THEN RAISE EXCEPTION 'Inscrição de outro evento.' USING ERRCODE='23514'; END IF;
      IF NEW.conta_id IS NOT NULL AND origem.conta_id IS DISTINCT FROM NEW.conta_id THEN RAISE EXCEPTION 'A conta não corresponde à inscrição.' USING ERRCODE='23514'; END IF;
      IF NEW.cargo <> 'GENERAL_COORDINATOR' AND (origem.publico::text <> 'SERVO' OR origem.situacao::text IN ('RECUSADA','CANCELADA') OR origem.equipe_id IS NULL) THEN
        RAISE EXCEPTION 'A coordenação exige inscrição ativa de servo alocado.' USING ERRCODE='23514';
      END IF;
      IF NEW.cargo='DEPARTMENT_COORDINATOR' AND origem.equipe_id IS DISTINCT FROM NEW.departamento_id THEN RAISE EXCEPTION 'Servo de outro departamento.' USING ERRCODE='23514'; END IF;
      IF NEW.cargo='TEAM_COORDINATOR' AND (anjos IS NULL OR origem.equipe_id IS DISTINCT FROM anjos) THEN RAISE EXCEPTION 'O coordenador da equipe deve ser servo de ANJOS.' USING ERRCODE='23514'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS concessoes_evento_integridade ON organizacoes.concessoes_evento;
CREATE TRIGGER concessoes_evento_integridade BEFORE INSERT OR UPDATE ON organizacoes.concessoes_evento FOR EACH ROW EXECUTE FUNCTION organizacoes.validar_concessao_evento();

CREATE OR REPLACE FUNCTION organizacoes.suspender_concessoes_da_inscricao()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  WITH anteriores AS (
    SELECT g.concessao_id,g.situacao AS situacao_anterior,g.revisao AS revisao_anterior
    FROM organizacoes.concessoes_evento g
    WHERE g.inscricao_origem_id=NEW.inscricao_id AND g.situacao IN ('ACTIVE','PENDING_ACCOUNT') AND (
      (g.conta_id IS NOT NULL AND g.conta_id IS DISTINCT FROM NEW.conta_id) OR
      NOT EXISTS(SELECT 1 FROM eventos.campanhas c WHERE c.campanha_id=NEW.campanha_id AND c.evento_id=g.evento_id) OR
      (g.cargo<>'GENERAL_COORDINATOR' AND (NEW.situacao::text IN ('RECUSADA','CANCELADA') OR NEW.equipe_id IS NULL OR
        NOT EXISTS(SELECT 1 FROM eventos.campanhas c WHERE c.campanha_id=NEW.campanha_id AND c.publico::text='SERVO') OR
        (g.cargo='DEPARTMENT_COORDINATOR' AND g.departamento_id IS DISTINCT FROM NEW.equipe_id) OR
        (g.cargo='TEAM_COORDINATOR' AND NOT EXISTS(SELECT 1 FROM organizacoes.configuracoes_acesso_evento s WHERE s.evento_id=g.evento_id AND s.departamento_anjos_id=NEW.equipe_id))))
    ) FOR UPDATE OF g
  ), suspensas AS (
    UPDATE organizacoes.concessoes_evento g SET situacao='SUSPENDED',revisao=g.revisao+1,atualizado_em=now()
    FROM anteriores a WHERE g.concessao_id=a.concessao_id
    RETURNING g.*,a.situacao_anterior,a.revisao_anterior
  ) INSERT INTO acesso.historico_permissoes(historico_id,organizacao_id,evento_id,concessao_id,conta_destino_id,inscricao_origem_id,acao,origem,antes,depois)
    SELECT (md5(random()::text||clock_timestamp()::text||concessao_id::text))::uuid,organizacao_id,evento_id,concessao_id,conta_id,inscricao_origem_id,'GRANT_SOURCE_SUSPENDED','SYSTEM',
      jsonb_build_object('status',situacao_anterior,'revision',revisao_anterior),jsonb_build_object('status','SUSPENDED','revision',revisao) FROM suspensas;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS inscricoes_suspender_concessoes ON inscricoes.inscricoes;
CREATE TRIGGER inscricoes_suspender_concessoes AFTER UPDATE OF conta_id,equipe_id,situacao,campanha_id ON inscricoes.inscricoes FOR EACH ROW EXECUTE FUNCTION organizacoes.suspender_concessoes_da_inscricao();

CREATE OR REPLACE FUNCTION eventos.validar_departamento_anjos()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.departamento_anjos_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM eventos.equipes d WHERE d.equipe_id=NEW.departamento_anjos_id AND d.evento_id=NEW.evento_id) THEN
    RAISE EXCEPTION 'ANJOS deve ser um departamento deste evento.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS eventos_departamento_anjos_integridade ON organizacoes.configuracoes_acesso_evento;
CREATE TRIGGER eventos_departamento_anjos_integridade BEFORE INSERT OR UPDATE OF departamento_anjos_id ON organizacoes.configuracoes_acesso_evento FOR EACH ROW EXECUTE FUNCTION eventos.validar_departamento_anjos();

CREATE OR REPLACE FUNCTION eventos.suspender_concessoes_anjos()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.departamento_anjos_id IS DISTINCT FROM NEW.departamento_anjos_id THEN
    WITH anteriores AS (SELECT g.concessao_id,g.situacao AS situacao_anterior,g.revisao AS revisao_anterior
      FROM organizacoes.concessoes_evento g WHERE g.evento_id=NEW.evento_id AND g.cargo='TEAM_COORDINATOR' AND g.situacao IN ('ACTIVE','PENDING_ACCOUNT') FOR UPDATE OF g),
    suspensas AS (UPDATE organizacoes.concessoes_evento g SET situacao='SUSPENDED',revisao=g.revisao+1,atualizado_em=now()
      FROM anteriores a WHERE g.concessao_id=a.concessao_id RETURNING g.*,a.situacao_anterior,a.revisao_anterior)
    INSERT INTO acesso.historico_permissoes(historico_id,organizacao_id,evento_id,concessao_id,conta_destino_id,inscricao_origem_id,acao,origem,antes,depois)
      SELECT (md5(random()::text||clock_timestamp()::text||concessao_id::text))::uuid,organizacao_id,evento_id,concessao_id,conta_id,inscricao_origem_id,'GRANT_SOURCE_SUSPENDED','SYSTEM',jsonb_build_object('status',situacao_anterior,'revision',revisao_anterior),jsonb_build_object('status','SUSPENDED','revision',revisao) FROM suspensas;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS eventos_suspender_concessoes_anjos ON organizacoes.configuracoes_acesso_evento;
CREATE TRIGGER eventos_suspender_concessoes_anjos AFTER UPDATE OF departamento_anjos_id ON organizacoes.configuracoes_acesso_evento FOR EACH ROW EXECUTE FUNCTION eventos.suspender_concessoes_anjos();

CREATE OR REPLACE FUNCTION organizacoes.suspender_concessoes_do_membro()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF OLD.ativo AND NOT NEW.ativo THEN
    WITH anteriores AS (SELECT g.concessao_id,g.situacao AS situacao_anterior,g.revisao AS revisao_anterior
      FROM organizacoes.concessoes_evento g WHERE g.organizacao_id=NEW.organizacao_id
        AND (g.conta_id=NEW.conta_id OR EXISTS(SELECT 1 FROM inscricoes.inscricoes r WHERE r.inscricao_id=g.inscricao_origem_id AND r.conta_id=NEW.conta_id))
        AND g.situacao IN ('ACTIVE','PENDING_ACCOUNT') FOR UPDATE OF g),
    suspensas AS (UPDATE organizacoes.concessoes_evento g SET situacao='SUSPENDED',revisao=g.revisao+1,atualizado_em=now()
      FROM anteriores a WHERE g.concessao_id=a.concessao_id RETURNING g.*,a.situacao_anterior,a.revisao_anterior)
    INSERT INTO acesso.historico_permissoes(historico_id,organizacao_id,evento_id,concessao_id,conta_destino_id,inscricao_origem_id,acao,origem,antes,depois)
      SELECT (md5(random()::text||clock_timestamp()::text||concessao_id::text))::uuid,organizacao_id,evento_id,concessao_id,conta_id,inscricao_origem_id,'GRANT_MEMBERSHIP_SUSPENDED','SYSTEM',jsonb_build_object('status',situacao_anterior,'revision',revisao_anterior),jsonb_build_object('status','SUSPENDED','revision',revisao) FROM suspensas;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS membros_suspender_concessoes ON organizacoes.membros;
CREATE TRIGGER membros_suspender_concessoes AFTER UPDATE OF ativo ON organizacoes.membros FOR EACH ROW EXECUTE FUNCTION organizacoes.suspender_concessoes_do_membro();

ALTER TABLE organizacoes.concessoes_evento ENABLE ROW LEVEL SECURITY;
ALTER TABLE acesso.historico_permissoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizacoes.configuracoes_acesso_evento ENABLE ROW LEVEL SECURITY;
ALTER TABLE acesso.revisoes_permissoes_conta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON organizacoes.concessoes_evento, acesso.historico_permissoes, organizacoes.configuracoes_acesso_evento, acesso.revisoes_permissoes_conta FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN REVOKE ALL ON organizacoes.concessoes_evento,acesso.historico_permissoes,organizacoes.configuracoes_acesso_evento,acesso.revisoes_permissoes_conta FROM anon; END IF;
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN REVOKE ALL ON organizacoes.concessoes_evento,acesso.historico_permissoes,organizacoes.configuracoes_acesso_evento,acesso.revisoes_permissoes_conta FROM authenticated; END IF;
END $$;
COMMENT ON TABLE organizacoes.concessoes_evento IS 'Cargos explícitos por evento e recurso. Reservas sem conta não concedem acesso; fonte inválida suspende o vínculo.';
COMMENT ON TABLE acesso.historico_permissoes IS 'Auditoria de permissões globais e locais. Não armazenar respostas, saúde, senhas, links ou tokens.';
COMMIT;
