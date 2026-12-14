BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE acesso.contas
  ADD COLUMN IF NOT EXISTS bloqueado_em timestamptz(3),
  ADD COLUMN IF NOT EXISTS motivo_bloqueio text,
  ADD COLUMN IF NOT EXISTS sessoes_validas_apos timestamptz(3),
  ADD COLUMN IF NOT EXISTS sincronizacao_auth_pendente boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS contas_administracao_idx
  ON acesso.contas (bloqueado_em, criado_em, conta_id);

CREATE TABLE IF NOT EXISTS acesso.configuracoes_plataforma (
  id text PRIMARY KEY DEFAULT 'platform' CHECK (id = 'platform'),
  nome text NOT NULL DEFAULT 'FAC',
  email_atendimento text NOT NULL DEFAULT '',
  telefone_atendimento text,
  revisao integer NOT NULL DEFAULT 0 CHECK (revisao >= 0),
  atualizado_em timestamptz(3) NOT NULL DEFAULT now()
);
INSERT INTO acesso.configuracoes_plataforma (id) VALUES ('platform') ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS acesso.tipos_evento_plataforma (
  id uuid PRIMARY KEY,
  nome text NOT NULL,
  descricao text,
  ativo boolean NOT NULL DEFAULT true,
  revisao integer NOT NULL DEFAULT 0 CHECK (revisao >= 0),
  criado_em timestamptz(3) NOT NULL DEFAULT now(),
  atualizado_em timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT tipos_evento_plataforma_nome_uk UNIQUE (nome)
);
CREATE INDEX IF NOT EXISTS tipos_evento_plataforma_ativos_idx
  ON acesso.tipos_evento_plataforma (ativo, nome);

CREATE TABLE IF NOT EXISTS acesso.modelos_mensagem_plataforma (
  id uuid PRIMARY KEY,
  nome text NOT NULL,
  publico eventos.publico_campanha NOT NULL,
  conteudo text NOT NULL CHECK (char_length(conteudo) BETWEEN 20 AND 5000),
  ativo boolean NOT NULL DEFAULT true,
  revisao integer NOT NULL DEFAULT 0 CHECK (revisao >= 0),
  criado_em timestamptz(3) NOT NULL DEFAULT now(),
  atualizado_em timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT modelos_mensagem_plataforma_nome_publico_uk UNIQUE (nome, publico)
);
CREATE INDEX IF NOT EXISTS modelos_mensagem_plataforma_ativos_idx
  ON acesso.modelos_mensagem_plataforma (ativo, publico, nome);

CREATE TABLE IF NOT EXISTS acesso.historico_plataforma (
  id uuid PRIMARY KEY,
  autor_id uuid NOT NULL REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  acao text NOT NULL,
  tipo_entidade text NOT NULL,
  entidade_id text NOT NULL,
  antes jsonb,
  depois jsonb,
  criado_em timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS historico_plataforma_data_idx ON acesso.historico_plataforma (criado_em, id);
CREATE INDEX IF NOT EXISTS historico_plataforma_autor_idx ON acesso.historico_plataforma (autor_id, criado_em);
CREATE INDEX IF NOT EXISTS auditoria_plataforma_data_idx ON organizacoes.auditoria (criado_em, auditoria_id);
CREATE INDEX IF NOT EXISTS historico_permissoes_plataforma_data_idx ON acesso.historico_permissoes (criado_em, historico_id);

ALTER TABLE acesso.configuracoes_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE acesso.tipos_evento_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE acesso.modelos_mensagem_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE acesso.historico_plataforma ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE acesso.configuracoes_plataforma, acesso.tipos_evento_plataforma, acesso.modelos_mensagem_plataforma, acesso.historico_plataforma FROM PUBLIC;

DO $$
DECLARE role_name text;
DECLARE table_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = role_name) THEN
      FOREACH table_name IN ARRAY ARRAY['configuracoes_plataforma', 'tipos_evento_plataforma', 'modelos_mensagem_plataforma', 'historico_plataforma'] LOOP
        EXECUTE format('REVOKE ALL ON TABLE acesso.%I FROM %I', table_name, role_name);
      END LOOP;
    END IF;
  END LOOP;
END $$;

COMMIT;
