-- Consulta de conferência para executar após o SQL 29.
SELECT
  c.relrowsecurity AS protecao_de_linhas,
  EXISTS (
    SELECT 1
    FROM pg_index AS i
    WHERE i.indrelid = c.oid
      AND i.indexrelid = to_regclass('organizacoes.enderecos_organizacao_atual_uk')
      AND i.indisunique
      AND i.indisvalid
      AND i.indpred IS NOT NULL
  ) AS endereco_atual_unico
FROM pg_class AS c
WHERE c.oid = to_regclass('organizacoes.enderecos');

SELECT e.url_personalizada AS evento, o.nome AS organizacao, a.slug AS endereco_atual,
  a.slug IS NOT DISTINCT FROM 'nsa-loanda' AS endereco_esperado
FROM eventos.eventos AS e
JOIN organizacoes.organizacoes AS o ON o.organizacao_id = e.organizacao_id
LEFT JOIN organizacoes.enderecos AS a ON a.organizacao_id = o.organizacao_id AND a.atual
WHERE e.url_personalizada = '3-fac-2027';
