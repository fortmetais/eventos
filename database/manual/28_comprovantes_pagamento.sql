-- Vínculo privado dos comprovantes anexados às inscrições.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

CREATE TABLE IF NOT EXISTS inscricoes.comprovantes_pagamento (
  comprovante_id UUID CONSTRAINT comprovantes_pagamento_pk PRIMARY KEY,
  inscricao_id UUID NOT NULL CONSTRAINT comprovantes_pagamento_inscricao_fk
    REFERENCES inscricoes.inscricoes(inscricao_id) ON DELETE RESTRICT,
  arquivo_id UUID NOT NULL CONSTRAINT comprovantes_pagamento_arquivo_uk UNIQUE
    CONSTRAINT comprovantes_pagamento_arquivo_fk REFERENCES arquivos.arquivos(arquivo_id) ON DELETE RESTRICT,
  solicitacao_id UUID NOT NULL,
  nome TEXT NOT NULL CHECK (char_length(nome) BETWEEN 1 AND 200),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  situacao TEXT NOT NULL DEFAULT 'UPLOADING' CHECK (situacao IN ('UPLOADING', 'AVAILABLE', 'REMOVED')),
  autor_id UUID NOT NULL CONSTRAINT comprovantes_pagamento_autor_fk
    REFERENCES acesso.contas(conta_id) ON DELETE RESTRICT,
  criado_em TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  atualizado_em TIMESTAMPTZ(3) NOT NULL,
  removido_em TIMESTAMPTZ(3),
  arquivo_removido_em TIMESTAMPTZ(3),
  CONSTRAINT comprovantes_pagamento_solicitacao_uk UNIQUE (inscricao_id, solicitacao_id),
  CONSTRAINT comprovantes_pagamento_remocao_check CHECK (
    (situacao = 'REMOVED') = (removido_em IS NOT NULL)
    AND (arquivo_removido_em IS NULL OR removido_em IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS comprovantes_pagamento_inscricao_idx
  ON inscricoes.comprovantes_pagamento(inscricao_id, situacao, criado_em);
CREATE INDEX IF NOT EXISTS comprovantes_pagamento_limpeza_idx
  ON inscricoes.comprovantes_pagamento(situacao, arquivo_removido_em);

CREATE OR REPLACE FUNCTION inscricoes.validar_arquivo_comprovante_pagamento()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM arquivos.arquivos ar
    JOIN inscricoes.inscricoes i ON i.inscricao_id = NEW.inscricao_id
    JOIN eventos.campanhas c ON c.campanha_id = i.campanha_id
    JOIN eventos.eventos e ON e.evento_id = c.evento_id AND e.organizacao_id = ar.organizacao_id
    WHERE ar.arquivo_id = NEW.arquivo_id
      AND ar.finalidade = 'REGISTRATION_PAYMENT_RECEIPT'
      AND ar.tipo_mime IN ('application/pdf', 'image/jpeg', 'image/png')
      AND ar.tamanho_bytes BETWEEN 1 AND 10485760
      AND ar.rascunho_id IS NULL
      AND ar.conta_id IS NULL
  ) THEN
    RAISE EXCEPTION 'Arquivo incompatível com a inscrição do comprovante.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'inscricoes.comprovantes_pagamento'::regclass
      AND tgname = 'comprovantes_pagamento_validar_arquivo'
  ) THEN
    CREATE TRIGGER comprovantes_pagamento_validar_arquivo
    BEFORE INSERT OR UPDATE OF inscricao_id, arquivo_id ON inscricoes.comprovantes_pagamento
    FOR EACH ROW EXECUTE FUNCTION inscricoes.validar_arquivo_comprovante_pagamento();
  END IF;
END
$$;

ALTER TABLE inscricoes.comprovantes_pagamento ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON inscricoes.comprovantes_pagamento FROM PUBLIC;
REVOKE ALL ON FUNCTION inscricoes.validar_arquivo_comprovante_pagamento() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON inscricoes.comprovantes_pagamento FROM anon;
    REVOKE ALL ON FUNCTION inscricoes.validar_arquivo_comprovante_pagamento() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON inscricoes.comprovantes_pagamento FROM authenticated;
    REVOKE ALL ON FUNCTION inscricoes.validar_arquivo_comprovante_pagamento() FROM authenticated;
  END IF;
END
$$;
COMMIT;
