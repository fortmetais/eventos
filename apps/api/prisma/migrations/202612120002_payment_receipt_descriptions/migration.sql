-- Aplicar depois do SQL 28, antes da versão com descrições dos comprovantes.
-- Preserva os comprovantes, os arquivos privados e as permissões existentes.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

ALTER TABLE inscricoes.comprovantes_pagamento
  ADD COLUMN IF NOT EXISTS descricao TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint
    WHERE conrelid = 'inscricoes.comprovantes_pagamento'::regclass
      AND conname = 'comprovantes_pagamento_descricao_check'
  ) THEN
    ALTER TABLE inscricoes.comprovantes_pagamento
      ADD CONSTRAINT comprovantes_pagamento_descricao_check
      CHECK (descricao IS NULL OR char_length(descricao) BETWEEN 1 AND 500);
  END IF;
END $$;

COMMIT;
