-- Execute após o SQL 29 para configurar /organizacao/nsa-loanda.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $$
DECLARE
  v_slug CONSTANT TEXT := 'nsa-loanda';
  v_organizacao UUID;
  v_atual TEXT;
BEGIN
  SELECT o.organizacao_id INTO v_organizacao
  FROM eventos.eventos AS e
  JOIN organizacoes.organizacoes AS o ON o.organizacao_id = e.organizacao_id
  WHERE e.url_personalizada = '3-fac-2027'
    AND o.ativo
    AND lower(trim(o.cidade)) = 'loanda'
    AND upper(trim(o.uf)) = 'PR'
    AND translate(lower(trim(o.nome)), 'Óó', 'oo') = 'paroquia nossa senhora aparecida'
  FOR UPDATE OF o;

  IF v_organizacao IS NULL THEN
    RAISE EXCEPTION 'O evento 3-fac-2027 não está vinculado à organização ativa esperada de Loanda, PR.';
  END IF;

  SELECT slug INTO v_atual
  FROM organizacoes.enderecos
  WHERE organizacao_id = v_organizacao AND atual;

  IF v_atual = v_slug THEN
    RETURN;
  END IF;

  IF v_atual IS NOT NULL THEN
    RAISE EXCEPTION 'A organização já possui endereço atual. Use a Gestão de endereços para alterá-lo.';
  END IF;

  INSERT INTO organizacoes.enderecos AS endereco (slug, organizacao_id, atual)
  VALUES (v_slug, v_organizacao, TRUE)
  ON CONFLICT (slug) DO UPDATE SET atual = TRUE
  WHERE endereco.organizacao_id = EXCLUDED.organizacao_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'O endereço nsa-loanda já está reservado para outra organização.';
  END IF;
END
$$;

COMMIT;
